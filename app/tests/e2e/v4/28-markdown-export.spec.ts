// Card 28 (D-V4-44, D-V4-49, DESIGN §2.6, board D-P5): Markdown export on desktop — the Page ⋯ row in its own
// group before Import/Archive, a downloaded .md with the block mapping and no title line, the subtree file, and
// the offline/error states.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const PW = 'good pass phrase';
// flow.spec.ts ends by resetting jeremy's password; a lone run has the setup password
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
			return { s: r.status, j: (await r.json().catch(() => null)) as Record<string, unknown> | null };
		},
		[m, p, b] as const,
	);
const stamp = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
async function mkPage(
	page: Page,
	title: string,
	content: unknown[] = [p('hello')],
	parentId: string | null = null,
) {
	const r = await api(page, 'POST', '/api/pages', { parentId, title });
	expect(r.s).toBe(201);
	const id = (r.j as { page: { id: string } }).page.id;
	expect((await api(page, 'PATCH', `/api/pages/${id}`, { doc: { type: 'doc', content } })).s).toBe(200);
	return id;
}
const menu = (page: Page) => page.locator('.pagev .bar').getByRole('button', { name: 'Page menu' });
const exportRow = (page: Page) => page.getByRole('menuitem', { name: /^Export / });
async function download(page: Page, name: RegExp) {
	const [dl] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('menuitem', { name }).click(),
	]);
	const path = await dl.path();
	expect(path).toBeTruthy();
	return { name: dl.suggestedFilename(), body: readFileSync(path as string, 'utf8') };
}

test.beforeEach(async ({ page }) => {
	await signIn(page);
});

test('C1/C2 the Page ⋯ row sits in its own group before Import/Archive and downloads <title>.md without a # title', async ({
	page,
}) => {
	const title = `Export me ${stamp()}`;
	const id = await mkPage(page, title, [
		p('Hello export'),
		{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Sub' }] },
		{
			type: 'bulletList',
			content: [
				{
					type: 'listItem',
					content: [
						p('one'),
						{ type: 'bulletList', content: [{ type: 'listItem', content: [p('nested')] }] },
					],
				},
			],
		},
	]);
	await page.goto(`/pages/${id}`);
	await menu(page).click();
	const rows = await page.getByRole('menuitem').allInnerTexts();
	const at = (name: RegExp) => rows.findIndex((r) => name.test(r.trim()));
	expect(at(/^Export /)).toBeGreaterThan(at(/^Copy link$/));
	expect(at(/^Export /)).toBeLessThan(at(/^Import Markdown/));
	expect(at(/^Export /)).toBeLessThan(at(/^Archive$/));
	// the response headers + the file
	const resP = page.waitForResponse(
		(r) => r.request().method() === 'GET' && new URL(r.url()).pathname.endsWith('/export'),
	);
	const file = await download(page, /^Export /);
	const res = await resP;
	expect(res.status()).toBe(200);
	expect(res.headers()['content-type']).toBe('text/markdown; charset=utf-8');
	expect(res.headers()['content-disposition']).toContain('attachment');
	expect(file.name).toBe(`${title}.md`);
	expect(file.body).toContain('Hello export');
	expect(file.body).toContain('## Sub');
	expect(file.body).toContain('- one');
	expect(file.body).not.toContain(`# ${title}`); // no title line: the file name carries it
	expect(file.body).not.toContain('"type"'); // no raw JSON
});

test('C1/C5 a page with a child reads Export with sub-pages (.md) and downloads one parent-first file', async ({
	page,
}) => {
	const title = `Parent ${stamp()}`;
	const root = await mkPage(page, title, [p('parent body')]);
	const child = await mkPage(page, `Child ${stamp()}`, [p('child body')], root);
	const grand = await mkPage(page, `Grand ${stamp()}`, [p('grand body')], child);
	await page.goto(`/pages/${root}`);
	await menu(page).click();
	await expect(exportRow(page)).toHaveText('Export with sub-pages (.md)');
	const file = await download(page, /^Export with sub-pages/);
	expect(file.body.indexOf(`# ${title}`)).toBeGreaterThanOrEqual(0);
	const childTitle = (await api(page, 'GET', `/api/pages/${child}`)).j as { page: { title: string } };
	const grandTitle = (await api(page, 'GET', `/api/pages/${grand}`)).j as { page: { title: string } };
	const order = [
		file.body.indexOf(`# ${title}`),
		file.body.indexOf(`# ${childTitle.page.title}`),
		file.body.indexOf(`# ${grandTitle.page.title}`),
	];
	expect(order.every((i) => i >= 0)).toBe(true);
	expect([...order].sort((a, b) => a - b)).toEqual(order); // parent before child before grandchild
	expect(file.body).toContain('parent body');
	expect(file.body).toContain('child body');
	expect(file.body).toContain('grand body');
});

test('C10 offline disables the row with the helper; an empty page still downloads', async ({ page }) => {
	const empty = await mkPage(page, `Empty export ${stamp()}`, []);
	await page.goto(`/pages/${empty}`);
	await menu(page).click();
	await page.context().setOffline(true);
	await expect(page.getByRole('menu').getByText("You're offline")).toBeVisible();
	await expect(exportRow(page)).toBeDisabled();
	await page.context().setOffline(false);
	const file = await download(page, /^Export /);
	expect(file.body).toBe(''); // no title line, no blocks
});

test.describe('route-mocked states', () => {
	test.use({ serviceWorkers: 'block' });

	test('C8 a server failure shows the error toast and downloads nothing', async ({ page }) => {
		const id = await mkPage(page, `Broken export ${stamp()}`);
		await page.route('**/api/pages/*/export*', (route) =>
			route.fulfill({
				status: 500,
				contentType: 'application/json',
				body: '{"error":{"code":"boom","message":"Disk full"}}',
			}),
		);
		let downloads = 0;
		page.on('download', () => downloads++);
		await page.goto(`/pages/${id}`);
		await menu(page).click();
		await exportRow(page).click();
		await expect(page.getByRole('alert')).toContainText('Disk full');
		await page.waitForTimeout(300);
		expect(downloads).toBe(0);
	});
});
