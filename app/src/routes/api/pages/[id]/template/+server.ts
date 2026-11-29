// Card 22 (D-V4-34): owner-only template flag. POST {on} flips it; one journal entry, pins removed when it turns on.
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { api, body, me } from '$lib/server/http';
import * as pages from '$lib/server/repo/pages';
import { need } from '$lib/server/repo/shares';
import { undoable } from '$lib/server/undo';

const setTemplateSchema = z.object({ on: z.boolean() }).strict();

export const POST = api(async (e) => {
	const u = me(e);
	const id = e.params.id ?? '';
	const owner = need('page', u.id, id, 'owner'); // an id I cannot see is 404, an edit share is 403
	const { on } = await body(e, setTemplateSchema);
	const r = undoable(u.id, on ? 'Make template' : 'Stop being a template', [{ t: 'pages', id }], () => ({
		result: pages.setTemplate(owner, id, on),
	}));
	return json({ page: pages.get(owner, id, false), unpinned: r.result.unpinned, undo: r.undo });
});
