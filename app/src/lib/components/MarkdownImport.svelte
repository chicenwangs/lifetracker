<!-- Card 27 (D-V4-43, D-V4-49, DESIGN §2.11, board D-P9): page ⋯ › Import Markdown… — pick a .md file, preview
     the pages it will create and the links it can connect, choose Put under, then import. Desktop dialog, phone
     full-screen BottomSheet. One server call builds the tree; the toast Undo trashes every created page. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { ApiError, del } from '$lib/client/api';
	import { backCloses } from '$lib/client/layers';
	import { modal } from '$lib/client/modal';
	import { isPhone } from '$lib/client/phone';
	import { invalidateAll } from '$lib/client/refresh';
	import { showError, showToast } from '$lib/client/toast.svelte';
	import { revealTree } from '$lib/client/tree.svelte';
	import type { PageNode } from '$lib/types';
	import BottomSheet from './BottomSheet.svelte';

	let {
		tree,
		currentId,
		onclose,
	}: {
		tree: PageNode[];
		/** the page the import started from: the Put under default when it is in my tree */
		currentId: string;
		onclose: () => void;
	} = $props();

	const MAX = 1_000_000;
	const phone = isPhone();
	type Preview = {
		count: number;
		empty: boolean;
		pages: { title: string; depth: number }[];
		links: { connect: number; text: number };
	};
	let file = $state<File | null>(null);
	let preview = $state<Preview | null>(null);
	// svelte-ignore state_referenced_locally
	let parentId = $state(tree.some((n) => n.id === currentId) ? currentId : '');
	let reading = $state(false);
	let busy = $state(false);
	let error = $state('');
	let online = $state(true);
	let input: HTMLInputElement | undefined = $state();

	onMount(() => {
		const set = () => (online = navigator.onLine);
		set();
		addEventListener('online', set);
		addEventListener('offline', set);
		return () => {
			removeEventListener('online', set);
			removeEventListener('offline', set);
		};
	});

	// Put under lists only my pages (the tree), indented by depth like the Move picker
	const flat = $derived.by(() => {
		const out: { n: PageNode; d: number }[] = [];
		const walk = (parent: string | null, d: number) => {
			for (const n of tree.filter((x) => x.parentId === parent)) {
				out.push({ n, d });
				walk(n.id, d + 1);
			}
		};
		walk(null, 0);
		return out;
	});
	const canImport = $derived(!!file && !!preview && !preview.empty && online && !busy);
	// D-V4-43: a second import of the same root title makes a second tree; the preview says so
	const again = $derived.by(() => {
		const root = preview?.pages[0];
		return !!root && tree.some((n) => n.title === root.title);
	});

	function chooseAnother() {
		file = null;
		preview = null;
		error = '';
		reading = false;
		// a same-named file picked again must fire change: reset the input's value first
		if (input) input.value = '';
		input?.click();
	}
	async function send(mode: 'preview' | 'import'): Promise<Record<string, unknown>> {
		const fd = new FormData();
		if (file) fd.set('file', file);
		fd.set('mode', mode);
		if (parentId) fd.set('parentId', parentId);
		let res: Response;
		try {
			res = await fetch('/api/pages/import', { method: 'POST', body: fd, credentials: 'same-origin' });
		} catch {
			throw new ApiError(0, 'offline', "You're offline. Not saved.");
		}
		const data = (await res.json().catch(() => ({}))) as {
			error?: { code?: string; message?: string };
		} & Record<string, unknown>;
		if (!res.ok)
			throw new ApiError(
				res.status,
				data.error?.code ?? 'error',
				data.error?.message ?? `Request failed (${res.status})`,
			);
		return data;
	}
	async function choose(e: Event) {
		const f = (e.currentTarget as HTMLInputElement).files?.[0] ?? null;
		if (!f) return;
		error = '';
		preview = null;
		// the client refuses an over-limit file before any upload (the server re-checks)
		if (f.size > MAX) {
			file = null;
			error = 'The file is over 1 MB.';
			return;
		}
		file = f;
		reading = true;
		try {
			const r = await send('preview');
			preview = r.preview as Preview;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Could not read that file.';
			file = null;
		} finally {
			reading = false;
		}
	}
	async function doImport() {
		if (!canImport) return;
		busy = true;
		error = '';
		try {
			const r = (await send('import')) as { pageIds: string[]; rootId: string; count: number };
			const ids = r.pageIds;
			showToast(`Imported ${r.count} pages`, {
				undo: async () => {
					try {
						await del('/api/pages/import', { ids });
						if (ids.some((id) => page.url.pathname === `/pages/${id}`)) await goto('/pages');
						await invalidateAll();
					} catch (e) {
						showError(e);
					}
				},
			});
			const target = parentId || r.rootId;
			onclose();
			// C10: the Put under page (and the new root) show their children in the sidebar
			revealTree(target, r.rootId);
			// the Put under page opens (or reloads) with the new child tree
			if (page.url.pathname === `/pages/${target}`) await invalidateAll();
			else await goto(`/pages/${target}`);
		} catch (e) {
			error = e instanceof Error ? e.message : 'Import failed.';
		} finally {
			busy = false;
		}
	}
</script>

