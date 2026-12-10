// #563: crypto.randomUUID exists only on a secure origin; the HTTP build (Android QA, LAN) must still get ids.
import { expect, it, vi } from 'vitest';

it('uid falls back to getRandomValues when randomUUID is missing', async () => {
	const real = crypto;
	vi.stubGlobal('crypto', { getRandomValues: (b: Uint8Array<ArrayBuffer>) => real.getRandomValues(b) });
	try {
		const { uid } = await import('../../src/lib/client/uid');
		const a = uid();
		expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		expect(uid()).not.toBe(a);
	} finally {
		vi.unstubAllGlobals();
	}
});
