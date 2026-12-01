import { json } from '@sveltejs/kit';
import { api, body, me } from '$lib/server/http';
import * as blocks from '$lib/server/repo/blocks';
import { undoable } from '$lib/server/undo';
import { recalcOwner } from '$lib/server/reminders';

/** a repeating block's occurrence may come back as a new single block (detach / split): journal it too */
const made = (seriesId: string, r: { id: string }) =>
	r.id !== seriesId ? [{ t: 'blocks' as const, id: r.id }] : [];

export const PATCH = api(async (e) => {
	const u = me(e);
	const id = e.params.id ?? '';
	const p = await body(e, blocks.blockPatchSchema);
	const cur = blocks.mustOwn(u.id, id);
	const verb = p.startAt || p.endAt ? 'Move' : p.label ? 'Rename' : 'Edit';
	const r = undoable(u.id, `${verb} "${cur.label}"`, [{ t: 'blocks', id: cur.id }], () => {
		const result = blocks.patch(u.id, id, p);
		return { result, created: made(cur.id, result) };
	});
	recalcOwner(u.id);
	return json({ block: blocks.toDTO(r.result, blocks.itemTypeOf(r.result)), undo: r.undo });
});

export const DELETE = api((e) => {
	const u = me(e);
	const id = e.params.id ?? '';
	const cur = blocks.mustOwn(u.id, id);
	const raw = e.url.searchParams.get('scope');
	const scope = raw === 'this' || raw === 'following' || raw === 'all' ? raw : undefined;
	const r = undoable(u.id, `Delete "${cur.label}"`, [{ t: 'blocks', id: cur.id }], () => ({ result: blocks.softDelete(u.id, id, scope) })); // prettier-ignore
	recalcOwner(u.id);
	return json({ ok: true, ...r.result, undo: r.undo });
});
