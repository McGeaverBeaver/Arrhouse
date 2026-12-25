<script lang="ts">
	import { keep } from './keep.ts';
	import Sortable from './Sortable.svelte';
	import { SECTIONS, toSave, type SectionId } from './home.ts';
	let { order, off, own, admin, personal }: { order: SectionId[]; off: SectionId[]; own: boolean; admin: boolean; personal: boolean } = $props();

	// Only a different order counts, so refreshing the page doesn't undo what someone is doing.
	const saved = $derived(order.join());
	const savedOff = $derived(off.join());
	let ids = $derived(saved.split(',') as SectionId[]);
	let hidden = $derived(savedOff.split(',').filter(Boolean) as SectionId[]);
</script>

<form method="POST" action="?/order" {@attach keep}>
	<p class="soft">Drag a row, or use the arrows. Turn off what you don’t want to see.</p>
	<input type="hidden" name="order" value={toSave(ids, hidden)} />
	<Sortable bind:ids nameOf={(id) => SECTIONS[id]}>
		{#snippet row(id)}<span class={{ soft: hidden.includes(id) }}>{SECTIONS[id]}</span>{/snippet}
		{#snippet extra(id)}
			<label class="switch">
				<input type="checkbox" aria-label="Show {SECTIONS[id]}" checked={!hidden.includes(id)} onchange={(e) => (hidden = e.currentTarget.checked ? hidden.filter((h) => h !== id) : [...hidden, id])} />
			</label>
		{/snippet}
	</Sortable>
	<div class="acts">
		{#if personal}<button class="btn pri" name="for" value="me">Save for me</button>{/if}
		{#if admin}<button class={['btn', personal ? 'sec' : 'pri']} name="for" value="everyone">Save as everyone’s default</button>{/if}
		{#if own}<button class="txt" name="for" value="reset">Use the default order</button>{/if}
	</div>
</form>

<style>
	form {
		display: grid;
		gap: 18px;
	}
	label {
		margin-right: 8px;
	}
</style>
