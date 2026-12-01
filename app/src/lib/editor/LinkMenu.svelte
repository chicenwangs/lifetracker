<!-- "[[ " page picker (PG-LINK, DESIGN §2.4). One $state object from the PageMention extension; same fixed
     popover shape as the "/" menu, plus icon + parent + the bolded match and the create row. -->
<script lang="ts">
	import { backCloses } from '$lib/client/layers';
	import type { MentionItem, MentionState } from './extensions.svelte';
	let {
		s,
		onpick,
		onclose,
	}: {
		s: MentionState;
		onpick: (i: MentionItem) => void;
		onclose: () => void;
	} = $props();
	let ih = $state(innerHeight); // shrinks with the on-screen keyboard (#282)
	let online = $state(navigator.onLine); // a drop after the picker opened flips it live (SHOULD 3)
	const below = $derived(ih - s.y - 64); // 64 = docked toolbar
	const up = $derived(below < 200 && s.top > below);
	/** the typed query bolded in the title: [before, match, after] */
	function parts(title: string, q: string): [string, string, string] {
		const t = title || 'Untitled';
		const i = q.trim() ? t.toLowerCase().indexOf(q.trim().toLowerCase()) : -1;
		return i < 0
			? [t, '', '']
			: [t.slice(0, i), t.slice(i, i + q.trim().length), t.slice(i + q.trim().length)];
	}
	let box: HTMLDivElement | undefined = $state();
	// arrow keys move the highlight; keep it inside the scrolled list (owner: choices below the fold were unreachable)
	$effect(() => {
		void s.index;
		box?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
	});
</script>

<svelte:window bind:innerHeight={ih} ononline={() => (online = true)} onoffline={() => (online = false)} />

<div
	bind:this={box}
	use:backCloses={onclose}
	class="link"
	role="listbox"
	aria-label="Link to page"
	style:left="{s.x}px"
	style:top={up ? null : `${s.y + 4}px`}
	style:bottom={up ? `${ih - s.top + 4}px` : null}
	style:max-height="{Math.max(120, Math.min(340, up ? s.top - 8 : below))}px"
>
	{#if !online}
		<div class="none">You're offline</div>
	{:else}
		<div class="h">{s.q.trim() ? 'Pages' : 'Recent'}</div>
		<div class="rows">
			{#if !s.loading && !s.items.some((i) => !i.create)}
				<div class="none">
					{s.q.trim() ? 'No page called that' : 'No pages yet. Type a title to create one.'}
				</div>
			{/if}
			{#each s.items as item, i (item.create ? 'create' : item.id)}
				{@const m = parts(item.title, s.q)}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<div
					role="option"
					tabindex="-1"
					aria-selected={i === s.index}
					onmousedown={(e) => e.preventDefault()}
					onclick={() => onpick(item)}
				>
					{#if item.create}
						<span class="tt">Create new page "{item.title}"</span>
					{:else}
						<span class="ic" aria-hidden="true">{item.icon || '📄'}</span>
						<span class="tt">{m[0]}<b>{m[1]}</b>{m[2]}</span>
						{#if item.parent}<small>{item.parent}</small>{/if}
						{#if item.archived}<small class="arch">archived</small>{/if}
					{/if}
				</div>
			{/each}
		</div>
	{/if}
	<div class="keys" aria-hidden="true">↑↓ move · Enter link · Esc cancel</div>
</div>

<style>
	.link {
		position: fixed;
		z-index: 95;
		width: 320px;
		max-width: calc(100vw - 24px);
		overflow: hidden;
		display: flex;
		flex-direction: column;
		background: var(--card);
		color: var(--ink);
		border: 1.5px solid var(--border);
		border-radius: 12px;
		padding: 6px;
		box-shadow: -4px 4px 0 var(--accent);
	}
	.h {
		padding: 2px 8px 4px;
		font-size: max(var(--fs-min), 11px);
		font-weight: 600;
		color: var(--quiet);
	}
	.rows {
		overflow-y: auto;
		min-height: 0;
	}
	[role='option'] {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 7px 8px;
		border-radius: 8px;
		cursor: pointer;
		min-height: 24px;
	}
	[role='option'] .tt {
		font-size: 14px;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	[role='option'] b {
		font-weight: 700;
	}
	[role='option'] small {
		margin-left: auto;
		color: var(--faint);
		font-size: max(var(--fs-min), 11px);
		white-space: nowrap;
	}
	[aria-selected='true'] {
		background: var(--pill-card);
		color: var(--pill-ink);
	}
	[aria-selected='true'] small {
		color: var(--pill-ink);
	}
	.none,
	.keys {
		padding: 6px 8px 2px;
		font-size: max(var(--fs-min), 11px);
		color: var(--quiet);
	}
	/* keyboard hints belong to a fine pointer (D-V4-03) */
	.keys {
		display: none;
	}
	@media (pointer: fine) {
		.keys {
			display: block;
		}
	}
	@media (max-width: 699px), (pointer: coarse) and (max-height: 500px) {
		.rows {
			max-height: 240px; /* 5 rows × 48 dp (DESIGN §2.4) */
		}
		[role='option'] {
			min-height: 48px; /* #228 */
		}
	}
	.none {
		font-size: 13px;
	}
</style>
