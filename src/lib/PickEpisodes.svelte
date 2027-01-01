<script lang="ts">
	import { onMount } from 'svelte';
	import type { AskEpisode } from './types.ts';
	/** The episodes of a season, to ask for some of them. */
	let { title, season, whole = false, picked, pick }: { /** Such as tv-123. */ title: string; season: number; /** The season is asked for as one. */ whole?: boolean; picked: number[]; /** Gets what is picked now, and whether that is the whole season. */ pick: (list: number[], all: boolean) => void } = $props();
	let list = $state.raw<AskEpisode[] | null>(null);
	let failed = $state(false);

	async function load() {
		failed = false;
		list = await fetch(`/title/${title}/seasons?season=${season}`, { redirect: 'error' }).then((r) => (r.ok ? (r.json() as Promise<AskEpisode[]>) : null), () => null);
		failed = !list;
	}
	onMount(load);
	const open = $derived(list?.filter((e) => e.canRequest).map((e) => e.number) ?? []);
	function press(number: number, on: boolean) {
		const now = open.filter((n) => (n === number ? on : whole || picked.includes(n)));
		pick(now, now.length === list!.length);
	}
</script>

<div class="list" role="group" aria-label="Episodes of season {season}">
	{#if failed}<p class="warn" role="alert">This can’t be loaded right now.</p><button type="button" class="txt" onclick={load}>Try again</button>
	{:else if !list}<p class="soft" role="status">One moment…</p>
	{:else if !list.length}<p class="soft">There are no episodes yet.</p>{/if}
	{#each list ?? [] as e (e.number)}
		{const name = $derived(`${e.number}. ${e.title || `Episode ${e.number}`}`)}
		{#if e.canRequest}<label><input type="checkbox" name={whole ? undefined : 'episode'} value="{season}-{e.number}" checked={whole || picked.includes(e.number)} onchange={(at) => press(e.number, at.currentTarget.checked)} /><span>{name}</span></label>
		{:else}<p class="soft off"><span>{name}</span><small>{e.text}</small></p>{/if}
	{/each}
</div>

<style>
	label,
	p {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 44px;
		padding-right: 8px;
	}
	label {
		cursor: pointer;
	}
	.off {
		padding-left: 34px;
	}
	input {
		flex: none;
		width: 22px;
		height: 22px;
		margin: 0;
		accent-color: var(--acc);
	}
	span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	small {
		flex: none;
		max-width: 45%;
		margin-left: auto;
		font-size: 15px;
		text-align: right;
	}
</style>
