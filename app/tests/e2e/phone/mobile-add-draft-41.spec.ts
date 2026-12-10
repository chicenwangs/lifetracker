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
	await page.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(page.getByRole('dialog')).toBeHidden();
});

test('#610: saving a Quick note online or offline clears the draft so Add opens empty next time', async () => {
	const openBtn = page.locator('nav.mbar button.add');
	await page.goto('/today');

	// Online save must remove the saved note draft before the sheet closes
	await openBtn.click();
	await page.getByRole('tab', { name: 'Quick note' }).click();
	await page.getByLabel('Note').fill('Saved online draft check');
	await page.getByRole('button', { name: 'Save note', exact: true }).click();
	await expect(page.getByRole('dialog')).toBeHidden();

	await openBtn.click();
	await page.getByRole('tab', { name: 'Quick note' }).click();
	await expect(page.getByLabel('Note')).toHaveValue('');
	await expect(page.getByRole('button', { name: 'Save note', exact: true })).toBeDisabled();

	// Offline save ("Waiting to sync") must also remove the saved note draft
	await page.getByLabel('Note').fill('Saved offline draft check');
	await page.context().setOffline(true);
	try {
		await page.getByRole('button', { name: 'Save note', exact: true }).click();
		await expect(page.locator('.toast')).toContainText('Waiting to sync');
		await expect(page.getByRole('dialog')).toBeHidden();
	} finally {
		await page.context().setOffline(false);
	}

	await openBtn.click();
	await page.getByRole('tab', { name: 'Quick note' }).click();
	await expect(page.getByLabel('Note')).toHaveValue('');
	await expect(page.getByRole('button', { name: 'Save note', exact: true })).toBeDisabled();
	await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
	await expect(page.getByRole('dialog')).toBeHidden();
});
