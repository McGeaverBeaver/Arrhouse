<script lang="ts">
	import { onMount } from 'svelte';
	import type { Watched } from './types.js';

	let { who }: { who: string } = $props();
	let list = $state.raw<Watched[] | null>(null);
	let message = $state('');

	// Asked for by itself, so the rest of the panel doesn't wait for Tautulli.
	onMount(() => {
		const leaving = new AbortController();
		fetch(`/manage/people/watched?who=${encodeURIComponent(who)}`, { signal: leaving.signal, redirect: 'error' })
			.then(async (r) => {
				const answer = await r.json();
				if (r.ok && answer.list) list = answer.list;
				else message = answer.message;
			})
			.catch(() => void (leaving.signal.aborted || (message = 'This could not be loaded right now.')));
		return () => leaving.abort();
	});
</script>

<section class="part">
	<h3>Watched lately</h3>
	{#if list?.length}
		<ul>{#each list as w, i (i)}<li><span>{w.title}</span><small>{w.note}</small></li>{/each}</ul>
	{:else}<p class="soft" role="status">{message || (list ? 'Nothing yet.' : 'One moment…')}</p>{/if}
</section>

<style>
	ul {
		display: grid;
		gap: 12px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: grid;
		gap: 2px;
		overflow-wrap: anywhere;
	}
	small {
		font-size: 14px;
		color: var(--soft);
	}
</style>
