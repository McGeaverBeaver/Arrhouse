<script lang="ts">
	import { page } from '$app/state';
	import type { Status } from './types.ts';
	import { SHORT } from './short.ts';
	/** The icon of Plex or Jellyfin, for what can be watched there. It comes from that server, and until then there's a plain mark. */
	let { status }: { status: Status } = $props();
	const words = $derived(status.state === 'ready' || status.state === 'partial' ? SHORT[status.state] : '');
</script>

{#if words}
	<span role="img" aria-label={words} title={words}>
		{#if page.data.mark}<i style:background-image="url({page.data.mark})"></i>
		{:else}<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="var(--good)" /><path d="M9.500 7.200v9.600l7.600-4.800z" fill="var(--bg)" /></svg>{/if}
	</span>
{/if}

<style>
	span {
		flex: none;
		width: 20px;
		height: 20px;
		display: block;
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
