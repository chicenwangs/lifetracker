// Blind tests for card 26 (starter templates), written from its Done-when lines only. In-memory DB. Creations go
// through the real POST /api/pages/starter route; the Undo path uses the real page DELETE + trash restore routes.
// No builder test was opened.
import { beforeEach, describe, expect, it } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { freshDb } from './helpers';
import { handle } from '../../src/lib/server/db';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import * as dbs from '../../src/lib/server/repo/databases';
import { search } from '../../src/lib/server/search';
import { STARTERS } from '../../src/lib/starters';
import { calendarRows, groupRows } from '../../src/lib/dbvalues';
import { POST as starterPost } from '../../src/routes/api/pages/starter/+server';
import { DELETE as pageDelete } from '../../src/routes/api/pages/[id]/+server';
import { POST as restorePost } from '../../src/routes/api/pages/trash/[batch]/restore/+server';
import type { PageDTO } from '../../src/lib/types';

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

interface Reply {
	page?: PageDTO;
	error?: { code?: string; message?: string };
	batch?: string;
	count?: number;
	restored?: number;
}

const user = (id: string) =>
	({ id, username: id, displayName: id, role: 'member' }) as unknown as App.SafeUser;

function event(params: Record<string, string>, body?: unknown): RequestEvent {
	const url = 'http://localhost/api/x';
	return {
		locals: { user: user(me) },
		params,
		url: new URL(url),
		request: new Request(url, {
			method: 'POST',
			headers: body === undefined ? undefined : { 'content-type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body),
		}),
	} as unknown as RequestEvent;
}

async function start(kind: string) {
	const res = await starterPost(event({}, { kind }));
	return { status: res.status, json: (await res.json()) as Reply };
}

/** a successful starter tap: 201 and the new page */
async function created(kind: string): Promise<PageDTO> {
	const r = await start(kind);
	expect(r.status, JSON.stringify(r.json)).toBe(201);
	expect(r.json.page?.id).toBeTruthy();
	return r.json.page as PageDTO;
}

const dbIdOf = (p: PageDTO) =>
	(p.doc.content as { type?: string; attrs?: { databaseId?: string } }[]).find((n) => n.type === 'database')
		?.attrs?.databaseId as string;
const schema = (p: PageDTO) => dbs.get(me, dbIdOf(p));
const optLabels = (p: ReturnType<typeof schema>['props'][number]) =>
	(p.config.options ?? []).map((o) => o.label);
const one = <T>(q: string, ...a: unknown[]) =>
	handle()
		.sqlite.prepare(q)
		.get(...a) as T;
const count = (table: string) => one<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).n;
const undoCount = () => count('undo_actions');
const idsOf = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

