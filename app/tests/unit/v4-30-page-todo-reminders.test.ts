// Card 30 (D-V4-46, DESIGN §2.9): reminders on page to-dos — block identity, the page_todo source,
// the save diff (ticked/deleted), the tick undo, upcoming() and the chip label.
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import * as rem from '../../src/lib/server/reminders';
import { handle } from '../../src/lib/server/db';
import { undo } from '../../src/lib/server/undo';
import { chipLabel, newNodeId, NODE_ID, todoSourceId } from '../../src/lib/block-ids';

let me: string;
let other: string;
const NOW = Date.parse('2026-11-13T02:00:00Z'); // 10:00 KL
const SOON = '2026-11-13T03:00:00Z';
const LATER = '2026-11-14T01:00:00Z';

beforeEach(() => {
	freshDb({ JOBS_ENABLED: 'false' });
	const u = (username: string) =>
		usersRepo.createWithCalendar({ username, displayName: username, passwordHash: 'x', role: 'admin' });
	me = u('jeremy').id;
	other = u('partner').id;
});

const text = (t: string) => ({ type: 'text', text: t });
const para = (t: string) => ({ type: 'paragraph', content: t ? [text(t)] : [] });
const todo = (id: string, t: string, checked = false) => ({
	type: 'taskItem',
	attrs: { id, checked },
	content: [para(t)],
});
const list = (...items: unknown[]) => ({ type: 'taskList', content: items });
const doc = (...content: unknown[]) => ({ type: 'doc' as const, content });
const id = (n: number) => `todo${String(n).padStart(4, '0')}`;
function mkPage(...items: { id: string; t: string; checked?: boolean }[]) {
	const p = pages.create(me, pages.createSchema.parse({ title: `Todo ${Math.random()}` }));
	pages.update(me, p.id, { doc: doc(list(...items.map((i) => todo(i.id, i.t, i.checked)))) });
	return p.id;
}
const src = (pageId: string, nodeId: string) => todoSourceId(pageId, nodeId);
const row = (id: string) =>
	handle().sqlite.prepare(`SELECT status, rule_kind, at_time, due_at FROM reminders WHERE id = ?`).get(id) as
		{ status: string; rule_kind: string; at_time: string | null; due_at: string | null } | undefined;

