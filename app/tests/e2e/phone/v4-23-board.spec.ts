// Card 23 (D-V4-35, DESIGN §2.7, §0, board M-DB1): the board on the phone — one column at a time with a chips
// row, swipe between columns (peers, not the tabs), long press picks a card up and a column chip drops it,
// card ⋯ opens the shared sheet with Move to, every chip/card/⋯ is 48 dp, no desktop hints, Back closes the sheet.
import { expect, test, type Page } from '@playwright/test';
import { expectTargets48, longPress, noDesktopHints, signIn, swipe } from './helpers';

const stamp = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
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
const OPTIONS = [
	{ id: 'o0', label: 'Backlog', color: 'work' },
	{ id: 'o1', label: 'Doing', color: 'hobby' },
	{ id: 'o2', label: 'Done', color: 'event' },
];
const tab = (page: Page, name: string) => page.getByRole('tab', { name });
const chips = (page: Page) => page.getByRole('tablist', { name: 'Board columns' });
const toast = (page: Page, text: string | RegExp) =>
	page.getByRole('status').filter({ hasText: text }).first();

test.describe.configure({ mode: 'serial' });
let page: Page;
let dbId = '';
let pageId = '';
let status = '';

const rows = async () =>
	(
		(await api(page, 'GET', `/api/databases/${dbId}?limit=500`)).j as {
			database: { rows: { id: string; values: Record<string, unknown> }[] };
		}
	).database.rows;

async function openBoard() {
	await page.goto(`/pages/${pageId}`);
	await tab(page, 'Board').click();
	await expect(page.locator('.col.on')).toHaveAttribute('data-column', 'Backlog');
}

test.beforeAll(async ({ browser }, info) => {
	const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = info.project.use;
	page = await (
		await browser.newContext({ viewport, isMobile, hasTouch, userAgent, deviceScaleFactor })
	).newPage();
	await signIn(page);
	const r = await api(page, 'POST', '/api/databases', { title: `Phone board ${stamp()}` });
	const db = (r.j as { database: { id: string; pageId: string } }).database;
	dbId = db.id;
	pageId = db.pageId;
	const g = await api(page, 'GET', `/api/databases/${dbId}`);
	const titleId = (g.j as { database: { props: { id: string }[] } }).database.props[0]?.id as string;
	const p = await api(page, 'POST', `/api/databases/${dbId}/properties`, {
		name: 'Status',
		type: 'select',
		config: { options: OPTIONS },
	});
	status = (p.j as { prop: { id: string } }).prop.id;
	for (const [t, s] of [
		['Phone A', 'o0'],
		['Phone B', 'o0'],
		['Phone C', 'o1'],
	] as const)
		await api(page, 'POST', `/api/databases/${dbId}/records`, {
			values: { [titleId]: t, [status]: s },
		});
	const v = await api(page, 'POST', `/api/databases/${dbId}/views`, { name: 'Board', type: 'board' });
	const viewId = (v.j as { view: { id: string } }).view.id;
	expect((await api(page, 'PATCH', `/api/database-views/${viewId}`, { config: { groupBy: status } })).s).toBe(
		200,
	);
});

test.afterAll(() => page.context().close());

test('C11 one column at a time with a chips row; swipe left/right between columns (peers only)', async () => {
	await openBoard();
	await expect(chips(page).getByRole('tab').first()).toBeVisible();
	expect(await chips(page).getByRole('tab').allInnerTexts()).toEqual([
		'Backlog 2',
		'Doing 1',
		'Done 0',
		'No value 0',
	]);
	await expect(page.locator('.col.on')).toHaveCount(1);
	await expect(page.locator('.col[data-column="Doing"]')).toBeHidden();
	await swipe(page, page.locator('.col.on'), 'left');
	await expect(chips(page).getByRole('tab', { name: 'Doing 1' })).toHaveAttribute('aria-selected', 'true');
	await expect(page.locator('.col.on')).toHaveAttribute('data-column', 'Doing');
	await expect(page.locator('.col.on article.card')).toHaveCount(1);
	// a peer swipe goes back; the view tabs never change
	await expect(tab(page, 'Board')).toHaveAttribute('aria-selected', 'true');
	await swipe(page, page.locator('.col.on'), 'right');
	await expect(page.locator('.col.on')).toHaveAttribute('data-column', 'Backlog');
	await expect(tab(page, 'Board')).toHaveAttribute('aria-selected', 'true');
});

test('C11 long press picks a card up; a column chip carries it there', async () => {
	await openBoard();
	const card = page.locator('.col.on article.card').first();
	await longPress(page, card.getByRole('button', { name: /^Open / }));
	await expect(page.getByRole('status').filter({ hasText: 'Moving' })).toBeVisible();
	await chips(page).getByRole('tab', { name: 'Doing 1' }).click();
	await expect(toast(page, 'Moved to Doing')).toBeVisible();
	await expect(chips(page).getByRole('tab', { name: 'Backlog 1' })).toBeVisible();
	await expect(chips(page).getByRole('tab', { name: 'Doing 2' })).toBeVisible();
	await expect(page.locator('.col.on')).toHaveAttribute('data-column', 'Doing');
	expect((await rows()).filter((r) => r.values[status] === 'o1')).toHaveLength(2);
});

test('C11 card ⋯ is a 48 dp sheet with Open · Move to <column> · Delete; Back closes it before the page', async () => {
	await openBoard();
	await page
		.locator('.col.on article.card')
		.first()
		.getByRole('button', { name: /^Card actions for / })
		.click();
	const sheet = page.getByRole('dialog', { name: /^Actions for / });
	await expect(sheet).toBeVisible();
	await expect(sheet.locator('.menu')).toHaveCount(0); // the shared BottomSheet, not the desktop popover
	await expect(sheet.getByRole('button', { name: 'Open' })).toBeVisible();
	await expect(sheet.getByRole('button', { name: 'Move to Doing' })).toBeVisible();
	await expect(sheet.getByRole('button', { name: 'Delete' })).toBeVisible();
	for (const row of await sheet.getByRole('button').all()) {
		const box = await row.boundingBox();
		expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(48);
	}
	await noDesktopHints(page);
	await page.goBack();
	await expect(sheet).toBeHidden();
	expect(new URL(page.url()).pathname).toBe(`/pages/${pageId}`);
	// the sheet path moves the card too, with the toast and the undo
	await page
		.locator('.col.on article.card')
		.first()
		.getByRole('button', { name: /^Card actions for / })
		.click();
	await page
		.getByRole('dialog', { name: /^Actions for / })
		.getByRole('button', { name: 'Move to Done' })
		.click();
	await expect(toast(page, 'Moved to Done')).toBeVisible();
	await expect(chips(page).getByRole('tab', { name: 'Done 1' })).toBeVisible();
	await toast(page, 'Moved to Done').getByRole('button', { name: 'Undo' }).click();
	await expect(chips(page).getByRole('tab', { name: 'Done 0' })).toBeVisible();
});

test('C11 chips, cards and ⋯ are at least 48 dp and no desktop hint is shown or read out', async () => {
	await openBoard();
	await expectTargets48(page);
	await noDesktopHints(page);
	// the view settings reuse the 48 dp panel too
	await page.getByRole('button', { name: 'View settings' }).click();
	await expect(page.getByRole('group', { name: 'View settings' })).toBeVisible();
	await expectTargets48(page);
	await noDesktopHints(page);
});
