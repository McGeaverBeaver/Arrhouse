<script lang="ts">
	import { enhance } from '$app/forms';
	import { fromAction } from 'svelte/attachments';
	import { tick, untrack } from 'svelte';
	import AppIcon from './AppIcon.svelte';
	import Sortable from './Sortable.svelte';
	import type { MyTile } from './types.js';
	/** One list of apps. Each change is saved right away. */
	let { apps, action, fits = null, everyone = false }: {
		apps: (Pick<MyTile, 'id' | 'name' | 'icon'> & { away?: boolean })[];
		action: string;
		/** How many of those that are on have room in the menu. */
		fits?: number | null;
		/** The order everybody starts with, where nothing is on or off. */
		everyone?: boolean;
	} = $props();

	let form = $state<HTMLFormElement>();
	let saving = $state(0);
	const saved = () => [apps.map((a) => a.id), apps.filter((a) => a.away).map((a) => a.id)];
	let [ids, away] = $state(untrack(saved));
	// While a change is on its way, an older answer doesn't move the rows back.
	$effect.pre(() => {
		const now = saved();
		if (!saving) [ids, away] = now;
	});
	const inMenu = $derived(ids.filter((id) => !away.includes(id)).slice(0, fits ?? 0));

	async function save() {
		await tick();
		form?.requestSubmit();
	}
	const send = fromAction(enhance, () => () => {
		saving++;
		return async ({ update }: { update: (o: { reset: boolean }) => Promise<void> }) => {
			await update({ reset: false });
			saving--;
		};
	});
	const nameOf = (id: number) => apps.find((a) => a.id === id)?.name ?? '';
	function flip(id: number) {
		away = away.includes(id) ? away.filter((a) => a !== id) : [...away, id];
		void save();
	}
</script>

<form bind:this={form} method="POST" {action} {@attach send}>
	<input type="hidden" name="order" value={ids.join()} />
	<input type="hidden" name="away" value={away.join()} />
	<Sortable bind:ids {nameOf} dropped={save}>
		{#snippet row(id)}
			{#each apps.filter((a) => a.id === id) as a (a.id)}
				<span class={['app', away.includes(id) && 'off']}><AppIcon app={a} /></span>
				<span class="words"><span class={['name', away.includes(id) && 'off']}>{a.name}</span>{#if inMenu.includes(id)}<small>In your menu</small>{/if}</span>
			{/each}
		{/snippet}
		{#snippet extra(id)}
			{#if !everyone}<button type="button" class="toggle" role="switch" aria-checked={!away.includes(id)} aria-label="Show {nameOf(id)}" onclick={() => flip(id)}></button>{/if}
		{/snippet}
	</Sortable>
</form>

<style>
	form {
		--icon: 32px;
	}
	.words {
		min-width: 0;
		display: grid;
	}
	.name {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	small {
		color: var(--soft);
		font-size: 14px;
		font-weight: 400;
		line-height: 1.2;
	}
	.off {
		opacity: 0.5;
	}
	.toggle {
		margin-right: 8px;
	}
</style>
