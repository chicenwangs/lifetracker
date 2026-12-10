// v4.1.0 easy list: pages fixes (#545 title focus, #582 menu Escape, #583 icon focus, #584 file inputs).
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

const mkPage = (page: Page) =>
	page.evaluate(async () => {
		const r = await fetch('/api/pages', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ title: 'Pages 41 probe' }),
		});
		return ((await r.json()) as { page: { id: string } }).page.id;
	});
const dropPage = (page: Page, id: string) =>
	page.evaluate(async (id) => {
		await fetch(`/api/pages/${id}`, { method: 'DELETE' });
	}, id);

test('#545 a new page opens with the title focused; Enter goes into the editor', async ({ page }) => {
	await signIn(page);
	await page.goto('/pages');
	await page.getByRole('button', { name: 'New page', exact: true }).first().click();
	await expect(page).toHaveURL(/\/pages\/pg/);
	const id = page.url().split('/pages/')[1]!.split(/[?#]/)[0]!;
	try {
		const title = page.getByLabel('Page title');
		await expect(title).toBeFocused();
		await title.fill('Focus probe');
		await title.press('Enter');
		await expect(page.getByLabel('Page content')).toBeFocused();
	} finally {
		await dropPage(page, id);
	}
});

test('#582 the page menu closes on Escape and returns focus', async ({ page }) => {
	await signIn(page);
	const id = await mkPage(page);
	try {
		await page.goto(`/pages/${id}`);
		const btn = page.getByRole('button', { name: 'Page menu' });
		await btn.click();
		await expect(page.getByRole('menu')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('menu')).toBeHidden();
		await expect(btn).toBeFocused();
	} finally {
		await dropPage(page, id);
	}
});

test('#583 picking an icon keeps focus on the icon button', async ({ page }) => {
	await signIn(page);
	const id = await mkPage(page);
	try {
		await page.goto(`/pages/${id}`);
		await page.getByRole('button', { name: 'Add icon' }).click();
		const dlg = page.getByRole('dialog', { name: 'Icon' });
		await dlg.getByRole('group', { name: 'Emoji' }).getByRole('button').first().click();
		await expect(page.locator('.iconbtn').first()).toBeFocused();
	} finally {
		await dropPage(page, id);
	}
});

test('#584 the hidden file inputs are not Tab stops', async ({ page }) => {
	await signIn(page);
	const id = await mkPage(page);
	try {
		await page.goto(`/pages/${id}`);
		// both 1x1 file inputs: the visible triggers are the buttons, so they leave the tab order
		await expect(page.getByLabel('Insert image or file')).toHaveAttribute('tabindex', '-1');
		await expect(page.getByLabel('Cover image')).toHaveAttribute('tabindex', '-1');
		for (let i = 0; i < 40; i++) {
			await page.keyboard.press('Tab');
			expect(await page.evaluate(() => document.activeElement?.getAttribute('type'))).not.toBe('file');
		}
	} finally {
		await dropPage(page, id);
	}
});
