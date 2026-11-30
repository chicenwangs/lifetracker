// Card 27 (D-V4-43, D-V4-49, O-1 item 7, DESIGN §2.11): Markdown -> a page tree. The `marked` lexer is already a
// dependency; no new package. One root page (file name) is always created under `Put under`, every `#` heading is
// one child page of that root (siblings only), `##`/`###` become headings inside the child, and text before the
// first `#` is the root's body. `[[Title]]` links resolve after every page exists; unsafe links become text.
import { lexer, type Token, type Tokens } from 'marked';
import { txImmediate } from './db';
import { bad } from './http';
import * as pages from './repo/pages';

export const MAX_BYTES = 1_000_000;
const MAX_TITLE = 300;
const SAFE_HREF = /^(https?:\/\/|mailto:|\/api\/attachments\/att_[0-9a-z]+$)/i;
const TONES: Record<string, string> = {
	note: 'grey',
	tip: 'blue',
	info: 'blue',
	warning: 'yellow',
	caution: 'yellow',
	danger: 'red',
};
const CALLOUT_EMOJI = '💡';

type Mark = { type: string; attrs?: Record<string, unknown> };
type Node = {
	type: string;
	text?: string;
	attrs?: Record<string, unknown>;
	marks?: Mark[];
	content?: unknown[];
};
type Doc = { type: 'doc'; content: unknown[] };
type Wiki = Node & { type: 'mdLink'; attrs: { title: string } };

export type ImportPage = { title: string; depth: 0 | 1; doc: Doc };
export type Parsed = { pages: [ImportPage, ...ImportPage[]]; count: number; empty: boolean };
export type Preview = {
	count: number;
	empty: boolean;
	pages: { title: string; depth: number }[];
	links: { connect: number; text: number };
};

const cut = (s: string) => Array.from(s).slice(0, MAX_TITLE).join('');
const textNode = (text: string, marks: Mark[] = []): Node => ({
	type: 'text',
	text,
	...(marks.length ? { marks } : {}),
});
const para = (text: string): Node => ({ type: 'paragraph', content: [textNode(text)] });

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** drop raw HTML markup, keep its text (no {@html} anywhere near the importer) */
function stripHtml(s: string): string {
	return s
		.replace(/<[^>]*>/g, ' ')
		.replace(/&(#\d+|#x[\da-f]+|[a-z]+);/gi, (m, e: string) => {
			if (e[0] === '#') {
				const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
				return Number.isFinite(n) ? String.fromCodePoint(n) : m;
			}
			return ENTITIES[e.toLowerCase()] ?? m;
		})
		.replace(/\s+/g, ' ')
		.trim();
}

/** split text into text / [[wiki title]] / soft-break nodes, carrying any surrounding marks */
function pushText(out: Node[], text: string, marks: Mark[]) {
	const line = text.replace(/\r?\n$/, '');
	line.split(/\r?\n/).forEach((part, i) => {
		if (i) out.push({ type: 'hardBreak' });
		let at = 0;
		for (const m of part.matchAll(/\[\[([^[\]]+)\]\]/g)) {
			const before = part.slice(at, m.index);
			if (before) out.push(textNode(before, marks));
			const title = (m[1] ?? '').trim();
			if (title) out.push({ type: 'mdLink', attrs: { title }, ...(marks.length ? { marks } : {}) });
			else out.push(textNode(m[0], marks));
			at = (m.index ?? 0) + m[0].length;
		}
		const rest = part.slice(at);
		if (rest) out.push(textNode(rest, marks));
	});
}

