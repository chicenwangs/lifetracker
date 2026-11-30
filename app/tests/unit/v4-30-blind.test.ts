// Blind tests for card 30 (reminders on page to-dos), written from its Done-when lines only:
// C2 (one page_todo row, pageId:nodeId, owner, GET API), C4 (a tick cancels every open reminder, one undo,
// same rules after Undo, untick does not restore), C5 (a save diff cancels a deleted block, keeps the others,
// no resurrection), C6 (trash cancels, archive keeps), C7 (sourceInfo/upcoming/notify_pages/native shape, 40
// chars), C8 (owner-only 404s), C9 (several, duplicate, cap, remove one) and C12 (no journal for add/remove).
// No builder test was opened.
import type { RequestEvent } from '@sveltejs/kit';
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import { handle } from '../../src/lib/server/db';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import * as shares from '../../src/lib/server/repo/shares';
import * as rem from '../../src/lib/server/reminders';
import { REMINDER_SOURCES } from '../../src/lib/server/schema';
import { undo } from '../../src/lib/server/undo';
import { nativeSync } from '../../src/lib/server/native';
import { GET as remindersGet, POST as remindersPost } from '../../src/routes/api/reminders/+server';
import { DELETE as reminderDelete } from '../../src/routes/api/reminders/[id]/+server';

let me: string;
let other: string;
const NOW = Date.parse('2026-11-13T02:00:00Z'); // 10:00 KL
const AT = '2026-11-20T01:00:00Z';
const AT2 = '2026-11-20T02:00:00Z';

beforeEach(() => {
	freshDb({ JOBS_ENABLED: 'false' });
	const mk = (u: string) =>
		usersRepo.createWithCalendar({ username: u, displayName: u, passwordHash: 'x', role: 'member' }).id;
	me = mk('jeremy');
	other = mk('neina');
});

// ---- shapes ---------------------------------------------------------------------------------------------
type Block = { type: string; text?: string; attrs?: Record<string, unknown>; content?: Block[] };
type RemRow = {
	id: string;
	owner_id: string;
	source_type: string;
	source_id: string;
	rule_kind: string;
	rel_value: number | null;
	rel_unit: string | null;
	at_time: string | null;
	due_at: string | null;
	status: string;
};
const text = (t: string): Block => ({ type: 'text', text: t });
const para = (t: string): Block => ({ type: 'paragraph', content: [text(t)] });
const todo = (id: string, label: string, checked = false): Block => ({
	type: 'taskItem',
	attrs: { id, checked },
	content: [para(label)],
});
const list = (...items: Block[]): Block => ({ type: 'taskList', content: items });
const doc = (...content: Block[]) => ({ type: 'doc' as const, content });

let nodeSeq = 0;
/** 8 lowercase base36 chars, the server's block-id shape */
const nid = () => `n${(++nodeSeq).toString(36).padStart(7, '0')}`;

const page = (title = 'Blind 30') => pages.create(me, pages.createSchema.parse({ title }));
const save = (id: string, ...content: Block[]) =>
	pages.updateWithTodoReminders(me, id, { doc: doc(...content) });
const sourceId = (pageId: string, node: string) => `${pageId}:${node}`;
const add = (owner: string, pageId: string, node: string, at = AT) =>
	rem.add(owner, 'page_todo', sourceId(pageId, node), { at }, NOW);

const rows = <T>(sql: string, ...args: unknown[]): T[] =>
	handle()
		.sqlite.prepare(sql)
		.all(...args) as T[];
const reminder = (id: string) =>
	handle().sqlite.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as RemRow | undefined;
const remindersOf = (sid: string) =>
	rows<RemRow>('SELECT * FROM reminders WHERE source_id = ? ORDER BY due_at', sid);
const undoCount = () =>
	(handle().sqlite.prepare('SELECT count(*) AS n FROM undo_actions').get() as { n: number }).n;

// ---- API events -----------------------------------------------------------------------------------------
const asUser = (id: string) =>
	({ id, username: id, displayName: id, role: 'member' }) as unknown as App.SafeUser;
