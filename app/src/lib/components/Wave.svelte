<!-- #265 wavy edge under a duck header band. -->
<svg class="wave" viewBox="0 0 400 20" preserveAspectRatio="none" aria-hidden="true">
	<path
		d="M0 0V8 Q25 18 50 8 T100 8 T150 8 T200 8 T250 8 T300 8 T350 8 T400 8 V0z"
		fill="var(--header-bg)"
		stroke="none"
	/>
	<path
		d="M0 8 Q25 18 50 8 T100 8 T150 8 T200 8 T250 8 T300 8 T350 8 T400 8"
		fill="none"
		stroke="var(--card-edge, var(--duck-ink))"
		stroke-width="2.5"
		vector-effect="non-scaling-stroke"
	/>
</svg>

<style>
	.wave {
		display: block;
		width: 100%;
		height: 22px;
		margin-top: -1px;
		pointer-events: none;
	}
	@media (max-width: 699px) {
		.wave {
			height: 18px;
		}
	}
</style>
