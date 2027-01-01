<script lang="ts">
	import type { Found } from './types.ts';
	import Row from './Row.svelte';
	import Ready from './Ready.svelte';
	import Stand from './Stand.svelte';
	/** A row of titles that says what is here already, and where the others stand. */
	let { title, cards, others = '', href = '', pick }: { title: string; cards: Found[] | null; others?: string; href?: string; /** Gets the key of the title. */ pick: (key: string) => void } = $props();
</script>

<Row {title} {cards} {others} {href} pick={(c) => pick(c.key)}>
	{#snippet side(c)}<Ready status={c.status} />{/snippet}
	{#snippet under(c)}<Stand status={c.status} />{/snippet}
</Row>