describe('card 26 starter templates, blind', () => {
	it('C2 Watch list: one page holding a database with the default title property, Status/Rating/Type and a selected Gallery whose Card shows are Status + Rating', async () => {
		const page = await created('watch');
		expect(page.title).toBe('Watch list');
		expect(page.parentId).toBeNull();
		expect(page.isTemplate).toBe(false);

		const dbId = dbIdOf(page);
		expect(dbId).toBeTruthy();
		const d = dbs.get(me, dbId);
		expect(d.pageId).toBe(page.id);
		expect(d.total).toBe(0); // O-3: schema only, no records

		const title = d.props.find((p) => p.type === 'title');
		expect(title?.name).toBe('Name'); // the database default name is kept
		expect(d.props.map((p) => p.name)).toEqual(['Name', 'Status', 'Rating', 'Type']);

		const status = d.props.find((p) => p.name === 'Status') as (typeof d.props)[number];
		const rating = d.props.find((p) => p.name === 'Rating') as (typeof d.props)[number];
		const type = d.props.find((p) => p.name === 'Type') as (typeof d.props)[number];
		expect(status.type).toBe('select');
		expect(optLabels(status)).toEqual(['Want', 'Watching', 'Done']);
		expect(rating.type).toBe('number');
		expect(type.type).toBe('select');
		expect(optLabels(type)).toEqual(['Film', 'Series', 'Anime', 'Book']);

		// the Gallery is the view the page opens with, and its Card shows are the first two non-title props
		const selected = d.views.find((v) => v.id === d.viewId);
		expect(selected?.type).toBe('gallery');
		expect(selected?.name).toBe('Gallery');
		expect(selected?.config.cardProps).toEqual([status.id, rating.id]);
	});

	it('C3 Workout log: table + calendar view on Date, columns Exercise (title) / Date / Sets / Reps / Weight kg, table selected, a dated record appears in the calendar', async () => {
		const page = await created('workout');
		expect(page.title).toBe('Workout log');

		const d = schema(page);
		expect(d.props.map((p) => p.name)).toEqual(['Exercise', 'Date', 'Sets', 'Reps', 'Weight kg']);
		const [exercise, date, sets, reps, weight] = d.props;
		expect(exercise?.name).toBe('Exercise');
		expect(exercise?.type).toBe('title');
		expect(date?.type).toBe('date');
		expect(sets?.type).toBe('number');
		expect(reps?.type).toBe('number');
		expect(weight?.type).toBe('number');

		const selected = d.views.find((v) => v.id === d.viewId);
		expect(selected?.type).toBe('table');
		const cal = d.views.find((v) => v.type === 'calendar');
		expect(cal, 'a calendar view exists').toBeTruthy();
		expect(cal?.config.dateProp).toBe(date?.id);

		// "the calendar shows a record once one is dated": the row lands on its stored day
		const rec = dbs.addRecord(me, d.id, { [date?.id as string]: '2026-11-30' });
		const read = dbs.get(me, d.id, { viewId: cal?.id });
		const placed = calendarRows(read.rows, date?.id as string, '2026-11');
		expect(placed.days['2026-11-30']?.map((r) => r.id)).toEqual([rec.id]);
		expect(placed.undated).toEqual([]);
	});

	it('C4 Dev tracker: a selected Board grouped by Status (Backlog/Doing/Review/Done) with Priority and Link, four option columns + No value', async () => {
		const page = await created('dev');
		expect(page.title).toBe('Dev tracker');

		const d = schema(page);
		expect(d.props.map((p) => p.name)).toEqual(['Name', 'Status', 'Priority', 'Link']);
		const status = d.props.find((p) => p.name === 'Status') as (typeof d.props)[number];
		const priority = d.props.find((p) => p.name === 'Priority') as (typeof d.props)[number];
		const link = d.props.find((p) => p.name === 'Link') as (typeof d.props)[number];
		expect(status.type).toBe('select');
		expect(optLabels(status)).toEqual(['Backlog', 'Doing', 'Review', 'Done']);
		expect(priority.type).toBe('select');
		expect(optLabels(priority)).toEqual(['Low', 'Med', 'High']);
		expect(link.type).toBe('url');

		const selected = d.views.find((v) => v.id === d.viewId);
		expect(selected?.type).toBe('board');
		expect(selected?.config.groupBy).toBe(status.id);
		const columns = groupRows(d.rows, status.id, status.config.options ?? []);
		expect(columns.map((c) => c.option?.label ?? 'No value')).toEqual([
			'Backlog',
			'Doing',
			'Review',
			'Done',
			'No value',
		]);
	});

	it('C5 one call builds one page, its database, properties and views in one transaction: a failure leaves no rows and the definition is never a page', async () => {
		const tables = [
			'pages',
			'page_blocks',
			'page_databases',
			'database_properties',
			'database_views',
			'database_records',
			'content_search',
		];
		const counts = () => tables.map(count);

		// fail after the page, database block and properties exist: only the views insert is refused
		handle().sqlite.exec(
			`CREATE TRIGGER blind26_view BEFORE INSERT ON database_views BEGIN SELECT RAISE(ABORT, 'blind26 boom'); END`,
		);
		await expect(start('watch')).rejects.toThrow(/blind26 boom/);
		expect(counts()).toEqual([0, 0, 0, 0, 0, 0, 0]); // nothing half-made, no leaked search row
		handle().sqlite.exec('DROP TRIGGER blind26_view');

		const page = await created('watch');
		expect(page.title).toBe('Watch list');
		expect(counts()).toEqual([1, 1, 1, 4, 1, 0, 1]);
		expect(pages.tree(me).map((n) => n.id)).toEqual([page.id]); // one visible page, no hidden template page
		expect(pages.listTemplates(me)).toEqual([]);
		expect(undoCount()).toBe(0);

		// a later tap adds exactly one more page; the shared definition still adds none
		await created('watch');
		expect(count('pages')).toBe(2);
		expect(count('page_databases')).toBe(2);

		// an unknown kind is refused before anything is written
		const bogus = await start('nope');
		expect(bogus.status).toBe(400);
		expect(count('pages')).toBe(2);
		expect(count('page_databases')).toBe(2);
	});

	it('C6 nothing is seeded: no starter page before a tap, the three rows are code-listed, and two taps of the same starter make two independent pages', async () => {
		expect(STARTERS.map((s) => s.name)).toEqual(['Watch list', 'Workout log', 'Dev tracker']);
		expect(STARTERS.map((s) => s.view)).toEqual(['gallery', 'table + calendar', 'board']);
		expect(count('pages')).toBe(0);
		expect(pages.tree(me)).toEqual([]);
		expect(pages.listTemplates(me)).toEqual([]);

		const a = await created('watch');
		const b = await created('watch');
		expect(a.id).not.toBe(b.id);
		expect(a.title).toBe('Watch list');
		expect(b.title).toBe('Watch list');
		expect(dbIdOf(a)).toBeTruthy();
		expect(dbIdOf(b)).toBeTruthy();
		expect(dbIdOf(a)).not.toBe(dbIdOf(b));
		expect(pages.tree(me).map((n) => n.id)).toEqual([a.id, b.id]);

		// only the two tapped pages: no hidden definition page and no template
		expect(count('pages')).toBe(2);
		expect(pages.listTemplates(me)).toEqual([]);

		// two taps are independent: the second database keeps its own rows
		expect(dbs.get(me, dbIdOf(a)).props).toHaveLength(4);
		expect(dbs.get(me, dbIdOf(b)).props).toHaveLength(4);
		expect(dbs.get(me, dbIdOf(a)).views[0]?.id).not.toBe(dbs.get(me, dbIdOf(b)).views[0]?.id);
	});

	it('C8 reuse: definitions never appear in From template, findByTitle, the tree or search; only tapped pages do, and editing one never changes another', async () => {
		const pageHits = (q: string) =>
			search(me, q, { kinds: ['page'] })
				.map((h) => h.id)
				.sort();
		expect(pages.listTemplates(me)).toEqual([]);
		expect(pages.findByTitle(me, 'Watch list')).toEqual([]);
		expect(pages.tree(me)).toEqual([]);
		expect(pageHits('Watch list')).toEqual([]);

		const a = await created('watch');
		const b = await created('watch');
		expect(pages.listTemplates(me)).toEqual([]); // a starter is not a user template
		expect(idsOf(pages.findByTitle(me, 'Watch list'))).toEqual(idsOf([a, b]));
		expect(idsOf(pages.tree(me))).toEqual(idsOf([a, b]));
		expect(pageHits('Watch list')).toEqual(idsOf([a, b]));

		// edit one tapped page: the other page and its database keep everything
		pages.update(me, a.id, { title: 'Blind26 renamed watch' });
		dbs.addProp(me, dbIdOf(a), dbs.propCreateSchema.parse({ name: 'Notes', type: 'text', config: {} }));
		expect(pages.get(me, a.id, false).title).toBe('Blind26 renamed watch');
		expect(pages.get(me, b.id, false).title).toBe('Watch list');
		expect(dbs.get(me, dbIdOf(a)).props.map((p) => p.name)).toContain('Notes');
		expect(dbs.get(me, dbIdOf(b)).props.map((p) => p.name)).toEqual(['Name', 'Status', 'Rating', 'Type']);
		expect(pageHits('Watch list')).toEqual(idsOf([b]));
		expect(idsOf(pages.findByTitle(me, 'Blind26'))).toEqual(idsOf([a]));
		expect(pages.listTemplates(me)).toEqual([]);
		expect(count('pages')).toBe(2); // no extra row was made by editing or by the definitions
	});

	it('C9 Undo: several roots go to Trash in one restorable batch and no journal row is written (the DELETE Undo path too)', async () => {
		const a = await created('watch');
		const b = await created('dev');
		const tpl = await created('workout');
		expect(undoCount()).toBe(0); // creation itself journals nothing

		// one batch for several roots (D-V4-42)
		const batch = pages.trash(me, [a.id, b.id]);
		expect(batch.count).toBe(2);
		expect(batch.batch).toMatch(/^del/);
		expect(() => pages.get(me, a.id, false)).toThrow();
		expect(() => pages.get(me, b.id, false)).toThrow();
		expect(pages.get(me, tpl.id, false).title).toBe('Workout log'); // not part of the batch
		const trashed = pages.trashed(me);
		expect(trashed).toHaveLength(1);
		expect(trashed[0]?.batch).toBe(batch.batch);
		expect(trashed[0]?.count).toBe(2);
		expect(undoCount()).toBe(0);

		// restorable from Trash in one call
		const restored = await restorePost(event({ batch: batch.batch }));
		expect(restored.status).toBe(200);
		expect(((await restored.json()) as Reply).restored).toBe(2);
		expect(pages.get(me, a.id, false).title).toBe('Watch list');
		expect(pages.get(me, b.id, false).title).toBe('Dev tracker');
		expect(pages.trashed(me)).toEqual([]);

		// the toast Undo path: one plain DELETE, still no journal row, still restorable
		const del = await pageDelete(event({ id: a.id }));
		expect(del.status).toBe(200);
		const single = (await del.json()) as Reply;
		expect(single.count).toBe(1);
		expect(single.batch).toMatch(/^del/);
		expect(() => pages.get(me, a.id, false)).toThrow();
		expect(undoCount()).toBe(0);
		const back = await restorePost(event({ batch: single.batch as string }));
		expect(((await back.json()) as Reply).restored).toBe(1);
		expect(pages.get(me, a.id, false).title).toBe('Watch list');
		expect(undoCount()).toBe(0);
	});
});
