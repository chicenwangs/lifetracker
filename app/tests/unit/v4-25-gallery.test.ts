// Card 25 (D-V4-41, DESIGN §2.7 line 120): the gallery view — a gallery view type round trips, its Card size
// and two Card shows properties are the only new config keys, the rows carry the record page's icon and cover,
// and the view's filter/sort still decide the cards through the same dbs.get() path.
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import { handle } from '../../src/lib/server/db';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import * as dbs from '../../src/lib/server/repo/databases';
import { CARD_WIDTHS, cardDefaults } from '../../src/lib/dbvalues';

let me: string;
beforeEach(() => {
	freshDb();
	me = usersRepo.createWithCalendar({
		username: 'jeremy',
		displayName: 'jeremy',
		passwordHash: 'x',
		role: 'member',
	}).id;
});
const prop = (dbId: string, name: string, type: Parameters<typeof dbs.addProp>[2]['type']) =>
	dbs.addProp(me, dbId, dbs.propCreateSchema.parse({ name, type, config: {} }));
const titles = (d: ReturnType<typeof dbs.get>) => {
	const t = d.props.find((p) => p.type === 'title')?.id ?? '';
	return d.rows.map((r) => r.values[t]);
};

describe('card 25 · gallery view', () => {
	it('C1 a gallery view round trips; Card size and Card shows save; unknown config keys are refused', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'Watchlist' });
		const g = dbs.addView(me, id, 'Gallery', 'gallery');
		expect(g.type).toBe('gallery');
		const d = dbs.get(me, id, { viewId: g.id });
		expect(d.viewId).toBe(g.id);
		expect(d.views.map((v) => v.type)).toEqual(['table', 'gallery']);
		// the two settings cards 23/25 share
		const [a, b, c] = ['Who', 'When', 'Style'].map((n) => prop(id, n, n === 'When' ? 'date' : 'text'));
		dbs.patchView(me, g.id, { config: { cardSize: 'l', cardProps: [a?.id ?? '', b?.id ?? ''] } });
		expect(dbs.get(me, id, { viewId: g.id }).views.find((v) => v.id === g.id)?.config).toEqual({
			cardSize: 'l',
			cardProps: [a?.id, b?.id],
		});
		expect(dbs.viewPatchSchema.safeParse({ config: { cardSize: 'xl' } }).success).toBe(false);
		expect(dbs.viewConfigSchema.safeParse({ cardSize: 's', cardProps: [c?.id ?? ''] }).success).toBe(true);
		expect(dbs.viewConfigSchema.safeParse({ coverImage: 'x' }).success).toBe(false);
		// a reload reads the same row
		expect(dbs.get(me, id).views.find((v) => v.id === g.id)?.type).toBe('gallery');
	});

	it('C1 Card shows defaults to the first two non-title properties and keeps a config as written', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'W' });
		const props = dbs.get(me, id).props;
		const a = prop(id, 'Status', 'text');
		const b = prop(id, 'Note', 'text');
		prop(id, 'Third', 'text');
		// no config: the first two non-title properties
		expect(cardDefaults(dbs.get(me, id).props, {})).toEqual([a.id, b.id]);
		// a saved pick is honoured and not padded; a dead id is dropped
		expect(cardDefaults(dbs.get(me, id).props, { cardProps: [b.id] })).toEqual([b.id]);
		expect(cardDefaults(dbs.get(me, id).props, { cardProps: ['gone', a.id] })).toEqual([a.id]);
		// the title can never be a card property
		expect(cardDefaults(dbs.get(me, id).props, { cardProps: [props[0]?.id as string] })).toEqual([]);
		expect(CARD_WIDTHS).toEqual({ s: 180, m: 240, l: 320 });
	});

	it("C3 rows carry the record page's icon and cover; null without a page", () => {
		const { id } = dbs.create(me, { pageId: null, title: 'W' });
		const t = dbs.get(me, id).props[0]?.id as string;
		const bare = dbs.addRecord(me, id, { [t]: 'No page' });
		const rec = dbs.addRecord(me, id, { [t]: 'Has page' });
		const pageId = dbs.recordPage(me, rec.id);
		pages.update(me, pageId, { icon: '🍿' });
		const att = 'att_0000000000000001';
		handle()
			.sqlite.prepare(
				`INSERT INTO attachments (id, owner_id, storage_key, original_name, mime_type, byte_size, status, created_at) VALUES (?, ?, 'k1', 'cover.png', 'image/png', 3, 'ready', '2026-11-14T00:00:00Z')`,
			)
			.run(att, me);
		handle().sqlite.prepare(`UPDATE pages SET cover_attachment_id = ? WHERE id = ?`).run(att, pageId);
		const rows = dbs.get(me, id).rows;
		expect(rows.find((r) => r.id === bare.id)).toMatchObject({ pageId: null, icon: null, coverId: null });
		expect(rows.find((r) => r.id === rec.id)).toMatchObject({ pageId, icon: '🍿', coverId: att });
		// the record page's own DTO says the same
		expect(dbs.getRecord(me, rec.id).row).toMatchObject({ icon: '🍿', coverId: att });
		// a new record has no page yet
		expect(dbs.addRecord(me, id, { [t]: 'Fresh' })).toMatchObject({ icon: null, coverId: null });
	});

	it('C5 the view filter and sort decide the cards, like the table', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'W' });
		const t = dbs.get(me, id).props[0]?.id as string;
		const status = dbs.addProp(me, id, {
			name: 'Status',
			type: 'select',
			config: {
				options: [
					{ id: 'o0', label: 'Done', color: 'work' },
					{ id: 'o1', label: 'Todo', color: 'hobby' },
				],
			},
		});
		dbs.addRecord(me, id, { [t]: 'Beta', [status.id]: 'o0' });
		dbs.addRecord(me, id, { [t]: 'Alpha', [status.id]: 'o0' });
		dbs.addRecord(me, id, { [t]: 'Hidden', [status.id]: 'o1' });
		const g = dbs.addView(me, id, 'Gallery', 'gallery');
		dbs.patchView(me, g.id, {
			config: { filters: [{ prop: status.id, op: 'is', value: 'o0' }], sort: { prop: t, dir: 'asc' } },
		});
		const d = dbs.get(me, id, { viewId: g.id, limit: 500 });
		expect(titles(d)).toEqual(['Alpha', 'Beta']);
		expect(d.total).toBe(2); // the hidden record is not counted as a card
		// a filter that lets nothing through: an empty gallery with its filter pills intact
		dbs.patchView(me, g.id, { config: { filters: [{ prop: status.id, op: 'is', value: 'gone' }] } });
		const empty = dbs.get(me, id, { viewId: g.id, limit: 500 });
		expect(empty.rows).toEqual([]);
		expect(empty.total).toBe(0);
	});

	it('C6 the gallery asks for 500 rows and reports the real total', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'W' });
		const g = dbs.addView(me, id, 'Gallery', 'gallery');
		const ins = handle().sqlite.prepare(
			`INSERT INTO database_records (id, database_id, position, created_at, updated_at) VALUES (?, ?, ?, '2026-11-14T00:00:00Z', '2026-11-14T00:00:00Z')`,
		);
		for (let i = 0; i < 502; i++) ins.run(`pdr_gal${String(i).padStart(13, '0')}`, id, i + 1);
		const d = dbs.get(me, id, { viewId: g.id, limit: 500 });
		expect(d.rows).toHaveLength(500);
		expect(d.total).toBe(502); // "Showing 500 of 502"
	});
});
