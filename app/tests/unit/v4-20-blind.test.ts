// Blind tests for card 20 (backlinks panel), written from its Done-when lines only:
// C1 (rows from page_links joined to pages, deleted_at IS NULL, level(viewer) filter, no title/icon/
// snippet/count leak), C3 (snapshot = the linking block's plain text, first block, one row per source),
// C4 (archived source flagged, row kept), C5 (trashed source gone, re-save keeps one row),
// C6 (view access is enough, partner's private source never shown, an unseen target is 404),
// C9 (the panel read writes no journal row and no row anywhere).
// Everything runs on an in-memory DB. No builder test was opened.
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import { handle } from '../../src/lib/server/db';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import * as shares from '../../src/lib/server/repo/shares';

let owner: string;
let viewer: string;
let other: string;

beforeEach(() => {
	freshDb();
	const mk = (u: string) =>
		usersRepo.createWithCalendar({ username: u, displayName: u, passwordHash: 'x', role: 'member' }).id;
	owner = mk('jeremy');
	viewer = mk('vee');
	other = mk('sam');
});

const page = (title: string, userId = owner) => pages.create(userId, pages.createSchema.parse({ title }));
const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
/** a paragraph whose text names the target and carries the page_link node (the [[ picker shape) */
const linkPara = (text: string, targetId: string, after?: string) => ({
	type: 'paragraph',
	content: [
		{ type: 'text', text },
		{ type: 'pageLink', attrs: { pageId: targetId } },
		...(after ? [{ type: 'text', text: after }] : []),
	],
});
const doc = (...content: unknown[]) => ({ type: 'doc' as const, content });
const save = (userId: string, id: string, ...content: unknown[]) =>
	pages.update(userId, id, { doc: doc(...content) });
const sql = <T>(q: string, ...a: unknown[]): T[] =>
	handle()
		.sqlite.prepare(q)
		.all(...a) as T[];
const count = (tbl: string, where = '', ...a: unknown[]): number =>
	sql<{ n: number }>(`SELECT count(*) AS n FROM ${tbl} ${where}`, ...a)[0]!.n;
const iso = (min: number) => new Date(Date.UTC(2026, 0, 1, 0, min)).toISOString();

// ---- C1 ----------------------------------------------------------------------------------------------------
describe('C1 rows come from page_links + pages and drop every source the viewer cannot open', () => {
	it('C1 one row per live source page; a trashed source and a source the viewer cannot open are dropped completely', () => {
		const target = page('C1 target');
		const a = page('C1 source alpha');
		save(owner, a.id, linkPara('alpha links ', target.id));
		const b = page('C1 source beta');
		save(owner, b.id, linkPara('beta links ', target.id));
		const gone = page('C1 source gone');
		save(owner, gone.id, linkPara('gone links ', target.id));
		pages.trash(owner, gone.id);

		// the projection keeps the link row of a trashed page; the join on deleted_at must drop it
		expect(count('page_links', 'WHERE source_page_id = ?', gone.id)).toBe(1);
		const ownerRows = pages.backlinks(owner, target.id);
		expect(ownerRows.map((r) => r.id).sort()).toEqual([a.id, b.id].sort());
		expect(ownerRows.map((r) => r.id)).not.toContain(gone.id);
		expect(ownerRows).toHaveLength(2);

		// the other user owns nothing here and may open neither source: the count is zero and nothing leaks
		const hidden = pages.backlinks(owner, target.id, other);
		expect(hidden).toEqual([]);
		expect(JSON.stringify(hidden)).not.toContain('C1 source');
		expect(JSON.stringify(hidden)).not.toContain(a.id);
	});

	it('C1 a source with two linking blocks is one row, newest link first, and the viewer sees only shared sources', () => {
		const target = page('C1 order target');
		const first = page('C1 order first');
		save(
			owner,
			first.id,
			linkPara('first block ', target.id),
			para('middle'),
			linkPara('second block ', target.id),
		);
		const second = page('C1 order second');
		save(owner, second.id, linkPara('second source ', target.id));
		// deterministic order: newest link first (D-V4-32); created_at is the save time
		handle()
			.sqlite.prepare('UPDATE page_links SET created_at = ? WHERE source_page_id = ?')
			.run(iso(10), first.id);
		handle()
			.sqlite.prepare('UPDATE page_links SET created_at = ? WHERE source_page_id = ?')
			.run(iso(11), second.id);

		const rows = pages.backlinks(owner, target.id);
		expect(rows.map((r) => r.id)).toEqual([second.id, first.id]); // newest first
		expect(rows).toHaveLength(2); // two blocks in `first` = still one row

		// a view share on one source only: the second stays hidden and the count follows the visible rows
		shares.put('page', owner, first.id, { username: 'vee', permission: 'view' });
		const seen = pages.backlinks(owner, target.id, viewer);
		expect(seen.map((r) => r.id)).toEqual([first.id]);
		expect(seen).toHaveLength(1);
	});
});

