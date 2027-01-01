<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { keep } from './keep.ts';
	let { title, name, label = 'Request', season, kind = 'pri', big = false, disabled = false, children }: { disabled?: boolean; /** Goes above the button, in the same form. */ children?: Snippet; title: string; name: string; label?: string; season?: number; kind?: 'pri' | 'sec'; big?: boolean } = $props();
	// What was typed and filtered so far is in the address, and the answer comes on that address.
	const at = $derived(String(new URLSearchParams([...page.url.searchParams].filter(([k]) => !k.startsWith('/')))));
</script>

<form method="POST" action="?/request{at && `&${at}`}" {@attach keep}>
	<input type="hidden" name="title" value={title} />
	{#if season !== undefined}<input type="hidden" name="season" value={season} />{/if}
	{@render children?.()}
	<button {disabled} class={['btn', kind, big && 'big']} aria-label="{label} {name}">
		{label}
	</button>
</form>

<style>
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
</style>
