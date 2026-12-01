// Card 23 (D-V4-35, DESIGN §2.7, §0, board M-DB1): the board on the phone — one column at a time with a chips
// row, swipe between columns (peers, not the tabs), long press picks a card up and a column chip drops it,
// card ⋯ opens the shared sheet with Move to, every chip/card/⋯ is 48 dp, no desktop hints, Back closes the sheet.
import { expect, test, type BrowserContextOptions, type Page } from '@playwright/test';
import { HINTS, expectTargets48, longPress, noDesktopHints, setHints, signIn, swipe } from './helpers';

const stamp = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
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
const OPTIONS = [
	{ id: 'o0', label: 'Backlog', color: 'work' },
	{ id: 'o1', label: 'Doing', color: 'hobby' },
	{ id: 'o2', label: 'Done', color: 'event' },
];
const tab = (page: Page, name: string) => page.getByRole('tab', { name });
const chips = (page: Page) => page.getByRole('tablist', { name: 'Board columns' });
const toast = (page: Page, text: string | RegExp) =>
	page.getByRole('status').filter({ hasText: text }).first();

test.describe.configure({ mode: 'serial' });
let page: Page;
let device: BrowserContextOptions;
let dbId = '';
let pageId = '';
let status = '';

const rows = async () =>
	(
		(await api(page, 'GET', `/api/databases/${dbId}?limit=500`)).j as {
			database: { rows: { id: string; values: Record<string, unknown> }[] };
		}
	).database.rows;

async function openBoard() {
	await page.goto(`/pages/${pageId}`);
	await tab(page, 'Board').click();
	await expect(page.locator('.col.on')).toHaveAttribute('data-column', 'Backlog');
}

test.beforeAll(async ({ browser }, info) => {
	const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = info.project.use;
	device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
	page = await (
		await browser.newContext({ viewport, isMobile, hasTouch, userAgent, deviceScaleFactor })
	).newPage();
	await signIn(page);
	const r = await api(page, 'POST', '/api/databases', { title: `Phone board ${stamp()}` });
	const db = (r.j as { database: { id: string; pageId: string } }).database;
	dbId = db.id;
	pageId = db.pageId;
	const g = await api(page, 'GET', `/api/databases/${dbId}`);
	const titleId = (g.j as { database: { props: { id: string }[] } }).database.props[0]?.id as string;
	const p = await api(page, 'POST', `/api/databases/${dbId}/properties`, {
		name: 'Status',
		type: 'select',
		config: { options: OPTIONS },
	});
	status = (p.j as { prop: { id: string } }).prop.id;
	for (const [t, s] of [
		['Phone A', 'o0'],
		['Phone B', 'o0'],
		['Phone C', 'o1'],
	] as const)
		await api(page, 'POST', `/api/databases/${dbId}/records`, {
			values: { [titleId]: t, [status]: s },
		});
	const v = await api(page, 'POST', `/api/databases/${dbId}/views`, { name: 'Board', type: 'board' });
	const viewId = (v.j as { view: { id: string } }).view.id;
	expect((await api(page, 'PATCH', `/api/database-views/${viewId}`, { config: { groupBy: status } })).s).toBe(
		200,
	);
});

test.afterAll(() => page.context().close());

test('C11 one column at a time with a chips row; swipe left/right between columns (peers only)', async () => {
	await openBoard();
	await expect(chips(page).getByRole('tab').first()).toBeVisible();
	expect(await chips(page).getByRole('tab').allInnerTexts()).toEqual([
		'Backlog 2',
		'Doing 1',
		'Done 0',
		'No value 0',
	]);
	await expect(page.locator('.col.on')).toHaveCount(1);
	await expect(page.locator('.col[data-column="Doing"]')).toBeHidden();
	await swipe(page, page.locator('.col.on'), 'left');
	await expect(chips(page).getByRole('tab', { name: 'Doing 1' })).toHaveAttribute('aria-selected', 'true');
	await expect(page.locator('.col.on')).toHaveAttribute('data-column', 'Doing');
	await expect(page.locator('.col.on article.card')).toHaveCount(1);
	// a peer swipe goes back; the view tabs never change
	await expect(tab(page, 'Board')).toHaveAttribute('aria-selected', 'true');
	await swipe(page, page.locator('.col.on'), 'right');
	await expect(page.locator('.col.on')).toHaveAttribute('data-column', 'Backlog');
	await expect(tab(page, 'Board')).toHaveAttribute('aria-selected', 'true');
});

