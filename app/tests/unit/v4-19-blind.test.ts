// Blind tests for card 19 ([[ page picker), written from its Done-when lines only:
// C2 (recent(me, 10, exclude): icon + parent title, newest first, the edited page absent, API route),
// C3 (findByTitle keeps the icon + archived marker, caller-scoped, 10 max), C5 (300-character create cap,
// child of the page being edited), C7 (PageDTO.links gains the icon; page_links projection; unavailable).
// Everything runs on an in-memory DB. No builder test was opened.
import { beforeEach, describe, expect, it } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { freshDb } from './helpers';
import { handle } from '../../src/lib/server/db';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import { GET as recentGet } from '../../src/routes/api/pages/recent/+server';

let owner: string;
let other: string;

beforeEach(() => {
	freshDb();
	const mk = (u: string) =>
		usersRepo.createWithCalendar({ username: u, displayName: u, passwordHash: 'x', role: 'member' }).id;
	owner = mk('jeremy');
	other = mk('sam');
});

const page = (title: string, parentId: string | null = null, userId = owner) =>
	pages.create(userId, pages.createSchema.parse({ title, parentId }));
/** last_opened_at drives the Recent order: set it explicitly so the assertions are exact */
const touch = (id: string, iso: string) =>
	handle().sqlite.prepare('UPDATE pages SET last_opened_at = ? WHERE id = ?').run(iso, id);
const iso = (min: number) => new Date(Date.UTC(2026, 0, 1, 0, min)).toISOString();
const rows = <T>(sql: string, ...args: unknown[]): T[] =>
	handle()
		.sqlite.prepare(sql)
		.all(...args) as T[];

const user = (id: string) =>
	({ id, username: id, displayName: id, role: 'member' }) as unknown as App.SafeUser;
function ev(userId: string, path: string): RequestEvent {
	return {
		locals: { user: user(userId) },
		url: new URL('http://localhost' + path),
	} as unknown as RequestEvent;
}
async function recentApi(userId: string, path: string) {
	const res = await recentGet(ev(userId, path));
	return (await res.json()) as {
		pages: { id: string; title: string; icon: string | null; parent: string | null }[];
	};
}

