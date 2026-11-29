// Card 21 (DESIGN §2.10, D-V4-33): the Local graph on a phone — a full-screen sheet with 48 dp controls, Back
// closes it before the page, no desktop wording, and no sigma "Container has no width" error.
import { expect, test, type Page } from '@playwright/test';
import { nodePoints } from '../graph-dots';
import { expectTargets48, noDesktopHints, signIn } from './helpers';

const stamp = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const api = (page: Page, m: string, p: string, b?: unknown) =>
	page.evaluate(
		async ([m, p, b]) => {
			const r = await fetch(p as string, {
				method: m as string,
				headers: { 'content-type': 'application/json' },
				body: b ? JSON.stringify(b) : undefined,
			});
			return { s: r.status, j: await r.json().catch(() => null) };
		},
		[m, p, b] as const,
	);
async function mkPage(page: Page, title: string) {
	const r = await api(page, 'POST', '/api/pages', { title });
	expect(r.s).toBe(201);
	return (r.j as { page: { id: string } }).page.id;
}
async function linkPage(page: Page, source: string, ...targets: string[]) {
	const doc = {
		type: 'doc',
		content: targets.map((pageId) => ({
			type: 'paragraph',
			content: [{ type: 'pageLink', attrs: { pageId } }],
		})),
	};
	expect((await api(page, 'PATCH', `/api/pages/${source}`, { doc })).s).toBe(200);
}
async function openLocal(page: Page) {
	await page.getByRole('button', { name: 'Page menu' }).click();
	await page.getByRole('menuitem', { name: 'Local graph' }).click();
	return page.getByRole('dialog', { name: /^Links around/ });
}

test.beforeEach(async ({ page }) => {
	await signIn(page);
});

test('C2 C10 the sheet is full-screen with 48 dp controls and one tap on a node opens its page', async ({
	page,
}) => {
	const tag = stamp();
	const target = await mkPage(page, `Local phone ${tag}`);
	const one = await mkPage(page, `Local phone one ${tag}`);
	const two = await mkPage(page, `Local phone two ${tag}`);
	await linkPage(page, one, target);
	await linkPage(page, two, target);
	await page.goto(`/pages/${target}`);
	await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light')); // dot decoder reads light ink
	const dlg = await openLocal(page);
	await expect(dlg).toBeVisible();
	const box = (await dlg.boundingBox())!;
	const vp = page.viewportSize()!;
	expect(Math.round(box.x)).toBe(0);
	expect(Math.round(box.y)).toBe(0);
	expect(Math.round(box.width)).toBe(vp.width);
	expect(Math.round(box.height)).toBe(vp.height);
	await expect(dlg.locator('h2')).toHaveText(`Links around Local phone ${tag}`);
	await expect(page.locator('.lg-nodes li')).toHaveCount(3);
	await expect(page.getByRole('button', { name: 'Depth 2' })).toHaveAttribute('aria-pressed', 'true');
	await page.getByRole('button', { name: 'Depth 1' }).click();
	await expect(page.locator('.lg-nodes li')).toHaveCount(3); // both are one hop
	await expectTargets48(page);
	await noDesktopHints(page);
	// tapping a drawn neighbour node opens that page and closes the sheet
	const dots = await nodePoints(page, dlg.locator('.canvas'));
	expect(dots.length, 'three node dots drawn').toBeGreaterThanOrEqual(3);
	await page.touchscreen.tap(dots[1]!.x, dots[1]!.y);
	await expect(page).toHaveURL(new RegExp(`/pages/(${one}|${two})$`));
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('C10 Back closes the sheet before the page', async ({ page }) => {
	const tag = stamp();
	const target = await mkPage(page, `Local phone back ${tag}`);
	const src = await mkPage(page, `Local phone back src ${tag}`);
	await linkPage(page, src, target);
	await page.goto(`/pages/${target}`);
	await expect(await openLocal(page)).toBeVisible();
	await page.goBack();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page).toHaveURL(new RegExp(`/pages/${target}$`));
});

test('C7 the dialog and /pages/graph create sigma without the "no width" console error', async ({ page }) => {
	const errs: string[] = [];
	page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
	page.on('pageerror', (e) => errs.push(e.message));
	const clean = () => expect(errs.filter((e) => /sigma|container has no width/i.test(e))).toEqual([]);
	const tag = stamp();
	const target = await mkPage(page, `Local phone sigma ${tag}`);
	const src = await mkPage(page, `Local phone sigma src ${tag}`);
	await linkPage(page, src, target);
	await page.goto(`/pages/${target}`);
	const dlg = await openLocal(page);
	await expect(dlg.locator('canvas')).toHaveCount(1);
	await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
	// list first at 412 px; landscape opens the canvas directly (both must stay clean)
	await page.goto('/pages/graph');
	const show = page.getByRole('button', { name: 'Show graph' });
	if (await show.isVisible().catch(() => false)) await show.click();
	await expect(page.locator('.canvas canvas').first()).toBeVisible();
	clean();
});
