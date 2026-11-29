import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { api, body, me } from '$lib/server/http';
import * as dbs from '$lib/server/repo/databases';

/** card 23: the picker offers Table and Board now; calendar/gallery are accepted so cards 24/25 need no API change */
const VIEW_TYPES = ['table', 'board', 'calendar', 'gallery'] as const;
const schema = z.object({ name: z.string().trim().min(1).max(60), type: z.enum(VIEW_TYPES).default('table') }).strict(); // prettier-ignore
export const POST = api(async (e) => {
	const u = me(e);
	const b = await body(e, schema);
	return json({ view: dbs.addView(u.id, e.params.id ?? '', b.name, b.type) }, { status: 201 });
}); // prettier-ignore
