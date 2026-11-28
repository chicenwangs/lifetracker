// Blind tests for card 18 (callout, toggle, TOC), written from its Done-when lines only: C10 (the
// `pages.update` doc check accepts callout/toggle/toc with only their attrs and still refuses unknown
// nodes/attrs, nested content validated like the top level), C11 (callout and toggle text reach the
// search index and the header search route), C12 (all three round trip through save → load).
// In-memory DB; the doc check runs through the repo, C11 also through the real /api/search route.
// No builder test was opened.
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import { search } from '../../src/lib/server/search';
import { GET as searchGet } from '../../src/routes/api/search/+server';

const LIGHT = '\u{1F4A1}'; // 💡 the default callout emoji
const FIRE = '\u{1F525}'; // 🔥 picked in C4

let owner: string;

beforeEach(() => {
	freshDb();
	owner = usersRepo.createWithCalendar({
		username: 'jeremy',
		displayName: 'jeremy',
		passwordHash: 'x',
		role: 'member',
	}).id;
});

const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...content: unknown[]) => ({ type: 'doc' as const, content });
const page = (title: string) => pages.create(owner, pages.createSchema.parse({ title }));
const save = (id: string, ...content: unknown[]) => pages.update(owner, id, { doc: doc(...content) });
const load = (id: string) => pages.get(owner, id, false).doc;
/** the doc check throws ApiFail(400) with the server message */
const refused = (id: string, content: unknown[], message: RegExp) => {
	expect(() => save(id, ...content), JSON.stringify(content)).toThrowError(message);
};

const bullet = (...items: string[]) => ({
	type: 'bulletList',
	content: items.map((t) => ({ type: 'listItem', content: [para(t)] })),
});
const heading = (level: number, text: string) => ({
	type: 'heading',
	attrs: { level },
	content: [{ type: 'text', text }],
});
const callout = (attrs: Record<string, unknown>, ...content: unknown[]) => ({
	type: 'callout',
	attrs,
	content,
});
const toggle = (attrs: Record<string, unknown>, ...content: unknown[]) => ({
	type: 'toggle',
	attrs,
	content,
});

