<script lang="ts">
	import { arrived } from '#lib/live.svelte.ts';
	import NoLibrary from '#lib/NoLibrary.svelte';
	import Result from '#lib/Result.svelte';
	import Toast from '#lib/Toast.svelte';
	import Who from '#lib/Who.svelte';
	let { data, form } = $props();
	const later = arrived(() => data.outside, () => data.q);
	const outside = $derived(later.value);
	const looking = $derived(data.requests && data.q.length > 1 && !outside);
	const count = $derived(data.results.length + (outside ? outside.titles.length + outside.people.length + (outside.exact ? 1 : 0) : 0));
	const guesses = $derived(outside?.exact ? [] : [...data.near, ...(outside?.near ?? [])]);
	const theirs = $derived(new Set(outside?.exact?.titles.map((t) => t.key)));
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
		{#if outside?.exact}
			<div class="exact">
				<Who who={outside.exact.who} />
				{#each outside.exact.titles as r (r.key)}<Result {r} partial={outside.partial.includes(r.key)} />{/each}
				<p><a class="btn sec" href={outside.exact.who.href} data-sveltekit-preload-data="off">See everything {outside.exact.who.studio ? 'from' : 'with'} {outside.exact.who.name}</a></p>
			</div>
		{/if}
		<div>
			{#each data.results.filter((r) => !theirs.has(r.key)) as r (r.key)}<Result {r} partial={outside?.partial.includes(r.key)} />{/each}
			{#each outside?.titles ?? [] as r (r.key)}<Result {r} />{/each}
			{#if showFresh}{#each data.fresh as r (r.key)}<Result {r} />{/each}{/if}
		</div>
		{#if outside?.people.length}
			<h2>People and studios</h2>
			<ul>{#each outside.people as who (who.href)}<li><Who {who} /></li>{/each}</ul>
		{/if}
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
	.exact {
		margin-bottom: 16px;
	}
	.exact :global(.who) {
		margin: 8px 0 18px;
		font-size: 18px;
	}
	.exact p {
		padding: 8px 0 24px;
		border-bottom: 1px solid var(--line);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 14px 0 20px;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
		gap: 16px 24px;
	}
	.hint {
		padding: 8px 0 12px;
		font-size: 17px;
	}
</style>
