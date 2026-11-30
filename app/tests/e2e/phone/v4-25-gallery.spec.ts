// Card 25 (D-V4-41, DESIGN §2.7 line 120): the database gallery on the phone — exactly two columns at card size
// S and at L (the width cap, never a fixed px), cards inside 48 dp, a tap opens the record, no drag and no swipe
// on a card, and no desktop wording.
import { expect, test, type Page } from '@playwright/test';
import { expectTargets48, noDesktopHints, signIn, swipe } from './helpers';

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

test.describe.configure({ mode: 'serial' });
let page: Page;
let dbId = '';
let dbPage = '';
let view = '';

test.beforeAll(async ({ browser }, info) => {
	const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = info.project.use;
	page = await (
		await browser.newContext({ viewport, isMobile, hasTouch, userAgent, deviceScaleFactor })
	).newPage();
	await signIn(page);
	const made = await api(page, 'POST', '/api/databases', { title: `Phone gallery ${stamp()}` });
	const db = (made.j as { database: { id: string; pageId: string } }).database;
	dbId = db.id;
	dbPage = db.pageId;
	const g = await api(page, 'GET', `/api/databases/${dbId}`);
	const titleId = (g.j as { database: { props: { id: string }[] } }).database.props[0]?.id as string;
	const s = await api(page, 'POST', `/api/databases/${dbId}/properties`, {
		name: 'Status',
		type: 'select',
		config: {
			options: [
				{ id: 'o0', label: 'Watching', color: 'work' },
				{ id: 'o1', label: 'Done', color: 'hobby' },
			],
		},
	});
	const status = (s.j as { prop: { id: string } }).prop.id;
	for (const [t, st] of [
		['Phone card one', 'o0'],
		['Phone card two', 'o1'],
		['Phone card three', 'o0'],
		['Phone card four', 'o1'],
	] as const) {
		await api(page, 'POST', `/api/databases/${dbId}/records`, {
			values: { [titleId]: t, [status]: st },
		});
	}
	const v = await api(page, 'POST', `/api/databases/${dbId}/views`, { name: 'Gallery', type: 'gallery' });
	view = (v.j as { view: { id: string } }).view.id;
	expect((await api(page, 'PATCH', `/api/database-views/${view}`, { config: { cardSize: 's' } })).s).toBe(
		200,
	);
});

test.afterAll(() => page.context().close());

const cards = () => page.locator('.gal .gcard');
async function openGallery() {
	await page.goto(`/pages/${dbPage}`);
	await page.getByRole('tab', { name: 'Gallery' }).click();
	await expect(page.locator('.gal')).toBeVisible();
}
const columnCount = () =>
	page.locator('.gal').evaluate((n) => getComputedStyle(n).gridTemplateColumns.split(' ').length);
const gap = () => page.locator('.gal').evaluate((n) => parseFloat(getComputedStyle(n).columnGap) || 0);

test('C8 exactly two columns at card size S; the cards fit inside the viewport with no overflow', async () => {
	await openGallery();
	await expect(cards()).toHaveCount(4);
	expect(await columnCount()).toBe(2);
	// the two columns wrap: card 1 and 2 share a row, card 3 starts the next
	const boxes = await Promise.all([0, 1, 2].map((i) => cards().nth(i).boundingBox()));
	expect(Math.round(boxes[0]?.y ?? 0)).toBe(Math.round(boxes[1]?.y ?? 1));
	expect(boxes[2]?.y ?? 0).toBeGreaterThan(boxes[0]?.y ?? 0);
	// two cards + the gap fit inside the viewport (no horizontal overflow)
	const vw = await page.evaluate(() => document.documentElement.clientWidth);
	const g = await gap();
	expect(2 * (boxes[0]?.width ?? 0) + g).toBeLessThanOrEqual(vw + 1);
	// a 180 px cap applies when there is room for it
	expect(boxes[0]?.width ?? 0).toBeLessThanOrEqual(180.5);
	const overflow = await page.evaluate(() => ({
		doc: document.documentElement.scrollWidth,
		view: document.documentElement.clientWidth,
	}));
	expect(overflow.doc).toBeLessThanOrEqual(overflow.view + 1);
	expect(await page.locator('.gal').evaluate((n) => getComputedStyle(n).scrollbarWidth)).toBe('none');
});

test('C8 exactly two columns at card size L, the cap fits inside the viewport', async () => {
	expect((await api(page, 'PATCH', `/api/database-views/${view}`, { config: { cardSize: 'l' } })).s).toBe(
		200,
	);
	await openGallery();
	expect(await columnCount()).toBe(2); // 2 columns, not "one 320 px card per row"
	const first = await cards().first().boundingBox();
	const vw = await page.evaluate(() => document.documentElement.clientWidth);
	const g = await gap();
	expect(2 * (first?.width ?? 0) + g).toBeLessThanOrEqual(vw + 1); // a 320 px card never overflows 412 px
	const overflow = await page.evaluate(() => ({
		doc: document.documentElement.scrollWidth,
		view: document.documentElement.clientWidth,
	}));
	expect(overflow.doc).toBeLessThanOrEqual(overflow.view + 1);
});

test('C8 a tap on a card opens the record page; the card is 48 dp and has no drag or swipe', async () => {
	// back to S: the smaller card still measures a 48 dp tap target
	expect((await api(page, 'PATCH', `/api/database-views/${view}`, { config: { cardSize: 's' } })).s).toBe(
		200,
	);
	await openGallery();
	await expectTargets48(page);
	await noDesktopHints(page);
	// no drag handler on a card
	expect(await cards().first().getAttribute('draggable')).toBeNull();
	// a horizontal finger swipe does not move or open anything
	const url = page.url();
	await swipe(page, cards().first(), 'left');
	await expect(page).toHaveURL(url);
	// a tap opens the record
	await cards().first().click();
	await expect(page).toHaveURL(/\/pages\/pg_/);
	await expect(page.getByLabel('Page title')).toHaveValue('Phone card one');
	// Back returns to the database page (the gallery is inline: no sheet to close)
	await page.goBack();
	await expect(page).toHaveURL(new RegExp(`/pages/${dbPage}$`));
	await noDesktopHints(page);
});
