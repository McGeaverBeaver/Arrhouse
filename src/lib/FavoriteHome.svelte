<script lang="ts">
	import { untrack } from 'svelte';
	import { arrived } from './live.svelte.ts';
	import ToAsk from './ToAsk.svelte';
	import type { Found } from './types.ts';
	/** A favorite filter as a row. It stays away when there is nothing to show. */
	let { row, pick, came }: { row: { id: string; name: string; href: string; mixed: boolean; cards: Promise<Found[]> }; pick: (key: string) => void; came: (cards: Found[]) => void } = $props();
	const cards = arrived(() => row.cards, () => row.href);
	$effect(() => {
		const now = cards.value;
		if (now) untrack(() => came(now));
	});
</script>

{#if !cards.value || cards.value.length}
	<section><ToAsk title={row.name} cards={cards.value} href={row.href} mixed={row.mixed} {pick} /></section>
{/if}
