<script lang="ts">
	import { tick } from 'svelte';
	import type { Results } from './server/tester.ts';
	import { mbps, RATINGS, SHOW } from './streaming.ts';
	/** How streaming tests went, newest first: everybody's for admins, or somebody's own. */
	let { first, from, mine = false }: { first: Results; /** Where the other pages come from. */ from: string; mine?: boolean } = $props();
	/** Another page, once somebody asked for one. Fetched apart, so the rest of the page isn't looked up again. */
	let results = $derived(first);
	let list = $state<HTMLElement>();
	let turning = $state(false);
	async function turn(show: number, page: number) {
		if (turning) return;
		turning = true;
		const answer = await fetch(`${from}?show=${show}&page=${page}`, { redirect: 'error' }).then((r) => (r.ok ? (r.json() as Promise<Results>) : null)).catch(() => null);
		turning = false;
		if (!answer) return;
		results = answer;
		await tick();
		if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView();
	}
</script>

<ul class="rows results" bind:this={list}>
	{#each results.list as r (r.id)}
		<li class="still">
			<span class="main"><strong>{mine ? r.when[0].toUpperCase() + r.when.slice(1) : r.who}</strong><span class="soft">{mine ? r.place : `${r.place}, ${r.when}`}</span>{#if r.relay}<span class="warn">Plex only through its relay</span>{/if}{#if r.missing}<span class="warn">No answer from {r.missing}</span>{/if}</span>
			<span class="how"><strong style:color={RATINGS[r.level].color}>{RATINGS[r.level].name}</strong><span class="soft">{mbps(r.speed)}, {Math.round(r.idle)} ms</span></span>
			{#if r.facts.length}
				<details>
					<summary>What it can play<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></summary>
					<dl>{#each [{ name: 'Speed measured', value: r.plex ? 'From Plex' : 'Through this site' }, ...r.facts] as f (f.name)}<div><dt>{f.name}</dt><dd>{f.value}</dd></div>{/each}</dl>
				</details>
			{/if}
		</li>
	{/each}
</ul>
{#if results.total > SHOW[0]}
	{const start = $derived((results.page - 1) * results.show + 1)}
	<div class="pages">
		<label><span>Show</span><select aria-label="Results on a page" value={results.show} onchange={(e) => turn(Number(e.currentTarget.value), 1)}>{#each SHOW as n (n)}<option value={n}>{n}</option>{/each}</select></label>
		<div>
			<span class="soft" role="status">{start} to {start + results.list.length - 1} of {results.total}</span>
			<button type="button" class="btn sec" aria-label="Newer results" disabled={results.page === 1} onclick={() => turn(results.show, results.page - 1)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
			<button type="button" class="btn sec" aria-label="Older results" disabled={results.page * results.show >= results.total} onclick={() => turn(results.show, results.page + 1)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg></button>
		</div>
	</div>
{/if}

<style>
	.pages,
	.pages div,
	.pages label {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.pages {
		justify-content: space-between;
		padding-top: 14px;
		border-top: 1px solid var(--line);
		font-size: 15px;
	}
	.pages select {
		min-height: 44px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--card);
	}
	.pages .btn {
		width: 44px;
		min-height: 44px;
		padding: 0;
	}
	.pages .btn:disabled {
		opacity: 0.35;
	}
	.results {
		scroll-margin-top: 150px;
	}
	.results li {
		flex-wrap: wrap;
		align-items: flex-start;
	}
	/* Beside the rating, also when there's more in it than fits. */
	.results .main {
		flex: 1 0 0;
	}
	.results details {
		flex: 1 0 100%;
	}
	summary {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		list-style: none;
		cursor: pointer;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	dl {
		margin: 0 0 10px;
	}
	dl div {
		display: flex;
		justify-content: space-between;
		gap: 14px;
		padding: 6px 0;
		border-top: 1px solid var(--line);
		font-size: 15px;
	}
	dt {
		flex: none;
		color: var(--soft);
	}
	dd {
		margin: 0;
		text-align: right;
	}
	summary svg {
		color: var(--soft);
	}
	details[open] summary svg {
		rotate: 180deg;
	}
	.how {
		flex: none;
		display: grid;
		text-align: right;
		line-height: 1.4;
	}
	.how strong {
		font-weight: 600;
	}
</style>
