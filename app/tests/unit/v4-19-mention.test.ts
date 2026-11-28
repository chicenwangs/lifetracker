// Card 19 (PG-LINK, D-V4-31): `[[` picker — recent(me, 10) rows with icon + parent, findByTitle's icon,
// the picker's own route, the create row's child page + 300 cap, and the link landing in page_links.
import { beforeEach, describe, expect, it } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { freshDb } from './helpers';
import { handle } from '../../src/lib/server/db';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import * as dbs from '../../src/lib/server/repo/databases';
import { GET as recentGet } from '../../src/routes/api/pages/recent/+server';

let me: string;
let other: string;
beforeEach(() => {
	freshDb();
	const mk = (u: string) =>
		usersRepo.createWithCalendar({ username: u, displayName: u, passwordHash: 'x', role: 'member' }).id;
	me = mk('jeremy');
	other = mk('neina');
});
const page = (title: string, parentId: string | null = null, icon: string | null = null) => {
	const pg = pages.create(me, pages.createSchema.parse({ title, parentId }));
	if (icon) pages.update(me, pg.id, { icon, revision: pg.revision });
	return pages.get(me, pg.id, false);
};
const at = (id: string, t: string) =>
	handle().sqlite.prepare(`UPDATE pages SET last_opened_at = ? WHERE id = ?`).run(t, id);
const row = <T>(q: string, ...a: unknown[]) =>
	handle()
		.sqlite.prepare(q)
		.all(...a) as T[];
const asUser = (id: string) =>
	({ id, username: id, displayName: id, role: 'member' }) as unknown as App.SafeUser;
const getRecent = async (search: string) => {
	const res = await recentGet({
		locals: { user: asUser(me) },
		url: new URL(`http://localhost/api/pages/recent${search}`),
	} as unknown as RequestEvent);
	return ((await res.json()) as { pages: { id: string; title: string }[] }).pages;
};

