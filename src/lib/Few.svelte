<script lang="ts">
	/** Says how many episodes a season has, and opens them. */
	let { n, of, open, press }: { n: number; /** Such as "Season 1". */ of: string; open: boolean; press: () => void } = $props();
	const many = $derived(`${n} ${n === 1 ? 'episode' : 'episodes'}`);
</script>

<button type="button" aria-expanded={open} aria-label="{many} of {of}" onclick={press}>
	{many}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
</button>

<style>
	button {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		color: var(--soft);
	}
	/* A list that scrolls would cut it off. */
	button:focus-visible {
		outline-offset: -3px;
	}
	button:hover {
		color: var(--ink);
	}
	[aria-expanded='true'] svg {
		rotate: 180deg;
	}
</style>
