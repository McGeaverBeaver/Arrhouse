<script lang="ts">
	import { live } from '#lib/live.svelte.ts';
	import Notify from '#lib/Notify.svelte';
	import RequestRow from '#lib/RequestRow.svelte';
	import Toast from '#lib/Toast.svelte';
	let { data, form } = $props();
	live(() => true);
	const nothing = $derived(!data.waiting.length && !data.active.length && !data.done.length && !data.mine.length);
</script>

<svelte:head><title>Requests – {data.site.name}</title></svelte:head>

<main class="pad">
	<h1>Requests</h1>
	{#if data.problem !== 'off'}
		<nav aria-label="Whose requests">
			<a href="/requests" aria-current={data.show === 'all' ? 'page' : undefined}>Everyone’s</a>
			<a href="/requests?show=mine" aria-current={data.show === 'mine' ? 'page' : undefined}>Yours</a>
		</nav>
	{/if}
	{#if data.problem === 'off'}
		<div class="panel stack">
			{#if data.manages.includes('connections')}<p>Connect Seerr to let people ask for movies and shows.</p><div><a class="btn pri" href="/manage">Connect Seerr</a></div>
			{:else}<p>Requests aren’t ready yet. Please check back later.</p>{/if}
		</div>
	{:else}
		{#if data.problem === 'unmatched'}
			<div class="panel stack">
				{#if data.admin}<p>Your sign-in isn’t linked to a Seerr account, so you can approve requests but not make them.</p>{#if data.manages.includes('people')}<div><a class="btn sec" href="/manage/people">Link accounts</a></div>{/if}
				{:else}<p>Requests aren’t set up for your account yet. Ask the person who runs this site to link it.</p>{/if}
			</div>
		{/if}
		{#if data.late || data.problem === 'down'}<p class="warn">Requests can’t be updated right now, so this may be a little behind.</p>{/if}
		{#if data.waiting.length}
			<section><h2>Waiting for you</h2>{#each data.waiting as r (r.id)}<RequestRow {r} who actions />{/each}</section>
		{/if}
		{#if data.active.length}
			<section>
				<h2>On the way <span class="soft">{data.activeCount}</span></h2>
				{#each data.active as r (r.id)}<RequestRow {r} who actions />{/each}
				{#if data.active.length < data.activeCount}<div><a class="btn sec" href="/requests?every" data-sveltekit-noscroll>Show all {data.activeCount}</a></div>{/if}
			</section>
		{/if}
		{#if data.mine.length}
			<section>{#each data.mine as r (r.id)}<RequestRow {r} actions />{/each}</section>
		{/if}
		{#if data.done.length}
			<section><h2>Finished lately</h2>{#each data.done as r (r.id)}<RequestRow {r} who actions />{/each}</section>
		{/if}
		{#if nothing && !data.problem && !data.late}
			<p class="soft big-text">{data.show === 'all' ? 'Nobody has asked for anything yet.' : 'You haven’t asked for anything yet. Search for a movie or show to get started.'}</p>
		{/if}
		{#if data.pushKey}<Notify key={data.pushKey} />{/if}
	{/if}
</main>
<Toast {form} />

<style>
	main {
		padding-top: 24px;
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
	main > :global(*) {
		max-width: 860px;
	}
	nav {
		display: flex;
		gap: 24px;
	}
	nav a {
		min-height: 44px;
		display: flex;
		align-items: center;
		font-weight: 600;
		color: var(--soft);
		border-bottom: 2px solid transparent;
	}
	nav [aria-current] {
		color: var(--ink);
		border-color: var(--acc);
	}
	h2 .soft {
		font-weight: 500;
	}
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
	}
	.big-text {
		font-size: 18px;
	}
</style>
