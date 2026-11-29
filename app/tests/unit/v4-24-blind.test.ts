// Blind tests for card 24 (database calendar view), from its Done-when lines only: C1 (a calendar view through
// the views route is stored as view_type 'calendar' and read back; the Date property config validates and
// persists), C3 (records grouped by their stored YYYY-MM-DD strings, another month absent, an invalid date
// string is "no date"), C8 (the view's filter and sort decide which records the calendar sees, including the
// No date count), C9 (the day click's POST creates the record with the day value; Undo's DELETE takes it away),
// C11 (a deleted date property leaves a stale config, a missing database is "unavailable", no date property ->
// no pickable date property). In-memory DB. No builder test was opened.
import { beforeEach, describe, expect, it } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { freshDb } from './helpers';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as dbs from '../../src/lib/server/repo/databases';
import { calendarRows, dateProps, dateOf } from '../../src/lib/dbvalues';
import { POST as viewsPost } from '../../src/routes/api/databases/[id]/views/+server';
import { POST as recordsPost } from '../../src/routes/api/databases/[id]/records/+server';
import { DELETE as recordDelete } from '../../src/routes/api/database-records/[id]/+server';

let me: string;

beforeEach(() => {
	freshDb();
	me = usersRepo.createWithCalendar({ username: 'jeremy', displayName: 'jeremy', passwordHash: 'x', role: 'member' }).id; // prettier-ignore
});

const prop = (dbId: string, name: string, type: Parameters<typeof dbs.addProp>[2]['type']) =>
	dbs.addProp(me, dbId, dbs.propCreateSchema.parse({ name, type, config: {} }));
const titleOf = (d: ReturnType<typeof dbs.get>) => d.props.find((p) => p.type === 'title')?.id as string;
/** a database on its own page: one title property + one table view */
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
	return { status: res.status, json: (await res.json()) as { view?: { id: string; type: string }; error?: { message: string } } }; // prettier-ignore
}
async function addRecordViaApi(dbId: string, values: Record<string, unknown>) {
	const res = await recordsPost(event(me, dbId, { values }));
	return { status: res.status, json: (await res.json()) as { row?: { id: string; values: Record<string, unknown> }; error?: { message: string } } }; // prettier-ignore
}
async function deleteRecordViaApi(recordId: string) {
	const res = await recordDelete(event(me, recordId));
	return { status: res.status };
}