// ---- C3 ----------------------------------------------------------------------------------------------------
describe('C3 the snippet is the linking block plain text', () => {
	it('C3 plain text of the first block that links the target, no pageLink id or JSON, whitespace collapsed', () => {
		const target = page('C3 target');
		const source = page('C3 source');
		save(
			owner,
			source.id,
			para('intro without a link'),
			linkPara('See ', target.id, '  in the notes'),
			linkPara('a later block ', target.id),
		);

		const rows = pages.backlinks(owner, target.id);
		expect(rows).toHaveLength(1);
		// card 20 review (SHOULD 1): the target's own link stands for its title, so the client bolds it
		expect(rows[0]!.snippet).toBe('See C3 target in the notes');
		expect(rows[0]!.snippet).not.toContain('pageLink');
		expect(rows[0]!.snippet).not.toContain(target.id);
		expect(rows[0]!.snippet).not.toContain('{');

		// block text that names the target stays there: the client bolds it in the row (e2e)
		save(owner, source.id, linkPara('Read C3 target today', target.id));
		expect(pages.backlinks(owner, target.id)[0]!.snippet).toBe('Read C3 target today C3 target');
	});
});

// ---- C4 ----------------------------------------------------------------------------------------------------
describe('C4 an archived source is flagged, never hidden', () => {
	it('C4 archived = true, title and snippet kept, the row still listed', () => {
		const target = page('C4 target');
		const source = page('C4 archived source');
		save(owner, source.id, linkPara('archive me ', target.id));
		pages.archive(owner, source.id);

		const rows = pages.backlinks(owner, target.id);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			id: source.id,
			title: 'C4 archived source',
			icon: null,
			archived: true,
			snippet: 'archive me C4 target',
		});
		// an icon set on the source still comes through
		pages.update(owner, source.id, { icon: '\u{1F4DA}' });
		expect(pages.backlinks(owner, target.id)[0]!.icon).toBe('\u{1F4DA}');
	});
});

// ---- C5 ----------------------------------------------------------------------------------------------------
describe('C5 trash drops the row; a source saved again keeps exactly one row', () => {
	it('C5 a trashed source is not listed and a live source keeps its row after another save', () => {
		const target = page('C5 target');
		const live = page('C5 live source');
		save(owner, live.id, linkPara('first save ', target.id));
		const gone = page('C5 trashed source');
		save(owner, gone.id, linkPara('to be trashed ', target.id));

		// see it before the trash, then trash it and reopen the target
		expect(
			pages
				.backlinks(owner, target.id)
				.map((r) => r.id)
				.sort(),
		).toEqual([live.id, gone.id].sort());
		pages.trash(owner, gone.id);
		pages.get(owner, target.id);
		expect(pages.backlinks(owner, target.id).map((r) => r.id)).toEqual([live.id]);

		// a fresh save rebuilds the projection with a new block id; the row stays single and the snippet follows
		const blocksBefore = sql<{ id: string }>('SELECT id FROM page_blocks WHERE page_id = ?', live.id).map(
			(b) => b.id,
		);
		save(owner, live.id, linkPara('second save ', target.id));
		const rows = pages.backlinks(owner, target.id);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ id: live.id, snippet: 'second save C5 target' });
		expect(count('page_links', 'WHERE source_page_id = ?', live.id)).toBe(1);
		const blocksAfter = sql<{ id: string }>('SELECT id FROM page_blocks WHERE page_id = ?', live.id).map(
			(b) => b.id,
		);
		expect(blocksAfter).not.toEqual(blocksBefore); // the projection really was rebuilt
	});
});

