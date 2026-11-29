// Card 20 (FEATURES PG-BACKLINKS, DESIGN §2.5, D-V4-32): the server side of the "Linked from (n)" panel.
// One row per source page, viewer-filtered through level(), archived flagged, trashed gone.
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import { handle } from '../../src/lib/server/db';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import * as shares from '../../src/lib/server/repo/shares';

let me: string;
let other: string;
beforeEach(() => {
	freshDb();
	const mk = (u: string) =>
		usersRepo.createWithCalendar({ username: u, displayName: u, passwordHash: 'x', role: 'member' }).id;
	me = mk('jeremy');
	other = mk('neina');
});
const page = (title: string) => pages.create(me, pages.createSchema.parse({ title }));
const doc = (...content: unknown[]) => ({ type: 'doc' as const, content });
/** a paragraph that links `target` in running text, like typing the title then picking the page */
const linkP = (target: string, text = 'see the plan') => ({
	type: 'paragraph',
	content: [
		{ type: 'text', text },
		{ type: 'pageLink', attrs: { pageId: target } },
	],
});
const linkFrom = (source: string, target: string, text?: string) =>
	pages.update(me, source, { doc: doc(linkP(target, text)) });

describe('C1-C5 backlinks (card 20)', () => {
	it('C1 C3 one row per source page with its icon and the linking block plain text', () => {
		const target = page('Chapter 2 plan');
		const src = page('FYP');
		pages.update(me, src.id, { icon: '📚' });
		pages.update(me, src.id, {
			doc: doc({
				type: 'paragraph',
				content: [
					{ type: 'text', text: 'next:' },
					{ type: 'pageLink', attrs: { pageId: target.id } },
				],
			}),
		});
		// SHOULD 1: this page's link stands for its title, so the client can bold it in the snippet
		expect(pages.backlinks(me, target.id)).toEqual([
			{
				id: src.id,
				title: 'FYP',
				icon: '📚',
				archived: false,
				snippet: 'next: Chapter 2 plan',
			},
		]);
	});

	it('C3 a link to another page adds no text: the snippet never carries another page title', () => {
		const target = page('Chapter 2 plan');
		const elsewhere = page('Secret plan');
		const src = page('FYP');
		pages.update(me, src.id, {
			doc: doc({
				type: 'paragraph',
				content: [
					{ type: 'text', text: 'compare' },
					{ type: 'pageLink', attrs: { pageId: target.id } },
					{ type: 'text', text: 'with' },
					{ type: 'pageLink', attrs: { pageId: elsewhere.id } },
				],
			}),
		});
		const snippet = pages.backlinks(me, target.id)[0]?.snippet;
		expect(snippet).toBe('compare Chapter 2 plan with');
		expect(snippet).not.toContain('Secret plan');
	});

	it('C1 a viewer who cannot open the source gets no row at all (no title, icon, snippet or count)', () => {
		const target = page('Shared target');
		const src = page('Private source');
		linkFrom(src.id, target.id);
		shares.put('page', me, target.id, { username: 'neina', permission: 'view' });
		expect(pages.backlinks(me, target.id, other)).toEqual([]);
		// the source itself shared: the row appears, still reading the viewer's own access
		shares.put('page', me, src.id, { username: 'neina', permission: 'view' });
		expect(pages.backlinks(me, target.id, other).map((r) => r.id)).toEqual([src.id]);
	});

	it('C4 an archived source is flagged and stays listed', () => {
		const target = page('Target');
		const src = page('Old notes');
		linkFrom(src.id, target.id, 'old note');
		pages.archive(me, src.id);
		expect(pages.backlinks(me, target.id).map((r) => [r.title, r.archived])).toEqual([['Old notes', true]]);
	});

	it('C5 re-saving the source keeps its row; trashing it drops the row', () => {
		const target = page('Target');
		const src = page('Source');
		linkFrom(src.id, target.id, 'first');
		linkFrom(src.id, target.id, 'after a second save');
		expect(pages.backlinks(me, target.id).map((r) => r.snippet)).toEqual(['after a second save Target']);
		pages.trash(me, src.id);
		expect(pages.backlinks(me, target.id)).toEqual([]);
	});

	it('C1 one row per source, first linking block as the snippet, newest link first', () => {
		const target = page('Target');
		const a = page('First source');
		const b = page('Second source');
		pages.update(me, a.id, {
			doc: doc(linkP(target.id, 'first mention'), linkP(target.id, 'second mention')),
		});
		linkFrom(b.id, target.id);
		// explicit link times: "newest first" must not ride on the millisecond clock
		const sql = handle().sqlite;
		sql
			.prepare(`UPDATE page_links SET created_at = ? WHERE source_page_id = ?`)
			.run('2026-11-20T10:00:00.000Z', a.id);
		sql
			.prepare(`UPDATE page_links SET created_at = ? WHERE source_page_id = ?`)
			.run('2026-11-21T10:00:00.000Z', b.id);
		const rows = pages.backlinks(me, target.id);
		expect(rows.map((r) => r.id)).toEqual([b.id, a.id]);
		expect(rows[1]?.snippet).toBe('first mention Target'); // two links in one save = one row, first block wins
	});
});
