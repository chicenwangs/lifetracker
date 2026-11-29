// Card 22 (page templates, O-3, D-V4-34): the owner-only flag round trip, tree/Recents exclusion with search
// staying open, and a copy from a template — "Untitled <name>", blocks/icon/links, schema-only databases,
// independence both ways, never a template itself, and Undo for the flip.
import { beforeEach, describe, expect, it } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { freshDb } from './helpers';
import { handle } from '../../src/lib/server/db';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import * as dbs from '../../src/lib/server/repo/databases';
import * as shares from '../../src/lib/server/repo/shares';
import { createFromTemplate, duplicate } from '../../src/lib/server/repo/duplicate';
import { undo } from '../../src/lib/server/undo';
import { search } from '../../src/lib/server/search';
import { POST as templatePost } from '../../src/routes/api/pages/[id]/template/+server';

let me: string;
let other: string;
beforeEach(() => {
	freshDb();
	const mk = (u: string) =>
		usersRepo.createWithCalendar({ username: u, displayName: u, passwordHash: 'x', role: 'member' }).id;
	me = mk('jeremy');
	other = mk('neina');
});
const page = (title: string, parentId: string | null = null) =>
	pages.create(me, pages.createSchema.parse({ title, parentId }));
const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const link = (pageId: string) => ({ type: 'pageLink', attrs: { pageId } });
const doc = (...content: unknown[]) => ({ type: 'doc' as const, content });
const sql = <T>(q: string, ...a: unknown[]) =>
	handle()
		.sqlite.prepare(q)
		.all(...a) as T[];
const asUser = (id: string) =>
	({ id, username: id, displayName: id, role: 'member' }) as unknown as App.SafeUser;
function event(userId: string, id: string, payload: unknown): RequestEvent {
	return {
		locals: { user: asUser(userId) },
		params: { id },
		request: new Request(`http://localhost/api/pages/${id}/template`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(payload),
		}),
	} as unknown as RequestEvent;
}
async function flip(userId: string, id: string, on: boolean) {
	const res = await templatePost(event(userId, id, { on }));
	return {
		status: res.status,
		json: (await res.json()) as {
			error?: { code: string };
			page?: { isTemplate: boolean };
			unpinned?: number;
			undo?: { id: string };
		},
	};
}