// ---- C6 ----------------------------------------------------------------------------------------------------
describe('C6 view access is enough; a private source of the partner never appears', () => {
	it('C6 a view-only share sees the flag rows it may open; the partner’s private source is invisible; unseen target = 404', () => {
		const target = page('C6 partner target', other);
		const secret = page('C6 partner private title', other);
		save(other, secret.id, linkPara('secret words ', target.id));
		const shared = page('C6 partner shared title', other);
		save(other, shared.id, linkPara('shared words ', target.id));

		// nothing is shared yet: view access to the target is refused, and the viewer cannot use the repo as an oracle
		expect(() => shares.need('page', viewer, target.id)).toThrow();
		expect(() => pages.backlinks(viewer, target.id, viewer)).toThrow(); // owner-scoped: a foreign id is 404
		expect(() => shares.need('page', viewer, secret.id)).toThrow();

		// view is the minimum access the panel load asks for; with it the page opens
		shares.put('page', other, target.id, { username: 'vee', permission: 'view' });
		expect(shares.need('page', viewer, target.id)).toBe(other);
		// the partner's private source is dropped completely: no row, no title, no snippet, count 0
		expect(pages.backlinks(other, target.id, viewer)).toEqual([]);
		expect(JSON.stringify(pages.backlinks(other, target.id, viewer))).not.toContain(
			'C6 partner private title',
		);

		// share the second source too: exactly one row, with title and snippet, and no trace of the private one
		shares.put('page', other, shared.id, { username: 'vee', permission: 'view' });
		const rows = pages.backlinks(other, target.id, viewer);
		expect(rows.map((r) => r.id)).toEqual([shared.id]);
		expect(rows[0]).toMatchObject({
			title: 'C6 partner shared title',
			snippet: 'shared words C6 partner target',
		});
		expect(JSON.stringify(rows)).not.toContain('C6 partner private title');
		expect(JSON.stringify(rows)).not.toContain('secret words');

		// the owner still sees both rows
		expect(
			pages
				.backlinks(other, target.id)
				.map((r) => r.id)
				.sort(),
		).toEqual([secret.id, shared.id].sort());
	});
});

// ---- C9 ----------------------------------------------------------------------------------------------------
describe('C9 the panel is read-only', () => {
	it('C9 calling for the rows writes no journal row and changes no page_links / page_blocks / updated_at', () => {
		const target = page('C9 target');
		const source = page('C9 source');
		save(owner, source.id, linkPara('nothing changes ', target.id));
		shares.put('page', owner, source.id, { username: 'vee', permission: 'view' });

		const before = {
			undo: count('undo_actions'),
			links: count('page_links'),
			blocks: count('page_blocks'),
			pages: sql('SELECT id, updated_at FROM pages ORDER BY id'),
		};
		expect(before.undo).toBe(0);

		// opening and collapsing the panel only re-reads this function; both viewers
		pages.backlinks(owner, target.id);
		pages.backlinks(owner, target.id, viewer);
		pages.backlinks(owner, target.id);

		expect(count('undo_actions')).toBe(before.undo);
		expect(count('page_links')).toBe(before.links);
		expect(count('page_blocks')).toBe(before.blocks);
		expect(sql('SELECT id, updated_at FROM pages ORDER BY id')).toEqual(before.pages);
	});
});
