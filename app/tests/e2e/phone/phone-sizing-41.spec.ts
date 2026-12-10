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

test('#586: quick-add placeholder guide aligns vertically with typed text and is not clipped at 200% font scale', async () => {
	await page.goto('/today');
	await page.locator('nav.mbar button.add').click();
	const input = page.locator('.iw .in').first();
	const ghost = page.locator('.iw .ghost').first();
	await input.fill('Dentist ');
	await expect(ghost).toBeVisible();
	// check ghost text vertical centre matches input vertical centre within 1.5px
	const diff = await page.evaluate(() => {
		const inp = document.querySelector('.iw .in') as HTMLElement;
		const typed = document.querySelector('.iw .ghost .typed') as HTMLElement;
		const ir = inp.getBoundingClientRect();
		const tr = typed.getBoundingClientRect();
		return Math.abs(ir.top + ir.height / 2 - (tr.top + tr.height / 2));
	});
	expect(diff).toBeLessThanOrEqual(1.5);
	await page.addStyleTag({ content: 'html { font-size: 32px !important; }' });
	const { ch, sh } = await ghost.evaluate((el) => ({ ch: el.clientHeight, sh: el.scrollHeight }));
	expect(sh).toBeLessThanOrEqual(ch + 2);
});

test('#634: page editor toolbar toggles left/right scroll shadows at 320px', async () => {
	const id = await page.evaluate(async () => {
		const r = await fetch('/api/pages', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ title: 'Toolbar320Test' }),
		});
		return ((await r.json()) as { page: { id: string } }).page.id;
	});
	await page.goto(`/pages/${id}`);
	await page.locator('.pm').click();
	const tools = page.locator('.tools.typing');
	await expect(tools).toBeVisible();
	await expect(tools).toHaveClass(/fade-r/);
	await expect(tools).not.toHaveClass(/fade-l/);
	await tools.evaluate((el) => {
		el.scrollLeft = el.scrollWidth;
		el.dispatchEvent(new Event('scroll'));
	});
	await expect(tools).toHaveClass(/fade-l/);
	await expect(tools).not.toHaveClass(/fade-r/);
});

test('#581: login Show password label is at least 48 dp on phone', async () => {
	await page.context().clearCookies();
	await page.goto('/login');
	const box = await page.locator('.showpw').boundingBox();
	expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
});
