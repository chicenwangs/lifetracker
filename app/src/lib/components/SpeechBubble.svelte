<!-- #265 duck speech bubble. Decorative: the same info is visible elsewhere. -->
<script lang="ts">
	let { text, tail = 'right' }: { text: string; tail?: 'left' | 'right' | 'down' } = $props();
	let wiggle = $state(false);
	let first = true;
	$effect(() => {
		void text;
		if (first) {
			first = false;
			return;
		}
		wiggle = false;
		requestAnimationFrame(() => (wiggle = true));
	});
</script>

<span class="bubble {tail}" class:wiggle aria-hidden="true">{text}</span>

<style>
	.bubble {
		position: relative;
		display: inline-block;
		padding: 8px 14px;
		background: var(--card);
		color: var(--ink);
		border: var(--w-ctl, 2.5px) solid var(--duck-ink, #1a1410);
		border-radius: 16px;
		box-shadow: 3px 3px 0 var(--duck-ink, #1a1410);
		font-family: var(--font-head, inherit);
		font-size: 15px;
		line-height: 1.2;
		white-space: nowrap;
		animation: bubble-pop 280ms var(--ease) both;
	}
	.right {
		transform-origin: right center;
	}
	.left {
		transform-origin: left center;
	}
	.down {
		transform-origin: bottom center;
	}
	.bubble::after {
		content: '';
		position: absolute;
		width: 10px;
		height: 10px;
		background: var(--card);
		border: inherit;
		border-width: 0 var(--w-ctl, 2.5px) var(--w-ctl, 2.5px) 0;
		border-radius: 0 0 3px 0;
	}
	.right::after {
		right: -7px;
		top: calc(50% - 5px);
		rotate: -45deg;
	}
	.left::after {
		left: -7px;
		top: calc(50% - 5px);
		rotate: 135deg;
	}
	.down::after {
		bottom: -7px;
		left: 24px;
		rotate: 45deg;
	}
	.wiggle {
		animation: bubble-jiggle 240ms var(--ease);
	}
	@keyframes bubble-pop {
		0% {
			scale: 0.6;
			opacity: 0;
		}
		70% {
			scale: 1.07;
			opacity: 1;
		}
		100% {
			scale: 1;
		}
	}
	@keyframes bubble-jiggle {
		25% {
			rotate: 2deg;
		}
		50% {
			rotate: -2deg;
		}
		75% {
			rotate: 2deg;
		}
	}
</style>
