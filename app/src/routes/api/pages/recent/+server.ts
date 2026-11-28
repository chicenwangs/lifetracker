// `[[` picker, empty query: my most recently opened live pages (DESIGN §2.4). The phone All pages list
// keeps its 5 through the pages layout load; the picker asks for 10.
import { json } from '@sveltejs/kit';
import { api, me } from '$lib/server/http';
import * as pages from '$lib/server/repo/pages';

export const GET = api((e) => {
	const n = Number(e.url.searchParams.get('n') ?? 5);
	return json({
		pages: pages.recent(me(e).id, Number.isFinite(n) ? Math.min(50, Math.max(1, Math.trunc(n))) : 5),
	});
});
