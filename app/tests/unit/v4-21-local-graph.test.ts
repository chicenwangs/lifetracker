// Card 21 (FEATURES PG-GRAPH, D-V4-33): the local graph around one page — exactly `depth` hops over both edge
// kinds, a shared page as the centre, MAX_NODES, and the untouched workspace graph without `around`.
import { beforeEach, expect, it } from 'vitest';
import { freshDb } from './helpers';
import { handle } from '../../src/lib/server/db';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import * as dbs from '../../src/lib/server/repo/databases';
import * as shares from '../../src/lib/server/repo/shares';
import { graph, MAX_NODES } from '../../src/lib/server/graph';
import { ApiFail } from '../../src/lib/server/http';

let me: string;
let other: string;
beforeEach(() => {
	freshDb();
	const mk = (u: string) =>
		usersRepo.createWithCalendar({ username: u, displayName: u, passwordHash: 'x', role: 'member' }).id;
	me = mk('jeremy');
	other = mk('neina');
});
const link = (pageId: string) => ({
	type: 'paragraph',
	content: [{ type: 'pageLink', attrs: { pageId } }],
});
const titles = (g: ReturnType<typeof graph>) => g.nodes.map((n) => n.title).sort();
function denied(fn: () => unknown) {
	try {
		fn();
	} catch (e) {
		expect(e).toBeInstanceOf(ApiFail);
		expect((e as ApiFail).status).toBe(404);
		expect((e as ApiFail).message).toBe('Not found');
		return;
	}
	throw new Error('expected a 404');
}

it('C4 depth 1 stops at the neighbour and depth 2 adds exactly one hop, over parent edges', () => {
	const a = pages.create(me, { parentId: null, title: 'A' });
	const b = pages.create(me, { parentId: a.id, title: 'B' });
	const c = pages.create(me, { parentId: b.id, title: 'C' });
	pages.create(me, { parentId: c.id, title: 'D' });
	expect(titles(graph(me, { id: a.id, depth: 1 }))).toEqual(['A', 'B']);
	expect(titles(graph(me, { id: a.id, depth: 2 }))).toEqual(['A', 'B', 'C']);
	// from the middle both ways, and a third hop never appears
	expect(titles(graph(me, { id: c.id, depth: 1 }))).toEqual(['B', 'C', 'D']);
	expect(titles(graph(me, { id: c.id, depth: 2 }))).toEqual(['A', 'B', 'C', 'D']);
});

it('C4 a link is a hop in either direction; the page beyond the depth stays out', () => {
	const a = pages.create(me, { parentId: null, title: 'A' });
	const b = pages.create(me, { parentId: null, title: 'B' });
	const c = pages.create(me, { parentId: null, title: 'C' });
	const d = pages.create(me, { parentId: null, title: 'D' });
	pages.update(me, a.id, { doc: { type: 'doc', content: [link(b.id)] } });
	pages.update(me, b.id, { doc: { type: 'doc', content: [link(c.id)] } });
	pages.update(me, c.id, { doc: { type: 'doc', content: [link(d.id)] } });
	expect(titles(graph(me, { id: b.id, depth: 1 }))).toEqual(['A', 'B', 'C']);
	expect(titles(graph(me, { id: b.id, depth: 2 }))).toEqual(['A', 'B', 'C', 'D']);
	const g = graph(me, { id: a.id, depth: 2 });
	expect(titles(g)).toEqual(['A', 'B', 'C']);
	expect(g.edges).toEqual(
		expect.arrayContaining([
			{ source: a.id, target: b.id, relation: 'link' },
			{ source: b.id, target: c.id, relation: 'link' },
		]),
	);
});

it('C3 only the pages in reach: unrelated ones out, archived and record pages in as today', () => {
	const a = pages.create(me, { parentId: null, title: 'A' });
	const b = pages.create(me, { parentId: a.id, title: 'B' });
	pages.archive(me, b.id);
	const dbId = dbs.create(me, { pageId: a.id, title: 'Recs' }).id;
	const rec = dbs.addRecord(me, dbId);
	const recPage = dbs.recordPage(me, rec.id);
	pages.update(me, recPage, { title: 'Rec' });
	pages.create(me, { parentId: null, title: 'Unrelated' });
	const g = graph(me, { id: a.id, depth: 1 });
	expect(titles(g)).toEqual(['A', 'B', 'Rec']);
	expect(g.nodes.find((n) => n.title === 'B')?.archived).toBe(true);
	expect(g.nodes.find((n) => n.id === recPage)?.kind).toBe('record');
	// both parent edges are inside the set, and nothing points at a page that was cut
	expect(g.edges).toEqual(
		expect.arrayContaining([
			{ source: a.id, target: b.id, relation: 'parent' },
			{ source: a.id, target: recPage, relation: 'parent' },
		]),
	);
	expect(g.nodes.every((n) => !n.parentId || g.nodes.some((x) => x.id === n.parentId))).toBe(true);
});

it('C3 a page shared with me is the centre: my linked page shows, the owner’s private page never does', () => {
	const mine = pages.create(me, { parentId: null, title: 'Mine' });
	const shared = pages.create(other, { parentId: null, title: 'Shared' });
	const priv = pages.create(other, { parentId: null, title: 'Private' });
	pages.update(other, shared.id, { doc: { type: 'doc', content: [link(priv.id)] } });
	pages.update(me, mine.id, { doc: { type: 'doc', content: [link(shared.id)] } });
	shares.put('page', other, shared.id, { username: 'jeremy', permission: 'view' });
	const g = graph(me, { id: shared.id, depth: 2 });
	expect(titles(g)).toEqual(['Mine', 'Shared']);
	expect(g.nodes.find((n) => n.id === shared.id)).toMatchObject({
		kind: 'page',
		archived: false,
		parentId: null,
	});
	expect(g.edges).toEqual([{ source: mine.id, target: shared.id, relation: 'link' }]);
	// a page I cannot see is a 404, even though it exists
	denied(() => graph(me, { id: priv.id, depth: 1 }));
	expect(titles(graph(other, { id: priv.id, depth: 1 }))).toEqual(['Private', 'Shared']);
});

it('C3 without around the workspace graph is unchanged; MAX_NODES cuts the set and sets truncated', () => {
	const a = pages.create(me, { parentId: null, title: 'A' });
	const b = pages.create(me, { parentId: a.id, title: 'B' });
	pages.update(me, a.id, { doc: { type: 'doc', content: [link(b.id)] } });
	const all = graph(me);
	expect(titles(all)).toEqual(['A', 'B']);
	expect(all.truncated).toBe(false);
	expect(all.edges).toEqual(expect.arrayContaining([{ source: a.id, target: b.id, relation: 'parent' }]));
	// push the workspace past the cap: the base graph keeps MAX_NODES, so the local one can only be a cut too
	const stmt = handle().sqlite.prepare(
		`INSERT INTO pages (id, owner_id, title, position, last_opened_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
	);
	const t = '2026-01-01T00:00:00.000Z';
	handle().sqlite.transaction(() => {
		for (let i = 0; i <= MAX_NODES; i++) stmt.run(`pgs_${i}`, me, `P${i}`, i, t, t, t);
	})();
	const capped = graph(me);
	expect(capped.nodes).toHaveLength(MAX_NODES);
	expect(capped.truncated).toBe(true);
	const centre = capped.nodes[0]?.id;
	expect(centre).toBeDefined();
	const local = graph(me, { id: centre ?? '', depth: 1 });
	expect(local.truncated).toBe(true);
});