describe('card 30 · reminders on page to-dos', () => {
	it('C2/C7 the id is compact, fits source_id max 40, and sourceInfo is owner-scoped with the text and page route', () => {
		const nid = id(1);
		expect(NODE_ID.test(nid)).toBe(true);
		expect(newNodeId()).toMatch(NODE_ID);
		expect(new Set(Array.from({ length: 50 }, newNodeId)).size).toBe(50);
		const pageId = mkPage({ id: nid, t: 'Buy milk' });
		expect(src(pageId, nid).length).toBeLessThanOrEqual(40);

		const info = rem.sourceInfo(me, 'page_todo', src(pageId, nid));
		expect(info).toMatchObject({
			title: 'Buy milk',
			live: true,
			route: `/pages/${pageId}`,
			kind: 'pages',
			ref: null,
		});
		expect(rem.sourceInfo(other, 'page_todo', src(pageId, nid))).toBeUndefined();
		expect(rem.sourceInfo(me, 'page_todo', `${pageId}:bad`)).toBeUndefined();

		// the narrow lookup also finds a to-do in a later top-level block
		const p2 = pages.create(me, pages.createSchema.parse({ title: 'Two blocks' }));
		pages.update(me, p2.id, { doc: doc(para('intro'), list(todo(id(3), 'Second block'))) });
		expect(rem.sourceInfo(me, 'page_todo', src(p2.id, id(3)))?.title).toBe('Second block');
	});

	it('C2 add/list/remove work on page_todo and the existing rule checks still apply', () => {
		const pageId = mkPage({ id: id(1), t: 'Buy milk' });
		const source = src(pageId, id(1));
		const added = rem.add(me, 'page_todo', source, { at: SOON }, NOW);
		expect(added).toMatchObject({ kind: 'absolute', dueAt: SOON, status: 'scheduled' });
		expect(rem.list(me, 'page_todo', source).map((r) => r.id)).toEqual([added.id]);
		expect(() => rem.add(me, 'page_todo', source, { at: SOON }, NOW)).toThrow(/already a reminder/);
		expect(() => rem.add(me, 'page_todo', source, { at: '2026-11-01T00:00:00Z' }, NOW)).toThrow(
			/already passed/,
		);
		expect(() => rem.add(other, 'page_todo', source, { at: SOON }, NOW)).toThrow(/Not found/);
		rem.remove(me, added.id);
		expect(rem.list(me, 'page_todo', source)).toEqual([]);
	});

	it('C4 ticking cancels every open reminder in one undo, which restores the same rules as scheduled', () => {
		const pageId = mkPage({ id: id(1), t: 'Buy milk' });
		const source = src(pageId, id(1));
		const a = rem.add(me, 'page_todo', source, { at: SOON }, NOW);
		const b = rem.add(me, 'page_todo', source, { at: LATER }, NOW);
		const saved = pages.updateWithTodoReminders(me, pageId, {
			doc: doc(list(todo(id(1), 'Buy milk', true))),
		});
		expect(saved.todoCancelled).toEqual([id(1)]);
		expect(saved.undo?.label).toBe('Reminder cancelled');
		expect(row(a.id)?.status).toBe('cancelled');
		expect(row(b.id)?.status).toBe('cancelled');
		expect(rem.list(me, 'page_todo', source)).toEqual([]);

		undo(me, saved.undo?.id);
		expect(row(a.id)).toMatchObject({
			status: 'scheduled',
			rule_kind: 'absolute',
			at_time: SOON,
			due_at: SOON,
		});
		expect(row(b.id)?.status).toBe('scheduled');
		expect(rem.list(me, 'page_todo', source)).toHaveLength(2);

		// a later save with the to-do still checked must not cancel the restored reminders again
		const afterUndo = pages.updateWithTodoReminders(me, pageId, {
			doc: doc(list(todo(id(1), 'Buy milk', true))),
		});
		expect(afterUndo.todoCancelled).toBeUndefined();
		expect(afterUndo.undo).toBeUndefined();
		expect(row(a.id)?.status).toBe('scheduled');
	});

	it('C4 C6 a tick-cancel stays cancelled through recalcOwner and a trash/restore round; unticking does not restore it', () => {
		const a = mkPage({ id: id(1), t: 'Tick me' });
		const b = mkPage({ id: id(2), t: 'Keep me' });
		const c = pages.create(me, pages.createSchema.parse({ title: 'Loose page' }));
		// the trash/restore recalc uses the real clock: keep both instants in its future too
		const real = Date.now();
		const dueTick = new Date(real + 3_600_000).toISOString();
		const dueKeep = new Date(real + 2 * 3_600_000).toISOString();
		const ticked = rem.add(me, 'page_todo', src(a, id(1)), { at: dueTick }, NOW);
		const keep = rem.add(me, 'page_todo', src(b, id(2)), { at: dueKeep }, NOW);

		pages.updateWithTodoReminders(me, a, { doc: doc(list(todo(id(1), 'Tick me', true))) });
		expect(row(ticked.id)?.status).toBe('cancelled');

		// any recalc (undo / another source / trash) must not resurrect it
		rem.recalcOwner(me, NOW);
		expect(row(ticked.id)?.status).toBe('cancelled');
		expect(rem.upcoming(me, Date.now()).map((r) => r.id)).not.toContain(ticked.id);

		const batch = pages.trash(me, c.id).batch;
		pages.restoreTrashed(me, batch);
		rem.recalcOwner(me, NOW);
		expect(row(ticked.id)?.status).toBe('cancelled');
		expect(rem.upcoming(me, Date.now()).map((r) => r.id)).not.toContain(ticked.id);
		// the untouched to-do's reminder is unaffected
		expect(row(keep.id)?.status).toBe('scheduled');
		expect(rem.upcoming(me, Date.now()).map((r) => r.id)).toContain(keep.id);

		// unticking must not restore it either (D-V4-46)
		pages.updateWithTodoReminders(me, a, { doc: doc(list(todo(id(1), 'Tick me', false))) });
		rem.recalcOwner(me, NOW);
		expect(row(ticked.id)?.status).toBe('cancelled');
		expect(rem.upcoming(me, Date.now()).map((r) => r.id)).not.toContain(ticked.id);
	});

	it('C4 a plain pages.update (no toast caller) cancels a tick without leaving an invisible undo entry', () => {
		const pageId = mkPage({ id: id(1), t: 'Tick me' });
		const r = rem.add(me, 'page_todo', src(pageId, id(1)), { at: SOON }, NOW);
		const before = (handle().sqlite.prepare(`SELECT count(*) AS n FROM undo_actions`).get() as { n: number })
			.n;
		pages.update(me, pageId, { doc: doc(list(todo(id(1), 'Tick me', true))) });
		expect(row(r.id)?.status).toBe('cancelled');
		expect((handle().sqlite.prepare(`SELECT count(*) AS n FROM undo_actions`).get() as { n: number }).n).toBe(
			before,
		);
	});

	it('C5 a save with no block ids at all (stale client) must not cancel the page to-dos', () => {
		const pageId = mkPage({ id: id(1), t: 'Buy milk' });
		const r = rem.add(me, 'page_todo', src(pageId, id(1)), { at: SOON }, NOW);
		// a pre-card editor's doc: the same to-do, but no block ids anywhere
		const stale = doc({
			type: 'taskList',
			content: [{ type: 'taskItem', attrs: { checked: false }, content: [para('Buy milk')] }],
		});
		const saved = pages.updateWithTodoReminders(me, pageId, { doc: stale });
		expect(saved.todoCancelled).toBeUndefined();
		expect(saved.undo).toBeUndefined();
		expect(row(r.id)?.status).toBe('scheduled');
	});

	it('C5 a deleted to-do (or its list) is cancelled on the next save, not deleted; an untouched one stays', () => {
		const pageId = mkPage({ id: id(1), t: 'Keep me' }, { id: id(2), t: 'Delete me' });
		const keep = rem.add(me, 'page_todo', src(pageId, id(1)), { at: SOON }, NOW);
		const gone = rem.add(me, 'page_todo', src(pageId, id(2)), { at: SOON }, NOW);

		const saved = pages.updateWithTodoReminders(me, pageId, { doc: doc(list(todo(id(1), 'Keep me'))) });
		expect(saved.todoCancelled).toEqual([id(2)]);
		expect(saved.undo).toBeUndefined(); // a delete has no separate undo, unlike a tick
		expect(row(gone.id)).toMatchObject({ status: 'cancelled' });
		expect(row(keep.id)?.status).toBe('scheduled');
		expect(rem.list(me, 'page_todo', src(pageId, id(2)))).toEqual([]);

		// the whole list goes: the surviving item's reminder is cancelled too
		const all = pages.updateWithTodoReminders(me, pageId, {
			doc: doc({
				type: 'paragraph',
				attrs: { id: 'p0000001' },
				content: [{ type: 'text', text: 'no to-dos now' }],
			}),
		});
		expect(all.todoCancelled).toEqual([id(1)]);
		expect(row(keep.id)?.status).toBe('cancelled');
		expect(handle().sqlite.prepare(`SELECT count(*) AS n FROM reminders`).get()).toEqual({ n: 2 }); // rows kept
	});

	it('C6 a trashed page cancels through sourceInfo.live; an archived page keeps its reminder', () => {
		const pageId = mkPage({ id: id(1), t: 'Buy milk' });
		const source = src(pageId, id(1));
		const r = rem.add(me, 'page_todo', source, { at: SOON }, NOW);
		pages.archive(me, pageId);
		expect(rem.sourceInfo(me, 'page_todo', source)?.live).toBe(true);
		expect(row(r.id)?.status).toBe('scheduled');
		pages.trash(me, pageId);
		expect(row(r.id)?.status).toBe('cancelled');
		expect(rem.sourceInfo(me, 'page_todo', source)?.live).toBe(false);
	});

	it('C7 upcoming lists it only when notify_pages is on, with the page route and source id', () => {
		const pageId = mkPage({ id: id(1), t: 'Buy milk' });
		const source = src(pageId, id(1));
		rem.add(me, 'page_todo', source, { at: SOON }, NOW);
		usersRepo.setPrefs(me, { notifyPages: false });
		expect(rem.upcoming(me, NOW)).toEqual([]);
		usersRepo.setPrefs(me, { notifyPages: true });
		expect(rem.upcoming(me, NOW)).toEqual([
			{
				id: expect.any(String),
				title: 'Buy milk',
				route: `/pages/${pageId}`,
				dueAt: SOON,
				sourceType: 'page_todo',
				sourceId: source,
			},
		]);
	});

	it('C7 the chip reads the local weekday and time', () => {
		expect(chipLabel('2031-03-05T01:00:00Z', 'Asia/Kuala_Lumpur')).toBe('🔔 Wed 09:00');
	});

	it('C2 pages.check accepts a compact id on blocks and to-dos and refuses a bad one', () => {
		const valid = doc(list(todo(id(1), 'Buy milk')), para('x'));
		expect(() => pages.checkDoc(valid)).not.toThrow();
		expect(() =>
			pages.checkDoc(doc({ type: 'paragraph', attrs: { id: 'x'.repeat(8) }, content: [text('x')] })),
		).not.toThrow();
		expect(() => pages.checkDoc(doc({ type: 'paragraph', attrs: { id: 'toolongid' } }))).toThrow(/block id/);
		expect(() => pages.checkDoc(doc({ type: 'paragraph', attrs: { id: 'UPPER123' } }))).toThrow(/block id/);
	});
});
