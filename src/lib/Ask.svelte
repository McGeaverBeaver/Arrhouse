<script lang="ts">
	import { page } from '$app/state';
	import { keep } from './keep.ts';
	let { title, name, label = 'Request', season, kind = 'pri', big = false }: { title: string; name: string; label?: string; season?: number; kind?: 'pri' | 'sec' | 'plus'; big?: boolean } = $props();
	// On Search the words typed so far are kept, for browsers without scripts.
	const q = $derived(page.url.searchParams.get('q'));
</script>

<form method="POST" action="?/request{q ? `&q=${encodeURIComponent(q)}` : ''}" {@attach keep}>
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
