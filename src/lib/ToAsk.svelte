<script lang="ts">
	import type { Found } from './types.ts';
	import Row from './Row.svelte';
	import Stand from './Stand.svelte';
	/** A row of titles with, under each one, a button to ask for it or where it stands. */
	let { title, cards, others = '', href = '', pick }: { title: string; cards: Found[] | null; others?: string; href?: string; /** Gets the key of the title. */ pick: (key: string) => void } = $props();
</script>

<Row {title} {cards} {others} {href} pick={(c) => pick(c.key)}>
	{#snippet under(c)}<Stand card={c} {pick} />{/snippet}
</Row>
