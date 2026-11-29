// Knowledge graph read model (DESIGN §10, FEATURES PG-GRAPH). Built on request from pages + page_links; never stored.
// Only my live pages (archived ones included, flagged). Edges to anything I can't see are dropped: no id, title or count.
// Card 21 (D-V4-33): `around` keeps the pages within `depth` hops of one page I may read (page ⋯ → Local graph).
import { handle } from './db';
import { level } from './repo/shares';
import { notFound } from './http';
import type { GraphDTO } from '$lib/types';
import { nowUtcIso } from '$lib/time';

export const MAX_NODES = 5000; // DESIGN §10 target; past this the client offers the local graph

type Node = GraphDTO['nodes'][number];
type Edge = GraphDTO['edges'][number];
type PageRow = { id: string; title: string; icon: string | null; parentId: string | null; archived: number; record: number }; // prettier-ignore

const COLS = `p.id, p.title, p.icon, p.parent_page_id AS parentId,
	p.archived_at IS NOT NULL AS archived,
	EXISTS (SELECT 1 FROM database_records r WHERE r.page_id = p.id) AS record`;

const toNode = (r: PageRow, keep: Set<string>): Node => ({
	id: r.id,
	title: r.title,
	icon: r.icon,
	kind: r.record ? 'record' : 'page',
	archived: !!r.archived,
	parentId: r.parentId && keep.has(r.parentId) ? r.parentId : null,
});

/** every page id a saved block links to (the same tree walk the save projection does) */
function linkIds(json: string): string[] {
	const out: string[] = [];
	const walk = (n: unknown) => {
		if (!n || typeof n !== 'object') return;
		const node = n as { type?: string; attrs?: { pageId?: string }; content?: unknown[] };
		if (node.type === 'pageLink' && node.attrs?.pageId) out.push(node.attrs.pageId);
		for (const c of node.content ?? []) walk(c);
	};
	walk(JSON.parse(json));
	return out;
}

/** `around` (card 21): one page plus everything within `depth` hops; without it, the whole workspace as before. */
export function graph(ownerId: string, around?: { id: string; depth: 1 | 2 }): GraphDTO {
	const centre = around?.id ?? null;
	const depth = around?.depth ?? 2;
	// an id I cannot read is never proof of anything, and a shared page is read only through this check
	const access = centre ? level('page', ownerId, centre) : null;
	if (centre && !access) notFound();
	const db = handle().sqlite;
	const rows = db
		.prepare(
			`SELECT ${COLS} FROM pages p WHERE p.owner_id = ? AND p.deleted_at IS NULL ORDER BY p.last_opened_at DESC LIMIT ?`,
		)
		.all(ownerId, MAX_NODES) as PageRow[];
	const ids = new Set(rows.map((n) => n.id));
	const edges: Edge[] = [];
	for (const n of rows)
		if (n.parentId && ids.has(n.parentId))
			edges.push({ source: n.parentId, target: n.id, relation: 'parent' });
	const links = db
		.prepare(`SELECT DISTINCT l.source_page_id AS s, l.target_page_id AS t FROM page_links l JOIN pages p ON p.id = l.source_page_id WHERE p.owner_id = ?`)
		.all(ownerId) as { s: string; t: string }[]; // prettier-ignore
	for (const l of links)
		if (ids.has(l.s) && ids.has(l.t) && l.s !== l.t)
			edges.push({ source: l.s, target: l.t, relation: 'link' });
	let truncated = rows.length >= MAX_NODES;
	let keep = ids;
	if (centre) {
		// a page shared with me is not in my graph: add just that node (never the owner's other pages) and any
		// link between it and one of my pages, in either direction
		const seen = new Set(edges.map((e) => `${e.relation}|${e.source}|${e.target}`));
		const add = (source: string, target: string) => {
			const k = `link|${source}|${target}`;
			if (source !== target && !seen.has(k)) {
				seen.add(k);
				edges.push({ source, target, relation: 'link' });
			}
		};
		if (!ids.has(centre)) {
			const r = db.prepare(`SELECT ${COLS} FROM pages p WHERE p.id = ? AND p.deleted_at IS NULL`).get(centre) as PageRow | undefined; // prettier-ignore
			if (!r) return notFound();
			rows.push(r);
			ids.add(centre);
			const touch = db
				.prepare(`SELECT DISTINCT source_page_id AS s, target_page_id AS t FROM page_links WHERE source_page_id = ? OR target_page_id = ?`)
				.all(centre, centre) as { s: string; t: string }[]; // prettier-ignore
			for (const l of touch) if (ids.has(l.s) && ids.has(l.t)) add(l.s, l.t);
		}
		// links across owners are not in page_links (a save projects only my own pages), so read the blocks that
		// mention the centre: my pages linking to it, and its links to pages of mine
		if (access && access.ownerId !== ownerId) {
			const mine = db
				.prepare(`SELECT p.id, b.content_json AS json FROM pages p JOIN page_blocks b ON b.page_id = p.id WHERE p.owner_id = ? AND p.deleted_at IS NULL AND b.content_json LIKE '%' || ? || '%'`)
				.all(ownerId, centre) as { id: string; json: string }[]; // prettier-ignore
			for (const b of mine)
				if (ids.has(b.id) && b.id !== centre && linkIds(b.json).includes(centre)) add(b.id, centre);
			const theirs = db.prepare(`SELECT content_json AS json FROM page_blocks WHERE page_id = ?`).all(centre) as { json: string }[]; // prettier-ignore
			for (const b of theirs) for (const t of linkIds(b.json)) if (ids.has(t)) add(centre, t);
		}
		// parent edges were drawn before a capped-out centre joined `ids`: add every one that now has both ends,
		// so a capped centre still shows its parent and its children (C4 holds at the cap)
		for (const n of rows)
			if (n.parentId && ids.has(n.parentId)) {
				const k = `parent|${n.parentId}|${n.id}`;
				if (!seen.has(k)) {
					seen.add(k);
					edges.push({ source: n.parentId, target: n.id, relation: 'parent' });
				}
			}
		// a hop follows both kinds of edge, in either direction (the full graph's "Around a page" reads them the same)
		const adj = new Map<string, string[]>();
		const push = (a: string, b: string) => {
			const list = adj.get(a);
			if (list) list.push(b);
			else adj.set(a, [b]);
		};
		for (const e of edges) {
			push(e.source, e.target);
			push(e.target, e.source);
		}
		const hops = new Map<string, number>([[centre, 0]]);
		const order = [centre];
		for (let i = 0; i < order.length; i++) {
			const id = order[i] as string;
			const h = hops.get(id) as number;
			if (h >= depth) continue;
			for (const next of adj.get(id) ?? [])
				if (!hops.has(next)) {
					hops.set(next, h + 1);
					order.push(next);
				}
		}
		// the local set is cut only by its own size: reaching the cap means "there may be more", the same rule the
		// workspace graph uses. A cut workspace alone never flags this view (card 21 review).
		truncated = order.length >= MAX_NODES;
		keep = new Set(order.slice(0, MAX_NODES));
		const byId = new Map(rows.map((r) => [r.id, r]));
		return {
			nodes: order.slice(0, MAX_NODES).flatMap((id) => {
				const r = byId.get(id);
				return r ? [toNode(r, keep)] : [];
			}),
			edges: edges.filter((e) => keep.has(e.source) && keep.has(e.target) && e.source !== e.target),
			truncated,
			generatedAt: nowUtcIso(),
		};
	}
	return {
		nodes: rows.map((n) => toNode(n, keep)),
		edges,
		truncated,
		generatedAt: nowUtcIso(),
	};
}
