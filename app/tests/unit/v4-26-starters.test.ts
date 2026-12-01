// Card 26 (D-V4-48, D-V4-42, O-3, DESIGN §2.12): the starter templates are code definitions — one call creates
// one normal page with its database, properties, views and config in one transaction; nothing is seeded, two
// taps make independent pages, a failure leaves no rows, and Undo trashes in one batch.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { freshDb } from './helpers';
import { handle } from '../../src/lib/server/db';
import { search } from '../../src/lib/server/search';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import * as dbs from '../../src/lib/server/repo/databases';
import * as starters from '../../src/lib/server/starters';
import { calendarRows } from '../../src/lib/dbvalues';
import type { PageDTO } from '../../src/lib/types';

const state = vi.hoisted(() => ({ failProps: false }));
vi.mock('../../src/lib/server/repo/databases', async (orig) => {
	const actual = await orig<typeof import('../../src/lib/server/repo/databases')>();
	return {
		...actual,
		addProp: (...args: Parameters<typeof actual.addProp>) => {
			if (state.failProps) throw new Error('boom');
			return actual.addProp(...args);
		},
	};
});

let me: string;
beforeEach(() => {
	freshDb();
	state.failProps = false;
	me = usersRepo.createWithCalendar({
		username: 'jeremy',
		displayName: 'jeremy',
		passwordHash: 'x',
		role: 'member',
	}).id;
});
const dbIdOf = (pg: PageDTO) => (pg.doc.content[0] as { attrs: { databaseId: string } }).attrs.databaseId;
const count = (table: string) =>
	(handle().sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
const opts = (p: { config: { options?: { label: string }[] } }) => p.config.options?.map((o) => o.label);

describe('card 26 · starter templates', () => {
	// owner review 2026-12-01: five general starters (Log, Board, Collection, Schedule, Directory)
	const shape = (kind: Parameters<typeof starters.createStarter>[1]) => {
		const { page: pg, pageIds } = starters.createStarter(me, kind);
		expect(pageIds).toEqual([pg.id]); // the tap's created roots, for the one-batch Undo
		expect(pg.isTemplate).toBe(false);
		const d = dbs.get(me, dbIdOf(pg));
		return { pg, d, props: d.props.map((p) => [p.name, p.type]), views: d.views.map((v) => v.type) };
	};

	it('C2 Log: Entry + Date/Amount/Tag/Note, the table selected and a calendar on Date', () => {
		const { pg, d, props, views } = shape('log');
		expect(pg.title).toBe('Log');
		expect(props).toEqual([['Entry', 'title'], ['Date', 'date'], ['Amount', 'number'], ['Tag', 'select'], ['Note', 'text']]); // prettier-ignore
		expect(views).toEqual(['table', 'calendar']);
		expect(d.viewId).toBe(d.views[0]?.id);
		const cal = d.views.find((v) => v.type === 'calendar');
		expect(cal?.config.dateProp).toBe(d.props[1]?.id);
		const day = d.props[1]!.id;
		dbs.addRecord(me, dbIdOf(pg), { [day]: '2031-06-10' });
		const cal2 = dbs.get(me, dbIdOf(pg), { viewId: cal?.id });
		expect(calendarRows(cal2.rows, day, '2031-06').days['2031-06-10']).toHaveLength(1);
	});

	it('C3 Board and Collection open on their own view (board by Status, gallery cards Status + Rating)', () => {
		const b = shape('board');
		expect(b.props).toEqual([['Name', 'title'], ['Status', 'select'], ['Priority', 'select'], ['Due', 'date']]); // prettier-ignore
		expect(opts(b.d.props[1]!)).toEqual(['To do', 'Doing', 'Waiting', 'Done']);
		expect(b.views).toEqual(['board']);
		expect(b.d.views[0]?.config.groupBy).toBe(b.d.props[1]?.id);
		const c = shape('collection');
		expect(c.views).toEqual(['gallery']);
		expect(c.d.views[0]?.config.cardProps).toEqual([c.d.props[1]?.id, c.d.props[2]?.id]);
	});

	it('C4 Schedule opens on a calendar; Directory is a table alone', () => {
		const s = shape('schedule');
		expect(s.views).toEqual(['calendar']);
		expect(s.d.views[0]?.config.dateProp).toBe(s.d.props[1]?.id);
		const dir = shape('directory');
		expect(dir.views).toEqual(['table']);
		expect(dir.props.map((p) => p[0])).toEqual(['Name', 'Tags', 'Contact', 'Link', 'Notes']);
	});

	it('C5 one transaction: a failure mid-build leaves no page, database, property or view', () => {
		const before = {
			pages: count('pages'),
			dbs: count('page_databases'),
			props: count('database_properties'),
			views: count('database_views'),
			blocks: count('page_blocks'),
		};
		state.failProps = true;
		expect(() => starters.createStarter(me, 'collection')).toThrow('boom');
		state.failProps = false;
		expect({
			pages: count('pages'),
			dbs: count('page_databases'),
			props: count('database_properties'),
			views: count('database_views'),
			blocks: count('page_blocks'),
		}).toEqual(before);
	});

	it('C6/C8 nothing is seeded; two taps make independent normal pages and the definitions stay unseen', () => {
		// before any tap: no starter page, and the code definitions are not pages (no tree, no search hit)
		expect(pages.tree(me)).toEqual([]);
		expect(search(me, 'Collection', { kinds: ['page'] })).toEqual([]);
		expect(pages.listTemplates(me)).toEqual([]);
		const { page: a, pageIds: aIds } = starters.createStarter(me, 'collection');
		const { page: b, pageIds: bIds } = starters.createStarter(me, 'collection');
		expect([...aIds, ...bIds]).toEqual([a.id, b.id]);
		expect(a.id).not.toBe(b.id);
		expect(dbIdOf(a)).not.toBe(dbIdOf(b));
		// exactly the two pages a tap made, both normal (not templates) and independent
		expect(count('pages')).toBe(2);
		expect(
			pages
				.tree(me)
				.map((n) => n.id)
				.sort(),
		).toEqual([a.id, b.id].sort());
		expect(pages.listTemplates(me)).toEqual([]);
		expect(
			pages
				.findByTitle(me, 'Collection')
				.map((p) => p.id)
				.sort(),
		).toEqual([a.id, b.id].sort());
		expect(
			search(me, 'Collection', { kinds: ['page'] })
				.map((h) => h.id)
				.sort(),
		).toEqual([a.id, b.id].sort());
		// editing one leaves the other alone
		dbs.addProp(me, dbIdOf(a), dbs.propCreateSchema.parse({ name: 'Only A', type: 'text' }));
		expect(dbs.get(me, dbIdOf(b)).props).toHaveLength(5);
	});

	it('C9 Undo trashes several roots in one batch and Trash restores them together', () => {
		const { page: a, pageIds: aIds } = starters.createStarter(me, 'collection');
		const { page: b, pageIds: bIds } = starters.createStarter(me, 'board');
		// the toast Undo sends every created root in one batch (D-V4-42)
		const t = pages.trash(me, [...aIds, ...bIds]);
		expect(t.count).toBe(2);
		expect(() => pages.get(me, a.id)).toThrow(/Not found/);
		expect(() => pages.get(me, b.id)).toThrow(/Not found/);
		expect(pages.trashed(me).map((r) => r.batch)).toEqual([t.batch]);
		expect(pages.restoreTrashed(me, t.batch)).toBe(2);
		expect(pages.get(me, a.id).title).toBe('Collection');
		expect(pages.get(me, b.id).title).toBe('Board');
	});
});
