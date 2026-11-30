// Card 26 (D-V4-48): one starter tap -> one normal page with its ready database, built in one transaction.
// DELETE trashes every page root the tap created in one batch (D-V4-42), for the toast Undo.
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { api, body, me } from '$lib/server/http';
import * as pages from '$lib/server/repo/pages';
import { createStarter } from '$lib/server/starters';
import { STARTER_KINDS } from '$lib/starters';

const starterSchema = z.object({ kind: z.enum(STARTER_KINDS) }).strict();
const undoSchema = z.object({ ids: z.array(z.string().max(40)).min(1).max(20) }).strict();

export const POST = api(async (e) => {
	const u = me(e);
	const b = await body(e, starterSchema);
	return json(createStarter(u.id, b.kind), { status: 201 });
});
export const DELETE = api(async (e) => {
	const u = me(e);
	const b = await body(e, undoSchema);
	return json(pages.trash(u.id, b.ids));
});
