// Card 22 (D-V4-34): make a page from one of my templates - "Untitled <template name>", database schema only.
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { api, body, me } from '$lib/server/http';
import { createFromTemplate } from '$lib/server/repo/duplicate';

const fromTemplateSchema = z.object({ parentId: z.string().max(40).nullable().default(null) }).strict();

export const POST = api(async (e) => {
	const u = me(e);
	const p = await body(e, fromTemplateSchema);
	return json({ page: createFromTemplate(u.id, e.params.id ?? '', p.parentId) }, { status: 201 });
});
