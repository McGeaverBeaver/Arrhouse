<script lang="ts">
	import type { Found } from './types.ts';
	import Row from './Row.svelte';
	import Mark from './Mark.svelte';
	/** A row of titles that says what is here already, and where the others stand. */
	let { title, cards, others = '', href = '', mixed = false, dated = false, pick }: { title: string; cards: Found[] | null; others?: string; href?: string; mixed?: boolean; dated?: boolean; /** Gets the key of the title. */ pick: (key: string) => void } = $props();
</script>

<Row {title} {cards} {others} {href} {mixed} {dated} pick={(c) => pick(c.key)}>
	{#snippet side(c)}<Mark of={c} />{/snippet}
</Row>
