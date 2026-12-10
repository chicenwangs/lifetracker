// v4.1.0 easy list: settings forms and limits (#601 double click, #631 failed checkbox save, #638 copy link).
import { expect, test, type Page } from '@playwright/test';
import { tryLogin } from '../signin';

const PW = 'good pass phrase';
const PASSWORDS = [PW, 'reset pass phrase 1'];

async function signIn(page: Page) {
	await page.goto('/');
	if (page.url().endsWith('/setup')) {
		await page.fill('#tk', 'e2e-setup-token-long-enough');
		await page.fill('#p', PW);
		await page.fill('#cp', PW);
		await page.click('button[type=submit]');
	} else if (page.url().includes('/login')) {
		for (const pw of PASSWORDS) if (await tryLogin(page, pw)) break;
	}
	await expect(page).not.toHaveURL(/\/(setup|login)/);
	const skip = page.getByRole('button', { name: 'Skip tour' });
	await skip.waitFor({ state: 'visible', timeout: 1000 }).catch(() => {});
	if (await skip.isVisible().catch(() => false)) await skip.click();
}

test('#601 a double click on Make a code makes one code', async ({ page }) => {
	await signIn(page);
	await page.goto('/settings/sharing');
	const rows = page.locator('form[action="?/cancel"]');
	const before = await rows.count();
	await page.getByRole('button', { name: /Make a code/ }).dblclick();
	await expect(page.getByRole('button', { name: 'Make a code' })).toBeEnabled();
	await expect.poll(() => rows.count(), { timeout: 10_000 }).toBe(before + 1);
});

test('#631 a failed reminder-kind save puts the checkbox back', async ({ page }) => {
	await signIn(page);
	await page.goto('/settings/notifications');
	const box = page.getByLabel('Keep notes');
	const before = await box.isChecked();
	await page.context().setOffline(true);
	await box.click();
	await expect(page.locator('.toast').first()).toContainText(/offline|not saved/i);
	await expect(box).toBeChecked({ checked: before });
	await page.context().setOffline(false);
});

test('#638 Copy link does not claim success when the clipboard is denied', async ({ page }) => {
	await signIn(page);
	const id = await page.evaluate(async () => {
		const r = await fetch('/api/pages', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ title: 'Clipboard probe' }),
		});
		return ((await r.json()) as { page: { id: string } }).page.id;
	});
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await page.goto(`/pages/${id}`);
	await page.evaluate(() => {
		navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
	});
	await page.getByRole('button', { name: 'Page menu' }).click();
	await page.getByRole('menuitem', { name: 'Copy link' }).click();
	await expect(page.locator('.toast').first()).toContainText(/Couldn't copy/);
	expect(errors).toEqual([]); // the rejection is handled
	await page.evaluate(async (id) => {
		await fetch(`/api/pages/${id}`, { method: 'DELETE' });
	}, id);
});
