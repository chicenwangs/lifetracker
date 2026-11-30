// Blind tests for card 26 on phone, from its Done-when lines only (C10): the three starter rows open from the
// Add sheet's Page tab, every row and the sheet's Close are >= 48 dp, Back closes the sheet before the page,
// creating one opens the page, and no Ctrl / Click / Esc wording is visible or read out. Runs in both phone
// projects (portrait + landscape). No builder test was opened.
import { expect, test, type Page } from '@playwright/test';
import { bottomBar, expectTargets48, noDesktopHints, signIn } from './helpers';

const HINT = 'This is a template copy. Rename it and start adding.';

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

test('C10 phone: Add sheet Page tab lists the three starters at >= 48 dp, Back closes the sheet first, creating one opens it, no desktop hints', async () => {
	await page.goto('/today');
	await bottomBar(page).getByRole('button', { name: 'Add' }).click();
	const sheet = page.getByRole('dialog', { name: 'Add' });
	await expect(sheet).toBeVisible();
	await sheet.getByRole('tab', { name: 'Page' }).click();

	await expect(sheet.getByText('Starter templates', { exact: true })).toBeVisible();
	const rows = ['Watch list', 'Workout log', 'Dev tracker'].map((name) =>
		sheet.getByRole('button', { name: new RegExp(`^${name}`) }),
	);
	for (const [i, row] of rows.entries()) {
		await expect(row).toBeVisible();
		await expect(row).toContainText(['gallery', 'table + calendar', 'board'][i] as string);
		const box = await row.boundingBox();
		expect(box, `row ${i}`).not.toBeNull();
		expect(Math.round(box!.height), `row ${i}`).toBeGreaterThanOrEqual(48);
	}
	const close = sheet.getByRole('button', { name: 'Close' });
	const closeBox = await close.boundingBox();
	expect(closeBox).not.toBeNull();
	expect(Math.round(closeBox!.width)).toBeGreaterThanOrEqual(48);
	expect(Math.round(closeBox!.height)).toBeGreaterThanOrEqual(48);

	await expectTargets48(page);
	await noDesktopHints(page);

	// Back closes the sheet before the page
	await page.goBack();
	await expect(sheet).toBeHidden();
	expect(new URL(page.url()).pathname).toBe('/today');

	// one row creates its page and opens it; the one-time hint and no desktop wording show there
	await bottomBar(page).getByRole('button', { name: 'Add' }).click();
	await page.getByRole('dialog', { name: 'Add' }).getByRole('tab', { name: 'Page' }).click();
	await page
		.getByRole('dialog', { name: 'Add' })
		.getByRole('button', { name: /^Workout log/ })
		.click();
	await expect(page).toHaveURL(/\/pages\/[^/]+$/);
	await expect(page.getByLabel('Page title')).toHaveValue('Workout log');
	await expect(page.getByText(HINT)).toBeVisible();
	await noDesktopHints(page);
});
