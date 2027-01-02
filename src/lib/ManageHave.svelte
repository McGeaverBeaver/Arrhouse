<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { dayOf, standOf, type Managing } from './managing.svelte.ts';
	import type { ManagedEpisode } from './types.js';
	/** What there is of a title: the file of a movie, or the seasons of a show with their episodes. Only to look at, the rest is in manage mode. */
	let { m, season = $bindable() }: { m: Managing; /** The one that is open. */ season: number | undefined } = $props();
	const t = $derived(m.title!);
	let lists = $state.raw<Record<number, ManagedEpisode[]>>({});
	let problem = $state('');

	async function look(n: number) {
		problem = '';
		try {
			const got = (await m.call<{ episodes: ManagedEpisode[] }>({ get: 'episodes', season: n })).episodes;
			lists = { ...lists, [n]: got };
		} catch (e) {
			if (season === n) problem = e instanceof Error ? e.message : '';
		}
	}
	function open(n: number) {
		season = season === n ? undefined : n;
		if (season !== undefined) void look(season);
	}
	onMount(() => {
		m.also = async () => void (season !== undefined && (await look(season)));
		untrack(() => {
			// With only one there is nothing to choose.
			if (season === undefined && t.seasons.length === 1) season = t.seasons[0].number;
			if (season !== undefined) void look(season);
		});
		return () => (m.also = async () => {});
	});
</script>

{#if t.kind === 'movie'}
	{#if t.file}
		<section>
			<h3>File</h3>
			<div class="file"><strong>{t.file.qualityName || 'Unknown quality'}</strong><small>{t.file.about}</small>{#if t.file.name}<small>{t.file.name}</small>{/if}</div>
		</section>
	{/if}
{:else if t.seasons.length}
	<section>
		<h3>Seasons</h3>
		{#each t.seasons as s (s.number)}
			{const list = $derived(lists[s.number])}
			<div class="season">
				<button aria-expanded={season === s.number} onclick={() => open(s.number)}>
					<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
					<strong>{s.name}</strong><small>{s.have} of {s.total} {s.total === 1 ? 'episode' : 'episodes'}{s.size && ` · ${s.size}`}</small>
				</button>
				{#if season === s.number}
					{#if problem}<p class="warn" role="alert">{problem}</p>
					{:else if !list}<p class="soft" role="status">One moment…</p>
					{:else if !list.length}<p class="soft">No episodes here</p>
					{:else}
						<ul>
							{#each list as e (e.id)}
								{const [tone, says] = $derived(standOf(e))}
								<li><span class="n">{e.number}</span><span class="name">{e.title || 'No name yet'}</span><small class={tone}>{says}{!e.hasFile && e.percent === null && e.airs ? ` · ${dayOf(e.airs)}` : ''}</small></li>
							{/each}
						</ul>
					{/if}
				{/if}
			</div>
		{/each}
	</section>
{/if}

<style>
	section {
		width: 100%;
		margin-top: 8px;
	}
	h3 {
		margin-bottom: 4px;
	}
	.season {
		border-top: 1px solid var(--line);
	}
	button {
		width: 100%;
		min-height: 52px;
		display: flex;
		align-items: center;
		gap: 10px;
		text-align: left;
	}
	button svg {
		flex: none;
		color: var(--soft);
	}
	[aria-expanded='true'] > svg {
		transform: rotate(180deg);
	}
	button small {
		margin-left: auto;
		text-align: right;
	}
	small {
		font-size: 15px;
		line-height: 1.4;
		color: var(--soft);
	}
	.season p {
		padding: 2px 0 14px 28px;
	}
	ul {
		margin: 0 0 12px;
		padding: 2px 12px;
		list-style: none;
		border-radius: 10px;
		background: rgb(0 0 0 / 0.25);
	}
	li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		column-gap: 10px;
		padding: 9px 0;
		line-height: 1.35;
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	.n {
		flex: none;
		width: 22px;
		text-align: right;
		font-variant-numeric: tabular-nums;
		color: var(--soft);
	}
	.name {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.good {
		color: var(--good);
	}
	.warn {
		color: var(--warn);
	}
	.going {
		color: #8fc1f2;
	}
	.file {
		display: grid;
		gap: 4px;
		padding-top: 10px;
		border-top: 1px solid var(--line);
		overflow-wrap: anywhere;
	}
	@media (max-width: 699px) {
		li small {
			flex-basis: 100%;
			padding-left: 32px;
		}
	}
</style>
