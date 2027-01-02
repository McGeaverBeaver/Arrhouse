<script lang="ts">
	import { kindOf } from './found.ts';
	import type { Found } from './types.ts';
	/** In the corner of a poster, where movies and shows stand side by side. Its place is the nearest positioned parent. */
	let { of: c }: { of: Pick<Found, 'meta'> } = $props();
	const movie = $derived(kindOf(c) === 'movie');
	const words = $derived(movie ? 'Movie' : 'TV show');
</script>

<span role="img" aria-label={words} title={words}>
	<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
		{#if movie}<path d="M4 10.500h16v8a1.500 1.500 0 0 1-1.500 1.500h-13a1.500 1.500 0 0 1-1.500-1.500zM4 10.500 3.300 7.300 19 3.800l.7 3.200zM8.300 6.100l2.600 3M13.300 5l2.600 3" />
		{:else}<path d="M4.500 8h15A1.500 1.500 0 0 1 21 9.500v9a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18.500v-9A1.500 1.500 0 0 1 4.500 8zM8 3l4 5 4-5" />{/if}
	</svg>
</span>

<style>
	span {
		position: absolute;
		top: 6px;
		right: 6px;
		width: 28px;
		height: 28px;
		display: grid;
		place-items: center;
		border-radius: 8px;
		background: rgb(17 17 19 / 0.78);
		box-shadow: 0 0 0 1px rgb(255 255 255 / 0.14);
		color: #fff;
	}
	svg {
		width: 18px;
		height: 18px;
	}
	/* Posters are small on a phone, and the lettering often sits at the top. */
	@media (max-width: 899px) {
		span {
			top: 5px;
			right: 5px;
			width: 24px;
			height: 24px;
			border-radius: 7px;
		}
		svg {
			width: 16px;
			height: 16px;
		}
	}
</style>
