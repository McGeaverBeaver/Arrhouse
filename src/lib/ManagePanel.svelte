<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { onMount, untrack } from 'svelte';
	import { Managing, sharing, type View } from './managing.svelte.ts';
	import type { ManagedEpisode, Part } from './types.js';
	import ManageGoing from './ManageGoing.svelte';
	import ManageHave from './ManageHave.svelte';
	import ManageSheet from './ManageSheet.svelte';
	/** What is needed most often. Everything else is in manage mode, on the page of the title. */
	let { at, cover = '', start, onclose }: { at: string; cover?: string; start?: Part; onclose: () => void } = $props();
	const m = new Managing(untrack(() => at));
	let view = $state.raw<View | null>(null);
	let watched = $state('');
	/** The season that is open. */
	let season = $state(untrack(() => start?.season));
	const t = $derived(m.title);
	const off = $derived(m.busy !== '');
	/** Opens manage mode at the same place. */
	const everything = $derived(`/title/${at}?${new URLSearchParams({ manage: '', ...(season !== undefined && { season: String(season) }), ...(start?.episode !== undefined && season === start.season && { episode: String(start.episode) }) })}`);

	/** From a report: goes straight to what it is about. An episode is meant by its number there. */
	async function begin() {
		if (!start || !t || view) return;
		if (t.kind === 'movie') return void (t.files && (view = { name: 'fix', part: {}, of: t.title }));
		const s = t.seasons.find((x) => x.number === start.season);
		if (!s || start.episode === undefined) return;
		const list = await m.call<{ episodes: ManagedEpisode[] }>({ get: 'episodes', season: s.number }).then((a) => a.episodes, () => []);
		const e = list.find((x) => x.number === start.episode);
		if (e?.hasFile && !view) view = { name: 'fix', part: { season: s.number, episode: e.id }, of: `${t.title}, ${s.name.toLowerCase()}, episode ${e.number}`, also: sharing(s.number, list, [e.id]) };
	}
	onMount(() => {
		void m.load().then(begin);
		// Only a hint, so nothing is said when Tautulli doesn't answer.
		void m.call<{ watched: string }>({ get: 'watched' }).then((a) => (watched = a.watched), () => {});
		return m.watch(() => view !== null);
	});
	function closed() {
		if (m.changed) void invalidateAll();
		onclose();
	}
</script>

{#snippet home()}
	{#if !t}
		{#if m.problem}<p class="warn" role="alert">{m.problem}</p>{:else}<p class="soft" role="status">One moment…</p>{/if}
	{:else}
		{const line = $derived([t.file ? '' : t.copy, watched].filter(Boolean).join(' · '))}
		{#if line}<p class="soft">{line}</p>{/if}
		{#if m.problem}<p class="warn" role="alert">{m.problem}</p>{/if}
		<ManageGoing {m} />
		<div class="set">
			<label class="switch"><span>Monitored</span><input type="checkbox" checked={t.monitored} disabled={off} onchange={(e) => m.tick(e.currentTarget, (on) => ({ do: 'monitor', on }))} /></label>
			<label>Quality
				<select disabled={off} value={t.profile} onchange={(e) => m.choose(e.currentTarget, String(t.profile), (v) => ({ do: 'profile', profile: Number(v) }))}>
					{#each t.profiles as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
				</select>
			</label>
		</div>
		<div class="acts last">
			<button class="btn pri" disabled={off} onclick={() => m.act('search', { do: t.kind === 'show' && t.missing ? 'missing' : 'search' })}>{m.busy === 'search' ? 'Starting…' : t.kind === 'show' && t.missing ? `Search for missing (${t.missing})` : 'Search'}</button>
			{#if t.kind === 'movie'}<button class="btn sec" disabled={off} onclick={() => (view = { name: 'pick', part: {}, of: t.title })}>Pick a download</button>{/if}
			<a class="btn sec" href={everything} data-sveltekit-preload-data="off">Manage {t.kind}</a>
			<button class="btn danger" disabled={off} onclick={() => (view = { name: 'remove' })}>Remove</button>
		</div>
		<ManageHave {m} bind:season />
	{/if}
{/snippet}
<ManageSheet {m} {cover} bind:view {home} href="/title/{at}" onclose={closed} />

<style>
	.set {
		width: 100%;
		border-block: 1px solid var(--line);
	}
	.set label {
		min-height: 58px;
	}
	.set label:last-child {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		border-top: 1px solid var(--line);
		font-weight: 600;
	}
	select {
		max-width: 62%;
		min-height: 44px;
		padding: 0 10px;
		border: 1px solid #55555b;
		border-radius: 8px;
		background: var(--bg);
	}
	.last {
		width: 100%;
	}
	.danger {
		margin-left: auto;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
</style>
