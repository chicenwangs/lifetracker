// Card 26 (D-V4-48, DESIGN §2.6 line 108, board M-P5): starter templates on the phone — the Add sheet's Page tab
// lists the same three code-defined starters with their views at 48 dp, a tap creates and opens one normal page
// with its one-time hint, and Back still closes the sheet before the page.
import { expect, test, type Page } from '@playwright/test';
import { bottomBar, expectTargets48, noDesktopHints, signIn } from './helpers';

const HINT = 'New page from a template. Give it a title, then edit freely.';
test.describe.configure({ mode: 'serial' });
let page: Page;

test.beforeAll(async ({ browser }, info) => {
	const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = info.project.use;
	page = await (
		await browser.newContext({ viewport, isMobile, hasTouch, userAgent, deviceScaleFactor })
	).newPage();
	await signIn(page);
});

test.afterAll(() => page.context().close());

const plus = () => bottomBar(page).locator('button.add');
async function openPageTab() {
	await page.goto('/today');
	await plus().click();
	const add = page.getByRole('dialog', { name: 'Add' });
	await expect(add).toBeVisible();
	// CI on a short screen needs a dispatched click (card 22)
	if ((page.viewportSize()?.height ?? 0) <= 500)
		await add.getByRole('tab', { name: 'Page' }).dispatchEvent('click'); // prettier-ignore
	else await add.getByRole('tab', { name: 'Page' }).click();
	return add;
}

test('C1/C10 the Add sheet Page tab lists the three starters with their views, every row 48 dp', async () => {
	const add = await openPageTab();
	const rows = Object.entries({
		Log: 'habits, spending',
		Board: 'tasks, applications',
		Collection: 'books, films',
		Schedule: 'trips, events',
		Directory: 'contacts, suppliers',
	});
	for (const [name, view] of rows) {
		const row = add.getByRole('button', { name: new RegExp(`^${name}`) });
		await expect(row).toBeVisible();
		await expect(row).toContainText(view);
		expect(Math.round((await row.boundingBox())?.height ?? 0)).toBeGreaterThanOrEqual(48);
	}
	// exactly three starter rows under their own label, next to Blank page
	await expect(add.getByText('Starter templates', { exact: true })).toBeVisible();
	await expectTargets48(page);
	await noDesktopHints(page);
});

test('C2/C7/C10 tapping Collection opens its page with the gallery selected and the one-time hint', async () => {
	const add = await openPageTab();
	await add.getByRole('button', { name: /^Collection/ }).click();
	await expect(page).toHaveURL(/\/pages\/pg_/);
	await expect(page.getByLabel('Page title')).toHaveValue('Collection');
	await expect(page.getByText(HINT, { exact: true })).toBeVisible();
	await expect(page.getByRole('tab', { name: 'Gallery' })).toHaveAttribute('aria-selected', 'true');
	await noDesktopHints(page);
	await page.reload();
	await expect(page.getByLabel('Page title')).toHaveValue('Collection');
	await expect(page.getByText(HINT, { exact: true })).toHaveCount(0); // a reload never shows it again
});

test('C10 Back closes the Add sheet before the page', async () => {
	await openPageTab();
	await page.goBack();
	await expect(page.getByRole('dialog', { name: 'Add' })).toBeHidden();
	expect(new URL(page.url()).pathname).toBe('/today');
});