// ---- C2 ----------------------------------------------------------------------------------------------------
describe('C2 recent(me, 10, exclude)', () => {
	it('C2 the 10 most recently opened pages, newest first, each row with icon + title + parent title (nothing at top level)', () => {
		const parent = page('Parent page');
		const child = page('Child page', parent.id);
		pages.update(owner, child.id, { icon: '\u{1F4DA}' }); // 📚
		// child is the most recent, the parent right behind it
		touch(parent.id, iso(50));
		touch(child.id, iso(51));

		const rows10 = pages.recent(owner, 10, null);
		expect(rows10[0]).toEqual({
			id: child.id,
			title: 'Child page',
			icon: '\u{1F4DA}',
			parent: 'Parent page',
			lastOpenedAt: iso(51),
		});
		expect(rows10[1]).toMatchObject({ id: parent.id, title: 'Parent page', parent: null });

		// the default stays 5 (the phone All pages list keeps its 5)
		const fillers = Array.from({ length: 4 }, (_, i) => page(`Filler ${i}`));
		fillers.forEach((f, i) => touch(f.id, iso(i + 1)));
		const five = pages.recent(owner);
		expect(five).toHaveLength(5);
		expect(five.map((r) => r.title)).toEqual([
			'Child page',
			'Parent page',
			'Filler 3',
			'Filler 2',
			'Filler 1',
		]);
	});

	it('C2 at most 10 rows, last opened first, the page being edited left out', () => {
		const fillers = Array.from({ length: 12 }, (_, i) => page(`Filler ${i}`));
		fillers.forEach((f, i) => touch(f.id, iso(i)));
		const current = page('Editing page');
		touch(current.id, iso(30)); // newest — but it is the page being edited

		const out = pages.recent(owner, 10, current.id);
		expect(out).toHaveLength(10);
		expect(out.map((r) => r.id)).not.toContain(current.id);
		expect(out[0]?.id).toBe(fillers[11]!.id); // newest first
		expect(out.map((r) => r.title)).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((n) => `Filler ${n}`));
		// without the exclusion the same call would carry the edited page in first place
		expect(pages.recent(owner, 10, null)[0]?.id).toBe(current.id);
		// an unknown exclusion id changes nothing
		expect(pages.recent(owner, 10, 'pg_nope')).toHaveLength(10);
	});

	it('C2 trashed, archived and other users’ pages never reach Recent', () => {
		const live = page('Live page');
		touch(live.id, iso(0));
		const trashed = page('Trashed page');
		touch(trashed.id, iso(40));
		pages.trash(owner, trashed.id);
		const archived = page('Archived page');
		touch(archived.id, iso(41));
		pages.archive(owner, archived.id);
		const foreign = page('Someone else page', null, other);
		touch(foreign.id, iso(42));

		const out = pages.recent(owner, 10, null);
		const ids = out.map((r) => r.id);
		expect(ids).toContain(live.id);
		expect(ids).not.toContain(trashed.id);
		expect(ids).not.toContain(archived.id);
		expect(ids).not.toContain(foreign.id);
		// and the other user never sees mine
		expect(pages.recent(other, 10, null).map((r) => r.id)).toEqual([foreign.id]);
	});

	it('C2 GET /api/pages/recent?n=10&exclude=<id> is caller-scoped and clamps n', async () => {
		const fillers = Array.from({ length: 55 }, (_, i) => page(`Bulk ${i}`));
		fillers.forEach((f, i) => touch(f.id, iso(i)));
		const current = page('Editing page');
		touch(current.id, iso(59));

		const ten = await recentApi(owner, `/api/pages/recent?n=10&exclude=${current.id}`);
		expect(ten.pages).toHaveLength(10);
		expect(ten.pages.map((r) => r.id)).not.toContain(current.id);
		expect(ten.pages[0]?.id).toBe(fillers[54]!.id);

		// n is clamped to 1..50; a non-number falls back to 5
		expect((await recentApi(owner, '/api/pages/recent?n=999')).pages).toHaveLength(50);
		expect((await recentApi(owner, '/api/pages/recent?n=0')).pages).toHaveLength(1);
		expect((await recentApi(owner, '/api/pages/recent')).pages).toHaveLength(5);
		expect((await recentApi(owner, '/api/pages/recent?n=abc')).pages).toHaveLength(5);
		// someone else's id in exclude is just a miss, never a peek at their page
		const foreign = page('Not mine', null, other);
		const otherView = await recentApi(other, `/api/pages/recent?n=10&exclude=${current.id}`);
		expect(otherView.pages.map((r) => r.id)).not.toContain(fillers[0]!.id);
		expect(otherView.pages.map((r) => r.id)).toContain(foreign.id);
	});
});

// ---- C3 ----------------------------------------------------------------------------------------------------
describe('C3 findByTitle keeps the icon', () => {
	it('C3 rows carry the icon and the archived marker, are caller-scoped and stop at 10', () => {
		const live = page('Alpha live');
		pages.update(owner, live.id, { icon: '\u{1F50E}' }); // 🔎
		const archived = page('Alpha archived');
		pages.archive(owner, archived.id);
		const trashed = page('Alpha trashed');
		pages.trash(owner, trashed.id);
		const foreign = page('Alpha foreign', null, other);

		const hits = pages.findByTitle(owner, 'Alpha');
		expect(hits.find((h) => h.id === live.id)).toEqual({
			id: live.id,
			title: 'Alpha live',
			icon: '\u{1F50E}',
			archived: 0,
		});
		expect(hits.find((h) => h.id === archived.id)).toMatchObject({ archived: 1 });
		expect(hits.map((h) => h.id)).not.toContain(trashed.id);
		expect(hits.map((h) => h.id)).not.toContain(foreign.id);
		// the other user finds their own page, with a null icon (no icon set)
		expect(pages.findByTitle(other, 'Alpha').map((h) => h.id)).toEqual([foreign.id]);
		expect(pages.findByTitle(other, 'Alpha')[0]?.icon).toBeNull();

		for (let i = 0; i < 12; i++) page(`Bulk match ${i}`);
		expect(pages.findByTitle(owner, 'Bulk match')).toHaveLength(10);
	});
});

