// Blind tests for card 27 on phone, from C11: the preview is a full-screen sheet, Put under / both buttons / every
// tree row are at least 48 dp, Back closes the sheet before the page, and no Ctrl / Click / Esc wording is visible
// or read out; C12's offline state (the file input disabled with "You're offline", nothing queued). Runs in both
// phone projects (portrait + landscape). No builder test was opened.
import { expect, test, type Page } from '@playwright/test';
import { expectTargets48, noDesktopHints, signIn } from './helpers';

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

test.describe.configure({ mode: 'serial' });

let page: Page;
const made = new Set<string>();

test.beforeAll(async ({ browser }, info) => {
	const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = info.project.use;
	page = await (
		await browser.newContext({ viewport, isMobile, hasTouch, userAgent, deviceScaleFactor })
	).newPage();
	await signIn(page);
});

test.afterAll(() => page.context().close());

test.afterEach(async () => {
	for (const id of [...made])
		await page.evaluate((i) => fetch(`/api/pages/${i}`, { method: 'DELETE' }), id).catch(() => {});
	made.clear();
});

async function createPage(title: string): Promise<string> {
	const id = await page.evaluate(async (t) => {
		const r = await fetch('/api/pages', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ title: t }),
		});
		return ((await r.json()) as { page: { id: string } }).page.id;
	}, title);
	made.add(id);
	return id;
}

/** page ⋯ › Import Markdown… (the page actions open as a sheet on phone too) */
async function openImport() {
	await page.getByRole('button', { name: 'Page menu' }).click();
	const actions = page.getByRole('dialog', { name: 'Page actions' });
	await expect(actions).toBeVisible();
	await actions.getByRole('menuitem', { name: 'Import Markdown…' }).click();
	const sheet = page.getByRole('dialog', { name: 'Import Markdown' });
	await expect(sheet).toBeVisible();
	return sheet;
}

test('C11 phone: the preview is a full-screen sheet with Put under, both buttons and every tree row at >= 48 dp, Back closes it before the page, and no desktop wording shows', async () => {
	const host = await createPage(`Blind27p host ${uniq()}`);
	const file = `Blind27p sheet ${uniq()}`;
	await page.goto(`/pages/${host}`);
	const sheet = await openImport();
	await sheet.getByLabel('Markdown file').setInputFiles({
		name: `${file}.md`,
		mimeType: 'text/markdown',
		buffer: Buffer.from(['Intro', '', '# Blind27p child', '', 'child body'].join('\n')),
	});
	await expect(sheet.getByText('Will create 2 pages')).toBeVisible();

	// full screen: the sheet opens at its full height (92 dvh) and is flush at the bottom
	const box = await sheet.boundingBox();
	const vp = page.viewportSize();
	expect(box).not.toBeNull();
	expect(vp).not.toBeNull();
	expect(Math.round(box!.height), 'full-screen sheet height').toBeGreaterThanOrEqual(
		Math.round(vp!.height * 0.85),
	);
	expect(Math.round(box!.width), 'full-screen sheet width').toBeGreaterThanOrEqual(
		Math.min(vp!.width, 640) - 1,
	);

	const rows = sheet.getByLabel('Pages to create').locator('.tline');
	await expect(rows).toHaveCount(2);
	await expect(rows.nth(0)).toHaveText(`📄 ${file}`);
	await expect(rows.nth(1)).toHaveText('📄 Blind27p child');
	for (const row of await rows.all()) {
		const b = await row.boundingBox();
		expect(b, await row.innerText()).not.toBeNull();
		expect(Math.round(b!.height), `tree row ${await row.innerText()}`).toBeGreaterThanOrEqual(48);
	}

	const put = sheet.getByLabel('Put under');
	await expect(put).toHaveValue(host);
	const cancel = sheet.getByRole('button', { name: 'Cancel' });
	const go = sheet.getByRole('button', { name: 'Import 2 pages' });
	for (const el of [put, cancel, go]) {
		const b = await el.boundingBox();
		expect(b).not.toBeNull();
		expect(Math.round(b!.height)).toBeGreaterThanOrEqual(48);
		expect(Math.round(b!.width)).toBeGreaterThanOrEqual(48);
	}

	await expectTargets48(page);
	await noDesktopHints(page);

	// Back closes the sheet before the page
	await page.goBack();
	await expect(sheet).toBeHidden();
	expect(new URL(page.url()).pathname).toBe(`/pages/${host}`);
	await expect(page.getByLabel('Page title')).toBeVisible();
	await noDesktopHints(page);
});

test('C11 phone offline: the file input is disabled with "You\'re offline" and nothing is queued', async () => {
	const host = await createPage(`Blind27p offline ${uniq()}`);
	await page.goto(`/pages/${host}`);
	await page.context().setOffline(true);
	try {
		const sheet = await openImport();
		await expect(sheet.getByText("You're offline")).toBeVisible();
		await expect(sheet.getByLabel('Markdown file')).toBeDisabled();
		const queues = await page.evaluate(() => [
			localStorage.getItem('lt_keep_queue'),
			localStorage.getItem('lt_action_queue'),
		]);
		expect(queues.map((q) => JSON.parse(q ?? '[]').length)).toEqual([0, 0]);
	} finally {
		await page.context().setOffline(false);
	}
});
