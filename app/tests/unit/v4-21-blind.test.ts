// Blind tests for card 21 (2-hop local graph), written from its Done-when lines only:
// C3 (`GET /api/graph?around=` = the pages within depth hops + the centre, built from my graph; a
// shared page is added as the centre only, never the owner's other pages; unseen = 404; no `around` =
// today's workspace graph; MAX_NODES cut + truncated), C4 (exactly `depth` hops over link AND parent
// edges: the chain A-B-C-D), C11 (read-only: no row, no journal). No builder test was opened.
import { beforeEach, expect, it } from 'vitest';
import { freshDb } from './helpers';
import { handle } from '../../src/lib/server/db';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import * as shares from '../../src/lib/server/repo/shares';
import { graph, MAX_NODES } from '../../src/lib/server/graph';
import type { GraphDTO } from '../../src/lib/types';

let me: string;
let owner: string;

beforeEach(() => {
	freshDb();
	const mk = (u: string) =>
		usersRepo.createWithCalendar({ username: u, displayName: u, passwordHash: 'x', role: 'member' }).id;
	me = mk('jeremy');
	owner = mk('neina');
});

const para = (...content: unknown[]) => ({ type: 'paragraph', content });
const link = (pageId: string) => ({ type: 'pageLink', attrs: { pageId } });
const doc = (...content: unknown[]) => ({ type: 'doc' as const, content });

const make = (title: string, parentId: string | null = null, who = me) =>
	pages.create(who, { parentId, title });
const putDoc = (id: string, content: unknown[], who: string = me) =>
	pages.update(who, id, { doc: doc(...content) });

const api404 = (fn: () => unknown) => {
	try {
		fn();
	} catch (e) {
		return e as { status?: number; code?: string };
	}
	throw new Error('expected a 404');
};
const ids = (g: GraphDTO) => g.nodes.map((n) => n.id).sort();

// ---- C3 ------------------------------------------------------------------------------------------------
it('C3 depth 1 keeps the centre and one hop, drops everything further, and edges stay inside the set', () => {
	const centre = make('C3 centre');
	const one = make('C3 one hop');
	const two = make('C3 two hops');
	putDoc(one.id, [para(link(centre.id))]);
	putDoc(two.id, [para(link(one.id))]);

	const g1 = graph(me, { id: centre.id, depth: 1 });
	expect(ids(g1)).toEqual([centre.id, one.id].sort());
	expect(g1.edges).toEqual([{ source: one.id, target: centre.id, relation: 'link' }]);
	expect(g1.truncated).toBe(false);
	expect(new Date(g1.generatedAt).toString()).not.toBe('Invalid Date');

	const g2 = graph(me, { id: centre.id, depth: 2 });
	expect(ids(g2)).toEqual([centre.id, one.id, two.id].sort());
	expect(g2.nodes.find((n) => n.id === centre.id)).toMatchObject({
		title: 'C3 centre',
		kind: 'page',
		archived: false,
	});
});

it('C3 a page id I cannot see is a 404: missing, trashed and someone else s private page', () => {
	const mine = make('C3 mine');
	pages.trash(me, mine.id);
	const theirs = make('C3 theirs', null, owner);
	expect(api404(() => graph(me, { id: 'pg_0000000000000000', depth: 1 }))).toMatchObject({
		status: 404,
		code: 'not_found',
	});
	expect(api404(() => graph(me, { id: mine.id, depth: 1 }))).toMatchObject({ status: 404 });
	expect(api404(() => graph(me, { id: theirs.id, depth: 2 }))).toMatchObject({ status: 404 });
});

it('C3 a page shared with me is the centre with my linked pages only: none of the owner s other pages', () => {
	const shared = make('C3 shared page', null, owner);
	const privatePage = make('C3 owner private page', null, owner);
	// the owner's private page links the shared one (their page_links row is real, never mine to see)
	putDoc(privatePage.id, [para(link(shared.id))], owner);
	// the shared page links the owner's private page: still not one of my pages
	putDoc(shared.id, [para(link(privatePage.id))], owner);
	// my page links the shared page (cross-owner links are not in page_links: read from the blocks)
	const mine = make('C3 my page');
	putDoc(mine.id, [para(link(shared.id))]);
	shares.put('page', owner, shared.id, { username: 'jeremy', permission: 'view' });

	const g = graph(me, { id: shared.id, depth: 2 });
	expect(ids(g)).toEqual([shared.id, mine.id].sort());
	expect(g.nodes.find((n) => n.id === shared.id)?.title).toBe('C3 shared page');
	expect(g.nodes.find((n) => n.id === shared.id)?.parentId).toBeNull(); // never the owner's tree
	expect(g.edges).toEqual([{ source: mine.id, target: shared.id, relation: 'link' }]);
	// the response body is not an oracle for the owner's pages
	expect(JSON.stringify(g)).not.toContain(privatePage.id);
	expect(JSON.stringify(g)).not.toContain('C3 owner private page');

	// my own workspace graph is still only my pages (the shared one is not a node until asked for)
	const whole = graph(me);
	expect(whole.nodes.map((n) => n.id)).toEqual([mine.id]);
	expect(ids(whole)).not.toContain(shared.id);
});

