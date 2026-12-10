import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers';

test.describe.configure({ mode: 'serial' });
let page: Page;

test.beforeAll(async ({ browser }) => {
	const ctx = await browser.newContext({
		viewport: { width: 320, height: 640 },
		hasTouch: true,
		isMobile: true,
	});
	page = await ctx.newPage();
	await signIn(page);
});
test.afterAll(async () => {
	await page.context().close();
});

test('#586: quick-add placeholder guide is not vertically clipped at 200% font scale', async () => {
	await page.goto('/today');
	await page.addStyleTag({ content: 'html { font-size: 32px !important; }' });
	await page.locator('nav.mbar button.add').click();
	const ghost = page.locator('.iw .ghost').first();
	await expect(ghost).toBeVisible();
	const { ch, sh } = await ghost.evaluate((el) => ({ ch: el.clientHeight, sh: el.scrollHeight }));
	expect(sh).toBeLessThanOrEqual(ch + 2);
});

test('#581: login Show password label is at least 48 dp on phone', async () => {
	await page.context().clearCookies();
	await page.goto('/login');
	const box = await page.locator('.showpw').boundingBox();
	expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
});
