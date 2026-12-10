import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../phone/helpers';

test.describe.configure({ mode: 'serial' });
let page: Page;

test.beforeAll(async ({ browser }) => {
	const ctx = await browser.newContext({ viewport: { width: 720, height: 900 } });
	page = await ctx.newPage();
	await signIn(page);
});
test.afterAll(async () => {
	await page.context().close();
});

test('#614: header stays on a single row at 720x900 with Search text visible and no horizontal overflow', async () => {
	await page.goto('/today');
	const hdr = page.locator('header.hdr');
	await expect(hdr).toBeVisible();
	await expect(hdr.getByRole('button', { name: /Search/ })).toContainText('Search');
	const m = await hdr.evaluate((el) => ({
		h: Math.round(el.getBoundingClientRect().height),
		sw: el.scrollWidth,
		docSw: document.documentElement.scrollWidth,
	}));
	expect(m.h).toBeLessThanOrEqual(72);
	expect(m.sw).toBeLessThanOrEqual(720);
	expect(m.docSw).toBeLessThanOrEqual(720);
});
