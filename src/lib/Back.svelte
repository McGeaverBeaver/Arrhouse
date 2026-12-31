<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	let cameFromHere = $state(false);
	afterNavigate(({ from }) => {
		if (from) cameFromHere = true;
	});
	function back(e: MouseEvent) {
		if (!cameFromHere) return;
		e.preventDefault();
		history.back();
	}
</script>

<div class="back">
	<a href="/" onclick={back}>
		<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>Back
	</a>
	<a class="phone-only find" href="/search" aria-label="Search">
		<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.500 15.500 5 5" /></svg>
	</a>
</div>

<style>
	.back {
		position: absolute;
		z-index: 4;
		top: calc(16px + var(--top));
		inset-inline: max(16px, var(--edge));
		display: flex;
		justify-content: space-between;
	}
	.back a {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		padding: 0 18px 0 12px;
		border-radius: 24px;
		background: var(--bg);
		font-weight: 600;
	}
	.back .find {
		width: 44px;
		padding: 0;
		justify-content: center;
	}
	@media (min-width: 900px) {
		.back .find {
			display: none;
		}
		.back {
			position: relative;
			inset: auto;
			display: flex;
			padding: 8px var(--side) 0;
		}
	}
</style>