it('C3 MAX_NODES is respected: the cut set is absent and truncated is true', () => {
	const centre = make('C3 cap centre');
	const sqlite = handle().sqlite;
	const now = new Date().toISOString();
	const insPage = sqlite.prepare(
		'INSERT INTO pages (id, owner_id, title, position, created_at, updated_at, last_opened_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
	);
	const insLink = sqlite.prepare(
		'INSERT INTO page_links (id, source_page_id, target_page_id, source_block_id, created_at) VALUES (?, ?, ?, ?, ?)',
	);
	const extra: string[] = [];
	sqlite.transaction(() => {
		for (let i = 0; i < MAX_NODES; i++) {
			const id = `pg_cap${String(i).padStart(6, '0')}`;
			extra.push(id);
			insPage.run(id, me, `Cap ${i}`, i + 2, now, now, new Date(Date.now() + i + 1).toISOString());
			insLink.run(`plk_cap${String(i).padStart(6, '0')}`, centre.id, id, `pbl_cap${i}`, now);
		}
	})();

	const g = graph(me, { id: centre.id, depth: 1 });
	expect(g.truncated).toBe(true);
	expect(g.nodes.length).toBe(MAX_NODES);
	expect(g.nodes.filter((n) => n.id !== centre.id)).toHaveLength(MAX_NODES - 1);
	expect(extra.filter((id) => !g.nodes.some((n) => n.id === id))).toHaveLength(1);
	// the set is closed: both ends of every edge are in it, never a dangling cut
	const inSet = new Set(g.nodes.map((n) => n.id));
	expect(g.edges.every((e) => inSet.has(e.source) && inSet.has(e.target))).toBe(true);
	// no `around` keeps today's workspace graph shape: every node is mine
	const whole = graph(me);
	expect(whole.nodes.length).toBe(MAX_NODES);
	expect(whole.truncated).toBe(true);
});

it('C3 without around the output is today s graph: all my live pages, parent + link edges, nothing shared', () => {
	const a = make('C3 whole A');
	const b = make('C3 whole B', a.id);
	putDoc(a.id, [para(link(b.id))]);
	const gone = make('C3 whole gone');
	pages.trash(me, gone.id);
	const theirs = make('C3 whole theirs', null, owner);
	shares.put('page', owner, theirs.id, { username: 'jeremy', permission: 'view' });

	const g = graph(me);
	expect(g.nodes.map((n) => n.id).sort()).toEqual([a.id, b.id].sort());
	expect(g.edges).toEqual(
		expect.arrayContaining([
			{ source: a.id, target: b.id, relation: 'parent' },
			{ source: a.id, target: b.id, relation: 'link' },
		]),
	);
	expect(g.edges).toHaveLength(2);
	expect(g.truncated).toBe(false);
});

// ---- C4 ------------------------------------------------------------------------------------------------
it('C4 a hop follows link and parent edges and exactly depth hops: the A-B-C-D chain', () => {
	const a = make('C4 A');
	const b = make('C4 B', a.id); // parent edge A -> B
	const c = make('C4 C');
	const d = make('C4 D', c.id); // parent edge C -> D
	putDoc(b.id, [para(link(c.id))]); // link edge B -> C (the chain mixes both kinds)

	const d1 = graph(me, { id: a.id, depth: 1 });
	expect(ids(d1)).toEqual([a.id, b.id].sort());
	expect(d1.nodes.some((n) => n.id === c.id)).toBe(false); // a neighbour's neighbour is absent
	expect(d1.edges).toEqual([{ source: a.id, target: b.id, relation: 'parent' }]);

	const d2 = graph(me, { id: a.id, depth: 2 });
	expect(ids(d2)).toEqual([a.id, b.id, c.id].sort());
	expect(d2.nodes.some((n) => n.id === d.id)).toBe(false); // the third hop never is
	expect(d2.edges).toEqual([
		{ source: a.id, target: b.id, relation: 'parent' },
		{ source: b.id, target: c.id, relation: 'link' },
	]);

	// the same chain read from the other end: C sees B (link) and D (parent), never A
	const back = graph(me, { id: c.id, depth: 1 });
	expect(ids(back)).toEqual([b.id, c.id, d.id].sort());
	expect(back.nodes.some((n) => n.id === a.id)).toBe(false);
});

// ---- C11 -----------------------------------------------------------------------------------------------
it('C11 the endpoint only reads: no row, no journal entry, no revision change', () => {
	const a = make('C11 A');
	const b = make('C11 B', a.id);
	putDoc(a.id, [para(link(b.id))]);
	const db = handle().sqlite;
	const snapshot = () =>
		JSON.stringify({
			pages: db.prepare('SELECT id, revision, updated_at FROM pages ORDER BY id').all(),
			blocks: db.prepare('SELECT id, content_json FROM page_blocks ORDER BY id').all(),
			links: db.prepare('SELECT id, source_page_id, target_page_id FROM page_links ORDER BY id').all(),
			undo: db.prepare('SELECT count(*) AS n FROM undo_actions').get(),
		});
	const before = snapshot();
	graph(me);
	graph(me, { id: a.id, depth: 1 });
	graph(me, { id: a.id, depth: 2 });
	graph(me, { id: b.id, depth: 1 });
	graph(me, { id: b.id, depth: 2 });
	expect(snapshot()).toBe(before);
});
