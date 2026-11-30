// Card 26 (D-V4-48): one starter tap -> one normal page with its ready database, built in one transaction.
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { api, body, me } from '$lib/server/http';
import { createStarter } from '$lib/server/starters';
import { STARTER_KINDS } from '$lib/starters';

const schema = z.object({ kind: z.enum(STARTER_KINDS) }).strict();

export const POST = api(async (e) => {
	const u = me(e);
	const b = await body(e, schema);
	return json({ page: createStarter(u.id, b.kind) }, { status: 201 });
});