describe('card 24 calendar view, blind', () => {
	it('C1: the views route stores a calendar view (survives a reread) and the Date property config validates + persists', async () => {
		const id = makeDb('Blind24 unit C1');
		const day = prop(id, 'Day', 'date');
		const due = prop(id, 'Due', 'date');
		prop(id, 'Notes', 'text');

		// the + picker posts { name, type: 'calendar' }; the column has accepted 'calendar' since card 23
		const created = await addViewViaApi(id, 'Blind24 Cal', 'calendar');
		expect(created.status, JSON.stringify(created.json)).toBe(201);
		expect(created.json.view?.type).toBe('calendar');

		// a fresh read from SQLite (not the create's return value) still says calendar
		const d = dbs.get(me, id);
		const cal = d.views.find((v) => v.type === 'calendar');
		expect(cal?.name).toBe('Blind24 Cal');

		// ⚙ offers date properties only: the helper the view uses
		expect(dateProps(d.props).map((p) => p.name)).toEqual(['Day', 'Due']);

		// the choice is saved in config_json and survives a reread
		dbs.patchView(me, cal!.id, dbs.viewPatchSchema.parse({ config: { dateProp: due.id } }));
		expect(dbs.get(me, id).views.find((v) => v.id === cal!.id)?.config.dateProp).toBe(due.id);

		// a non-date property (or an unknown id) is refused: the picker must never offer it
		expect(() => dbs.patchView(me, cal!.id, { config: { dateProp: day.id } })).not.toThrow();
		const text = prop(id, 'Body', 'text');
		expect(() => dbs.patchView(me, cal!.id, { config: { dateProp: text.id } })).toThrow(/Calendar needs a date property/); // prettier-ignore
		expect(() => dbs.patchView(me, cal!.id, { config: { dateProp: 'pdp_doesnotexist' } })).toThrow(/Calendar needs a date property/); // prettier-ignore
		// the schema is strict: no second calendar setting sneaks in
		expect(dbs.viewConfigSchema.safeParse({ dateProp: day.id, bogusSetting: 1 }).success).toBe(false);
		expect(dbs.viewConfigSchema.parse({ dateProp: day.id })).toEqual({ dateProp: day.id });
	});

	it('C3: records group by their stored date strings, another month is absent, an impossible date is No date', () => {
		const pid = 'pdp_day';
		const rows = [
			{ id: 'r1', values: { [pid]: '2026-11-05' } },
			{ id: 'r2', values: { [pid]: '2026-11-05' } }, // same day, view order kept
			{ id: 'r3', values: { [pid]: '2026-11-30' } },
			{ id: 'r4', values: { [pid]: '2026-12-01' } }, // another month
			{ id: 'r5', values: {} }, // no value
			{ id: 'r6', values: { [pid]: '2026-02-30' } }, // not a real day: no date, never in a month
			{ id: 'r7', values: { [pid]: 'not-a-date' } },
		];
		const out = calendarRows(rows, pid, '2026-11');
		expect(Object.keys(out.days).sort()).toEqual(['2026-11-05', '2026-11-30']);
		expect(out.days['2026-11-05']?.map((r) => r.id)).toEqual(['r1', 'r2']);
		expect(out.days['2026-11-30']?.map((r) => r.id)).toEqual(['r3']);
		expect(out.undated.map((r) => r.id)).toEqual(['r5', 'r6', 'r7']);
		// a record from another month is in neither bucket this month
		expect(
			Object.values(out.days)
				.flat()
				.map((r) => r.id),
		).not.toContain('r4');
		expect(out.undated.map((r) => r.id)).not.toContain('r4');

		// a string comparison, not a parsed Date: "2026-11" prefix is the whole test
		expect(dateOf({ values: { [pid]: '2026-11-09' } }, pid)).toBe('2026-11-09');
		expect(dateOf({ values: { [pid]: '2026-11-31' } }, pid)).toBeNull();
		expect(calendarRows(rows, pid, '2026-12').days['2026-12-01']?.map((r) => r.id)).toEqual(['r4']);
	});

	it('C8: the view filter and sort decide the calendar set, including the No date count', () => {
		const id = makeDb('Blind24 unit C8');
		const title = titleOf(dbs.get(me, id));
		const day = prop(id, 'Day', 'date');
		// the same rows the table's dbs.get() path delivers
		dbs.addRecord(me, id, { [title]: 'Alpha keep', [day.id]: '2026-11-12' });
		dbs.addRecord(me, id, { [title]: 'Zulu keep', [day.id]: '2026-11-12' });
		dbs.addRecord(me, id, { [title]: 'Bravo drop', [day.id]: '2026-11-12' });
		dbs.addRecord(me, id, { [title]: 'Alpha undated drop' }); // filtered out -> not counted in No date
		dbs.addRecord(me, id, { [title]: 'Zulu undated keep' });
		const viewId = dbs.get(me, id).viewId;

		dbs.patchView(me, viewId, {
			config: {
				filters: [{ prop: title, op: 'contains', value: 'keep' }],
				sort: { prop: title, dir: 'asc' },
			},
		});
		const d = dbs.get(me, id);
		expect(d.rows.map((r) => r.values[title])).toEqual(['Alpha keep', 'Zulu keep', 'Zulu undated keep']); // prettier-ignore
		const cal = calendarRows(d.rows, day.id, '2026-11');
		expect(cal.days['2026-11-12']?.map((r) => r.values[title])).toEqual(['Alpha keep', 'Zulu keep']);
		// the filtered-out record is neither a chip nor a No date row
		expect(JSON.stringify(cal.days)).not.toContain('Bravo drop');
		expect(cal.undated.map((r) => r.values[title])).toEqual(['Zulu undated keep']);
		expect(cal.undated).toHaveLength(1);

		// sort desc flips the same day's chip order
		dbs.patchView(me, viewId, {
			config: {
				filters: [{ prop: title, op: 'contains', value: 'keep' }],
				sort: { prop: title, dir: 'desc' },
			},
		});
		const cal2 = calendarRows(dbs.get(me, id).rows, day.id, '2026-11');
		expect(cal2.days['2026-11-12']?.map((r) => r.values[title])).toEqual(['Zulu keep', 'Alpha keep']);
	});

	it("C9: the day click POST stores the day, and Undo's DELETE takes the record away again", async () => {
		const id = makeDb('Blind24 unit C9');
		const day = prop(id, 'Day', 'date');
		prop(id, 'Notes', 'text');
		const before = dbs.get(me, id).total;

		// the calendar's create call: POST /api/databases/:id/records with values, nothing else
		const made = await addRecordViaApi(id, { [day.id]: '2026-11-20' });
		expect(made.status, JSON.stringify(made.json)).toBe(201);
		const recordId = made.json.row?.id as string;
		// the returned row carries the value (the chip shows without a reload) and it is on that day
		expect(made.json.row?.values[day.id]).toBe('2026-11-20');
		expect(dbs.get(me, id).rows.find((r) => r.id === recordId)?.values[day.id]).toBe('2026-11-20');

		// the toast Undo's DELETE (card 23's path): gone from the day and the total is back
		expect((await deleteRecordViaApi(recordId)).status).toBe(200);
		const after = dbs.get(me, id);
		expect(after.total).toBe(before);
		expect(after.rows.map((r) => r.id)).not.toContain(recordId);
		expect(calendarRows(after.rows, day.id, '2026-11').days['2026-11-20']).toBeUndefined();
		// the title property is untouched by the delete
		expect(dbs.get(me, id).props.map((p) => p.name)).toContain('Name');
	});

	it('C11: a deleted date property leaves a stale config, a missing database is a 404, no date property means none to pick', () => {
		const id = makeDb('Blind24 unit C11');
		const day = prop(id, 'Day', 'date');
		const cal = dbs.addView(me, id, 'Calendar', 'calendar');
		dbs.patchView(me, cal.id, { config: { dateProp: day.id } });
		expect(dateProps(dbs.get(me, id).props).map((p) => p.id)).toEqual([day.id]);

		// deleted property: the config still names it, no date property is left -> the view shows "gone"
		dbs.deleteProp(me, day.id, true);
		const stale = dbs.get(me, id);
		expect(stale.views.find((v) => v.id === cal.id)?.config.dateProp).toBe(day.id);
		expect(dateProps(stale.props).some((p) => p.id === day.id)).toBe(false);
		// retyped away from date: same gone state
		const wasDate = prop(id, 'Was date', 'date');
		dbs.patchView(me, cal.id, { config: { dateProp: wasDate.id } });
		dbs.patchProp(me, wasDate.id, { type: 'text', confirm: true });
		const retyped = dbs.get(me, id);
		expect(dateProps(retyped.props).some((p) => p.id === wasDate.id)).toBe(false);
		expect(retyped.views.find((v) => v.id === cal.id)?.config.dateProp).toBe(wasDate.id);

		// a database with no date property has nothing to offer
		const plain = makeDb('Blind24 unit C11 plain');
		expect(dateProps(dbs.get(me, plain).props)).toEqual([]);

		// a missing database is the "This database is unavailable." 404, not an empty grid
		const missing = (() => {
			try {
				dbs.get(me, 'pdb_0000000000000000');
				return null;
			} catch (e) {
				return e as { status?: number; code?: string };
			}
		})();
		expect(missing?.status).toBe(404);
	});
});
