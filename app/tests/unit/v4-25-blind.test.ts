// Blind tests for card 25 (database gallery view), from its Done-when lines only: C1 (a Gallery through card
// 23's views route round-trips, `Card shows` defaults to the first two non-title properties, and the view
// config takes only the gallery/board/calendar keys), C3 (a row carries its record page's icon and cover),
// C5 (the view's filter and sort decide which records come back), C6 (the 500-row cap and the total behind
// it), C7 (an empty list and a filtered-empty list). In-memory DB. No builder test was opened.
import { beforeEach, describe, expect, it } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { freshDb } from './helpers';
import { handle } from '../../src/lib/server/db';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pagesRepo from '../../src/lib/server/repo/pages';
import * as dbs from '../../src/lib/server/repo/databases';
import { cardDefaults } from '../../src/lib/dbvalues';
import { POST as viewsPost } from '../../src/routes/api/databases/[id]/views/+server';

let me: string;

beforeEach(() => {
	freshDb();
	me = usersRepo.createWithCalendar({ username: 'jeremy', displayName: 'jeremy', passwordHash: 'x', role: 'member' }).id; // prettier-ignore
});

const prop = (dbId: string, name: string, type: Parameters<typeof dbs.addProp>[2]['type']) =>
	dbs.addProp(me, dbId, dbs.propCreateSchema.parse({ name, type, config: {} }));
const titleOf = (d: ReturnType<typeof dbs.get>) => d.props.find((p) => p.type === 'title')?.id as string;
const makeDb = (title: string) => dbs.create(me, { pageId: null, title }).id;

const user = (id: string) =>
	({ id, username: id, displayName: id, role: 'member' }) as unknown as App.SafeUser;