function inline(tokens: Token[] | undefined, marks: Mark[] = []): Node[] {
	const out: Node[] = [];
	for (const t of tokens ?? []) {
		switch (t.type) {
			case 'text':
			case 'escape':
				pushText(out, (t as Tokens.Text).text ?? '', marks);
				break;
			case 'strong':
				out.push(...inline((t as Tokens.Strong).tokens, [...marks, { type: 'bold' }]));
				break;
			case 'em':
				out.push(...inline((t as Tokens.Em).tokens, [...marks, { type: 'italic' }]));
				break;
			case 'del':
				out.push(...inline((t as Tokens.Del).tokens, [...marks, { type: 'strike' }]));
				break;
			case 'codespan':
				pushText(out, (t as Tokens.Codespan).text, [...marks, { type: 'code' }]);
				break;
			case 'br':
				out.push({ type: 'hardBreak' });
				break;
			case 'link': {
				const l = t as Tokens.Link;
				const link: Mark = { type: 'link', attrs: { href: l.href, ...(l.title ? { title: l.title } : {}) } };
				// an unsafe href never fails the import: the label stays as plain text (C6)
				out.push(...inline(l.tokens, SAFE_HREF.test(l.href) ? [...marks, link] : marks));
				break;
			}
			case 'image': {
				// never an image node: an image from a file stays a link to its URL
				const im = t as Tokens.Image;
				const label = im.text?.trim() || im.href;
				if (label) {
					const link: Mark = { type: 'link', attrs: { href: im.href } };
					pushText(out, label, SAFE_HREF.test(im.href) ? [...marks, link] : marks);
				}
				break;
			}
			case 'html': {
				const text = stripHtml((t as Tokens.HTML).text);
				if (text) pushText(out, text, marks);
				break;
			}
			case 'checkbox':
			case 'space':
				break;
			default: {
				const text = (t as { text?: string }).text;
				if (typeof text === 'string' && text) pushText(out, text, marks);
			}
		}
	}
	return out;
}

/** inline content of a token that may itself carry inline children (a tight list item's text) */
const itemInline = (t: Token): Node[] => {
	const nested = (t as { tokens?: Token[] }).tokens;
	return inline(nested?.length ? nested : [t]);
};

function listNodes(t: Tokens.List): Node[] {
	const make = (items: Tokens.ListItem[], task: boolean): Node => {
		const content = items.map((it) => {
			const body = itemBlocks(it);
			return task
				? { type: 'taskItem', attrs: { checked: !!it.checked }, content: body }
				: { type: 'listItem', content: body };
		});
		if (task) return { type: 'taskList', content };
		const start = typeof t.start === 'number' && t.start !== 1 ? { attrs: { start: t.start } } : {};
		return { type: t.ordered ? 'orderedList' : 'bulletList', ...start, content };
	};
	// a mixed list keeps its checked state: consecutive items with the same task flag form their own list
	const runs: { task: boolean; items: Tokens.ListItem[] }[] = [];
	for (const it of t.items) {
		const last = runs[runs.length - 1];
		if (last && last.task === !!it.task) last.items.push(it);
		else runs.push({ task: !!it.task, items: [it] });
	}
	return runs.map((r) => make(r.items, r.task));
}
function itemBlocks(it: Tokens.ListItem): Node[] {
	const out: Node[] = [];
	for (const t of it.tokens) {
		if (t.type === 'checkbox' || t.type === 'space' || t.type === 'def') continue;
		if (t.type === 'list') out.push(...listNodes(t as Tokens.List));
		else if (t.type === 'paragraph') {
			const n = inline((t as Tokens.Paragraph).tokens);
			out.push(n.length ? { type: 'paragraph', content: n } : { type: 'paragraph' });
		} else if (t.type === 'text' || t.type === 'escape') {
			const n = itemInline(t);
			out.push(n.length ? { type: 'paragraph', content: n } : { type: 'paragraph' });
		} else out.push(...blocks([t]));
	}
	return out.length ? out : [{ type: 'paragraph' }];
}