test('C11 long press picks a card up; a column chip carries it there', async () => {
	await openBoard();
	const card = page.locator('.col.on article.card').first();
	await longPress(page, card.getByRole('button', { name: /^Open / }));
	await expect(page.getByRole('status').filter({ hasText: 'Moving' })).toBeVisible();
	await chips(page).getByRole('tab', { name: 'Doing 1' }).click();
	await expect(toast(page, 'Moved to Doing')).toBeVisible();
	await expect(chips(page).getByRole('tab', { name: 'Backlog 1' })).toBeVisible();
	await expect(chips(page).getByRole('tab', { name: 'Doing 2' })).toBeVisible();
	await expect(page.locator('.col.on')).toHaveAttribute('data-column', 'Doing');
	expect((await rows()).filter((r) => r.values[status] === 'o1')).toHaveLength(2);
});

test('C11 card ⋯ is a 48 dp sheet with Open · Move to <column> · Delete; Back closes it before the page', async () => {
	await openBoard();
	await page
		.locator('.col.on article.card')
		.first()
		.getByRole('button', { name: /^Card actions for / })
		.click();
	const sheet = page.getByRole('dialog', { name: /^Actions for / });
	await expect(sheet).toBeVisible();
	await expect(sheet.locator('.menu')).toHaveCount(0); // the shared BottomSheet, not the desktop popover
	await expect(sheet.getByRole('button', { name: 'Open' })).toBeVisible();
	await expect(sheet.getByRole('button', { name: 'Move to Doing' })).toBeVisible();
	await expect(sheet.getByRole('button', { name: 'Delete' })).toBeVisible();
	for (const row of await sheet.getByRole('button').all()) {
		const box = await row.boundingBox();
		expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(48);
	}
	await noDesktopHints(page);
	await page.goBack();
	await expect(sheet).toBeHidden();
	expect(new URL(page.url()).pathname).toBe(`/pages/${pageId}`);
	// the sheet path moves the card too, with the toast and the undo
	await page
		.locator('.col.on article.card')
		.first()
		.getByRole('button', { name: /^Card actions for / })
		.click();
	await page
		.getByRole('dialog', { name: /^Actions for / })
		.getByRole('button', { name: 'Move to Done' })
		.click();
	await expect(toast(page, 'Moved to Done')).toBeVisible();
	await expect(chips(page).getByRole('tab', { name: 'Done 1' })).toBeVisible();
	await toast(page, 'Moved to Done').getByRole('button', { name: 'Undo' }).click();
	await expect(chips(page).getByRole('tab', { name: 'Done 0' })).toBeVisible();
});

test('C11 holding ⋯ never leaves a card picked up; a column tap moves nothing', async () => {
	await openBoard();
	const before = await chips(page).getByRole('tab').allInnerTexts();
	const more = page
		.locator('.col.on article.card')
		.first()
		.getByRole('button', { name: /^Card actions for / });
	await longPress(page, more);
	const sheet = page.getByRole('dialog', { name: /^Actions for / });
	await expect(sheet).toBeVisible();
	await expect(page.getByText('Moving')).toHaveCount(0);
	await page.goBack();
	await expect(sheet).toHaveCount(0);
	// if the hold had picked the card up, this tap would move it to Done
	await chips(page).getByRole('tab', { name: /^Done/ }).click();
	expect(await chips(page).getByRole('tab').allInnerTexts()).toEqual(before);
});

test('C11 chips, cards and ⋯ are at least 48 dp and no desktop hint is shown or read out', async () => {
	await openBoard();
	await expectTargets48(page);
	await noDesktopHints(page);
	// the view settings reuse the 48 dp panel too
	await page.getByRole('button', { name: 'View settings' }).click();
	await expect(page.getByRole('group', { name: 'View settings' })).toBeVisible();
	await expectTargets48(page);
	await noDesktopHints(page);
});

