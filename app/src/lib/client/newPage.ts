// Create a page and open it. One in-flight latch for every "New page" button: a fast second tap while the first
// is still creating must not make a second (orphan) page (#307).
import { goto } from '$app/navigation';
import { page } from '$app/state';
import { del, post } from './api';
import { invalidateAll } from './refresh';
import { showError, showToast } from './toast.svelte';

let creating = false;

/** returns the new page id, or null when another create is in flight or it failed */
export async function createPage(parentId: string | null): Promise<string | null> {
	if (creating) return null;
	creating = true;
	try {
		const r = await post<{ page: { id: string } }>('/api/pages', { parentId });
		await invalidateAll();
		await goto(`/pages/${r.page.id}`);
		return r.page.id;
	} catch (e) {
		showError(e);
		return null;
	} finally {
		creating = false;
	}
}

/** card 22 (D-V4-34): a copy of one of my templates. Undo trashes the copy through DELETE (no journal row,
 *  D-V4-23) and the toast exists even when the refresh fails. */
export async function createFromTemplate(
	templateId: string,
	parentId: string | null,
): Promise<string | null> {
	if (creating) return null;
	creating = true;
	try {
		const r = await post<{ page: { id: string } }>(`/api/pages/${templateId}/from-template`, { parentId });
		showToast('Created from template', {
			undo: async () => {
				try {
					await del(`/api/pages/${r.page.id}`);
					// the copy is in Trash now: leave its own route before the refresh or the load 404s
					// ("Page not found" where the toast Undo was clicked, card 22 review; same rule as trash())
					if (page.url.pathname === `/pages/${r.page.id}`) await goto('/pages');
					await invalidateAll();
				} catch (e) {
					showError(e);
				}
			},
		});
		await invalidateAll().catch(() => {});
		await goto(`/pages/${r.page.id}`);
		return r.page.id;
	} catch (e) {
		showError(e);
		return null;
	} finally {
		creating = false;
	}
}
