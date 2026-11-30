// Card 24 (D-V4-36, DESIGN §2.7): the calendar view — a calendar view type round trips, its Date property is
// a real date property, records land on their stored day strings (another month is absent), the No date bucket
// is what has no date, and a record created for a day sits in that day.
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as dbs from '../../src/lib/server/repo/databases';
import { calendarRows, dateOf, dateProps } from '../../src/lib/dbvalues';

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

describe('card 24 · calendar view', () => {
	it('C1 a calendar view round trips through addView and get', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'Dev tracker' });
		dbs.addProp(me, id, dbs.propCreateSchema.parse({ name: 'Done on', type: 'date', config: {} }));
		const cal = dbs.addView(me, id, 'Calendar', 'calendar');
		expect(cal.type).toBe('calendar');
		const d = dbs.get(me, id, { viewId: cal.id });
		expect(d.viewId).toBe(cal.id);
		expect(d.views.map((v) => v.type)).toEqual(['table', 'calendar']);
		// a reload reads the same row
		expect(dbs.get(me, id).views.find((v) => v.id === cal.id)?.type).toBe('calendar');
	});

	it('C1 the Date property must be a real date property; the pick offers date properties only', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'D' });
		const day = prop(id, 'Done on', 'date');
		const note = prop(id, 'Note', 'text');
		const props = dbs.get(me, id).props;
		expect(dateProps(props).map((p) => [p.id, p.type])).toEqual([[day.id, 'date']]);
		const v = dbs.addView(me, id, 'Calendar', 'calendar');
		dbs.patchView(me, v.id, { config: { dateProp: day.id } });
		expect(dbs.get(me, id, { viewId: v.id }).views.find((x) => x.id === v.id)?.config).toEqual({
			dateProp: day.id,
		});
		expect(() => dbs.patchView(me, v.id, { config: { dateProp: note.id } })).toThrow(/date property/);
		expect(() => dbs.patchView(me, v.id, { config: { dateProp: 'nope' } })).toThrow(/date property/);
		expect(dbs.viewConfigSchema.safeParse({ dateProp: day.id }).success).toBe(true);
		// only the calendar reads dateProp: another view type keeps a stale key harmlessly (filter saves work)
		const b = dbs.addView(me, id, 'Board', 'board');
		dbs.patchView(me, b.id, { config: { dateProp: note.id, filters: [] } });
		expect(dbs.get(me, id, { viewId: b.id }).views.find((x) => x.id === b.id)?.config).toEqual({
			dateProp: note.id,
			filters: [],
		});
	});

	it('C3/C5 records land on their stored day string; another month is absent; no date is its own bucket', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'D' });
		const t = dbs.get(me, id).props[0]?.id as string;
		const day = prop(id, 'Done on', 'date');
		dbs.addRecord(me, id, { [t]: 'A', [day.id]: '2031-06-10' });
		dbs.addRecord(me, id, { [t]: 'B', [day.id]: '2031-06-10' });
		dbs.addRecord(me, id, { [t]: 'C', [day.id]: '2031-07-01' });
		dbs.addRecord(me, id, { [t]: 'D' });
		const rows = dbs.get(me, id).rows;
		const cal = calendarRows(rows, day.id, '2031-06');
		expect(Object.keys(cal.days)).toEqual(['2031-06-10']);
		expect(cal.days['2031-06-10']?.map((r) => r.values[t])).toEqual(['A', 'B']);
		expect(cal.days['2031-07-01']).toBeUndefined(); // another month: no chip anywhere
		expect(cal.undated.map((r) => r.values[t])).toEqual(['D']);
		// the stored value is a plain day string, never a Date
		expect(dateOf(rows[0]!, day.id)).toBe('2031-06-10');
		expect(dateOf({ values: { [day.id]: 'not a day' } }, day.id)).toBeNull();
	});

	it('C5/C8 No date counts only what the filter leaves, and a filtered-out dated record is not a chip', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'D' });
		const t = dbs.get(me, id).props[0]?.id as string;
		const day = prop(id, 'Done on', 'date');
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
		dbs.addRecord(me, id, { [t]: 'Keep', [day.id]: '2031-06-10', [status.id]: 'o0' });
		dbs.addRecord(me, id, { [t]: 'Hide', [day.id]: '2031-06-11', [status.id]: 'o1' });
		dbs.addRecord(me, id, { [t]: 'Undated', [status.id]: 'o0' });
		const v = dbs.addView(me, id, 'Calendar', 'calendar');
		dbs.patchView(me, v.id, {
			config: { dateProp: day.id, filters: [{ prop: status.id, op: 'is', value: 'o0' }] },
		});
		const d = dbs.get(me, id, { viewId: v.id, limit: 500 });
		expect(d.total).toBe(2);
		const cal = calendarRows(d.rows, day.id, '2031-06');
		expect(
			Object.values(cal.days)
				.flat()
				.map((r) => r.values[t]),
		).toEqual(['Keep']);
		expect(cal.undated.map((r) => r.values[t])).toEqual(['Undated']);
	});

	it('C4 a record created for a day sits in that day bucket and is not opened', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'D' });
		const day = prop(id, 'Done on', 'date');
		const r = dbs.addRecord(me, id, { [day.id]: '2031-06-15' });
		expect(r.pageId).toBeNull(); // creating is not opening
		const cal = calendarRows(dbs.get(me, id).rows, day.id, '2031-06');
		expect(cal.days['2031-06-15']?.map((x) => x.id)).toEqual([r.id]);
		expect(cal.undated).toEqual([]);
	});
});
