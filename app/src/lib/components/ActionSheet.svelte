<!-- Row actions on phone (#96): the tap path (and TalkBack path) for every row gesture, in the shared sheet. -->
<script lang="ts">
	import BottomSheet from './BottomSheet.svelte';

	let {
		title,
		actions,
		onclose,
	}: {
		title: string;
		actions: { label: string; hint?: string; danger?: boolean; disabled?: boolean; run: () => unknown }[];
		onclose: () => void;
	} = $props();
</script>

<BottomSheet label="Actions for {title}" {onclose}>
	<h2>{title}</h2>
	{#each actions as a (a.label)}
		<button
			class="act"
			class:danger={a.danger}
			type="button"
			disabled={a.disabled}
			onclick={() => {
				onclose();
				void a.run();
			}}
			>{a.label}{#if a.hint}<span class="sub">{a.hint}</span>{/if}</button
		>
	{/each}
</BottomSheet>

<style>
	h2 {
		margin: 0 4px 4px;
		font-size: 16px;
	}
	.act {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 52px;
		padding: 0 4px;
		border: 0;
		border-bottom: 1px solid var(--rule);
		background: none;
		color: var(--ink);
		font: inherit;
		font-size: 16px;
		text-align: left;
		cursor: pointer;
	}
	.sub {
		margin-left: auto;
		font-size: 13px;
		color: var(--muted);
	}
	.danger {
		color: var(--danger);
	}
	.act:disabled {
		opacity: 0.5;
		cursor: default;
	}
</style>