function tableNode(t: Tokens.Table): Node {
	const cell = (c: Tokens.TableCell, header: boolean): Node => {
		const n = inline(c.tokens);
		return {
			type: header ? 'tableHeader' : 'tableCell',
			content: [n.length ? { type: 'paragraph', content: n } : { type: 'paragraph' }],
		};
	};
	return {
		type: 'table',
		content: [
			{ type: 'tableRow', content: t.header.map((c) => cell(c, true)) },
			...t.rows.map((r) => ({ type: 'tableRow', content: r.map((c) => cell(c, false)) })),
		],
	};
}

/** Obsidian callouts (D-V4-49) and `<details>` -> toggle; anything else in a quote stays a quote */
function quoteNode(t: Tokens.Blockquote): Node {
	const first = t.tokens[0];
	if (first?.type === 'paragraph') {
		const lines = (first as Tokens.Paragraph).text.split(/\r?\n/);
		const m = (lines[0] ?? '').match(/^\[!(\w+)\](.*)$/i);
		const tone = m ? TONES[(m[1] ?? '').toLowerCase()] : undefined;
		if (tone) {
			// the marker line goes; its optional title stays as the callout's first line (no text is lost)
			const rest = [m?.[2] ?? '', ...lines.slice(1)].join('\n').trim();
			const body = [...(rest ? (lexer(rest) as Token[]) : []), ...t.tokens.slice(1)];
			const content = blocks(body);
			return {
				type: 'callout',
				attrs: { tone, emoji: CALLOUT_EMOJI },
				content: content.length ? content : [{ type: 'paragraph' }],
			};
		}
	}
	return { type: 'blockquote', content: blocks(t.tokens) };
}

function detailsOpen(html: string): { open: boolean; summary: Node[] } | null {
	const m = html.match(/<details\b([^>]*)>/i);
	if (!m) return null;
	const s = html.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i);
	const summaryTokens = s ? (lexer(s[1] ?? '') as Token[]) : [];
	const summary = summaryTokens.flatMap((t) =>
		t.type === 'paragraph' ? inline((t as Tokens.Paragraph).tokens) : [],
	);
	return { open: /\bopen\b/i.test(m[1] ?? ''), summary: summary.length ? summary : [textNode('')] };
}

function blocks(tokens: Token[]): Node[] {
	const out: Node[] = [];
	for (let i = 0; i < tokens.length; i++) {
		const t = tokens[i];
		if (!t) continue;
		switch (t.type) {
			case 'paragraph': {
				const n = inline((t as Tokens.Paragraph).tokens);
				out.push(n.length ? { type: 'paragraph', content: n } : { type: 'paragraph' });
				break;
			}
			case 'heading': {
				const h = t as Tokens.Heading;
				const n = inline(h.tokens);
				out.push({
					type: 'heading',
					attrs: { level: Math.min(Math.max(h.depth, 1), 3) },
					...(n.length ? { content: n } : {}),
				});
				break;
			}
			case 'list':
				out.push(...listNodes(t as Tokens.List));
				break;
			case 'blockquote':
				out.push(quoteNode(t as Tokens.Blockquote));
				break;
			case 'code': {
				const c = t as Tokens.Code;
				out.push({
					type: 'codeBlock',
					...(c.lang ? { attrs: { language: c.lang } } : {}),
					content: c.text ? [textNode(c.text.replace(/\n$/, ''))] : [],
				});
				break;
			}
			case 'hr':
				out.push({ type: 'horizontalRule' });
				break;
			case 'table':
				out.push(tableNode(t as Tokens.Table));
				break;
			case 'html': {
				const open = detailsOpen((t as Tokens.HTML).text);
				if (open) {
					const inner: Token[] = [];
					let j = i + 1;
					for (; j < tokens.length; j++) {
						const tk = tokens[j];
						if (!tk) break;
						if (tk.type === 'html' && /<\/details\s*>/i.test((tk as Tokens.HTML).text)) break;
						inner.push(tk);
					}
					out.push({
						type: 'toggle',
						attrs: { open: open.open },
						content: [{ type: 'paragraph', content: open.summary }, ...blocks(inner)],
					});
					i = j;
				} else {
					const text = stripHtml((t as Tokens.HTML).text);
					if (text) out.push(para(text));
				}
				break;
			}
			default: {
				const text = (t as { text?: string }).text;
				if (typeof text === 'string' && text.trim()) out.push(para(text.trim()));
			}
		}
	}
	return out;
}