test('C12 phone: a view-only share has no database write controls and its card sheet only opens', async ({
	browser,
}) => {
	// a second account, view share (invite only: the open route is capped per IP)
	await page.goto('/settings/users');
	await page.locator('input[name="open"][value="0"]').check();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Saved.')).toBeVisible();
	await page.getByRole('button', { name: 'Make invite code' }).click();
	const codeEl = page.locator('[role="status"] code').first();
	await expect(codeEl).toBeVisible();
	const code = (await codeEl.innerText()).trim();
	const username = `phb23${stamp()}`;
	const ctx = await browser.newContext({ ...device, baseURL: test.info().project.use.baseURL });
	const them = await ctx.newPage();
	try {
		await them.goto('/signup');
		await them.fill('#code', code);
		await them.fill('#nu', username);
		await them.fill('#dn', 'Phone board partner');
		await them.fill('#np', 'board partner phrase');
		await them.fill('#cp', 'board partner phrase');
		await them.getByRole('button', { name: 'Create account' }).click();
		await them.waitForURL((u) => u.pathname === '/');
		const skip = them.getByRole('button', { name: 'Skip tour' });
		await skip.waitFor({ state: 'visible', timeout: 2000 }).catch(() => {});
		if (await skip.isVisible().catch(() => false)) await skip.click();
		await setHints(them, HINTS);
		// a board owned by jeremy, shared with them read-only
		const made = await api(page, 'POST', '/api/databases', { title: `Phone shared ${stamp()}` });
		const { id: sdb, pageId: sp } = (made.j as { database: { id: string; pageId: string } }).database;
		const g = await api(page, 'GET', `/api/databases/${sdb}`);
		const titleId = (g.j as { database: { props: { id: string }[] } }).database.props[0]?.id as string;
		const st = await api(page, 'POST', `/api/databases/${sdb}/properties`, {
			name: 'Status',
			type: 'select',
			config: { options: OPTIONS },
		});
		const stId = (st.j as { prop: { id: string } }).prop.id;
		const opened = await api(page, 'POST', `/api/databases/${sdb}/records`, {
			values: { [titleId]: 'Phone opened', [stId]: 'o0' },
		});
		const openedId = (opened.j as { row: { id: string } }).row.id;
		await api(page, 'POST', `/api/databases/${sdb}/records`, {
			values: { [titleId]: 'Phone never', [stId]: 'o0' },
		});
		// the owner opens one record's page first: a view-only viewer cannot create one
		const rec = await api(page, 'POST', `/api/database-records/${openedId}/page`);
		const openedPage = (rec.j as { pageId: string }).pageId;
		expect(openedPage).toMatch(/^pg_/);
		const v = await api(page, 'POST', `/api/databases/${sdb}/views`, {
			name: 'Board',
			type: 'board',
		});
		const viewId = (v.j as { view: { id: string } }).view.id;
		expect((await api(page, 'PATCH', `/api/database-views/${viewId}`, { config: { groupBy: stId } })).s).toBe(
			200,
		);
		expect((await api(page, 'POST', `/api/shares/page/${sp}`, { username, permission: 'view' })).s).toBe(200);
		await them.goto(`/pages/${sp}`);
		const db = them.locator('section.dbv').first();
		await expect(db).toBeVisible();
		// no title edit, no view buttons, no record writes
		await expect(db.getByLabel('Database name')).toHaveCount(0);
		for (const name of ['+ Add view', 'Rename view', 'Delete view', 'New record']) {
			await expect(db.getByRole('button', { name, exact: true })).toHaveCount(0);
		}
		await db.getByRole('tab', { name: /Board/ }).click();
		await expect(them.locator('.board')).toBeVisible();
		await expect(them.getByRole('button', { name: '+ New' })).toHaveCount(0);
		const card = (t: string) => them.locator('.board article.card').filter({ hasText: t });
		// a record whose page was never opened: the sheet's Open is disabled (the route cannot create it)
		await card('Phone never').getByRole('button', { name: 'Card actions for Phone never' }).click();
		const neverSheet = them.getByRole('dialog', { name: 'Actions for Phone never' });
		await expect(neverSheet).toBeVisible();
		expect(await neverSheet.locator('button.act').allInnerTexts()).toEqual(['Open']);
		await expect(neverSheet.getByRole('button', { name: 'Open' })).toBeDisabled();
		await expectTargets48(them);
		await noDesktopHints(them);
		await them.goBack();
		await expect(neverSheet).toHaveCount(0);
		expect(new URL(them.url()).pathname).toBe(`/pages/${sp}`);
		// the record page the owner already made opens for the viewer, with the same read-only values
		await card('Phone opened').getByRole('button', { name: 'Card actions for Phone opened' }).click();
		const openedSheet = them.getByRole('dialog', { name: 'Actions for Phone opened' });
		await expect(openedSheet.getByRole('button', { name: 'Open' })).toBeEnabled();
		await openedSheet.getByRole('button', { name: 'Open' }).click();
		await expect(them).toHaveURL(new RegExp(`/pages/${openedPage}$`));
		await expect(them.getByLabel('Page title')).toHaveValue('Phone opened');
		await expect(them.getByRole('combobox', { name: 'Status' })).toHaveCount(0);
		await expect(them.getByText('Backlog', { exact: true })).toBeVisible();
		// the settings stay visible, read-only
		await them.goto(`/pages/${sp}`);
		const db2 = them.locator('section.dbv').first();
		await db2.getByRole('tab', { name: /Board/ }).click();
		await db2.getByRole('button', { name: 'View settings' }).click();
		await expect(them.getByLabel('Group by')).toBeDisabled();
		await expect(them.getByLabel('Card shows 1')).toBeDisabled();
	} finally {
		await ctx.close();
	}
});
