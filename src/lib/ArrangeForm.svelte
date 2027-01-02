<script lang="ts">
	import { keep } from './keep.ts';
	import Sortable from './Sortable.svelte';
	import { SECTIONS, toSave, type FavoriteRow, type RowId, type SectionId, type Shows } from './home.ts';
	let { order, off, favorites, own, admin, personal }: { order: RowId[]; off: RowId[]; favorites: FavoriteRow[]; own: boolean; admin: boolean; personal: boolean } = $props();

	// Only a different order counts, so refreshing the page doesn't undo what someone is doing.
	const saved = $derived(order.join());
	const savedOff = $derived(off.join());
	let ids = $derived(saved.split(',') as RowId[]);
	let hidden = $derived(savedOff.split(',').filter(Boolean) as RowId[]);
	const byId = $derived(new Map<RowId, FavoriteRow>(favorites.map((f) => [f.id, f])));
	const savedShows = $derived(JSON.stringify(Object.fromEntries(favorites.map((f) => [f.id, f.shows]))));
	let shows = $derived(JSON.parse(savedShows) as Partial<Record<RowId, Shows>>);
	const nameOf = (id: RowId) => byId.get(id)?.name ?? SECTIONS[id as SectionId];
	const turn = (id: RowId, on: boolean) => (hidden = on ? hidden.filter((h) => h !== id) : [...hidden, id]);
	/** Without either of the two there is nothing to show, so that turns it off. The last one stays chosen for the next time. */
	function choose(f: FavoriteRow, kind: keyof Shows, box: HTMLInputElement) {
		const on = box.checked;
		const next = { ...shows[f.id]!, [kind]: on };
		if (!next.movie && !next.tv) {
			// The boxes go away, so the switch takes the focus.
			box.closest('li')?.querySelector<HTMLInputElement>('.switch input')?.focus();
			return turn(f.id, false);
		}
		shows = { ...shows, [f.id]: next };
	}
</script>

<form method="POST" action="?/order" {@attach keep}>
	<input type="hidden" name="order" value={toSave(ids, hidden, shows)} />
	<Sortable bind:ids {nameOf}>
		{#snippet row(id)}
			<span class={['name', hidden.includes(id) && 'soft']}>{nameOf(id)}{#if byId.has(id)}<small>Favorite</small>{/if}</span>
		{/snippet}
		{#snippet extra(id)}
			{const f = $derived(byId.get(id))}
			{#if f && !hidden.includes(id)}
				<span class="kinds">
					{#each [['movie', 'Movies'], ['tv', 'TV shows']] as const as [kind, label] (kind)}
						<label class={['check', !f.may[kind] && 'no']} title={f.may[kind] ? undefined : f.why}><input type="checkbox" aria-label="{label} in {f.name}" disabled={!f.may[kind]} checked={shows[id]?.[kind]} onchange={(e) => choose(f, kind, e.currentTarget)} />{label}</label>
					{/each}
				</span>
			{/if}
			<label class="switch">
				<input type="checkbox" aria-label="Show {nameOf(id)}" checked={!hidden.includes(id)} onchange={(e) => turn(id, e.currentTarget.checked)} />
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
	.switch {
		margin-right: 8px;
	}
	.name {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	small {
		display: block;
		font-size: 14px;
		font-weight: 400;
		color: var(--soft);
	}
	.kinds {
		display: flex;
		gap: 18px;
		margin-right: 18px;
	}
	.kinds .no {
		opacity: 0.4;
	}
	/* On a phone the two boxes have a line of their own, under the name. */
	@media (max-width: 699px) {
		form :global(li) {
			flex-wrap: wrap;
		}
		.kinds {
			order: 1;
			width: 100%;
			padding: 0 0 8px 30px;
		}
	}
</style>