{#snippet panel()}
	<div class="mdi">
		<h2>Import Markdown</h2>
		{#if !online}<p class="hint" role="status">You're offline</p>{/if}
		<label class="pick">
			<span>{file ? file.name : 'Choose a Markdown file (.md)'}</span>
			<input
				type="file"
				accept=".md,text/markdown"
				aria-label="Markdown file"
				disabled={!online || busy}
				bind:this={input}
				onchange={choose}
			/>
		</label>
		{#if error}
			<p class="alert" role="alert">{error}</p>
			<button class="btn" type="button" disabled={!online} onclick={chooseAnother}>Choose another file</button
			>
		{:else if reading}
			<p class="hint" role="status">Reading file…</p>
		{:else if preview?.empty}
			<p class="alert" role="alert">No pages found — nothing to import</p>
			<div class="row">
				<button class="btn" type="button" disabled={!online} onclick={chooseAnother}
					>Choose another file</button
				>
				<button class="btn primary" type="button" disabled>Import</button>
			</div>
		{:else if preview}
			<p class="big">Will create {preview.count} pages</p>
			<div class="tree" aria-label="Pages to create">
				{#each preview.pages as p, i (i)}
					<p class="tline" style:padding-left="{p.depth * 18 + 8}px">📄 {p.title || 'Untitled'}</p>
				{/each}
			</div>
			<label class="put"
				>Put under
				<select bind:value={parentId} disabled={!online || busy}>
					<option value="">Top level</option>
					{#each flat as f (f.n.id)}
						<option value={f.n.id}>{'\u00a0'.repeat(f.d * 2)}{f.n.title || 'Untitled'}</option>
					{/each}
				</select>
			</label>
			<p class="note">
				{preview.links.connect} links will connect to existing pages · {preview.links.text} stay as text
			</p>
			{#if again}
				<p class="note">
					A page called “{preview.pages[0]?.title || 'Untitled'}” exists already — this import makes a second
					tree.
				</p>
			{/if}
			<div class="row">
				<button class="btn" type="button" onclick={onclose}>Cancel</button>
				<button class="btn primary" type="button" disabled={!canImport} onclick={doImport}
					>Import {preview.count} pages</button
				>
			</div>
		{:else}
			<p class="hint">
				A `.md` file: each `#` heading makes a child page, text before the first one is the root page.
			</p>
		{/if}
	</div>
{/snippet}

{#if phone}
	<BottomSheet label="Import Markdown" {onclose} initialFull>{@render panel()}</BottomSheet>
{:else}
	<div class="scrim" role="presentation" onclick={onclose}></div>
	<div
		class="dlg card"
		role="dialog"
		aria-modal="true"
		aria-label="Import Markdown"
		tabindex="-1"
		use:backCloses={onclose}
		use:modal={onclose}
	>
		{@render panel()}
	</div>
{/if}

<style>
	.scrim {
		position: fixed;
		inset: 0;
		z-index: 140;
		background: var(--scrim);
	}
	.dlg {
		position: fixed;
		z-index: 141;
		left: 50%;
		top: 50%;
		translate: -50% -50%;
		width: min(620px, calc(100vw - 32px));
		max-height: 82vh;
		overflow-y: auto;
		padding: 20px 22px;
		animation: lt-pop 160ms var(--ease) both;
	}
	.mdi {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	h2 {
		margin: 0;
		font-size: 17px;
		color: var(--ink);
	}
	.hint,
	.note {
		margin: 0;
		font-size: 12.5px;
	}
	.hint {
		color: var(--quiet);
	}
	/* DESIGN §2.11 line 145: the notes are --faint */
	.note {
		color: var(--faint);
	}
	.big {
		margin: 0;
		font-size: 18px;
		font-weight: 700;
		color: var(--ink);
	}
	.pick {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 13px;
		color: var(--quiet);
	}
	.pick input {
		font: inherit;
		min-height: 32px;
		padding: 4px 8px;
		border: 1.5px solid var(--input);
		border-radius: 8px;
		background: var(--field);
		color: var(--ink);
	}
	.alert {
		margin: 0;
		padding: 8px 10px;
		border-radius: 8px;
		background: var(--alert-bg);
		color: var(--alert-ink);
		font-size: 13px;
	}
	.tree {
		background: var(--ground);
		border-radius: 8px;
		padding: 6px 4px;
	}
	.tline {
		margin: 0;
		min-height: 28px;
		line-height: 28px;
		font-size: 13px;
		color: var(--ink);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.put {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 13px;
		color: var(--quiet);
	}
	.put select {
		font: inherit;
		min-height: 32px;
		padding: 0 8px;
		border: 1.5px solid var(--input);
		border-radius: 8px;
		background: var(--field);
		color: var(--ink);
		max-width: 100%;
	}
	.row {
		display: flex;
		gap: 8px;
		justify-content: flex-end;
	}
	/* phone (C11): the tree rows, Put under and both buttons are 48 dp; the sheet itself is full screen */
	@media (max-width: 699px), (pointer: coarse) and (max-height: 500px) {
		.tline {
			min-height: 48px;
			line-height: 48px;
			font-size: 14px;
		}
		.pick input,
		.put select,
		.row .btn,
		.mdi > .btn {
			min-height: 48px;
		}
		.big {
			font-size: 17px;
		}
	}
</style>
