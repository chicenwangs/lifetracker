import { json } from '@sveltejs/kit';
import { api, me } from '$lib/server/http';
import * as blocks from '$lib/server/repo/blocks';
import { undoable } from '$lib/server/undo';

export const POST = api((e) => {
	const u = me(e);
	const id = e.params.id ?? '';
	const cur = blocks.mustOwn(u.id, id);
	// a repeating block's date ticks on its own: it detaches as a single block, journaled with the series
	const r = undoable(u.id, `Status "${cur.label}"`, [{ t: 'blocks', id: cur.id }], () => {
		const result = blocks.cycle(u.id, id);
		return { result, created: result.id !== cur.id ? [{ t: 'blocks' as const, id: result.id }] : [] };
	});
	return json({ block: blocks.toDTO(r.result, blocks.itemTypeOf(r.result)), undo: r.undo });
});