// ---- C5 ----------------------------------------------------------------------------------------------------
describe('C5 create title cap and parent', () => {
	it('C5 a create title is capped at 300 characters (schema + DB CHECK) and the page is a child of the edited page', () => {
		expect(pages.createSchema.safeParse({ title: 'x'.repeat(301) }).success).toBe(false);
		expect(pages.createSchema.parse({ title: 'x'.repeat(300) }).title).toHaveLength(300);

		const parent = page('Parent of new page');
		const child = page('y'.repeat(300), parent.id);
		expect(child.title).toHaveLength(300);
		expect(child.parentId).toBe(parent.id);
		expect(pages.tree(owner).find((n) => n.id === child.id)?.parentId).toBe(parent.id);

		// bypassing the schema still hits the DB CHECK (schema.ts: pages_title_len <= 300)
		expect(() => pages.create(owner, { parentId: null, title: 'z'.repeat(301) } as never)).toThrow();
		expect(pages.findByTitle(owner, 'z'.repeat(20))).toHaveLength(0);
	});
});

// ---- C7 ----------------------------------------------------------------------------------------------------
describe('C7 PageDTO.links and the page_links projection', () => {
	it('C7 a stored pageLink resolves with the target icon, so old and new links render alike', () => {
		const target = page('Target page');
		pages.update(owner, target.id, { icon: '\u{1F4DA}' }); // 📚
		const source = page('Source page');
		const doc = {
			type: 'doc' as const,
			content: [
				{
					type: 'paragraph',
					content: [
						{ type: 'text', text: 'see ' },
						{ type: 'pageLink', attrs: { pageId: target.id } },
					],
				},
			],
		};
		pages.update(owner, source.id, { doc });

		// the doc stores only the id: the icon comes from the resolver, so a link saved before card 19 looks the same
		const dto = pages.get(owner, source.id, false);
		expect(dto.links[target.id]).toEqual({
			title: 'Target page',
			icon: '\u{1F4DA}',
			archived: false,
		});
		// no title/icon is trusted from the doc itself
		expect(JSON.stringify(dto.doc)).not.toContain('Target page');
	});

	it('C7 page_links holds source block → my live target after a save and drops a foreign id', () => {
		const target = page('Projected target');
		const foreign = page('Foreign target', null, other);
		const source = page('Projecting source');
		const doc = {
			type: 'doc' as const,
			content: [
				{ type: 'paragraph', content: [{ type: 'pageLink', attrs: { pageId: target.id } }] },
				{ type: 'paragraph', content: [{ type: 'pageLink', attrs: { pageId: foreign.id } }] },
			],
		};
		pages.update(owner, source.id, { doc });

		const links = rows<{ target_page_id: string; source_block_id: string }>(
			'SELECT target_page_id, source_block_id FROM page_links WHERE source_page_id = ?',
			source.id,
		);
		expect(links.map((l) => l.target_page_id)).toEqual([target.id]); // never the other user's id
		const blocks = rows<{ id: string }>(
			'SELECT id FROM page_blocks WHERE page_id = ? ORDER BY position',
			source.id,
		);
		expect(links[0]?.source_block_id).toBe(blocks[0]!.id);

		// editing the page again rebuilds the projection: the removed link is gone
		pages.update(owner, source.id, { doc: { type: 'doc', content: [{ type: 'paragraph' }] } });
		expect(rows('SELECT 1 FROM page_links WHERE source_page_id = ?', source.id)).toHaveLength(0);
	});

	it('C7 a gone / trashed / not-mine target resolves to null = "Unavailable page"', () => {
		const target = page('Will be trashed');
		const archived = page('Will be archived');
		const source = page('Holds links');
		pages.update(owner, source.id, {
			doc: {
				type: 'doc',
				content: [
					{
						type: 'paragraph',
						content: [
							{ type: 'pageLink', attrs: { pageId: target.id } },
							{ type: 'pageLink', attrs: { pageId: archived.id } },
						],
					},
				],
			},
		});
		expect(pages.get(owner, source.id, false).links[archived.id]).toMatchObject({ archived: false });

		pages.archive(owner, archived.id);
		expect(pages.get(owner, source.id, false).links[archived.id]).toMatchObject({
			title: 'Will be archived',
			archived: true,
		});
		pages.trash(owner, target.id);
		expect(pages.get(owner, source.id, false).links[target.id]).toBeNull();

		// a page deleted outright (a link id that no longer exists) is unavailable too
		const vanished = 'pg_0000000000000000';
		pages.update(owner, source.id, {
			doc: {
				type: 'doc',
				content: [{ type: 'paragraph', content: [{ type: 'pageLink', attrs: { pageId: vanished } }] }],
			},
		});
		expect(pages.get(owner, source.id, false).links[vanished]).toBeNull();
	});
});