describe('v4 card 22 · page templates', () => {
	it('C1 the flag round trips through POST /api/pages/:id/template; an edit share is 403 and an unseen id 404', async () => {
		const t = page('Weekly review');
		expect(pages.get(me, t.id).isTemplate).toBe(false);
		const on = await flip(me, t.id, true);
		expect(on.status).toBe(200);
		expect(on.json.page?.isTemplate).toBe(true);
		expect(on.json.undo?.id).toMatch(/^und_/);
		// a reload keeps it (read back from the row the route wrote)
		expect(pages.get(me, t.id, false).isTemplate).toBe(true);
		const off = await flip(me, t.id, false);
		expect(off.status).toBe(200);
		expect(pages.get(me, t.id, false).isTemplate).toBe(false);
		// a page shared with me with an edit share: not offered, and the request is 403
		shares.put('page', me, t.id, shares.shareSchema.parse({ username: 'neina', permission: 'edit' }));
		expect((await flip(other, t.id, true)).status).toBe(403);
		expect(pages.get(me, t.id, false).isTemplate).toBe(false);
		// an id I cannot see is 404
		expect((await flip(other, 'pg_nothere', true)).status).toBe(404);
		expect((await flip(me, 'pg_nothere', true)).status).toBe(404);
	});

	it('C2 tree() and recent() leave templates out, subpages keep their parent, findByTitle and search keep them', () => {
		const t = page('Tpl weekly');
		const kid = page('Tpl kid', t.id);
		const plain = page('Plain');
		pages.setTemplate(me, t.id, true);
		pages.update(me, t.id, { doc: doc(p('template bodyword')) });
		pages.get(me, t.id, true); // opened: Recents would otherwise list it
		pages.get(me, plain.id, true);
		const tree = pages.tree(me);
		expect(tree.map((n) => n.id)).not.toContain(t.id);
		// the child is not promoted: it keeps its parent id and no row sits at the root in its place
		expect(tree.find((n) => n.id === kid.id)?.parentId).toBe(t.id);
		expect(tree.filter((n) => n.parentId === null).map((n) => n.id)).not.toContain(kid.id);
		expect(pages.recent(me).map((r) => r.id)).not.toContain(t.id);
		expect(pages.recent(me).map((r) => r.id)).toContain(plain.id);
		// searchable: the title lookup and the FTS index both keep it
		expect(pages.findByTitle(me, 'Tpl weekly').map((r) => r.id)).toContain(t.id);
		expect(search(me, 'bodyword').map((r) => r.id)).toContain(t.id);
		// a fresh tree after the flip (a new load) also hides it
		expect(pages.tree(me).map((n) => n.id)).not.toContain(t.id);
	});

	it('C5 "Untitled <template name>" at the chosen parent: blocks + icon + links, no children/shares, schema-only databases', () => {
		const parent = page('Area');
		const t = page('Reading log');
		pages.update(me, t.id, { icon: '📚' });
		// a child page and a share on the template are not copied
		page('Tpl child', t.id);
		shares.put('page', me, t.id, shares.shareSchema.parse({ username: 'neina', permission: 'view' }));
		const target = page('Linked target');
		const created = dbs.create(me, { pageId: t.id, title: 'Books' });
		const titleProp = dbs.get(me, created.id).props[0]?.id as string;
		const rating = dbs.addProp(
			me,
			created.id,
			dbs.propCreateSchema.parse({ name: 'Rating', type: 'number', config: {} }),
		);
		dbs.addRecord(me, created.id, { [titleProp]: 'Dune', [rating.id]: 5 });
		pages.update(me, t.id, {
			doc: doc(
				p('Wins this week'),
				{ type: 'paragraph', content: [link(target.id)] },
				{ type: 'database', attrs: { databaseId: created.id } },
			),
		});
		pages.setTemplate(me, t.id, true);

		const copy = createFromTemplate(me, t.id, parent.id);
		expect(copy.title).toBe('Untitled Reading log');
		expect(copy.parentId).toBe(parent.id);
		expect(copy.icon).toBe('📚');
		expect(copy.isTemplate).toBe(false);
		const body = JSON.stringify(copy.doc);
		expect(body).toContain('Wins this week');
		// page_links rebuilt for the copy (card 17 C3)
		expect(
			sql<{ target_page_id: string }>(
				`SELECT target_page_id FROM page_links WHERE source_page_id = ?`,
				copy.id,
			).map((r) => r.target_page_id),
		).toContain(target.id);
		// no child pages, no shares
		expect(sql<{ id: string }>(`SELECT id FROM pages WHERE parent_page_id = ?`, copy.id)).toEqual([]);
		expect(shares.list('page', me, copy.id)).toEqual([]);
		// the database block is a new database with properties + views and zero records (O-3)
		const node = copy.doc.content[2] as { attrs: { databaseId: string } };
		expect(node.attrs.databaseId).not.toBe(created.id);
		const copied = dbs.get(me, node.attrs.databaseId);
		expect(copied.pageId).toBe(copy.id);
		expect(copied.props.map((x) => [x.name, x.type])).toEqual(
			dbs.get(me, created.id).props.map((x) => [x.name, x.type]),
		);
		expect(copied.views.map((v) => v.name)).toEqual(dbs.get(me, created.id).views.map((v) => v.name));
		expect(copied.rows).toEqual([]);
		expect(copied.total).toBe(0);
		// default parent = my root; an empty name and the 300-character cap
		expect(createFromTemplate(me, t.id, null).parentId).toBeNull();
		const empty = page('');
		pages.setTemplate(me, empty.id, true);
		expect(createFromTemplate(me, empty.id, null).title).toBe('Untitled');
		const long = page('x'.repeat(300));
		pages.setTemplate(me, long.id, true);
		const longCopy = createFromTemplate(me, long.id, null);
		expect(longCopy.title).toHaveLength(300);
		expect(longCopy.title.startsWith('Untitled x')).toBe(true);
	});

	it('C6/C7 the copy and the template never change each other; the copy is not a template and two copies differ', () => {
		const t = page('Weekly');
		pages.update(me, t.id, { doc: doc(p('template words')) });
		pages.setTemplate(me, t.id, true);
		const one = createFromTemplate(me, t.id, null);
		const two = createFromTemplate(me, t.id, null);
		expect(one.id).not.toBe(two.id);
		expect(pages.tree(me).map((n) => n.id)).toContain(one.id); // the copy is a normal tree page
		// edit the template: the copy stays as it was
		pages.update(me, t.id, { title: 'Weekly v2', doc: doc(p('changed template')) });
		const after = pages.get(me, one.id, false);
		expect(after.title).toBe('Untitled Weekly');
		expect(JSON.stringify(after.doc)).toContain('template words');
		expect(JSON.stringify(after.doc)).not.toContain('changed template');
		// edit the copy: the template stays as it was
		pages.update(me, one.id, { title: 'Mine now', doc: doc(p('my words')) });
		const tpl = pages.get(me, t.id, false);
		expect(tpl.title).toBe('Weekly v2');
		expect(JSON.stringify(tpl.doc)).toContain('changed template');
		expect(tpl.isTemplate).toBe(true);
		expect(pages.get(me, two.id, false).title).toBe('Untitled Weekly'); // the second copy too
	});

	it('C1/C2 an archived page and a database record page cannot become templates; the template picker leaves records out', async () => {
		const archived = page('Archived page');
		pages.archive(me, archived.id);
		const gone = await flip(me, archived.id, true);
		expect(gone.status).toBe(400);
		expect(gone.json.error?.code).toBe('archived');
		expect(pages.get(me, archived.id, false).isTemplate).toBe(false);
		// a record page: the row is hidden in the UI and refused by the API too
		const db = dbs.create(me, { pageId: null, title: 'Records' });
		const row = dbs.addRecord(me, db.id, {});
		const rec = dbs.recordPage(me, row.id);
		const refused = await flip(me, rec, true);
		expect(refused.status).toBe(400);
		expect(refused.json.error?.code).toBe('record_page');
		// even a row flagged before the guard never reaches New page ▾
		handle().sqlite.prepare(`UPDATE pages SET is_template = 1 WHERE id = ?`).run(rec);
		expect(pages.listTemplates(me).map((t) => t.id)).not.toContain(rec);
	});

	it('C7/C3 Duplicate of a template sits directly below it under its parent (the tree hides it, its position is real)', () => {
		const parent = page('Area');
		const a = page('A', parent.id);
		const t = page('Tpl child', parent.id);
		const b = page('B', parent.id);
		pages.setTemplate(me, t.id, true);
		const copy = duplicate(me, t.id);
		expect(copy.parentId).toBe(parent.id);
		expect(copy.title).toBe('Copy of Tpl child');
		expect(copy.isTemplate).toBe(false);
		expect(pages.siblingIds(me, parent.id)).toEqual([a.id, t.id, copy.id, b.id]);
		// the sidebar keeps the order around the hidden template
		expect(
			pages
				.tree(me)
				.filter((n) => n.parentId === parent.id)
				.map((n) => n.id),
		).toEqual([a.id, copy.id, b.id]);
	});

	it('C9 Undo flips the flag back; turning a template on removes its header pins and says so', async () => {
		const t = page('Pinned template');
		pages.setPins(me, [t.id]);
		expect(pages.pins(me).map((x) => x.id)).toEqual([t.id]);
		const on = await flip(me, t.id, true);
		expect(on.json.unpinned).toBe(1); // the toast says "removed from header pins"
		expect(pages.pins(me)).toEqual([]);
		undo(me, on.json.undo?.id);
		expect(pages.get(me, t.id, false).isTemplate).toBe(false);
		// Undo restores the flag; pins were already removed (same rule as archive, D-V4-23)
		expect(pages.pins(me)).toEqual([]);
		const again = await flip(me, t.id, true);
		expect(again.status).toBe(200);
		undo(me);
		expect(pages.get(me, t.id, false).isTemplate).toBe(false);
	});
});
