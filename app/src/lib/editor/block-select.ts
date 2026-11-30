// Card 29 (D-V4-45, DESIGN §2.8): the pure half of block handles + multi-select — which blocks a range selects,
// where a moved group lands, what a delete leaves, the duplicate order and the `Turn into` target. No DOM, so the
// rules are unit-testable without an editor.
export const CALLOUT_TONES = [
	{ value: 'grey', label: 'Grey' },
	{ value: 'blue', label: 'Blue' },
	{ value: 'yellow', label: 'Yellow' },
	{ value: 'red', label: 'Red' },
] as const;
export const isCalloutTone = (v: unknown): v is (typeof CALLOUT_TONES)[number]['value'] =>
	CALLOUT_TONES.some((t) => t.value === v);

export type TurnKind =
	'text' | 'h1' | 'h2' | 'h3' | 'bullet' | 'number' | 'todo' | 'quote' | 'callout' | 'toggle';
/** the menu's `Turn into ▸` rows, in DESIGN §2.8 order */
export const TURN_KINDS: { kind: TurnKind; label: string }[] = [
	{ kind: 'text', label: 'Text' },
	{ kind: 'h1', label: 'H1' },
	{ kind: 'h2', label: 'H2' },
	{ kind: 'h3', label: 'H3' },
	{ kind: 'bullet', label: 'Bullet list' },
	{ kind: 'number', label: 'Numbered list' },
	{ kind: 'todo', label: 'To-do list' },
	{ kind: 'quote', label: 'Quote' },
	{ kind: 'callout', label: 'Callout' },
	{ kind: 'toggle', label: 'Toggle' },
];

/** the blocks a Shift+click selects: anchor..target inclusive, sorted */
export const selectRange = (anchor: number, target: number): number[] => {
	const a = Math.min(anchor, target);
	const b = Math.max(anchor, target);
	return Array.from({ length: b - a + 1 }, (_, i) => a + i);
};

/** phone tap: add or remove one block */
export const toggleBlock = (sel: number[] | null, index: number): number[] => {
	const s = new Set(sel ?? []);
	if (s.has(index)) s.delete(index);
	else s.add(index);
	return [...s].sort((a, b) => a - b);
};

/** Shift+↑/↓ extends one block past the top/bottom edge of the selection (no-op at the document ends) */
export const extendSelection = (sel: number[], dir: -1 | 1, count: number): number[] => {
	if (!sel.length) return sel;
	const next = dir < 0 ? Math.min(...sel) - 1 : Math.max(...sel) + 1;
	return next < 0 || next >= count ? sel : [...sel, next].sort((a, b) => a - b);
};

/** the new top-level order (source indices) when the selected group moves one place; null = no-op at an edge */
export function movePlan(sel: number[], count: number, dir: -1 | 1): number[] | null {
	if (!sel.length) return null;
	const set = new Set(sel);
	const min = Math.min(...sel);
	const max = Math.max(...sel);
	if ((dir < 0 && min === 0) || (dir > 0 && max === count - 1)) return null;
	const order = Array.from({ length: count }, (_, i) => i);
	const rest = order.filter((i) => !set.has(i));
	const target = dir < 0 ? Math.max(0, min - 1) : Math.min(rest.length, min + 1);
	return [...rest.slice(0, target), ...[...set].sort((a, b) => a - b), ...rest.slice(target)];
}

/** what remains after deleting the selected blocks; `empty` = the editor must keep one empty paragraph */
export function deletePlan(sel: number[], count: number): { remaining: number[]; empty: boolean } {
	const set = new Set(sel);
	const remaining = Array.from({ length: count }, (_, i) => i).filter((i) => !set.has(i));
	return { remaining, empty: remaining.length === 0 };
}

/** the order (source indices) after copying the selection in document order right after its last block */
export function duplicatePlan(sel: number[], count: number): number[] {
	const order = Array.from({ length: count }, (_, i) => i);
	const sorted = [...new Set(sel)].sort((a, b) => a - b);
	const at = (sorted[sorted.length - 1] ?? -1) + 1;
	return [...order.slice(0, at), ...sorted, ...order.slice(at)];
}

/** the order after dragging one block to a gap (0..count); null = dropped where it already was */
export function dragPlan(from: number, gap: number, count: number): number[] | null {
	if (gap === from || gap === from + 1) return null;
	const at = gap > from ? gap - 1 : gap;
	const order = Array.from({ length: count }, (_, i) => i).filter((i) => i !== from);
	order.splice(at, 0, from);
	return order;
}

/** `Turn into` target: the node to build and the text it keeps */
export function turnPlan(
	kind: TurnKind,
	text: string,
): {
	node:
		'paragraph' | 'heading' | 'bulletList' | 'orderedList' | 'taskList' | 'blockquote' | 'callout' | 'toggle';
	level?: number;
	text: string;
} {
	switch (kind) {
		case 'text':
			return { node: 'paragraph', text };
		case 'h1':
		case 'h2':
		case 'h3':
			return { node: 'heading', level: Number(kind[1]), text };
		case 'bullet':
			return { node: 'bulletList', text };
		case 'number':
			return { node: 'orderedList', text };
		case 'todo':
			return { node: 'taskList', text };
		case 'quote':
			return { node: 'blockquote', text };
		case 'callout':
			return { node: 'callout', text };
		case 'toggle':
			return { node: 'toggle', text };
	}
}
