// Blind tests for card 29 (block drag handles + multi-select), from its Done-when lines only: C5 (the selection
// range over doc.content), C6 (multi-delete including the last-block rule, multi-duplicate order), C7 (`Turn into`
// keeps the text, the callout tones are the four card-18 values) and C8 (the pure rules only ever address the
// top-level blocks, so a nested paragraph and a database block's inside are not targets). The editor and DOM half
// of C1–C12 is in tests/e2e/v4/29-blind.spec.ts and tests/e2e/phone/v4-29-blind.spec.ts. No builder test was opened.
import { describe, expect, it } from 'vitest';
import {
	CALLOUT_TONES,
	TURN_KINDS,
	deletePlan,
	duplicatePlan,
	extendSelection,
	isCalloutTone,
	selectRange,
	toggleBlock,
	turnPlan,
} from '../../src/lib/editor/block-select';

type Block = { type: string; text?: string; attrs?: Record<string, unknown>; content?: Block[] };
const para = (text: string): Block => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...content: Block[]) => ({ type: 'doc' as const, content });
const nested = doc(
	para('Top block'),
	{
		type: 'bulletList',
		content: [
			{ type: 'listItem', content: [para('inner list line')] },
			{ type: 'listItem', content: [para('second item')] },
		],
	},
	{ type: 'callout', attrs: { tone: 'yellow' }, content: [para('inner callout line')] },
	{ type: 'toggle', attrs: { open: true }, content: [para('summary line'), para('inner toggle line')] },
	{ type: 'database', attrs: { databaseId: 'pdb_0123456789abcdef' } },
);

describe('C5 the block selection range over doc.content', () => {
	it('C5 Shift+click selects every top-level block from the anchor to the clicked block, in either direction', () => {
		const d = doc(para('A'), para('B'), para('C'), para('D'), para('E'));
		expect(selectRange(0, 0)).toEqual([0]);
		expect(selectRange(1, 3)).toEqual([1, 2, 3]);
		expect(selectRange(3, 1)).toEqual([1, 2, 3]);
		expect(selectRange(0, d.content.length - 1)).toEqual([0, 1, 2, 3, 4]);
		// every index is a real top-level block of the doc, and the run is contiguous
		for (const i of selectRange(1, 3)) expect(d.content[i]).toBeDefined();
	});

	it('C5 with no selection yet the first Shift+click anchors on the block holding the caret and includes the clicked block', () => {
		// caret in block 2, Shift+click block 4 -> 2,3,4 (the reverse click order gives the same range)
		expect(selectRange(2, 4)).toEqual([2, 3, 4]);
		expect(selectRange(4, 2)).toEqual([2, 3, 4]);
	});

	it('C5 Shift+arrow extends only when a block selection already exists, and stops at the document ends', () => {
		expect(extendSelection([], 1, 5)).toEqual([]); // no selection: the arrow keeps the text selection
		expect(extendSelection([2], -1, 5)).toEqual([1, 2]);
		expect(extendSelection([1, 2], 1, 5)).toEqual([1, 2, 3]);
		expect(extendSelection([0], -1, 5)).toEqual([0]);
		expect(extendSelection([4], 1, 5)).toEqual([4]);
		expect(extendSelection([0, 4], 1, 5)).toEqual([0, 4]);
	});

	it('C5 a phone tap adds or removes one block and keeps the selection in document order', () => {
		expect(toggleBlock(null, 2)).toEqual([2]);
		expect(toggleBlock([2], 0)).toEqual([0, 2]);
		expect(toggleBlock([0, 2], 2)).toEqual([0]);
		expect(toggleBlock([1], 1)).toEqual([]);
	});
});

describe('C6 acting on a selection', () => {
	it('C6 Delete removes every selected block in one plan', () => {
		expect(deletePlan([1, 2], 4)).toEqual({ remaining: [0, 3], empty: false });
		expect(deletePlan([0, 3], 4)).toEqual({ remaining: [1, 2], empty: false });
		expect(deletePlan([2], 4)).toEqual({ remaining: [0, 1, 3], empty: false });
	});

	it('C6 deleting every block leaves the one-empty-paragraph rule, never an empty document', () => {
		expect(deletePlan([0, 1, 2], 3)).toEqual({ remaining: [], empty: true });
		expect(deletePlan([0], 1)).toEqual({ remaining: [], empty: true });
	});

	it('C6 Duplicate copies the selection in document order immediately after its last block', () => {
		expect(duplicatePlan([0], 3)).toEqual([0, 0, 1, 2]);
		expect(duplicatePlan([1, 2], 4)).toEqual([0, 1, 2, 1, 2, 3]);
		expect(duplicatePlan([2, 0], 4)).toEqual([0, 1, 2, 0, 2, 3]); // sorted: copies follow the doc order
		expect(duplicatePlan([3], 4)).toEqual([0, 1, 2, 3, 3]);
		expect(duplicatePlan([0, 1, 2], 3)).toEqual([0, 1, 2, 0, 1, 2]);
	});
});

