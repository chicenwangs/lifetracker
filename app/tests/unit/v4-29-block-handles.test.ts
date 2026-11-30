// Card 29 (D-V4-45, DESIGN §2.8): the pure block-handle rules — the Shift+click range, phone toggles, group
// moves, multi-delete/duplicate, the drag target and `Turn into` + the four callout tones.
import { describe, expect, it } from 'vitest';
import {
	CALLOUT_TONES,
	TURN_KINDS,
	deletePlan,
	dragPlan,
	duplicatePlan,
	extendSelection,
	isCalloutTone,
	movePlan,
	selectRange,
	toggleBlock,
	turnPlan,
} from '../../src/lib/editor/block-select';

describe('card 29 · block handles', () => {
	it('C5 Shift+click selects the inclusive anchor..target range, whichever way it runs', () => {
		expect(selectRange(1, 3)).toEqual([1, 2, 3]);
		expect(selectRange(3, 1)).toEqual([1, 2, 3]);
		expect(selectRange(2, 2)).toEqual([2]);
	});

	it('C5 phone taps add or remove one block; Shift+↑/↓ extends only from the existing selection', () => {
		expect(toggleBlock(null, 2)).toEqual([2]);
		expect(toggleBlock([1, 2], 2)).toEqual([1]);
		expect(toggleBlock([0, 2], 1)).toEqual([0, 1, 2]);
		expect(extendSelection([1, 2], 1, 5)).toEqual([1, 2, 3]);
		expect(extendSelection([1, 2], -1, 5)).toEqual([0, 1, 2]);
		expect(extendSelection([0], -1, 5)).toEqual([0]); // no-op at the top
		expect(extendSelection([4], 1, 5)).toEqual([4]); // no-op at the bottom
	});

	it('C6 multi-delete keeps the rest in order, or leaves one empty paragraph when every block goes', () => {
		expect(deletePlan([1, 3], 5)).toEqual({ remaining: [0, 2, 4], empty: false });
		expect(deletePlan([0, 1, 2], 3)).toEqual({ remaining: [], empty: true });
		expect(deletePlan([0], 5)).toEqual({ remaining: [1, 2, 3, 4], empty: false });
	});

	it('C6 multi-duplicate copies every selected block in document order right after the selection', () => {
		expect(duplicatePlan([1, 2], 5)).toEqual([0, 1, 2, 1, 2, 3, 4]);
		expect(duplicatePlan([3], 5)).toEqual([0, 1, 2, 3, 3, 4]);
		expect(duplicatePlan([0, 2], 4)).toEqual([0, 1, 2, 0, 2, 3]);
	});

	it('C4 a selected group moves one place as one group and stops at the document ends', () => {
		const base = [0, 1, 2, 3, 4];
		expect(movePlan([1, 2], 5, -1)).toEqual([1, 2, 0, 3, 4]);
		expect(movePlan([1, 2], 5, 1)).toEqual([0, 3, 1, 2, 4]);
		expect(movePlan([3], 5, -1)).toEqual([0, 1, 3, 2, 4]);
		expect(movePlan([0, 1], 5, -1)).toBeNull();
		expect(movePlan([3, 4], 5, 1)).toBeNull();
		expect(base).toEqual([0, 1, 2, 3, 4]); // the input is never mutated
	});

	it('C3 dragging moves the block to the gap; dropping where it already was is a no-op', () => {
		expect(dragPlan(2, 0, 4)).toEqual([2, 0, 1, 3]);
		expect(dragPlan(1, 3, 4)).toEqual([0, 2, 1, 3]);
		expect(dragPlan(1, 2, 4)).toBeNull(); // the gap right after itself
		expect(dragPlan(1, 1, 4)).toBeNull(); // its own top gap
		expect(dragPlan(0, 4, 4)).toEqual([1, 2, 3, 0]);
	});

	it('C7 Turn into targets the right node and keeps the text', () => {
		expect(turnPlan('text', 'hello')).toEqual({ node: 'paragraph', text: 'hello' });
		expect(turnPlan('h2', 'head')).toEqual({ node: 'heading', level: 2, text: 'head' });
		expect(turnPlan('todo', 'job')).toEqual({ node: 'taskList', text: 'job' });
		expect(turnPlan('callout', 'note')).toEqual({ node: 'callout', text: 'note' });
		expect(turnPlan('toggle', 'details')).toEqual({ node: 'toggle', text: 'details' });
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
	});

	it('C7/C12 the menu writes only card 18’s four callout tones', () => {
		expect(CALLOUT_TONES.map((t) => t.value)).toEqual(['grey', 'blue', 'yellow', 'red']);
		expect(CALLOUT_TONES.map((t) => t.label)).toEqual(['Grey', 'Blue', 'Yellow', 'Red']);
		expect(isCalloutTone('blue')).toBe(true);
		expect(isCalloutTone('pink')).toBe(false);
		expect(isCalloutTone(null)).toBe(false);
	});
});
