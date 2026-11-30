// Card 24 (D-V4-36, DESIGN §2.7, board M-DB1): the database calendar on the phone — dots instead of chips,
// a day tap lists that day under the grid, the No date chip at the bottom, 48 dp cells/rows/chip, Back leaves
// the view as before, no desktop wording.
import { expect, test, type Page } from '@playwright/test';
import { expectTargets48, noDesktopHints, signIn } from './helpers';

const KL = 'Asia/Kuala_Lumpur';
const stamp = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const todayKL = () =>
	new Intl.DateTimeFormat('en-CA', {
		timeZone: KL,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	}).format(new Date());
const api = (page: Page, m: string, p: string, b?: unknown) =>
	page.evaluate(
		async ([m, p, b]) => {
			const r = await fetch(p as string, {
				method: m as string,
				headers: b ? { 'content-type': 'application/json' } : undefined,
				body: b ? JSON.stringify(b) : undefined,
			});
			return { s: r.status, j: (await r.json().catch(() => null)) as Record<string, unknown> | null };
		},
		[m, p, b] as const,
	);

test.describe.configure({ mode: 'serial' });
let page: Page;
let dbId = '';
let dbPage = '';
let day = '';
let undated = '';

test.beforeAll(async ({ browser }, info) => {
	const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = info.project.use;
	page = await (
		await browser.newContext({ viewport, isMobile, hasTouch, userAgent, deviceScaleFactor })
	).newPage();
	await signIn(page);
	const ym = todayKL().slice(0, 7);
	const made = await api(page, 'POST', '/api/databases', { title: `Phone cal ${stamp()}` });
	const db = (made.j as { database: { id: string; pageId: string } }).database;
	dbId = db.id;
	dbPage = db.pageId;
	const g = await api(page, 'GET', `/api/databases/${dbId}`);
	const titleId = (g.j as { database: { props: { id: string }[] } }).database.props[0]?.id as string;
	const d = await api(page, 'POST', `/api/databases/${dbId}/properties`, {
		name: 'Done on',
		type: 'date',
		config: {},
	});
	const dayId = (d.j as { prop: { id: string } }).prop.id;
	day = `${ym}-10`;
	undated = 'Phone nodate';
	for (const [t, date] of [
		['Phone day', day],
		[undated, null],
	] as const)
		await api(page, 'POST', `/api/databases/${dbId}/records`, {
			values: { [titleId]: t, ...(date ? { [dayId]: date } : {}) },
		});
	const v = await api(page, 'POST', `/api/databases/${dbId}/views`, { name: 'Calendar', type: 'calendar' });
	const viewId = (v.j as { view: { id: string } }).view.id;
	expect((await api(page, 'PATCH', `/api/database-views/${viewId}`, { config: { dateProp: dayId } })).s).toBe(
		200,
	);
});

test.afterAll(() => page.context().close());

const cell = (d: string) => page.locator(`.cal .cell[data-day="${d}"]`);

const rowCount = async () =>
	((await api(page, 'GET', `/api/databases/${dbId}?limit=500`)).j as { database: { rows: unknown[] } })
		.database.rows.length;

async function openCalendar() {
	await page.goto(`/pages/${dbPage}`);
	await page.getByRole('tab', { name: 'Calendar' }).click();
	await expect(page.locator('.cal .grid')).toBeVisible();
}

test('C10 dots on the day, a day tap lists its records under the grid, the No date chip lists the undated', async () => {
	await openCalendar();
	// dots instead of chips (the chips still exist in the DOM, hidden by the phone layout)
	await expect(cell(day).locator('.dot')).toHaveCount(1);
	await expect(cell(day).locator('.chip')).toBeHidden();
	// tapping the day shows its records under the grid
	await cell(day).locator('.sel').click();
	const list = page.locator('.cal .daylist');
	await expect(list).toBeVisible();
	await expect(list).toContainText('Phone day');
	// the day list creates a dated record too (48 dp row)
	const newRow = list.getByRole('button', { name: /^\+ New record on / });
	await expect(newRow).toBeVisible();
	await newRow.click();
	await expect(page.getByRole('status').filter({ hasText: 'Created' })).toBeVisible();
	await expect(list).toContainText('Untitled');
	await expect(cell(day).locator('.dot')).toHaveCount(2);
	// the No date chip at the bottom lists the undated record
	await expect(page.locator('.cal .nodate')).toHaveText('No date (1)');
	await page.locator('.cal .nodate').click();
	await expect(list).toContainText(undated);
	await expect(page.locator('.cal .rail')).toBeHidden();
	await noDesktopHints(page);
});

test('C10 an out-of-month cell opens no day list and creates nothing', async () => {
	await openCalendar();
	const out = page.locator('.cal .cell.out').first();
	await expect(out).toBeVisible();
	await expect(out.locator('.sel')).toHaveCount(0); // tapping another month's day does nothing
	const before = await rowCount();
	await out.click();
	await expect(page.locator('.cal .daylist')).toHaveCount(0);
	await expect(page.locator('.cal .newrow')).toHaveCount(0);
	expect(await rowCount()).toBe(before);
});

test('C10 day cells, day rows and the No date chip are at least 48 dp', async () => {
	await openCalendar();
	await cell(day).locator('.sel').click();
	await expect(page.locator('.cal .daylist')).toBeVisible();
	await expectTargets48(page);
	await noDesktopHints(page);
});

test('C10 a record opens from the day list; Back leaves the view as before', async () => {
	await page.goto('/today');
	await openCalendar();
	await cell(day).locator('.sel').click();
	await page.locator('.cal .daylist .dayrow').first().click();
	await expect(page).toHaveURL(/\/pages\/pg_/);
	await expect(page.getByLabel('Page title')).toHaveValue('Phone day');
	// Back returns to the database page (the calendar is inline: no sheet to close)
	await page.goBack();
	await expect(page).toHaveURL(new RegExp(`/pages/${dbPage}$`));
	// and Back again leaves the view to where it was opened from
	await page.goBack();
	await expect(page).toHaveURL(/\/today$/);
	await noDesktopHints(page);
});