// ---- C10 ---------------------------------------------------------------------------------------------------
describe('C10 the server doc check for callout, toggle and toc', () => {
	it('C10 callout takes only emoji/tone (defaults allowed), toggle only a boolean open, toc no attrs', () => {
		const p = page('Blind18 C10 accepts');
		expect(() =>
			save(
				p.id,
				callout({ emoji: LIGHT, tone: 'yellow' }, para('both attrs')),
				callout({ tone: 'red' }, para('tone only')),
				callout({ emoji: FIRE }, para('emoji only')),
				callout({}, para('no attrs')),
				toggle({ open: false }, para('closed'), para('body')),
				toggle({ open: true }, para('open summary')),
				toggle({}, para('default open')),
				{ type: 'toc' },
			),
		).not.toThrow();
		const types = load(p.id).content.map((n) => (n as { type: string }).type);
		expect(types).toEqual(['callout', 'callout', 'callout', 'callout', 'toggle', 'toggle', 'toggle', 'toc']);
	});

	it('C10 refuses the four tones only: unknown tone values, a non-string emoji, a non-boolean open, a toc with attrs', () => {
		const p = page('Blind18 C10 attrs');
		save(p.id, para('stable text'));
		const stable = load(p.id);
		for (const tone of ['purple', 'Yellow', '', 1, null]) {
			refused(p.id, [callout({ tone }, para('x'))], /bad callout/);
		}
		for (const emoji of [1, true, null]) {
			refused(p.id, [callout({ emoji }, para('x'))], /bad callout/);
		}
		for (const open of ['yes', 1, null]) {
			refused(p.id, [toggle({ open }, para('summary'))], /bad toggle/);
		}
		refused(p.id, [{ type: 'toc', attrs: { level: 1 } }], /unknown attribute level/);
		refused(p.id, [{ type: 'toc', attrs: { open: false } }], /unknown attribute open/);
		// every refused save wrote nothing: the page still has the last good doc
		expect(load(p.id)).toEqual(stable);
		// the four documented values are accepted (lowercase, as the UI writes them)
		for (const tone of ['grey', 'blue', 'yellow', 'red']) save(p.id, callout({ tone }, para(tone)));
	});

	it('C10 unknown node types and unknown callout/toggle attrs are still refused', () => {
		const p = page('Blind18 C10 unknown');
		refused(p.id, [{ type: 'accordion' }], /unknown block type: accordion/);
		refused(p.id, [{ type: 'Callout' }], /unknown block type: Callout/);
		refused(p.id, [callout({ colour: 'red' }, para('x'))], /unknown attribute colour/);
		refused(p.id, [callout({ emoji: LIGHT, tone: 'red', icon: FIRE }, para('x'))], /unknown attribute icon/);
		refused(p.id, [toggle({ open: true, colour: 'red' }, para('x'))], /unknown attribute colour/);
	});

	it('C10 content inside a callout or a toggle is validated exactly like the top level', () => {
		const p = page('Blind18 C10 nested');
		// never-valid content is refused the same way inside either block
		const badImage = { type: 'image', attrs: { src: '/api/attachments/att_0123456789abcdef' } };
		refused(p.id, [callout({ tone: 'grey' }, badImage)], /Images need alt text/);
		refused(p.id, [toggle({ open: true }, para('summary'), badImage)], /Images need alt text/);
		const unknownNode = { type: 'tocWidget' };
		refused(p.id, [callout({ tone: 'grey' }, unknownNode)], /unknown block type: tocWidget/);
		refused(p.id, [toggle({ open: false }, para('summary'), unknownNode)], /unknown block type: tocWidget/);
		const unknownAttr = { type: 'paragraph', attrs: { style: 'x' }, content: [{ type: 'text', text: 'x' }] };
		refused(p.id, [callout({ tone: 'grey' }, unknownAttr)], /unknown attribute style/);
		refused(p.id, [toggle({ open: false }, para('summary'), unknownAttr)], /unknown attribute style/);
		const unknownMark = {
			type: 'paragraph',
			content: [{ type: 'text', text: 'x', marks: [{ type: 'blink' }] }],
		};
		refused(p.id, [callout({ tone: 'grey' }, unknownMark)], /unknown mark: blink/);
		refused(p.id, [toggle({ open: false }, para('summary'), unknownMark)], /unknown mark: blink/);
		const badLink = {
			type: 'paragraph',
			content: [
				{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
			],
		};
		refused(p.id, [callout({ tone: 'grey' }, badLink)], /Links must start/);
		refused(p.id, [toggle({ open: false }, para('summary'), badLink)], /Links must start/);
		// ordinary blocks, headings and lists stay allowed inside both
		expect(() =>
			save(
				p.id,
				callout({ tone: 'blue' }, heading(2, 'inside callout'), para('text'), bullet('one', 'two')),
				toggle({ open: true }, para('summary'), heading(3, 'inside toggle'), para('body')),
			),
		).not.toThrow();
	});
});

// ---- C11 ---------------------------------------------------------------------------------------------------
describe('C11 callout and toggle text is indexed and found', () => {
	it('C11 a word typed only in a callout or a closed toggle is found by the header search after the save', async () => {
		const p = page('Zebra page title');
		save(
			p.id,
			para('plain ZebraPlainWord'),
			callout({ emoji: FIRE, tone: 'grey' }, para('ZebraCalloutWord in the callout')),
			toggle({ open: false }, para('ZebraToggleSummary summary'), para('ZebraToggleBody hidden body')),
			callout({ tone: 'red' }, bullet('ZebraCalloutListWord item')),
		);

		for (const word of [
			'zebracalloutword',
			'zebratogglesummary',
			'zebratogglebody',
			'zebracalloutlistword',
		]) {
			const hits = search(owner, word, { kinds: ['page'] });
			expect(
				hits.map((h) => h.id),
				word,
			).toContain(p.id);
			// the real header search route (GET /api/search?q=…) returns the same page
			const url = `http://localhost/api/search?q=${encodeURIComponent(word)}`;
			const res = await searchGet({
				locals: { user: { id: owner, username: 'jeremy', displayName: 'jeremy', role: 'member' } },
				url: new URL(url),
				request: new Request(url),
			} as unknown as Parameters<typeof searchGet>[0]);
			expect(res.status, word).toBe(200);
			const body = (await res.json()) as { hits: { kind: string; id: string }[] };
			expect(
				body.hits.filter((h) => h.kind === 'page').map((h) => h.id),
				word,
			).toContain(p.id);
		}
		// a word nowhere on the page is still not found
		expect(search(owner, 'zebranothingword', { kinds: ['page'] })).toEqual([]);
		// rewriting the page without the callout removes its text from the index
		save(p.id, para('ZebraPlainWord only'));
		expect(search(owner, 'zebracalloutword', { kinds: ['page'] })).toEqual([]);
	});
});

// ---- C12 ---------------------------------------------------------------------------------------------------
describe('C12 all three blocks round trip through save and load', () => {
	it('C12 tone, emoji and open survive save → load, one page_blocks row each, nothing dropped', () => {
		const p = page('Blind18 C12');
		const original = doc(
			callout({ emoji: FIRE, tone: 'red' }, para('Callout text'), bullet('Callout list one')),
			toggle({ open: true }, para('Toggle summary'), para('Toggle body text')),
			{ type: 'toc' },
		);
		const saved = pages.update(owner, p.id, { doc: original });
		expect(saved.revision).toBe(p.revision + 1);
		expect(load(p.id)).toEqual(original);
		expect(pages.get(owner, p.id, false).doc.content.map((n) => (n as { type: string }).type)).toEqual([
			'callout',
			'toggle',
			'toc',
		]);
		const rows = pages
			.get(owner, p.id, false)
			.doc.content.map((n) => n as { type: string; attrs?: Record<string, unknown> });
		expect(rows[0]).toMatchObject({ type: 'callout', attrs: { emoji: FIRE, tone: 'red' } });
		expect(rows[1]).toMatchObject({ type: 'toggle', attrs: { open: true } });
		expect(rows[2]!.attrs ?? {}).toEqual({});

		// a second save with the toggle closed flips only the state, and the blocks are still all there
		const closed = doc(
			callout({ emoji: FIRE, tone: 'red' }, para('Callout text'), bullet('Callout list one')),
			toggle({ open: false }, para('Toggle summary'), para('Toggle body text')),
			{ type: 'toc' },
		);
		const again = pages.update(owner, p.id, { doc: closed });
		expect(again.revision).toBe(p.revision + 2);
		expect(load(p.id)).toEqual(closed);
	});
});
