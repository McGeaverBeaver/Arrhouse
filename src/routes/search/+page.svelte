<script lang="ts">
	import { arrived } from '#lib/live.svelte.ts';
	import NoLibrary from '#lib/NoLibrary.svelte';
	import Result from '#lib/Result.svelte';
	import Toast from '#lib/Toast.svelte';
	let { data, form } = $props();
	const later = arrived(() => data.outside, () => data.q);
	const outside = $derived(later.value);
	const looking = $derived(data.requests && data.q.length > 1 && !outside);
	const count = $derived(data.results.length + (outside?.titles.length ?? 0));
	const guesses = $derived([...data.near, ...(outside?.near ?? [])]);
	const head = $derived(
		!data.q ? 'New in the library' : count ? `Results for “${data.q}”` : looking ? `Looking for “${data.q}”…` : guesses.length ? `Nothing is called “${data.q}”` : outside?.failed ? `“${data.q}” isn’t in the library` : `Nothing found for “${data.q}”`
	);
	const showFresh = $derived(data.fresh.length > 0 && (!data.q || (!looking && !count && !guesses.length)));
</script>

<svelte:head><title>Search – {data.site.name}</title></svelte:head>

<main class="pad">
	{#if (!data.matched && !data.requests) || (!data.fresh.length && !data.q)}
		<NoLibrary admin={data.admin} connected={data.connected} known={data.known} email={data.user?.email ?? ''} />
	{:else}
		<h1 role="status">{head}</h1>
		{#if data.q && !count && !looking && !guesses.length && !outside?.failed}
			<p class="soft hint">Try fewer words, or just the first few letters.{showFresh ? ' Here is what’s new instead.' : ''}</p>
		{/if}
		<div>
			{#each data.results as r (r.key)}<Result {r} partial={outside?.partial.includes(r.key)} />{/each}
			{#each outside?.titles ?? [] as r (r.key)}<Result {r} />{/each}
			{#if showFresh}{#each data.fresh as r (r.key)}<Result {r} />{/each}{/if}
		</div>
		{#if guesses.length && !looking}
			<h2>Did you mean one of these?</h2>
			<div>{#each guesses as r (r.key)}<Result {r} partial={outside?.partial.includes(r.key)} />{/each}</div>
		{/if}
		{#if looking && data.results.length}<p class="soft hint">Looking for more…</p>{/if}
		{#if outside?.failed}<p class="soft hint">We can’t look beyond the library right now. Please try again in a few minutes.</p>{/if}
	{/if}
</main>
<Toast {form} />

<style>
	main {
		padding-top: 24px;
	}
	main > :global(*) {
		max-width: 1120px;
	}
	h1 {
		margin-bottom: 12px;
		overflow-wrap: anywhere;
	}
	h2 {
		margin: 20px 0 4px;
	}
	.hint {
		padding: 8px 0 12px;
		font-size: 17px;
	}
</style>