function event(userId: string, path: string, init: { method?: string; body?: unknown; id?: string } = {}) {
	const url = new URL(`http://localhost${path}`);
	const request = new Request(url, {
		method: init.method ?? 'GET',
		headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
		body: init.body === undefined ? undefined : JSON.stringify(init.body),
	});
	return {
		locals: { user: asUser(userId) },
		url,
		request,
		params: { id: init.id ?? '' },
	} as unknown as RequestEvent;
}
async function reply(res: Response) {
	return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

// ---- C2 -------------------------------------------------------------------------------------------------
describe('C2 the page_todo row and the reminders API', () => {
	it('C2 adding a reminder writes one page_todo row whose source_id is pageId:nodeId and whose owner is the signed-in user, and GET returns it', async () => {
		const p = page();
		const node = nid();
		save(p.id, list(todo(node, 'Pay the rent')));
		const dto = add(me, p.id, node);

		const row = reminder(dto.id) as RemRow;
		expect(row.source_type).toBe('page_todo');
		expect(row.source_id).toBe(`${p.id}:${node}`);
		expect(row.owner_id).toBe(me);
		expect(row.rule_kind).toBe('absolute');
		expect(row.at_time).toBe(AT);
		expect(row.due_at).toBe(AT);
		expect(row.status).toBe('scheduled');
		expect(rows('SELECT * FROM reminders WHERE source_id = ?', `${p.id}:${node}`)).toHaveLength(1);

		const res = await remindersGet(
			event(me, `/api/reminders?source=page_todo&id=${encodeURIComponent(`${p.id}:${node}`)}`),
		);
		const body = (await reply(res)) as { status: number; json: { reminders: { id: string }[] } };
		expect(body.status).toBe(200);
		expect(body.json.reminders.map((r) => r.id)).toEqual([dto.id]);

		// the route uses the real clock: a far-future instant is accepted (counted from now, not the fake NOW)
		const apiAt = '2030-05-01T01:00:00Z';
		const second = await reply(
			await remindersPost(
				event(me, '/api/reminders', {
					method: 'POST',
					body: { source: 'page_todo', sourceId: `${p.id}:${node}`, at: apiAt },
				}),
			),
		);
		expect(second.status).toBe(201);
		expect(remindersOf(`${p.id}:${node}`)).toHaveLength(2);
		const dup = await reply(
			await remindersPost(
				event(me, '/api/reminders', {
					method: 'POST',
					body: { source: 'page_todo', sourceId: `${p.id}:${node}`, at: apiAt },
				}),
			),
		);
		expect(dup.status).toBe(400);
		expect((dup.json.error as { code: string }).code).toBe('duplicate');
	});

	it('C2 the source id fits the API max(40) and a past instant is refused', async () => {
		const p = page();
		const node = nid();
		save(p.id, list(todo(node, 'Fits')));
		expect(sourceId(p.id, node).length).toBeLessThanOrEqual(40);
		const res = await reply(
			await remindersPost(
				event(me, '/api/reminders', {
					method: 'POST',
					body: { source: 'page_todo', sourceId: sourceId(p.id, node), at: '2026-11-13T01:00:00Z' },
				}),
			),
		);
		expect(res.status).toBe(400);
		expect((res.json.error as { code: string }).code).toBe('past');
	});
});

// ---- C4 -------------------------------------------------------------------------------------------------
describe('C4 ticking a to-do', () => {
	it('C4 a tick cancels every open reminder on that to-do only, one undo entry restores the same exact rules and a save while unticked does not restore them', () => {
		const p = page();
		const a = nid();
		const b = nid();
		save(p.id, list(todo(a, 'Water the plants'), todo(b, 'Feed the cat')));
		const r1 = add(me, p.id, a, AT);
		const r2 = add(me, p.id, a, AT2);
		const keep = add(me, p.id, b, AT);

		const before = undoCount();
		const ticked = save(p.id, list(todo(a, 'Water the plants', true), todo(b, 'Feed the cat')));
		expect(ticked.todoCancelled).toEqual([a]);
		expect(ticked.undo?.label).toBe('Reminder cancelled');
		expect(undoCount()).toBe(before + 1);
		expect(reminder(r1.id)?.status).toBe('cancelled');
		expect(reminder(r2.id)?.status).toBe('cancelled');
		expect(reminder(keep.id)?.status).toBe('scheduled');

		// unticking before the Undo keeps them cancelled (D-V4-46)
		save(p.id, list(todo(a, 'Water the plants', false), todo(b, 'Feed the cat')));
		expect(reminder(r1.id)?.status).toBe('cancelled');
		expect(reminder(r2.id)?.status).toBe('cancelled');

		// the toast Undo restores the same rules as scheduled reminders, exact instants unchanged
		undo(me);
		const one = reminder(r1.id) as RemRow;
		const two = reminder(r2.id) as RemRow;
		expect(one.status).toBe('scheduled');
		expect(two.status).toBe('scheduled');
		expect(one.at_time).toBe(AT);
		expect(one.due_at).toBe(AT);
		expect(two.at_time).toBe(AT2);
		expect(two.due_at).toBe(AT2);
		expect(reminder(keep.id)?.status).toBe('scheduled');
	});
});

// ---- C5 -------------------------------------------------------------------------------------------------
describe('C5 the page-save diff', () => {
	it('C5 deleting a to-do block cancels its reminders on the next save and keeps the untouched block, and saving the block back does not resurrect it', () => {
		const p = page();
		const a = nid();
		const b = nid();
		save(p.id, list(todo(a, 'Delete me')), list(todo(b, 'Keep me')));
		const gone = add(me, p.id, a);
		const kept = add(me, p.id, b);

		const res = save(p.id, list(todo(b, 'Keep me')));
		expect(res.todoCancelled).toEqual([a]);
		expect(res.undo).toBeUndefined(); // a deleted block has no separate reminder undo
		// cancelled, never deleted
		expect(reminder(gone.id)?.status).toBe('cancelled');
		expect(reminder(kept.id)?.status).toBe('scheduled');

		// the editor undo can bring the block back, but the reminder is not resurrected
		save(p.id, list(todo(a, 'Delete me')), list(todo(b, 'Keep me')));
		expect(reminder(gone.id)?.status).toBe('cancelled');
		expect(reminder(kept.id)?.status).toBe('scheduled');
	});

	it('C5 deleting the whole list that holds the to-do cancels it too', () => {
		const p = page();
		const a = nid();
		save(p.id, list(todo(a, 'Inside a list')));
		const r = add(me, p.id, a);
		// a current client's doc still carries a block id on the remaining paragraph
		const res = save(p.id, {
			type: 'paragraph',
			attrs: { id: 'p0000001' },
			content: [{ type: 'text', text: 'the list is gone' }],
		});
		expect(res.todoCancelled).toEqual([a]);
		expect(reminder(r.id)?.status).toBe('cancelled');
	});
});

// ---- C6 -------------------------------------------------------------------------------------------------
describe('C6 page lifecycle', () => {
	it('C6 a trashed page cancels its to-do reminders, an archived page keeps them firing', () => {
		const archived = page('Archived');
		const an = nid();
		save(archived.id, list(todo(an, 'Remind me from the archive')));
		const ar = add(me, archived.id, an);
		pages.archive(me, archived.id);
		rem.recalcOwner(me, NOW);
		expect(rem.sourceInfo(me, 'page_todo', sourceId(archived.id, an))).toMatchObject({
			live: true,
			title: 'Remind me from the archive',
			route: `/pages/${archived.id}`,
			kind: 'pages',
		});
		expect(reminder(ar.id)?.status).toBe('scheduled');
		expect(rem.list(me, 'page_todo', sourceId(archived.id, an))).toHaveLength(1);

		const trashed = page('Trashed');
		const tn = nid();
		save(trashed.id, list(todo(tn, 'Gone with the page')));
		const tr = add(me, trashed.id, tn);
		pages.trash(me, trashed.id);
		expect(reminder(tr.id)?.status).toBe('cancelled');
		expect(rem.sourceInfo(me, 'page_todo', sourceId(trashed.id, tn))?.live).toBe(false);
		// a blocked block is simply gone for reminders but the row is still cancelled, not deleted
		expect(remindersOf(sourceId(trashed.id, tn))).toHaveLength(1);
	});
});

// ---- C7 -------------------------------------------------------------------------------------------------
describe('C7 a first-class reminder source', () => {
	it('C7 sourceInfo names the to-do text and its page, REMINDER_SOURCES/upcoming/native carry sourceType+sourceId, and notify_pages gates upcoming', () => {
		const p = page('Errands');
		const n = nid();
		save(p.id, list(todo(n, 'Email Ana')));
		const due = '2026-11-13T03:00:00Z'; // one hour after NOW
		const dto = add(me, p.id, n, due);
		const sid = sourceId(p.id, n);

		expect(REMINDER_SOURCES).toContain('page_todo');
		expect(rem.sourceInfo(me, 'page_todo', sid)).toMatchObject({
			title: 'Email Ana',
			ref: null,
			live: true,
			route: `/pages/${p.id}`,
			kind: 'pages',
		});

		const up = rem.upcoming(me, NOW);
		expect(up.find((u) => u.sourceId === sid)).toMatchObject({
			id: dto.id,
			title: 'Email Ana',
			route: `/pages/${p.id}`,
			dueAt: due,
			sourceType: 'page_todo',
			sourceId: sid,
		});

		usersRepo.setPrefs(me, { notifyPages: false });
		expect(rem.upcoming(me, NOW).filter((u) => u.sourceId === sid)).toHaveLength(0);
		usersRepo.setPrefs(me, { notifyPages: true });

		const user = usersRepo.safe(usersRepo.byId(me) as usersRepo.UserRow);
		const native = nativeSync(user, NOW);
		expect(native.reminders.find((u) => u.sourceId === sid)).toMatchObject({
			title: 'Email Ana',
			route: `/pages/${p.id}`,
			sourceType: 'page_todo',
			sourceId: sid,
		});
		// the Java side passes sourceType/sourceId through: the API max(40) holds
		expect(sid.length).toBeLessThanOrEqual(40);
	});
});

// ---- C8 -------------------------------------------------------------------------------------------------
describe('C8 owner only', () => {
	it('C8 my to-do is invisible to someone the page is shared with (view and edit): sourceInfo/GET/DELETE all 404', async () => {
		const p = page('Mine');
		const n = nid();
		save(p.id, list(todo(n, 'Owner only')));
		const dto = add(me, p.id, n);
		const sid = sourceId(p.id, n);

		for (const permission of ['view', 'edit'] as const) {
			shares.put('page', me, p.id, { username: 'neina', permission });
			expect(rem.sourceInfo(other, 'page_todo', sid)).toBeUndefined();
			expect(rem.pageTodoReminders(other, p.id)).toEqual({});
			const get = await reply(
				await remindersGet(event(other, `/api/reminders?source=page_todo&id=${encodeURIComponent(sid)}`)),
			);
			expect(get.status, permission).toBe(404);
		}

		expect(() => add(other, p.id, n)).toThrow(/Not found/);
		shares.put('page', me, p.id, { username: 'neina', permission: 'view' });
		const del = await reply(await reminderDelete(event(other, '', { method: 'DELETE', id: dto.id })));
		expect(del.status).toBe(404);
		expect(reminder(dto.id)?.status).toBe('scheduled');
	});

	it('C8 a reminder id that is not mine is 404 and stays untouched', async () => {
		const p = page();
		const n = nid();
		save(p.id, list(todo(n, 'Mine')));
		const dto = add(me, p.id, n);
		const otherPage = pages.create(other, pages.createSchema.parse({ title: 'Theirs' }));
		const on = nid();
		pages.updateWithTodoReminders(other, otherPage.id, { doc: doc(list(todo(on, 'Theirs'))) });
		const theirs = add(other, otherPage.id, on);
		expect(
			(await reply(await reminderDelete(event(other, '', { method: 'DELETE', id: dto.id })))).status,
		).toBe(404);
		expect(
			(await reply(await reminderDelete(event(me, '', { method: 'DELETE', id: theirs.id })))).status,
		).toBe(404);
		expect(reminder(dto.id)?.owner_id).toBe(me);
		expect(reminder(theirs.id)?.owner_id).toBe(other);
	});
});

// ---- C9 -------------------------------------------------------------------------------------------------
describe('C9 several reminders on one to-do', () => {
	it('C9 two reminders coexist, removing one deletes only that row, and the duplicate-instant rule still applies', () => {
		const p = page();
		const n = nid();
		save(p.id, list(todo(n, 'Two times')));
		const one = add(me, p.id, n, AT);
		const two = add(me, p.id, n, AT2);
		expect(rem.list(me, 'page_todo', sourceId(p.id, n))).toHaveLength(2);
		expect(() => add(me, p.id, n, AT2)).toThrow(/already a reminder/);

		rem.remove(me, one.id);
		expect(rem.list(me, 'page_todo', sourceId(p.id, n)).map((r) => r.id)).toEqual([two.id]);
		expect(reminder(one.id)).toBeUndefined();
		expect(remindersOf(sourceId(p.id, n))).toHaveLength(1);
	});

	it('C9 the 500-open cap still refuses a new reminder', () => {
		const p = page();
		const n = nid();
		save(p.id, list(todo(n, 'New')));
		const ins = handle().sqlite.prepare(
			`INSERT INTO reminders (id, owner_id, source_type, source_id, rule_kind, at_time, due_at, status, created_at, updated_at) VALUES (?, ?, 'planner_item', ?, 'absolute', ?, ?, 'scheduled', ?, ?)`,
		);
		const now = '2026-11-13T02:00:00Z';
		for (let i = 0; i < rem.MAX_OPEN; i++)
			ins.run(`remcap${i}`, me, `itmcap${i}`, '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', now, now);
		expect(() => add(me, p.id, n)).toThrow(/500 reminders waiting/);
	});
});

// ---- C12 ------------------------------------------------------------------------------------------------
describe('C12 undo', () => {
	it('C12 adding and removing a reminder write no journal entry', () => {
		const p = page();
		const n = nid();
		save(p.id, list(todo(n, 'No journal')));
		const before = undoCount();
		const dto = add(me, p.id, n);
		expect(undoCount()).toBe(before);
		rem.remove(me, dto.id);
		expect(undoCount()).toBe(before);
		expect(reminder(dto.id)).toBeUndefined();
	});
});
