// One sign-in attempt that cannot burn the 5-try login limiter (#530). flow.spec.ts may leave jeremy's password
// reset, so the specs try the setup password first and the reset one as a fallback. The fallback is sent only when
// the server answered "wrong password": retrying because a correct login was slow costs a failed pair try, and five
// of those lock every later spec out of the shard for 15 minutes.
import type { Page } from '@playwright/test';

/** Submit the login form once. True when the page left /login; false when the password was rejected. */
export async function tryLogin(page: Page, password: string): Promise<boolean> {
	await page.fill('#u', 'jeremy');
	await page.fill('#p', password);
	// enhance answers the POST with a JSON action result: argon2 on a loaded CI box can take seconds, so wait
	// for the answer itself instead of a short URL timeout
	const posted = page
		.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/login'), {
			timeout: 20_000,
		})
		.catch(() => null);
	await page.click('button[type=submit]');
	const res = await posted;
	const result = (await res?.json().catch(() => null)) as { type?: string } | null;
	if (result?.type === 'failure') return false; // wrong password: the caller may try the next one
	await page.waitForURL((u) => !/^\/(login|setup)/.test(u.pathname), { timeout: 20_000 }).catch(() => {});
	return !/^\/(login|setup)/.test(new URL(page.url()).pathname);
}
