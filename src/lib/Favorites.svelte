<script lang="ts">
	import type { Favorite } from './browse.ts';
	import Menu from './Menu.svelte';
	/** The filters somebody saved. A press puts them on. */
	let { list, active, edit }: { list: Favorite[]; active: Favorite | undefined; edit: (f: Favorite) => void } = $props();
</script>

<Menu label="Favorites" says={active?.name ?? 'Favorites'} set={!!active}>
	{#snippet children(close)}
		{#each list as f (f.id)}
			<div class="row">
				<a href="?{f.query}&fav={f.id}" data-sveltekit-preload-data="off" data-sveltekit-replacestate data-sveltekit-noscroll aria-current={f.id === active?.id ? 'true' : undefined} onclick={() => close()}>{f.name}</a>
				<button type="button" aria-label="Edit {f.name}" title="Edit" onclick={() => { close(); edit(f); }}>
					<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4L16.500 4.500a2 2 0 0 1 3 3L8 19z" /></svg>
				</button>
			</div>
		{/each}
	{/snippet}
</Menu>

<style>
	.row {
		display: flex;
		align-items: center;
		border-radius: 8px;
	}
	a {
		flex: 1;
		min-width: 0;
		min-height: 48px;
		display: flex;
		align-items: center;
		padding: 4px 12px;
		border-radius: 8px;
		font-weight: 500;
		overflow-wrap: anywhere;
	}
	[aria-current] {
		color: var(--acc);
		font-weight: 650;
	}
	button {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 8px;
		color: var(--soft);
	}
	:is(a, button):focus-visible {
		outline: 2px solid var(--ink);
		outline-offset: -2px;
	}
	@media (hover: hover) {
		:is(a, button):hover {
			background: rgb(255 255 255 / 0.07);
		}
		button:hover {
			color: var(--ink);
		}
	}
</style>
