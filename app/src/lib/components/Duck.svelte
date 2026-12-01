<!-- #265 Duck Pond mascot. Paths from the Duck Pond canvas. Outline is duck-ink in both themes. -->
<script lang="ts">
	import { themeState } from '$lib/client/prefs.svelte';

	type Mood = 'happy' | 'sleepy' | 'cheer' | 'worried' | 'confused';
	let {
		mood,
		size = 44,
		flip = false,
		label = '',
		blink = false,
	}: { mood?: Mood; size?: number; flip?: boolean; label?: string; blink?: boolean } = $props();
	const m = $derived<Mood>(mood ?? (themeState.value === 'dark' ? 'sleepy' : 'happy'));
	const INK = '#1A1410';
</script>

<svg
	class="duck"
	class:blink
	width={size}
	height={Math.round((size * 110) / 120)}
	viewBox="0 0 120 110"
	role={label ? 'img' : undefined}
	aria-label={label || undefined}
	aria-hidden={label ? undefined : 'true'}
>
	<g
		transform={flip ? 'translate(120 0) scale(-1 1)' : undefined}
		stroke={INK}
		stroke-width="3"
		stroke-linejoin="round"
	>
		<path
			d="M14 72c0-15 14-24 34-24h20c18 0 30 2 38-6 5-4 9 2 8 9-2 22-24 40-56 40-28 0-44-7-44-19z"
			fill="#FFD21F"
		/>
		{#if m === 'cheer'}
			<path d="M58 62c4-14 20-24 34-20-2 14-16 24-34 20z" fill="#F5B800" />
		{:else}
			<path d="M54 68c10-8 28-7 34 4-9 9-25 9-34-4z" fill="#F5B800" />
		{/if}
		<circle cx="40" cy="36" r="22" fill="#FFD21F" />
		<ellipse cx="36" cy="45" rx="5.5" ry="3.2" fill="#E3242B" opacity=".45" stroke="none" />
		{#if m === 'sleepy'}
			<path d="M41 33q5 4 10 0" fill="none" stroke-linecap="round" />
			<path d="M58 37c10-3 21-1 23 4-3 4-13 6-23 4z" fill="#E3242B" />
			<path d="M18 30c2-16 22-24 38-14 6-6 14-10 20-12-2 8-8 14-14 18-14-4-30-2-44 8z" fill="#E3242B" />
			<circle cx="78" cy="5" r="6" fill="#FFFFFF" />
			<g class="zz" stroke="none" fill="currentColor" font-family="'Lilita One', sans-serif">
				<text x="88" y="30" font-size="14">z</text><text x="98" y="16" font-size="18">z</text>
			</g>
		{:else}
			{#if m === 'cheer'}
				<path d="M41 34q5 -7 10 0" fill="none" stroke-linecap="round" />
			{:else}
				<g class="eye">
					<circle cx="46" cy="32" r={m === 'confused' ? 4 : 5.5} fill={INK} stroke="none" />
					<circle cx="47.8" cy="30.2" r="1.9" fill="#FFFFFF" stroke="none" />
				</g>
				{#if m === 'worried'}
					<path d="M39 22l12 4" fill="none" stroke-linecap="round" />
				{/if}
			{/if}
			<path d="M58 35c10-4 21-2 24 3-4 3-14 4-24 2z" fill="#E3242B" />
			{#if m === 'worried'}
				<path d="M60 43c7-1 15 0 17 3-5 1-12 1-17-3z" fill="#E3242B" />
			{:else}
				<path d="M59 42c8 0 17 1 19 4-4 5-13 5-19 1z" fill="#E3242B" />
			{/if}
			<path d="M36 17c0-7 5-11 9-9M42 16c2-6 7-7 9-4" fill="none" stroke-linecap="round" />
			{#if m === 'confused'}
				<text x="84" y="22" font-size="26" fill={INK} stroke="none" font-family="'Lilita One', sans-serif"
					>?</text
				>
			{/if}
		{/if}
	</g>
</svg>

<style>
	.duck {
		overflow: visible;
		flex: none;
		color: var(--ink);
		transition: translate 400ms var(--ease);
	}
	.eye {
		transform-box: fill-box;
		transform-origin: center;
	}
	.blink .eye {
		animation: duck-blink 6s infinite;
	}
	@keyframes duck-blink {
		0%,
		96%,
		100% {
			transform: scaleY(1);
		}
		97.5% {
			transform: scaleY(0.1);
		}
	}
	.zz text {
		animation: duck-z 2.4s ease-out 3 both;
	}
	.zz text + text {
		animation-delay: 0.6s;
	}
	@keyframes duck-z {
		0% {
			opacity: 0;
			translate: 0 6px;
		}
		30% {
			opacity: 1;
		}
		100% {
			opacity: 0;
			translate: 4px -10px;
		}
	}
	@media (hover: hover) {
		:global(a:hover) > .duck,
		.duck:hover {
			translate: 0 -4px;
		}
	}
</style>
