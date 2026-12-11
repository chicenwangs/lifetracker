import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { api, body, me } from '$lib/server/http';
import * as pages from '$lib/server/repo/pages';
import { undoable } from '$lib/server/undo';

export const POST = api(async (e) => {
	const u = me(e);
	const id = e.params.id ?? '';
	const p = await body(e, z.object({ parentId: z.string().max(40).nullable(), before: z.string().max(40).nullable().default(null) }).strict()); // prettier-ignore
	const title = pages.get(u.id, id, false).title || 'Untitled';
	const { undo } = undoable(
		u.id,
		`Move "${title}"`,
		[{ t: 'pages', id, cols: ['parent_page_id', 'position'] }],
		() => ({ result: pages.move(u.id, id, p.parentId, p.before) }),
	);
	return json({ ok: true, undo });
});
