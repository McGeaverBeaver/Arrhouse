<script lang="ts">
	import { page } from '$app/state';
	import { keep } from './keep.ts';
	let { title, name, label = 'Request', season, kind = 'pri', big = false }: { title: string; name: string; label?: string; season?: number; kind?: 'pri' | 'sec' | 'plus'; big?: boolean } = $props();
	// What was typed and filtered so far is in the address, and the answer comes on that address.
	const at = $derived([...page.url.searchParams.keys()].some((k) => k.startsWith('/')) ? '' : page.url.search.slice(1));
</script>

<form method="POST" action="?/request{at && `&${at}`}" {@attach keep}>
	<input type="hidden" name="title" value={title} />
	{#if season !== undefined}<input type="hidden" name="season" value={season} />{/if}
	<button class={kind === 'plus' ? 'plus' : ['btn', kind, big && 'big']} aria-label="{label} {name}">
		{#if kind === 'plus'}<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="var(--acc)" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M8 2v12M2 8h12" /></svg>{/if}{label}
	</button>
</form>

<style>
	.plus {
		min-width: 44px;
		min-height: 44px;
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 15px;
		font-weight: 600;
	}
</style>
