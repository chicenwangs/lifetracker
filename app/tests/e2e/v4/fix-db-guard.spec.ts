// Owner bug (v4 review 2026-12-01): a click inside a database block node-selected it, and the next key
// (Backspace, Delete, a letter) replaced the whole block; autosave then stored the page without it.
// Now only the block menu's Delete (or undo/redo) may remove a database from a page.
import { expect, test, type Page } from '@playwright/test';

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
		for (const pw of PASSWORDS) {
			await page.fill('#u', 'jeremy');
			await page.fill('#p', pw);
			await page.click('button[type=submit]');
			await page.waitForURL((u) => !/^\/(login|setup)/.test(u.pathname), { timeout: 5000 }).catch(() => {});
			if (!page.url().includes('/login')) break;
		}
	}
	await expect(page).not.toHaveURL(/\/(setup|login)/);
	const skip = page.getByRole('button', { name: 'Skip tour' });
	await skip.waitFor({ state: 'visible', timeout: 1000 }).catch(() => {});
	if (await skip.isVisible().catch(() => false)) await skip.click();
}

const api = (page: Page, m: string, p: string, b?: unknown) =>
	page.evaluate(
		async ([m, p, b]) => {
			const r = await fetch(p as string, {
				method: m as string,
				headers: b ? { 'content-type': 'application/json' } : undefined,
				body: b ? JSON.stringify(b) : undefined,
			});
			return {
				s: r.status,
				j: (await r.json().catch(() => null)) as { page: { id: string; doc: unknown } } | null,
			};
		},
		[m, p, b] as const,
	);

/** a page whose body is one paragraph and one database block */
async function pageWithDatabase(page: Page) {
	const made = await api(page, 'POST', '/api/pages', { title: `DB guard ${Date.now()}`, parentId: null });
	const pageId = made.j?.page.id as string;
	await page.goto(`/pages/${pageId}`);
	await page.locator('.pm').click();
	await page.keyboard.type('Intro');
	await page.keyboard.press('Enter');
	await page.keyboard.type('/database');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('button', { name: 'New record' }).first()).toBeVisible();
	return pageId;
}
const savedHasDb = async (page: Page, id: string) =>
	JSON.stringify((await api(page, 'GET', `/api/pages/${id}`)).j?.page.doc).includes('"database"');

test.beforeEach(async ({ page }) => signIn(page));

test('keys after a click inside the database never remove it', async ({ page }) => {
	const id = await pageWithDatabase(page);
	const block = page.locator('.pm > div[contenteditable=false]').first();
	const box = (await block.boundingBox())!;
	for (const key of ['Backspace', 'Delete', 'x', 'Enter', 'Control+a', 'Backspace']) {
		// empty space at the block's right edge, then the key the owner hit
		await page.mouse.click(box.x + box.width - 4, box.y + 6);
		await page.keyboard.press(key);
	}
	await page.mouse.click(box.x + box.width - 4, box.y + 6, { clickCount: 3 });
	await page.keyboard.type('awawawa');
	await expect.poll(() => savedHasDb(page, id), { timeout: 5000 }).toBe(true);
	await page.reload();
	await expect(page.getByRole('button', { name: 'New record' }).first()).toBeVisible();
	expect(await savedHasDb(page, id)).toBe(true);
});

test('the block menu removes it after a confirm, and Cancel keeps it', async ({ page }) => {
	const id = await pageWithDatabase(page);
	const handle = page.getByRole('button', { name: /^Move or edit/ }).nth(1);
	await page.locator('.pm > div[contenteditable=false]').first().hover();
	await handle.click();
	await page.getByRole('menuitem', { name: 'Delete' }).click();
	await page.getByRole('button', { name: 'Cancel' }).click();
	await expect(page.getByRole('button', { name: 'New record' }).first()).toBeVisible();

	await page.locator('.pm > div[contenteditable=false]').first().hover();
	await handle.click();
	await page.getByRole('menuitem', { name: 'Delete' }).click();
	await page.getByRole('button', { name: 'Remove' }).click();
	await expect(page.getByRole('button', { name: 'New record' })).toHaveCount(0);
	await expect.poll(() => savedHasDb(page, id), { timeout: 5000 }).toBe(false);
});
