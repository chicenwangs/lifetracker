// Blind tests for card 19 C10 (phone [[ picker), from its Done-when line only: opens above the keyboard
// as a sheet-like list, rows >= 48 dp, at most 5 rows visible, no footer hint, Back closes the picker
// before the page, tapping a row inserts and closes, deleting the brackets closes, no desktop hints.
// The surface is the fixed suggestion popover (not BottomSheet). No builder test was opened.
import { expect, test, type Page } from '@playwright/test';
import { expectTargets48, noDesktopHints, signIn } from './helpers';

let page: Page;
let project = '';
let pageId = '';

const editor = () => page.getByLabel('Page content');
const host = () => page.locator('[data-page-mention]');
const picker = () => page.locator('[data-page-mention] [role="listbox"]');
const options = () => page.locator('[data-page-mention] [role="option"]');
const chip = () => editor().locator('a.pl');

async function mkPage(title: string): Promise<string> {
	return page.evaluate(async (t) => {
		const r = await fetch('/api/pages', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ title: t }),
		});
		return ((await r.json()) as { page: { id: string } }).page.id;
	}, title);
}

/** click the editor, put the caret after the text, then " [[" like a phone keyboard would */
async function openPicker() {
	await editor().click();
	await page.keyboard.press('End');
	await page.keyboard.type(' [[', { delay: 20 });
	await expect(picker()).toBeVisible();
}

/** rows that sit fully inside the popover: "at most 5 rows visible" (DESIGN §2.4) */
async function visibleRows(): Promise<number> {
	return page.evaluate(() => {
		const box = document.querySelector('[data-page-mention] [role="listbox"]');
		if (!box) return 0;
		const r = box.getBoundingClientRect();
		return [...box.querySelectorAll('[role="option"]')].filter((c) => {
			const b = c.getBoundingClientRect();
			return b.height > 1 && b.top >= r.top - 1 && b.bottom <= r.bottom + 1;
		}).length;
	});
}

test.beforeAll(async ({ browser }, info) => {
	project = info.project.name;
	const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = info.project.use;
	page = await (
		await browser.newContext({ viewport, isMobile, hasTouch, userAgent, deviceScaleFactor })
	).newPage();
	await signIn(page);
	// six live pages so Recent has at least one row more than the five a phone shows
	for (let i = 1; i <= 6; i++) await mkPage(`Blind19p ${project} ${i}`);
	pageId = await mkPage(`Blind19p ${project} editor`);
});

test.afterAll(async () => {
	await page.context().close();
});

test('C10 phone: the picker is a fixed popover above the keyboard, rows >= 48 dp and at most 5 visible, no footer hint', async () => {
	await page.goto(`/pages/${pageId}`);
	await expect(editor()).toBeVisible();
	await openPicker();

	// the suggestion popover, not a BottomSheet dialog
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(picker()).toHaveAttribute('aria-label', 'Link to page');
	const pos = await picker().evaluate((n) => getComputedStyle(n).position);
	expect(pos).toBe('fixed');

	// it stays inside the visible area (the on-screen keyboard shrinks innerHeight; none is shown here, so
	// the invariant is: never below the viewport bottom, which is where the docked toolbar sits)
	const vh = page.viewportSize()!.height;
	const box = await picker().boundingBox();
	expect(box).not.toBeNull();
	expect(box!.y).toBeGreaterThanOrEqual(0);
	expect(Math.round(box!.y + box!.height)).toBeLessThanOrEqual(vh);

	// at most 5 rows visible; portrait shows exactly 5 of the >= 6 recent pages
	const shown = await visibleRows();
	expect(shown).toBeGreaterThan(0);
	expect(shown).toBeLessThanOrEqual(5);
	if (project === 'phone') expect(shown).toBe(5);

	// 48 dp rows and every other control
	await expectTargets48(page);
	for (let i = 0; i < (await options().count()); i++) {
		const r = await options().nth(i).boundingBox();
		expect(Math.round(r!.height), `row ${i}`).toBeGreaterThanOrEqual(48);
	}

	// no keyboard hint on phone, and no desktop wording anywhere
	await expect(page.locator('[data-page-mention] .keys')).toBeHidden();
	await noDesktopHints(page);
});

test('C10 phone: Back closes the picker first, a second Back leaves the page', async () => {
	await page.goto(`/pages/${pageId}`);
	await expect(editor()).toBeVisible();
	await openPicker();
	await page.goBack();
	await expect(host()).toHaveCount(0);
	expect(new URL(page.url()).pathname).toBe(`/pages/${pageId}`); // still the page
	await expect(editor()).toBeVisible();
	await page.goBack(); // the page itself now
	await expect.poll(() => new URL(page.url()).pathname).not.toBe(`/pages/${pageId}`);
});

test('C10 phone: tapping a row inserts the link and closes; deleting back below [[ closes too', async () => {
	await page.goto(`/pages/${pageId}`);
	await expect(editor()).toBeVisible();
	await openPicker();
	const first = (await options().nth(0).locator('.tt').innerText()).trim();
	await options().nth(0).click();
	await expect(host()).toHaveCount(0);
	await expect(chip().first()).toBeVisible();
	await expect(chip().first()).toContainText(first);

	// deleting the brackets closes the picker
	await page.keyboard.press('Enter');
	await page.keyboard.type(' [[', { delay: 20 });
	await expect(picker()).toBeVisible();
	await page.keyboard.press('Backspace');
	await expect(host()).toHaveCount(0);
});
