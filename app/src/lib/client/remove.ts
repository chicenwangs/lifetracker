// Quick delete (hover X) with 5 s undo. Soft delete server side; Undo = the same journal entry Ctrl+Z uses.
import { del } from './api';
import { askScope } from './dialog.svelte';
import { buzz } from './haptics';
import { showError, showToast } from './toast.svelte';
import { undoLast } from './undo.svelte';
import type { UndoRef } from '$lib/types';

async function removeWithUndo(path: string, what: string, onchanged: () => void | Promise<void>) {
	try {
		const r = await del<{ undo?: UndoRef }>(path);
		buzz('warning');
		await onchanged();
		const u = r.undo;
		showToast(`Deleted "${what}"`, {
			undo: u ? async () => void ((await undoLast(u.id)) && (await onchanged())) : undefined,
		});
	} catch (e) {
		showError(e);
	}
}

export async function removeItem(
	id: string,
	title: string,
	onchanged: () => void | Promise<void>,
	repeating = id.includes('@'),
) {
	let qs = '';
	if (repeating) {
		const scope = await askScope(`Delete repeating item "${title}"?`, {
			ok: 'Delete',
			danger: true,
		});
		if (!scope) return false;
		qs = `?scope=${scope}`;
	}
	await removeWithUndo(`/api/items/${encodeURIComponent(id)}${qs}`, title, onchanged);
	return true;
}

/** a repeating block's date (`blk@date`) asks which dates a change is for; undefined = not repeating,
 *  null = the user cancelled */
export async function blockScope(id: string, text: string, ok: string, danger = false) {
	if (!id.includes('@')) return undefined;
	return askScope(text, { ok, danger });
}

export async function removeBlock(id: string, label: string, onchanged: () => void | Promise<void>) {
	const scope = await blockScope(id, `Delete repeating block "${label}"?`, 'Delete', true);
	if (scope === null) return false;
	await removeWithUndo(
		`/api/blocks/${encodeURIComponent(id)}${scope ? `?scope=${scope}` : ''}`,
		label,
		onchanged,
	);
	return true;
}
