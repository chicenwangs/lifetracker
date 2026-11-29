<!-- Pages editor (FEATURES §6 PG-EDIT/BLOCKS/SLASH/MOVE/INLINE/TABLE/LINK). Tiptap is created in onMount and
     destroyed on teardown; only its reference is raw state, so the template can read it and Tiptap never sees a proxy (ADR-002).
     Autosave ~600 ms after the last change; failed save keeps the text. -->
<script lang="ts">
	import { askText } from '$lib/client/dialog.svelte';
	import { invalidateAll } from '$lib/client/refresh';
	import { finePointer } from '$lib/client/phone';
	import ActionSheet from '$lib/components/ActionSheet.svelte';
	import { onMount } from 'svelte';
	import { Editor, type Content } from '@tiptap/core';
	import StarterKit from '@tiptap/starter-kit';
	import { TableKit } from '@tiptap/extension-table';
	import { TaskItem, TaskList } from '@tiptap/extension-list';
	import Image from '@tiptap/extension-image';
	import { del, patch, get, post } from '$lib/client/api';
	import { showError, showToast } from '$lib/client/toast.svelte';
	import {
		BlockKeys,
		Callout,
		DatabaseBlock,
		PageLink,
		PageMention,
		Slash,
		TableOfContents,
		Toggle,
		CALLOUT_TONES,
		blockOps,
		type MentionItem,
		type SlashItem,
	} from './extensions.svelte';
	import type { PageDTO } from '$lib/types';

	let {
		page,
		onsaved,
		onstate,
	}: {
		page: PageDTO;
		onsaved?: (p: PageDTO) => void;
		onstate?: (s: 'saving' | 'saved' | 'failed' | 'conflict') => void;
	} = $props();

	let el: HTMLDivElement | undefined = $state();
	let editor: Editor | null = $state.raw(null);
	let revision = 0;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let pending = false;
	let inTable = $state(false);
	let marks = $state<Record<string, boolean>>({});
	// card 18: the current block is a callout (its Colour control shows only then), and its tone
	let inCallout = $state(false);
	let tone = $state('yellow');
	const canEdit = $derived(page.access !== 'view');

	// ---------- "/" menu ----------
	const ITEMS: SlashItem[] = [
		{ title: 'Text', run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
		{ title: 'Heading 1', hint: '#', run: (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 1 }).run() },
		{ title: 'Heading 2', hint: '##', run: (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 2 }).run() },
		{ title: 'Heading 3', hint: '###', run: (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 3 }).run() },
		{ title: 'Bullet list', hint: '-', run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
		{ title: 'Numbered list', hint: '1.', run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
		{ title: 'To-do list', hint: '[]', run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
		{ title: 'Divider', hint: '---', run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
		{ title: 'Table', run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
		{ title: 'Quote', run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
		{ title: 'Callout', hint: 'Highlight a note', run: (e, r) => e.chain().focus().deleteRange(r).insertContent({ type: 'callout', attrs: { emoji: '💡', tone: 'yellow' }, content: [{ type: 'paragraph' }] }).run() },
		{ title: 'Toggle', hint: 'Hide details under a line', run: (e, r) => e.chain().focus().deleteRange(r).insertContent({ type: 'toggle', attrs: { open: false }, content: [{ type: 'paragraph' }, { type: 'paragraph' }] }).run() },
		{ title: 'Table of contents', hint: "List this page's headings", keys: 'toc', run: (e, r) => e.chain().focus().deleteRange(r).insertContent({ type: 'toc' }).run() },
		{ title: 'Code', run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run() },
		{ title: 'Database', hint: 'table of records', run: (e, r) => { e.chain().focus().deleteRange(r).run(); void addDatabase(); } },
		{ title: 'Link to page', hint: 'internal', run: (e, r) => e.chain().focus().deleteRange(r).insertContent('[[').run() },
		{ title: 'Image', hint: 'upload', run: (e, r) => { e.chain().focus().deleteRange(r).run(); pickFile('image'); } },
		{ title: 'File', hint: 'upload', run: (e, r) => { e.chain().focus().deleteRange(r).run(); pickFile('file'); } },
	]; // prettier-ignore
	const items = (q: string) =>
		ITEMS.filter((i) => `${i.title} ${i.keys ?? ''}`.toLowerCase().includes(q.toLowerCase())).slice(
			0,
			ITEMS.length,
		);

	async function addDatabase() {
		try {
			const r = await post<{ database: { id: string } }>('/api/databases', { pageId: page.id });
			editor
				?.chain()
				.focus()
				.insertContent({ type: 'database', attrs: { databaseId: r.database.id } })
				.run();
		} catch (e) {
			showError(e);
		}
	}
	// ---------- "[[" page picker (PG-LINK, DESIGN §2.4) ----------
	/** rows of the last good query: a failed one keeps what is on screen (DESIGN §3) */
	let mentionLast: MentionItem[] = [];
	let mentionBusy = false;
	function insertMention(
		e: Editor,
		range: { from: number; to: number },
		h: { id: string; title: string; icon?: string | null; archived?: boolean },
	) {
		(e.storage as unknown as { pageLink: { titles: PageDTO['links'] } }).pageLink.titles[h.id] = {
			title: h.title,
			icon: h.icon ?? null,
			archived: !!h.archived,
		};
		e.chain()
			.focus()
			.deleteRange(range)
			.insertContent([
				{ type: 'pageLink', attrs: { pageId: h.id } },
				{ type: 'text', text: ' ' },
			])
			.run();
	}
	/** D-V4-31: undo trashes the new page and drops the link node this run inserted */
	function dropMention(e: Editor, id: string) {
		const hit: { from: number; to: number }[] = [];
		e.state.doc.descendants((n, pos) => {
			if (n.type.name === 'pageLink' && n.attrs.pageId === id) hit.push({ from: pos, to: pos + n.nodeSize });
		});
		if (hit[0]) e.chain().focus().deleteRange(hit[0]).run();
	}
	/** this target's link nodes removed from a doc, or `changed: false` */
	function stripLinks(nodes: unknown[], id: string): { content: unknown[]; changed: boolean } {
		let changed = false;
		const content = nodes.flatMap((n) => {
			const o = n as { type?: string; attrs?: { pageId?: string }; content?: unknown[] };
			if (o.type === 'pageLink' && o.attrs?.pageId === id) {
				changed = true;
				return [];
			}
			const inner = Array.isArray(o.content) ? stripLinks(o.content, id) : null;
			if (!inner?.changed) return [n];
			changed = true;
			return [{ ...o, content: inner.content }];
		});
		return { content, changed };
	}
	/** the editor is gone (the user navigated away): drop this target's link nodes from the saved source page,
	 * so Undo never leaves a chip that later reads "Unavailable page" (D-V4-31). One retry on a 409. */
	async function unlinkOnServer(sourceId: string, targetId: string) {
		for (let attempt = 0; attempt < 2; attempt++) {
			const r = await get<{ page: PageDTO }>(`/api/pages/${sourceId}`);
			const { content, changed } = stripLinks(r.page.doc.content, targetId);
			if (!changed) return;
			try {
				await patch(`/api/pages/${sourceId}`, {
					doc: { type: 'doc', content },
					revision: r.page.revision,
				});
				return;
			} catch (err) {
				if ((err as { status?: number }).status !== 409 || attempt) throw err;
			}
		}
	}
	/** the create row: a child of the page being edited (D-V4-31) */
	async function createMention(e: Editor, range: { from: number; to: number }, title: string) {
		if (mentionBusy || page.access !== 'owner') return;
		mentionBusy = true;
		const source = page.id; // captured: the editor may be gone by the time the POST lands
		try {
			const r = await post<{ page: PageDTO }>('/api/pages', {
				parentId: source,
				title: title.slice(0, 300),
			});
			const shown = r.page.title || 'Untitled';
			// navigated away mid-POST: there is no caret to insert at, so say the link was not added
			const linked = editor === e;
			if (linked) insertMention(e, range, r.page);
			showToast(linked ? `Created "${shown}"` : `Created "${shown}" · no link (you left the page)`, {
				undo: async () => {
					try {
						await del(`/api/pages/${r.page.id}`);
					} catch (err) {
						showError(err);
					}
					if (linked && editor === e) dropMention(e, r.page.id);
					else await unlinkOnServer(source, r.page.id).catch(showError); // no stray "Unavailable page"
					await invalidateAll().catch(() => {});
				},
			});
			await invalidateAll().catch(() => {}); // the sidebar shows the new child
		} catch (err) {
			showError(err); // the "[[text" stays, ready to retry
		} finally {
			mentionBusy = false;
		}
	}
	async function mentionItems(q: string): Promise<MentionItem[]> {
		const t = q.trim();
		if (!navigator.onLine) return (mentionLast = []); // the menu shows one line; nothing is sent
		type Row = { id: string; title: string; icon: string | null; parent?: string | null; archived?: boolean };
		try {
			const rows: Row[] = t
				? (
						await get<{ hits: { id: string; title: string; icon: string | null; archived: number }[] }>(
							`/api/pages/find?q=${encodeURIComponent(t)}`,
						)
					).hits
						.filter((h) => h.id !== page.id)
						.map((h) => ({ id: h.id, title: h.title, icon: h.icon, archived: !!h.archived }))
				: (
						await get<{ pages: { id: string; title: string; icon: string | null; parent: string | null }[] }>(
							`/api/pages/recent?n=10&exclude=${encodeURIComponent(page.id)}`, // never a link to itself (D-V4-56)
						)
					).pages;
			const items: MentionItem[] = rows.map((h) => ({ ...h, run: (e, r) => insertMention(e, r, h) }));
			if (t && page.access === 'owner') {
				const title = t.slice(0, 300);
				items.push({ title, create: true, run: (e, r) => void createMention(e, r, title) });
			}
			return (mentionLast = items);
		} catch (err) {
			showError(err);
			// the last good rows stay on screen; if they had a create row it keeps matching the visible
			// "[[text, never the previous query's title (a click would create the wrong page)
			const hadCreate = mentionLast.some((i) => i.create);
			const kept = mentionLast.filter((i) => !i.create);
			if (hadCreate && t && page.access === 'owner') {
				const title = t.slice(0, 300);
				kept.push({ title, create: true, run: (e2, r) => void createMention(e2, r, title) });
			}
			return (mentionLast = kept);
		}
	}

	// ---------- uploads ----------
	let fileInput: HTMLInputElement | undefined = $state();
	let fileKind: 'image' | 'file' = 'image';
	function pickFile(k: 'image' | 'file') {
		fileKind = k;
		if (fileInput) {
			fileInput.accept = k === 'image' ? 'image/png,image/jpeg,image/gif,image/webp' : '';
			fileInput.click();
		}
	}
	async function upload(f: File) {
		const lim = await fetch('/api/attachments').then((r) => r.json());
		if (f.size > lim.maxBytes) return showToast(`${f.name} is too big (max ${Math.round(lim.maxBytes / 1048576)} MB).`, { kind: 'error' });
		const ext = (/\.([a-z0-9]+)$/i.exec(f.name)?.[1] ?? '').toLowerCase();
		if (!lim.types.includes(ext)) return showToast(`${f.name}: this file type isn't allowed.`, { kind: 'error' });
		const r = await fetch(`/api/attachments?name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'content-type': f.type || 'application/octet-stream' }, body: f });
		const j = await r.json();
		if (!r.ok) throw new Error(j?.error?.message ?? 'Upload failed');
		if (!editor) return;
		if (fileKind === 'image') {
			const alt = await askText('Describe the image (alt text, required)', { value: f.name.replace(/\.[^.]+$/, ''), ok: 'Add image' }); // prettier-ignore
			if (!alt) return showToast('Image not added: it needs a description.', { kind: 'error' });
			editor.chain().focus().setImage({ src: j.attachment.url, alt }).run();
		} else {
			editor.chain().focus().insertContent({ type: 'paragraph', content: [{ type: 'text', text: `📎 ${f.name}`, marks: [{ type: 'link', attrs: { href: j.attachment.url } }] }] }).run();
		}
	} // prettier-ignore

	// ---------- save ----------
	function changed() {
		pending = true;
		onstate?.('saving');
		if (timer) clearTimeout(timer);
		timer = setTimeout(flush, 600);
	}
	let inflight: Promise<void> | null = null;
	/** true = nothing was pending or the save went through; false = the text is still here and unsaved */
	export async function flush(): Promise<boolean> {
		if (timer) clearTimeout(timer);
		timer = null;
		if (inflight) await inflight;
		if (!pending || !editor) return true;
		pending = false;
		const doc = editor.getJSON();
		let ok = true;
		inflight = (async () => {
			try {
				const r = await patch<{ page: PageDTO }>(`/api/pages/${page.id}`, { doc, revision });
				revision = r.page.revision;
				onstate?.(pending ? 'saving' : 'saved');
				onsaved?.(r.page);
			} catch (e) {
				ok = false;
				pending = true; // text stays here; next change or Retry tries again
				const conflict = (e as { status?: number }).status === 409;
				onstate?.(conflict ? 'conflict' : 'failed');
				showError(e);
			} finally {
				inflight = null;
			}
		})();
		await inflight;
		return ok;
	}
	export const setRevision = (r: number) => (revision = r);
	export const retry = () => ((pending = true), flush());
	export const dirty = () => pending || !!inflight;

	onMount(() => {
		revision = page.revision;
		const ed = new Editor({
			element: el,
			extensions: [
				StarterKit.configure({ link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'], HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } } }),
				TableKit.configure({ table: { resizable: false } }),
				TaskList,
				TaskItem.configure({ nested: true }),
				Image.configure({ inline: false }),
				PageLink.configure({ titles: page.links }),
				DatabaseBlock.configure({ access: page.access }),
				Callout,
				Toggle,
				TableOfContents,
				BlockKeys,
				Slash.configure({ items }),
				PageMention.configure({ items: mentionItems }),
			],
			content: (page.doc.content.length ? page.doc : { type: 'doc', content: [{ type: 'paragraph' }] }) as Content,
			editable: page.access !== 'view',
			editorProps: { attributes: { 'aria-label': 'Page content', class: 'pm' } },
			onUpdate: changed,
			onTransaction: ({ editor: e }) => {
				inTable = e.isActive('table');
				inCallout = e.isActive('callout');
				tone = String(e.getAttributes('callout').tone ?? 'yellow');
				marks = { bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'), code: e.isActive('code'), link: e.isActive('link') };
			},
		}); // prettier-ignore
		// internal links open in the app
		ed.view.dom.addEventListener('click', (ev) => {
			const a = (ev.target as HTMLElement).closest('a.pl[href]') as HTMLAnchorElement | null;
			if (a) {
				ev.preventDefault();
				location.href = a.href;
			}
		});
		editor = ed;
		// Ctrl+Z / Ctrl+Y on a page = this page's undo, even after a toolbar click took focus out of the text
		// (the app-wide undo would otherwise undo the last planner action instead)
		const keys = (e: KeyboardEvent) => {
			const k = e.key.toLowerCase();
			if (!(e.ctrlKey || e.metaKey) || e.altKey || (k !== 'z' && k !== 'y') || !ed.isEditable) return;
			const t = e.target as HTMLElement;
			if (ed.view.dom.contains(t) || t.closest?.('input, textarea, select, [contenteditable]')) return;
			if (document.querySelector('[aria-modal="true"]')) return;
			e.preventDefault();
			e.stopImmediatePropagation();
			const c = ed.chain().focus();
			(k === 'y' || e.shiftKey ? c.redo() : c.undo()).run();
		};
		addEventListener('keydown', keys, true);
		return () => {
			removeEventListener('keydown', keys, true);
			if (pending) void flush();
			ed.destroy();
			editor = null;
		};
	});

	const cmd = (f: (c: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) =>
		editor && f(editor.chain().focus()).run();
	async function setLink() {
		if (!editor) return;
		if (editor.isActive('link')) return cmd((c) => c.unsetLink());
		const href = await askText('Link address (https://…)', { ok: 'Add link' });
		if (!href) return;
		if (!/^(https?:\/\/|mailto:)/i.test(href))
			return showToast('Links must start with https://, http:// or mailto:', { kind: 'error' });
		cmd((c) => c.extendMarkRange('link').setLink({ href }));
	}
	const op = (f: keyof typeof blockOps) => editor && (f === 'move' ? null : blockOps[f](editor.view));
	// card 18 (D-V4-24): tone lives in today's block actions until card 29 moves it into the ⋮⋮ menu
	const setTone = (v: string) => {
		if (!editor || !editor.isEditable) return;
		editor.chain().focus().updateAttributes('callout', { tone: v }).run();
	};
	// phone (#98): toolbar docks above the keyboard only while typing; block actions in one sheet
	let typing = $state(false);
	let blockMenu = $state(false);
	let colourMenu = $state(false);
	onMount(() => {
		const dom = el?.querySelector('.pm');
		const on = () => (typing = true);
		const off = (e: Event) => {
			const to = (e as FocusEvent).relatedTarget as HTMLElement | null;
			// microtask: removing the focused editor fires focusout inside Svelte's teardown, where state writes throw (#297)
			if (!to?.closest('.tools')) queueMicrotask(() => (typing = false));
		};
		dom?.addEventListener('focusin', on);
		dom?.addEventListener('focusout', off);
		return () => {
			dom?.removeEventListener('focusin', on);
			dom?.removeEventListener('focusout', off);
		};
	});
</script>

<!-- mousedown kept off the buttons so the text keeps focus + selection (Ctrl+Z still undoes in the page) -->
<div
	class="tools"
	class:typing
	role="toolbar"
	tabindex="-1"
	aria-label="Formatting and block tools"
	onmousedown={(e) => (e.target as HTMLElement).closest('button') && e.preventDefault()}
>
	<button
		type="button"
		class="t"
		aria-pressed={marks.bold}
		aria-label="Bold"
		title={$finePointer ? 'Bold (Ctrl+B)' : undefined}
		onclick={() => cmd((c) => c.toggleBold())}><b>B</b></button
	>
	<button
		type="button"
		class="t"
		aria-pressed={marks.italic}
		aria-label="Italic"
		title={$finePointer ? 'Italic (Ctrl+I)' : undefined}
		onclick={() => cmd((c) => c.toggleItalic())}><i>I</i></button
	>
	<button
		type="button"
		class="t"
		aria-pressed={marks.underline}
		aria-label="Underline"
		title={$finePointer ? 'Underline (Ctrl+U)' : undefined}
		onclick={() => cmd((c) => c.toggleUnderline())}><u>U</u></button
	>
	<button
		type="button"
		class="t"
		aria-pressed={marks.strike}
		title="Strike"
		onclick={() => cmd((c) => c.toggleStrike())}><s>S</s></button
	>
	<button
		type="button"
		class="t"
		aria-pressed={marks.code}
		title="Inline code"
		onclick={() => cmd((c) => c.toggleCode())}>&lt;/&gt;</button
	>
	<button type="button" class="t" aria-pressed={marks.link} title="Link" onclick={setLink}>Link</button>
	<span class="sep"></span>
	<button type="button" class="t ph" aria-label="Block actions" onclick={() => (blockMenu = true)}>⋯</button>
	<button
		type="button"
		class="t desk"
		title="Move block up (Alt+↑)"
		aria-label="Move block up"
		onclick={() => editor && blockOps.move(editor.view, -1)}>↑</button
	>
	<button
		type="button"
		class="t desk"
		title="Move block down (Alt+↓)"
		aria-label="Move block down"
		onclick={() => editor && blockOps.move(editor.view, 1)}>↓</button
	>
	<button type="button" class="t desk" title="Duplicate block" onclick={() => op('duplicate')}
		>Duplicate</button
	>
	<button type="button" class="t desk" title="Delete block" onclick={() => op('remove')}>Delete block</button>
	<!-- card 18 (D-V4-24): the callout tone, in today's desktop desk group (card 29 moves it to ⋮⋮) -->
	{#if inCallout && canEdit}
		<select
			class="t desk"
			aria-label="Colour"
			title="Callout colour"
			value={tone}
			onchange={(e) => setTone(e.currentTarget.value)}
		>
			{#each CALLOUT_TONES as t (t.value)}<option value={t.value}>{t.label}</option>{/each}
		</select>
	{/if}
	{#if inTable}
		<span class="sep"></span>
		<button type="button" class="t" onclick={() => cmd((c) => c.addRowAfter())}>+ Row</button>
		<button type="button" class="t" onclick={() => cmd((c) => c.addColumnAfter())}>+ Col</button>
		<button type="button" class="t" onclick={() => cmd((c) => c.deleteRow())}>− Row</button>
		<button type="button" class="t" onclick={() => cmd((c) => c.deleteColumn())}>− Col</button>
	{:else}
		<span class="hint desk">Type / for blocks</span>
	{/if}
</div>
<div class="doc" bind:this={el}></div>
<input
	class="sr-only"
	type="file"
	aria-label="Insert image or file"
	bind:this={fileInput}
	onchange={async (e) => {
		const f = e.currentTarget.files?.[0];
		e.currentTarget.value = '';
		if (f) await upload(f).catch(showError);
	}}
/>

{#if blockMenu && editor}
	{@const run = (f: () => unknown) => () => (f(), editor?.commands.focus())}
	<ActionSheet
		title="Block"
		actions={[
			// card 18: the phone path for a callout's tone, only while it can be written
			...(inCallout && editor.isEditable ? [{ label: 'Colour', run: () => (colourMenu = true) }] : []),
			{ label: 'Move up', run: run(() => editor && blockOps.move(editor.view, -1)) },
			{ label: 'Move down', run: run(() => editor && blockOps.move(editor.view, 1)) },
			{ label: 'Duplicate', run: run(() => op('duplicate')) },
			{ label: 'Delete block', danger: true, run: run(() => op('remove')) },
		]}
		onclose={() => (blockMenu = false)}
	/>
{/if}
{#if colourMenu}
	{@const run = (f: () => unknown) => () => (f(), editor?.commands.focus())}
	<ActionSheet
		title="Colour"
		actions={CALLOUT_TONES.map((t) => ({ label: t.label, run: run(() => setTone(t.value)) }))}
		onclose={() => (colourMenu = false)}
	/>
{/if}

<style>
	.tools {
		position: sticky;
		top: 64px;
		z-index: 5;
		display: flex;
		flex-wrap: wrap;
		gap: 2px;
		align-items: center;
		margin: 0 -8px 12px;
		padding: 4px;
		border-radius: 10px;
		background: var(--ground);
	}
	.t {
		min-width: 28px;
		min-height: 28px;
		padding: 0 8px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--ink);
		font: inherit;
		font-size: 12.5px;
		cursor: pointer;
	}
	.ph {
		display: none;
	}
	/* phone (#98): 48 dp, one scrolling row docked to the bottom of the (keyboard-shrunk, #118) screen while
	   typing, over the tab bar; gone otherwise */
	@media (max-width: 699px), (pointer: coarse) and (max-height: 500px) {
		.t {
			min-width: 48px;
			min-height: 48px;
			flex: none;
		}
		.desk {
			display: none !important;
		}
		.ph {
			display: inline-block;
		}
		.tools {
			display: none;
		}
		.tools.typing {
			display: flex;
			position: fixed;
			left: 0;
			right: 0;
			bottom: 0;
			top: auto;
			z-index: 60;
			margin: 0;
			padding: 0 calc(4px + env(safe-area-inset-right)) env(safe-area-inset-bottom)
				calc(4px + env(safe-area-inset-left));
			border-radius: 0;
			flex-wrap: nowrap;
			overflow-x: auto;
			scrollbar-width: none;
			background: var(--card);
			border-top: 1.5px solid var(--rule);
		}
		.tools.typing::-webkit-scrollbar {
			display: none;
		}
		.doc {
			padding-bottom: 64px; /* last line clears the docked toolbar */
		}
		/* 22 px box, 48 dp to tap */
		.doc :global(ul[data-type='taskList'] li > label) {
			position: relative;
		}
		.doc :global(ul[data-type='taskList'] li > label::after) {
			content: '';
			position: absolute;
			inset: -12px;
		}
		.doc :global(ul[data-type='taskList'] input) {
			width: 22px;
			height: 22px;
		}
	}
	.t:hover {
		background: var(--card);
	}
	.t[aria-pressed='true'] {
		background: var(--ink);
		color: var(--card);
	}
	.sep {
		width: 1px;
		height: 18px;
		background: var(--rule);
		margin: 0 4px;
	}
	.tools .hint {
		margin-left: auto;
		padding-right: 6px;
	}
	.doc :global(.pm) {
		outline: none;
		min-height: 50vh;
		font-size: 15px;
		line-height: 1.6;
		color: var(--ink);
	}
	/* desktop: bigger text (owner 2026-11-16: had to squint) */
	@media (min-width: 1024px) {
		.doc :global(.pm) {
			font-size: 17px;
		}
	}
	.doc :global(.pm > *) {
		margin: 3px 0;
	}
	.doc :global(.pm p) {
		margin: 3px 0;
	}
	.doc :global(.pm h1) {
		font-size: 26px;
		margin: 18px 0 6px;
	}
	.doc :global(.pm h2) {
		font-size: 21px;
		margin: 14px 0 4px;
	}
	.doc :global(.pm h3) {
		font-size: 17px;
		margin: 12px 0 4px;
	}
	.doc :global(.pm > :first-child) {
		margin-top: 0;
	}
	.doc :global(.pm ul),
	.doc :global(.pm ol) {
		margin: 6px 0;
		padding-left: 22px;
	}
	.doc :global(.pm li p) {
		margin: 0;
	}
	.doc :global(.pm hr) {
		border: 0;
		border-top: 1.5px solid var(--rule);
		margin: 14px 0;
	}
	.doc :global(.pm p.is-empty:first-child::before),
	.doc :global(.pm > p:only-child:empty::before) {
		content: 'Type / to add a block';
		color: var(--quiet);
		pointer-events: none;
		float: left;
		height: 0;
	}
	.doc :global(table) {
		border-collapse: collapse;
		width: 100%;
		margin: 8px 0;
		font-size: 14px;
	}
	.doc :global(td),
	.doc :global(th) {
		border: 1px solid var(--rule);
		padding: 6px 10px;
		min-width: 60px;
		vertical-align: top;
		text-align: left;
	}
	.doc :global(th) {
		background: var(--ground);
	}
	.doc :global(ul[data-type='taskList']) {
		list-style: none;
		padding-left: 0;
	}
	.doc :global(ul[data-type='taskList'] li) {
		display: flex;
		align-items: flex-start;
		gap: 6px;
		margin: 4px 0;
	}
	.doc :global(ul[data-type='taskList'] li > label) {
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 24px;
		height: max(1.6em, 24px);
	}
	.doc :global(ul[data-type='taskList'] input) {
		width: 16px;
		height: 16px;
		margin: 0;
	}
	.doc :global(ul[data-type='taskList'] li > div) {
		flex: 1;
		min-width: 0;
	}
	.doc :global(ul[data-type='taskList'] li[data-checked='true'] > div) {
		text-decoration: line-through;
		color: var(--quiet);
	}
	.doc :global(img) {
		max-width: 100%;
		border-radius: 8px;
	}
	/* external links: underline = not colour alone; padding lifts the hit area to 24 px (#284) */
	.doc :global(.pm a:not(.pl)) {
		text-decoration: underline;
		padding: 3px 0;
	}
	.doc :global(a.pl) {
		padding: 0 4px;
		border-radius: 4px;
		background: var(--pill);
		color: var(--pill-ink);
		text-decoration: none;
	}
	.doc :global(a.pl.arch) {
		font-style: italic;
	}
	.doc :global(a.pl.gone) {
		opacity: 0.6;
		text-decoration: line-through;
	}
	.doc :global(blockquote) {
		border-left: 3px solid var(--rule);
		margin-left: 0;
		padding-left: 12px;
	}
	/* card 18 (DESIGN §2.3): callout tones come from the token pairs in app.css / THEME.md */
	.doc :global(.callout) {
		position: relative;
		border-left: 3px solid var(--cal-bar);
		border-radius: 10px;
		background: var(--cal-bg);
		padding: 6px 12px;
		margin: 6px 0;
	}
	.doc :global(.callout[data-tone='grey']) {
		--cal-bg: var(--callout-grey-bg);
		--cal-bar: var(--callout-grey-bar);
	}
	.doc :global(.callout[data-tone='blue']) {
		--cal-bg: var(--callout-blue-bg);
		--cal-bar: var(--callout-blue-bar);
	}
	.doc :global(.callout[data-tone='yellow']) {
		--cal-bg: var(--callout-yellow-bg);
		--cal-bar: var(--callout-yellow-bar);
	}
	.doc :global(.callout[data-tone='red']) {
		--cal-bg: var(--callout-red-bg);
		--cal-bar: var(--callout-red-bar);
	}
	.doc :global(.callout .cal-emoji) {
		display: block;
		min-width: 24px;
		min-height: 24px;
		padding: 0;
		border: 0;
		border-radius: 6px;
		background: none;
		color: var(--ink);
		font: inherit;
		font-size: 20px;
		line-height: 1.2;
		text-align: left;
		cursor: pointer;
	}
	.doc :global(.callout .cal-emoji[hidden]) {
		display: none;
	}
	.doc :global(.callout .cal-c > :first-child) {
		margin-top: 0;
	}
	.doc :global(.tog) {
		position: relative;
		margin: 6px 0;
	}
	.doc :global(.tog-chev) {
		position: absolute;
		left: 0;
		top: 2px;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		padding: 0;
		border: 0;
		border-radius: 4px;
		background: none;
		color: var(--quiet);
		font: inherit;
		font-size: 13px;
		line-height: 1;
		cursor: pointer;
	}
	.doc :global(.tog-chev:hover) {
		background: var(--pill);
		color: var(--pill-ink);
	}
	.doc :global(.tog-c > :first-child) {
		padding-left: 28px;
	}
	.doc :global(.tog-c > :not(:first-child)) {
		margin-left: 24px;
	}
	.doc :global(.tog[data-open='false'] .tog-c > :not(:first-child)) {
		display: none;
	}
	.doc :global(.tog-empty) {
		color: var(--quiet);
		pointer-events: none;
	}
	.doc :global(.toc) {
		background: var(--ground);
		border-radius: 10px;
		padding: 8px 12px;
		margin: 8px 0;
	}
	.doc :global(.toc-title) {
		margin-bottom: 4px;
		font-size: 12.5px;
		font-weight: 600;
		color: var(--quiet);
	}
	.doc :global(.toc-row) {
		display: block;
		width: 100%;
		min-height: 24px;
		padding: 2px 0;
		border: 0;
		border-radius: 4px;
		background: none;
		color: var(--ink);
		font: inherit;
		font-size: 14px;
		text-align: left;
		cursor: pointer;
	}
	.doc :global(.toc-row[data-level='2']) {
		padding-left: 16px;
	}
	.doc :global(.toc-row[data-level='3']) {
		padding-left: 32px;
	}
	.doc :global(.toc-row:hover) {
		background: var(--pill-card);
		color: var(--pill-ink);
	}
	.doc :global(.toc-empty) {
		padding: 2px 0;
		font-size: 13px;
		color: var(--faint);
	}
	/* card 18 (DESIGN §0 line 11): chevron, callout emoji and every TOC row are 48 dp on phone */
	@media (max-width: 699px), (pointer: coarse) and (max-height: 500px) {
		.doc :global(.callout .cal-emoji),
		.doc :global(.tog-chev) {
			min-width: 48px;
			min-height: 48px;
		}
		.doc :global(.tog-chev) {
			top: 0;
			font-size: 20px;
		}
		.doc :global(.tog-c > :first-child) {
			padding-left: 52px;
		}
		.doc :global(.toc-row) {
			min-height: 48px;
			font-size: 15px;
		}
	}
	.doc :global(pre) {
		background: var(--pill);
		color: var(--pill-ink);
		padding: 8px 12px;
		border-radius: 8px;
		overflow-x: auto;
	}
</style>