function event(userId: string, id: string, body?: unknown): RequestEvent {
	return {
		locals: { user: user(userId) },
		params: { id },
		url: new URL('http://localhost/api/x'),
		request: new Request('http://localhost/api/x', {
			method: 'POST',
			headers: body === undefined ? undefined : { 'content-type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body),
		}),
	} as unknown as RequestEvent;
}
async function addViewViaApi(dbId: string, name: string, type: string) {
	const res = await viewsPost(event(me, dbId, { name, type }));
	return {
		status: res.status,
		json: (await res.json()) as { view?: { id: string; name: string; type: string }; error?: { message: string } }, // prettier-ignore
	};
}

describe('card 25 gallery view, blind', () => {
	it("C1: the views route stores a Gallery (survives a reread), Card shows defaults to the first two non-title properties, and the config schema gained only the three views' keys", async () => {
		const id = makeDb('Blind25 unit C1');
		const status = prop(id, 'Status', 'select');
		const note = prop(id, 'Note', 'text');
		const extra = prop(id, 'Extra', 'number');

		// card 23's + picker posts { name, type }; the route must accept gallery and store it
		const created = await addViewViaApi(id, 'Blind25 Gallery', 'gallery');
		expect(created.status, JSON.stringify(created.json)).toBe(201);
		expect(created.json.view?.type).toBe('gallery');
		expect(created.json.view?.name).toBe('Blind25 Gallery');

		// a fresh SQLite read (not the create's return value) still says gallery
		const d = dbs.get(me, id);
		const gallery = d.views.find((v) => v.type === 'gallery');
		expect(gallery?.name).toBe('Blind25 Gallery');
		expect(d.viewId).toBeTruthy();

		// Card shows with no config = the first two non-title properties, in property order
		expect(cardDefaults(d.props, {})).toEqual([status.id, note.id]);
		// the ⚙ writes cardProps; one pick is kept as written, never padded
		expect(cardDefaults(d.props, { cardProps: [extra.id] })).toEqual([extra.id]);
		// the title and an unknown id can never be a chip
		expect(cardDefaults(d.props, { cardProps: [titleOf(d), 'pdp_nope'] })).toEqual([]);

		// the chosen size and shows are saved in config_json through PATCH and survive a reread
		dbs.patchView(me, gallery!.id, {
			config: { cardSize: 'l', cardProps: [extra.id, status.id] },
		});
		const saved = dbs.get(me, id).views.find((v) => v.id === gallery!.id)!;
		expect(saved.config.cardSize).toBe('l');
		expect(saved.config.cardProps).toEqual([extra.id, status.id]);

		// the schema takes exactly the keys the three view cards use (23 groupBy/cardProps, 24 dateProp, 25 cardSize)
		expect(Object.keys(dbs.viewConfigSchema.shape).sort()).toEqual([
			'cardProps',
			'cardSize',
			'conj',
			'dateProp',
			'filters',
			'groupBy',
			'hidden',
			'order',
			'sort',
		]);
		// an unknown key is still refused; a size outside S/M/L is refused
		expect(dbs.viewConfigSchema.safeParse({ cardSize: 'xl' }).success).toBe(false);
		expect(dbs.viewConfigSchema.safeParse({ cardSize: 'l', bogusSetting: 1 }).success).toBe(false);
		// at most two Card shows properties
		expect(dbs.viewConfigSchema.safeParse({ cardProps: [status.id, note.id, extra.id] }).success).toBe(false); // prettier-ignore
		expect(dbs.viewConfigSchema.parse({ cardSize: 's' })).toEqual({ cardSize: 's' });
	});

	it("C3: a row carries its record page's icon and cover; no page means both are null", () => {
		const id = makeDb('Blind25 unit C3');
		const title = titleOf(dbs.get(me, id));
		const withIcon = dbs.addRecord(me, id, { [title]: 'Blind25 has a page' });
		const noPage = dbs.addRecord(me, id, { [title]: 'Blind25 no page yet' });
		expect(dbs.get(me, id).rows.find((r) => r.id === withIcon.id)?.icon).toBeNull();
		expect(dbs.get(me, id).rows.find((r) => r.id === withIcon.id)?.coverId).toBeNull();

		// the record page: made on first open, then an emoji and a cover attachment
		const pageId = dbs.recordPage(me, withIcon.id);
		pagesRepo.update(me, pageId, { icon: '📘' });
		handle()
			.sqlite.prepare(`INSERT INTO attachments (id, owner_id, storage_key, original_name, mime_type, byte_size, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
			.run('att_blind25cover', me, 'blind25/cover', 'cover.png', 'image/png', 3, 'ready', '2026-11-30T00:00:00.000Z'); // prettier-ignore
		handle().sqlite.prepare(`UPDATE pages SET cover_attachment_id = ? WHERE id = ?`).run('att_blind25cover', pageId); // prettier-ignore

		const rows = dbs.get(me, id).rows;
		const row = rows.find((r) => r.id === withIcon.id)!;
		expect(row.pageId).toBe(pageId);
		expect(row.icon).toBe('📘');
		expect(row.coverId).toBe('att_blind25cover');
		// the page-less record: the grid draws the neutral glyph, never a fetch
		const bare = rows.find((r) => r.id === noPage.id)!;
		expect(bare.icon).toBeNull();
		expect(bare.coverId).toBeNull();

		// a trashed record page is no page: the LEFT JOIN must not resurrect its icon/cover
		pagesRepo.trash(me, pageId);
		const after = dbs.get(me, id).rows.find((r) => r.id === withIcon.id)!;
		expect(after.icon).toBeNull();
		expect(after.coverId).toBeNull();
	});

	it('C5: the view filter excludes records and the sort orders the remaining cards, exactly as the table sees them', () => {
		const id = makeDb('Blind25 unit C5');
		const title = titleOf(dbs.get(me, id));
		const rate = prop(id, 'Rate', 'number');
		dbs.addRecord(me, id, { [title]: 'Blind25 Alpha keep', [rate.id]: 2 });
		dbs.addRecord(me, id, { [title]: 'Blind25 Zulu keep', [rate.id]: 3 });
		dbs.addRecord(me, id, { [title]: 'Blind25 Bravo drop', [rate.id]: 1 });
		dbs.addRecord(me, id, { [title]: 'Blind25 Echo keep', [rate.id]: 1 });
		const gallery = dbs.addView(me, id, 'Blind25 Gallery C5', 'gallery');

		// a filter on the title leaves three cards (the filtered-out record has no card at all)
		dbs.patchView(me, gallery.id, {
			config: {
				filters: [{ prop: title, op: 'contains', value: 'keep' }],
				sort: { prop: title, dir: 'asc' },
			},
		});
		let d = dbs.get(me, id, { viewId: gallery.id, limit: 500 });
		expect(d.rows.map((r) => r.values[title])).toEqual([
			'Blind25 Alpha keep',
			'Blind25 Echo keep',
			'Blind25 Zulu keep',
		]);
		expect(JSON.stringify(d.rows)).not.toContain('Blind25 Bravo drop');

		// a different sort key reorders the same cards; desc flips it
		dbs.patchView(me, gallery.id, {
			config: {
				filters: [{ prop: title, op: 'contains', value: 'keep' }],
				sort: { prop: rate.id, dir: 'desc' },
			},
		});
		const byRate = dbs.get(me, id, { viewId: gallery.id, limit: 500 }).rows.map((r) => r.values[title]);
		expect(byRate[0]).toBe('Blind25 Zulu keep');
		expect(byRate.slice(1).sort()).toEqual(['Blind25 Alpha keep', 'Blind25 Echo keep']);
		// the table's own read of the same view agrees card for card
		d = dbs.get(me, id, { viewId: gallery.id, limit: 500 });
		expect(d.rows).toHaveLength(3);
	});

	it('C6: the gallery read caps at 500 rows and still reports the filtered total', () => {
		const id = makeDb('Blind25 unit C6');
		const title = titleOf(dbs.get(me, id));
		for (let i = 0; i < 501; i++) dbs.addRecord(me, id, { [title]: `Blind25 row ${i}` });

		// the client asks limit=500; asking for more must not exceed the cap, and every read says how many exist
		for (const limit of [500, 5000]) {
			const d = dbs.get(me, id, { limit });
			expect(d.rows).toHaveLength(500);
			expect(d.total).toBe(501);
		}
		const tail = dbs.get(me, id, { limit: 500, offset: 500 });
		expect(tail.rows).toHaveLength(1);
		expect(tail.total).toBe(501);
	});

	it('C7: no records and an all-filtered-out set both give an empty list, the filter still saved', () => {
		const empty = makeDb('Blind25 unit C7 empty');
		const e = dbs.get(me, empty, { limit: 500 });
		expect(e.rows).toEqual([]);
		expect(e.total).toBe(0);

		const filtered = makeDb('Blind25 unit C7 filtered');
		const title = titleOf(dbs.get(me, filtered));
		dbs.addRecord(me, filtered, { [title]: 'Blind25 one' });
		dbs.addRecord(me, filtered, { [title]: 'Blind25 two' });
		const gallery = dbs.addView(me, filtered, 'Blind25 Gallery C7', 'gallery');
		dbs.patchView(me, gallery.id, {
			config: { filters: [{ prop: title, op: 'is', value: 'nothing matches this' }] },
		});
		const f = dbs.get(me, filtered, { viewId: gallery.id, limit: 500 });
		expect(f.rows).toEqual([]);
		expect(f.total).toBe(0);
		// the filter is kept so the view can still show its pills and be changed back
		expect(f.views.find((v) => v.id === gallery.id)?.config.filters).toEqual([
			{ prop: title, op: 'is', value: 'nothing matches this' },
		]);
	});
});
