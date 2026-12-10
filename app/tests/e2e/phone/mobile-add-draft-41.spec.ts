import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers';

test.describe.configure({ mode: 'serial' });
let page: Page;

test.beforeAll(async ({ browser }) => {
	const ctx = await browser.newContext({
		viewport: { width: 412, height: 915 },
		hasTouch: true,
		isMobile: true,
	});
	page = await ctx.newPage();
	await signIn(page);
});
test.afterAll(async () => {
	await page.context().close();
});

test('#610: mobile Add draft survives close and reload, and Clear empties it', async () => {
	const openBtn = page.locator('nav.mbar button.add');
	await page.goto('/today');
	await openBtn.click();
	await page.locator('.iw .in').first().fill('Dentist tomorrow 3pm');
	await page.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(page.getByRole('dialog')).toBeHidden();

	await page.reload();
	await openBtn.click();
	await expect(page.locator('.iw .in').first()).toHaveValue('Dentist tomorrow 3pm');

	await page.getByRole('button', { name: 'Clear', exact: true }).click();
	await expect(page.locator('.iw .in').first()).toHaveValue('');
	await page.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(page.getByRole('dialog')).toBeHidden();

	// Quick note tab draft + Clear
	await openBtn.click();
	await page.getByRole('tab', { name: 'Quick note' }).click();
	await page.getByLabel('Note').fill('Remember milk');
	await page.getByRole('button', { name: 'Close', exact: true }).click();
	await page.reload();
	await openBtn.click();
	await page.getByRole('tab', { name: 'Quick note' }).click();
	await expect(page.getByLabel('Note')).toHaveValue('Remember milk');
	await page.getByRole('button', { name: 'Clear', exact: true }).click();
	await expect(page.getByLabel('Note')).toHaveValue('');
});
