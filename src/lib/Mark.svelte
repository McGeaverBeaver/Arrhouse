<script lang="ts">
	import { page } from '$app/state';
	import type { Found } from './types.ts';
	/**
	 * One icon that says where a title stands: the one of Plex or Jellyfin for what can be watched there, a clock for what was asked for,
	 * a lock for what isn't shared with them, and a plus for what this person can ask for. The server's icon comes from that server, and until then there's a plain mark.
	 */
	let { of: c }: { of: Pick<Found, 'status' | 'request' | 'seasons'> } = $props();
	const s = $derived(c.status);
	const look = $derived(
		s.state === 'ready' || s.state === 'partial' ? ('here' as const)
		: s.state === 'waiting' || s.state === 'approved' || s.state === 'downloading' || s.state === 'stuck' ? ('clock' as const)
		: s.state === 'elsewhere' ? ('lock' as const)
		: c.request || c.seasons ? ('plus' as const) : null
	);
	const SHAPES = { clock: 'M12 7v5l3.500 2M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0', lock: 'M6 11h12v9H6zM8.500 11V7.500a3.500 3.500 0 0 1 7 0V11', plus: 'M12 5v14M5 12h14' };
	const words = $derived(look === 'plus' ? 'Can be requested' : s.text);
</script>

{#if look}
	<span role="img" aria-label={words} title={words} class={look}>
		{#if look === 'here' && page.data.mark}<i style:background-image="url({page.data.mark})"></i>
		{:else if look === 'here'}<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="var(--good)" /><path d="M9.500 7.200v9.600l7.600-4.800z" fill="var(--bg)" /></svg>
		{:else}<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={SHAPES[look]} /></svg>{/if}
	</span>
{/if}

<style>
	span {
		flex: none;
		width: 20px;
		height: 20px;
		display: block;
	}
	.clock {
		color: var(--warn);
	}
	.plus,
	.lock {
		color: var(--soft);
	}
	i,
	svg {
		display: block;
		width: 20px;
		height: 20px;
	}
	i {
		border-radius: 4px;
		background: center / contain no-repeat;
	}
</style>