/** split the flat token list into the root body and one section per `#` heading (a `#` inside `<details>` stays inside) */
function split(source: string): { root: Token[]; sections: { title: string; tokens: Token[] }[] } {
	const tokens = lexer(source) as Token[];
	const root: Token[] = [];
	const sections: { title: string; tokens: Token[] }[] = [];
	let inDetails = false;
	for (const t of tokens) {
		const html = t.type === 'html' ? (t as Tokens.HTML).text : '';
		if (!inDetails && /<details\b/i.test(html)) inDetails = true;
		const last = sections[sections.length - 1];
		const bucket = last ? last.tokens : root;
		if (!inDetails && t.type === 'heading' && (t as Tokens.Heading).depth === 1) {
			sections.push({ title: cut((t as Tokens.Heading).text.trim()), tokens: [] });
		} else bucket.push(t);
		if (inDetails && /<\/details\s*>/i.test(html)) inDetails = false;
	}
	return { root, sections };
}

/** file name -> root title: no `.md`, trimmed, 300 characters, `Imported page` when empty (D-V4-43) */
export function rootTitle(fileName: string): string {
	return cut(fileName.replace(/\.md$/i, '').trim()) || 'Imported page';
}

export function parseMarkdown(fileName: string, source: string): Parsed {
	const { root, sections } = split(source);
	const title = rootTitle(fileName);
	const list: [ImportPage, ...ImportPage[]] = [
		{ title, depth: 0, doc: { type: 'doc', content: blocks(root) } },
		...sections.map((s) => ({
			title: s.title,
			depth: 1 as const,
			doc: { type: 'doc' as const, content: blocks(s.tokens) },
		})),
	];
	// zero content = no section and nothing the parser can turn into a block in the root
	const first = list[0];
	const empty = sections.length === 0 && first.doc.content.length === 0;
	return { pages: list, count: empty ? 0 : list.length, empty };
}

function walkWiki(docs: Doc[]): string[] {
	const out: string[] = [];
	const walk = (nodes: unknown[]) => {
		for (const raw of nodes) {
			const n = raw as Node;
			if (n.type === 'mdLink') out.push(String(n.attrs?.title ?? ''));
			if (Array.isArray(n.content)) walk(n.content);
		}
	};
	for (const d of docs) walk(d.content);
	return out;
}

// the id shape newId('pg') makes: 19 characters, so a [[Title]] measured as a pageLink is never underestimated
const PLACEHOLDER = 'pg_0000000000000000';

/** the document as it will be stored: every [[Title]] counted as the larger of its pageLink node (resolved) and
 *  its literal text (unresolved). Over-estimating is safe; under-estimating would let the save refuse later (C7). */
function asStored(nodes: unknown[]): void {
	for (let i = 0; i < nodes.length; i++) {
		const n = nodes[i] as Wiki;
		if (n?.type === 'mdLink') {
			const title = String(n.attrs?.title ?? '');
			const marks = n.marks?.length ? { marks: n.marks } : {};
			const link = { type: 'pageLink', attrs: { pageId: PLACEHOLDER }, ...marks };
			const text = { type: 'text', text: `[[${title}]]`, ...marks };
			nodes[i] = JSON.stringify(link).length >= JSON.stringify(text).length ? link : text;
			continue;
		}
		if (n && Array.isArray(n.content)) asStored(n.content);
	}
}
function stored(doc: Doc): Doc {
	const copy = JSON.parse(JSON.stringify(doc)) as Doc;
	asStored(copy.content);
	return copy;
}

