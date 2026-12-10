// GET one record + props · PATCH {values} (each checked for its type) · DELETE (its page goes to Trash)
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { api, body, me } from '$lib/server/http';
import * as dbs from '$lib/server/repo/databases';
import { needRecord } from '$lib/server/repo/shares';

const schema = z
	.object({
		values: z.record(z.string().max(40), z.unknown()),
		revision: z.number().int().optional(),
	})
	.strict();
export const GET = api((e) =>
	json(dbs.getRecord(needRecord(me(e).id, e.params.id ?? ''), e.params.id ?? '')),
);
export const PATCH = api(async (e) => {
	const u = me(e);
	const b = await body(e, schema);
	const owner = needRecord(u.id, e.params.id ?? '', 'edit');
	const id = e.params.id ?? '';
	const values = dbs.setValues(owner, id, b.values, b.revision);
	const revision = dbs.getRecord(owner, id).row.revision;
	return json({ values, revision });
});
export const DELETE = api((e) => {
	dbs.deleteRecord(needRecord(me(e).id, e.params.id ?? '', 'edit'), e.params.id ?? '');
	return json({ ok: true });
});
