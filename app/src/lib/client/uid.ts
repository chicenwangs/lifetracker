// #563: crypto.randomUUID exists only on a secure origin (https or localhost); the Android QA build and a
// LAN test over http do not have it. getRandomValues is available there.
export function uid(): string {
	if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
	const b = crypto.getRandomValues(new Uint8Array(16));
	const v6 = b[6] ?? 0;
	const v8 = b[8] ?? 0;
	b[6] = (v6 & 0x0f) | 0x40; // version 4
	b[8] = (v8 & 0x3f) | 0x80; // variant
	const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