describe('C7 Turn into keeps the text and callout tones are the four card-18 values', () => {
	it('C7 the menu lists Text, H1–H3, Bullet list, Numbered list, To-do list, Quote, Callout, Toggle in DESIGN order', () => {
		expect(TURN_KINDS.map((k) => k.label)).toEqual([
			'Text',
			'H1',
			'H2',
			'H3',
			'Bullet list',
			'Numbered list',
			'To-do list',
			'Quote',
			'Callout',
			'Toggle',
		]);
		expect(TURN_KINDS.map((k) => k.kind)).toEqual([
			'text',
			'h1',
			'h2',
			'h3',
			'bullet',
			'number',
			'todo',
			'quote',
			'callout',
			'toggle',
		]);
	});

	it('C7 every conversion keeps the block text (an empty block stays empty)', () => {
		for (const { kind } of TURN_KINDS) expect(turnPlan(kind, 'Keep me').text).toBe('Keep me');
		for (const { kind } of TURN_KINDS) expect(turnPlan(kind, '').text).toBe('');
	});

	it('C7 each row builds the node Tiptap converts the block to in place', () => {
		expect(turnPlan('text', 'x')).toEqual({ node: 'paragraph', text: 'x' });
		expect(turnPlan('h1', 'x')).toEqual({ node: 'heading', level: 1, text: 'x' });
		expect(turnPlan('h2', 'x')).toEqual({ node: 'heading', level: 2, text: 'x' });
		expect(turnPlan('h3', 'x')).toEqual({ node: 'heading', level: 3, text: 'x' });
		expect(turnPlan('bullet', 'x').node).toBe('bulletList');
		expect(turnPlan('number', 'x').node).toBe('orderedList');
		expect(turnPlan('todo', 'x').node).toBe('taskList');
		expect(turnPlan('quote', 'x').node).toBe('blockquote');
		expect(turnPlan('callout', 'x').node).toBe('callout');
		expect(turnPlan('toggle', 'x').node).toBe('toggle');
	});

	it('C7 Colour offers exactly Grey · Blue · Yellow · Red and writes nothing else', () => {
		expect(CALLOUT_TONES.map((t) => t.label)).toEqual(['Grey', 'Blue', 'Yellow', 'Red']);
		expect(CALLOUT_TONES.map((t) => t.value)).toEqual(['grey', 'blue', 'yellow', 'red']);
		for (const t of CALLOUT_TONES) expect(isCalloutTone(t.value)).toBe(true);
		for (const bad of ['green', 'Grey', 'grey ', 'Yellow', '#f00', 'yellow2', '', null, undefined, 0, {}])
			expect(isCalloutTone(bad)).toBe(false);
	});
});

describe('C8 the handles and the menu act on top-level blocks only', () => {
	it('C8 a range counts doc.content blocks, never the paragraphs nested in a list, callout or toggle', () => {
		expect(nested.content).toHaveLength(5);
		expect(selectRange(0, nested.content.length - 1)).toEqual([0, 1, 2, 3, 4]);
		expect(selectRange(1, 3)).toEqual([1, 2, 3]); // the list, callout and toggle, not their inner lines
	});

	it('C8 delete and duplicate only address top-level indices, so a database block is atomic', () => {
		const { remaining, empty } = deletePlan([4], nested.content.length);
		expect(remaining).toEqual([0, 1, 2, 3]);
		expect(empty).toBe(false);
		expect(duplicatePlan([4], nested.content.length)).toEqual([0, 1, 2, 3, 4, 4]);
		const all = [...remaining, ...duplicatePlan([1, 2], nested.content.length)];
		for (const i of all) expect(i).toBeLessThan(nested.content.length);
	});
});
