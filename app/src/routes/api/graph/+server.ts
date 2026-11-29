// GET the knowledge graph of my pages (DESIGN §10), or the pages around one page (card 21, `?around=<id>&depth=1|2`).
// Private, never cached across users.
import { json } from '@sveltejs/kit';
import { api, bad, me } from '$lib/server/http';
import { graph } from '$lib/server/graph';

export const GET = api((e) => {
	const around = e.url.searchParams.get('around');
	const d = e.url.searchParams.get('depth');
	if (d !== null && d !== '1' && d !== '2') bad('Depth is 1 or 2.');
	return json(graph(me(e).id, around ? { id: around, depth: d === '1' ? 1 : 2 } : undefined), {
		headers: { 'cache-control': 'private, no-store' },
	});
});