describe('v4 card 19 · [[ mention', () => {
	it('C2 recent(me, 10) returns the icon + the parent page title, last opened first', () => {
		const home = page('Homelab', null, '🖥️');
		const net = page('Network map', home.id, '🗺️');
		const inbox = page('Inbox');
		at(net.id, '2026-11-10T00:00:00Z');
		at(inbox.id, '2026-11-12T00:00:00Z');
		at(home.id, '2026-11-11T00:00:00Z');
		expect(pages.recent(me, 10)).toEqual([
			{ id: inbox.id, title: 'Inbox', icon: null, parent: null, lastOpenedAt: '2026-11-12T00:00:00Z' },
			{ id: home.id, title: 'Homelab', icon: '🖥️', parent: null, lastOpenedAt: '2026-11-11T00:00:00Z' }, // prettier-ignore
			{ id: net.id, title: 'Network map', icon: '🗺️', parent: 'Homelab', lastOpenedAt: '2026-11-10T00:00:00Z' }, // prettier-ignore
		]);
	});

	it('C2 recent skips trashed, archived and record pages and other users; the default stays 5', () => {
		const mine = Array.from({ length: 7 }, (_, i) => page(`P${i}`));
		mine.forEach((r, i) => at(r.id, `2026-11-0${i + 1}T00:00:00Z`));
		const gone = page('Gone');
		at(gone.id, '2026-11-20T00:00:00Z');
		pages.trash(me, gone.id);
		const old = page('Old');
		at(old.id, '2026-11-20T00:00:00Z');
		pages.archive(me, old.id);
		const db = dbs.create(me, { pageId: mine[0]!.id, title: 'Records' });
		const rec = dbs.recordPage(me, dbs.addRecord(me, db.id).id);
		at(rec, '2026-11-21T00:00:00Z');
		const theirs = pages.create(other, pages.createSchema.parse({ title: 'Not mine' }));
		at(theirs.id, '2026-11-22T00:00:00Z');
		expect(pages.recent(me, 10).map((r) => r.title)).toEqual(['P6', 'P5', 'P4', 'P3', 'P2', 'P1', 'P0']);
		expect(pages.recent(me)).toHaveLength(5);
		const ids = pages.recent(me, 10).map((r) => r.id);
		expect(ids.some((id) => id === gone.id || id === old.id || id === rec || id === theirs.id)).toBe(false); // prettier-ignore
	});

	it('C2 GET /api/pages/recent?n=10 asks for 10 (the phone All pages list keeps 5)', async () => {
		const rows = Array.from({ length: 7 }, (_, i) => page(`R${i}`));
		rows.forEach((r, i) => at(r.id, `2026-10-0${i + 1}T00:00:00Z`));
		expect((await getRecent('')).map((p) => p.title)).toEqual(['R6', 'R5', 'R4', 'R3', 'R2']);
		expect(await getRecent('?n=10')).toHaveLength(7);
		// never trust the client: a huge n is clamped to 50
		expect(await getRecent('?n=999')).toHaveLength(7);
		// just mine
		const theirs = pages.create(other, pages.createSchema.parse({ title: 'Private' }));
		at(theirs.id, '2026-12-01T00:00:00Z');
		expect((await getRecent('?n=10')).some((p) => p.id === theirs.id)).toBe(false);
	});

	it('C2 D-V4-56 recent leaves the page being edited out (a page never offers a link to itself)', async () => {
		const other = page('Self other');
		const here = page('Self here');
		at(other.id, '2026-11-10T00:00:00Z');
		at(here.id, '2026-11-12T00:00:00Z');
		expect(pages.recent(me, 10).map((r) => r.id)).toEqual([here.id, other.id]);
		expect(pages.recent(me, 10, here.id).map((r) => r.id)).toEqual([other.id]);
		// and through the picker's route
		expect((await getRecent(`?n=10&exclude=${here.id}`)).map((p) => p.id)).toEqual([other.id]);
	});

	it('C3 findByTitle carries the icon, and only my live pages (archived marked)', () => {
		const net = page('Network map', null, '🗺️');
		expect(pages.findByTitle(me, 'net')).toEqual([
			{ id: net.id, title: 'Network map', icon: '🗺️', archived: 0 },
		]);
		pages.archive(me, net.id);
		expect(pages.findByTitle(me, 'net')).toEqual([
			{ id: net.id, title: 'Network map', icon: '🗺️', archived: 1 },
		]);
		pages.create(other, pages.createSchema.parse({ title: 'Network theirs' }));
		expect(pages.findByTitle(me, 'Network').map((h) => h.id)).toEqual([net.id]);
	});

	it('C5 the create row makes a child of the page being edited, capped at 300 characters', () => {
		const home = page('Home');
		const long = 'x'.repeat(400);
		expect(() => pages.create(me, pages.createSchema.parse({ parentId: home.id, title: long }))).toThrow();
		const made = pages.create(me, pages.createSchema.parse({ parentId: home.id, title: long.slice(0, 300) }));
		expect(made.title).toHaveLength(300);
		expect(pages.get(me, made.id).parentId).toBe(home.id);
	});

	it('C5 C7 a [[ link inserted in a block reaches page_links on the page save (and resolves with its icon)', () => {
		const home = page('Home');
		const made = page('Fresh from [[ ]]', home.id, '📄');
		pages.update(me, home.id, {
			doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'pageLink', attrs: { pageId: made.id } }] }] }, // prettier-ignore
		});
		expect(row<{ t: string }>(`SELECT target_page_id AS t FROM page_links WHERE source_page_id = ?`, home.id)).toEqual([{ t: made.id }]); // prettier-ignore
		expect(pages.get(me, home.id).links[made.id]).toEqual({ title: 'Fresh from [[ ]]', icon: '📄', archived: false }); // prettier-ignore
		// a trashed target still resolves to "unavailable", and its row is gone
		pages.trash(me, made.id);
		expect(pages.get(me, home.id).links[made.id]).toBeNull();
	});
});