function checkPage(p: ImportPage): void {
	// a page over the normal save cap is refused before anything is written, in plain words
	const doc = stored(p.doc);
	if (JSON.stringify(doc).length > pages.MAX_DOC_BYTES)
		bad(
			`The page "${p.title || 'Imported page'}" is too big to import (over 1 MB). Split the Markdown file.`,
			'too_large',
		);
	try {
		pages.checkDoc(doc);
	} catch (e) {
		bad(
			`The page "${p.title || 'Imported page'}" has content this importer cannot save: ${e instanceof Error ? e.message : 'bad content'}`,
			'bad_content',
		);
	}
}

function previewOf(ownerId: string, parsed: Parsed): Preview {
	const planned = parsed.pages.map((p) => p.title);
	const existing = pages.idsByTitle(ownerId, walkWiki(parsed.pages.map((p) => p.doc)));
	const set = new Set(planned);
	let connect = 0;
	let text = 0;
	for (const title of walkWiki(parsed.pages.map((p) => p.doc))) {
		if (existing[title] || set.has(title)) connect++;
		else text++;
	}
	return {
		count: parsed.count,
		empty: parsed.empty,
		pages: parsed.pages.map((p) => ({ title: p.title, depth: p.depth })),
		links: { connect, text },
	};
}

export function previewMarkdown(ownerId: string, fileName: string, source: string): Preview {
	const parsed = parseMarkdown(fileName, source);
	if (parsed.empty) return { count: 0, empty: true, pages: [], links: { connect: 0, text: 0 } };
	for (const p of parsed.pages) checkPage(p);
	return previewOf(ownerId, parsed);
}

function resolve(nodes: unknown[], map: Record<string, string>): void {
	for (let i = 0; i < nodes.length; i++) {
		const n = nodes[i] as Wiki;
		if (n?.type === 'mdLink') {
			const title = String(n.attrs?.title ?? '');
			const id = map[title];
			const marks = n.marks?.length ? { marks: n.marks } : {};
			nodes[i] = id
				? { type: 'pageLink', attrs: { pageId: id }, ...marks }
				: { type: 'text', text: `[[${title}]]`, ...marks };
			continue;
		}
		if (n && Array.isArray(n.content)) resolve(n.content, map);
	}
}

/** create the whole tree in one transaction; `pageIds` lists every created page so Undo can trash them in one batch */
export function importMarkdown(
	ownerId: string,
	fileName: string,
	source: string,
	parentId: string | null,
): { pageIds: string[]; rootId: string; count: number } {
	const parsed = parseMarkdown(fileName, source);
	if (parsed.empty) bad('No pages found — nothing to import', 'empty');
	for (const p of parsed.pages) checkPage(p);
	// existing pages win title clashes (D-V4-43), so the lookup is taken before this import creates anything
	const existing = pages.idsByTitle(ownerId, walkWiki(parsed.pages.map((p) => p.doc)));
	return txImmediate(() => {
		const [root, ...children] = parsed.pages;
		const rootPage = pages.create(ownerId, { parentId, title: root.title });
		const pageIds = [rootPage.id];
		const madeChildren: { id: string; page: ImportPage }[] = [];
		for (const c of children) {
			const pg = pages.create(ownerId, { parentId: rootPage.id, title: c.title });
			pageIds.push(pg.id);
			madeChildren.push({ id: pg.id, page: c });
		}
		const map: Record<string, string> = { ...existing };
		// the first page this import created with a title resolves the rest of that title's links
		if (!map[root.title]) map[root.title] = rootPage.id;
		for (const m of madeChildren) if (!map[m.page.title]) map[m.page.title] = m.id;
		for (const p of parsed.pages) resolve(p.doc.content, map);
		pages.update(ownerId, rootPage.id, { doc: root.doc });
		for (const m of madeChildren) pages.update(ownerId, m.id, { doc: m.page.doc });
		return { pageIds, rootId: rootPage.id, count: parsed.count };
	});
}
