// Card 23 (D-V4-35, DESIGN §2.7): the board groups records by a select property — option order + a last
// "No value", the view's filter decides which cards exist, `view_type` 'board' round trips, and the shared
// view config keeps exactly its strict keys.
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as dbs from '../../src/lib/server/repo/databases';
import { boardDefaults, groupRows, type SelectOption } from '../../src/lib/dbvalues';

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
const prop = (
	dbId: string,
	name: string,
	type: Parameters<typeof dbs.addProp>[2]['type'],
	options?: string[],
) =>
	dbs.addProp(
		me,
		dbId,
		dbs.propCreateSchema.parse({
			name,
			type,
			config: options ? { options: options.map((l, i) => ({ id: `o${i}`, label: l, color: 'work' })) } : {},
		}),
	);
const options: SelectOption[] = [
	{ id: 'o0', label: 'Backlog', color: 'work' },
	{ id: 'o1', label: 'Doing', color: 'hobby' },
	{ id: 'o2', label: 'Done', color: 'event' },
];

describe('card 23 · board view', () => {
	it('C3 columns follow the option order, "No value" is last, an unknown id lands there too', () => {
		const cols = groupRows(
			[
				{ id: 'r1', values: { st: 'o1' } },
				{ id: 'r2', values: { st: 'o0' } },
				{ id: 'r3', values: {} },
				{ id: 'r4', values: { st: 'o0' } },
				{ id: 'r5', values: { st: 'gone' } },
			],
			'st',
			options,
		);
		expect(cols.map((c) => c.option?.label ?? 'No value')).toEqual(['Backlog', 'Doing', 'Done', 'No value']);
		expect(cols.map((c) => c.rows.length)).toEqual([2, 1, 0, 2]);
		expect(cols[3]?.rows.map((r) => r.id)).toEqual(['r3', 'r5']);
	});

	it('C2 defaults are the first select property and the first two non-title ones; a real config wins', () => {
		const props = [
			{ id: 't', type: 'title' as const },
			{ id: 'n', type: 'number' as const },
			{ id: 's1', type: 'select' as const },
			{ id: 's2', type: 'select' as const },
			{ id: 'x', type: 'text' as const },
		];
		expect(boardDefaults(props, {})).toEqual({ groupBy: 's1', cardProps: ['n', 's1'] });
		// a config with cardProps is kept as written: one pick = the second slot set to "None"
		expect(boardDefaults(props, { groupBy: 's2', cardProps: ['x'] })).toEqual({
			groupBy: 's2',
			cardProps: ['x'],
		});
		expect(boardDefaults(props, { cardProps: [] })).toEqual({ groupBy: 's1', cardProps: [] });
		// a stale group (not a select) falls back to the first select; unknown card props are dropped
		expect(boardDefaults(props, { groupBy: 'x', cardProps: ['z', 'n'] })).toEqual({
			groupBy: 's1',
			cardProps: ['n'],
		});
		expect(boardDefaults([{ id: 't', type: 'title' as const }], {})).toEqual({
			groupBy: '',
			cardProps: [],
		});
	});

	it('C1 a board view round trips through addView and get; the table default is untouched', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'Dev tracker' });
		dbs.addProp(me, id, dbs.propCreateSchema.parse({ name: 'Status', type: 'select', config: {} }));
		expect(dbs.addView(me, id, 'Table 2').type).toBe('table');
		const board = dbs.addView(me, id, 'Board', 'board');
		expect(board.type).toBe('board');
		const d = dbs.get(me, id, { viewId: board.id });
		expect(d.viewId).toBe(board.id);
		expect(d.views.map((v) => v.type)).toEqual(['table', 'table', 'board']);
		// a reload reads the same row
		expect(dbs.get(me, id).views.find((v) => v.id === board.id)?.type).toBe('board');
	});

	it('C2 the config keeps groupBy/cardProps (+ the calendar/gallery keys); unknown keys and non-select groups are refused', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'D' });
		const status = prop(id, 'Status', 'select', ['Backlog', 'Doing']);
		const prio = prop(id, 'Priority', 'select', ['High', 'Low']);
		const note = prop(id, 'Note', 'text');
		const day = prop(id, 'Day', 'date');
		const v = dbs.addView(me, id, 'Board', 'board');
		dbs.patchView(me, v.id, {
			config: { groupBy: status.id, cardProps: [prio.id, note.id], dateProp: day.id, cardSize: 'l' },
		});
		expect(dbs.get(me, id, { viewId: v.id }).views.find((x) => x.id === v.id)?.config).toEqual({
			groupBy: status.id,
			cardProps: [prio.id, note.id],
			dateProp: day.id,
			cardSize: 'l',
		});
		expect(() => dbs.patchView(me, v.id, { config: { groupBy: note.id } })).toThrow(/select/);
		expect(() => dbs.patchView(me, v.id, { config: { groupBy: 'nope' } })).toThrow(/select/);
		expect(() => dbs.patchView(me, v.id, { config: { cardProps: ['nope'] } })).toThrow(
			/unknown card property/,
		);
		expect(() => dbs.patchView(me, v.id, { config: { cardProps: ['a', 'b', 'c'] } })).toThrow();
		// the route parses with the strict schema: an unknown key never reaches the repo
		expect(dbs.viewConfigSchema.safeParse({ groupBy: status.id }).success).toBe(true);
		expect(dbs.viewConfigSchema.safeParse({ nope: 1 }).success).toBe(false);
		expect(dbs.viewPatchSchema.safeParse({ config: { nope: 1 } }).success).toBe(false);
	});

	it('C9 a filtered-out record gets no card and every column count equals its visible cards', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'D' });
		const t = dbs.get(me, id).props[0]?.id as string;
		const status = prop(id, 'Status', 'select', ['Backlog', 'Doing']);
		const prio = prop(id, 'Priority', 'select', ['High', 'Low']);
		dbs.addRecord(me, id, { [t]: 'A', [status.id]: 'o0', [prio.id]: 'o0' });
		dbs.addRecord(me, id, { [t]: 'B', [status.id]: 'o0', [prio.id]: 'o1' });
		dbs.addRecord(me, id, { [t]: 'C', [status.id]: 'o1', [prio.id]: 'o0' });
		const v = dbs.addView(me, id, 'Board', 'board');
		dbs.patchView(me, v.id, { config: { groupBy: status.id, filters: [{ prop: prio.id, op: 'is', value: 'o0' }] } }); // prettier-ignore
		const d = dbs.get(me, id, { viewId: v.id, limit: 500 });
		expect(d.total).toBe(2);
		const cols = groupRows(d.rows, status.id, options.slice(0, 2));
		expect(cols.map((c) => c.rows.map((r) => r.values[t]))).toEqual([['A'], ['C'], []]);
	});

	it('C6/C8 a move writes the select value and the old value puts the card back', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'D' });
		const t = dbs.get(me, id).props[0]?.id as string;
		const status = prop(id, 'Status', 'select', ['Backlog', 'Doing']);
		const r = dbs.addRecord(me, id, { [t]: 'Card', [status.id]: 'o0' });
		dbs.setValues(me, r.id, { [status.id]: 'o1' });
		let cols = groupRows(dbs.get(me, id).rows, status.id, options.slice(0, 2));
		expect(cols.map((c) => c.rows.length)).toEqual([0, 1, 0]);
		dbs.setValues(me, r.id, { [status.id]: 'o0' }); // Undo writes the previous value back
		cols = groupRows(dbs.get(me, id).rows, status.id, options.slice(0, 2));
		expect(cols.map((c) => c.rows.length)).toEqual([1, 0, 0]);
		// "No value" = the stored value removed
		dbs.setValues(me, r.id, { [status.id]: null });
		expect(dbs.get(me, id).rows[0]?.values[status.id]).toBeUndefined();
	});

	it('C5 a record created for a column arrives with that value; "No value" leaves it empty', () => {
		const { id } = dbs.create(me, { pageId: null, title: 'D' });
		const t = dbs.get(me, id).props[0]?.id as string;
		const status = prop(id, 'Status', 'select', ['Backlog', 'Doing']);
		const a = dbs.addRecord(me, id, { [t]: 'A', [status.id]: 'o0' });
		const b = dbs.addRecord(me, id, { [t]: 'B' });
		expect(a.values[status.id]).toBe('o0');
		expect(b.values[status.id]).toBeUndefined();
	});
});
