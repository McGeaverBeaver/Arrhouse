<script lang="ts">
	import Ask from './Ask.svelte';
	import PickEpisodes from './PickEpisodes.svelte';
	/** Asks for some episodes of a season, on the title's page. */
	let { title, name, season, done }: { title: string; name: string; season: number; /** Whether the season can be asked for as one. */ done: boolean } = $props();
	let picked = $state.raw<number[]>([]);
	let all = $state(false);
	const label = $derived(all && done ? `Request season ${season}` : picked.length ? `Request ${picked.length} ${picked.length === 1 ? 'episode' : 'episodes'}` : 'Request');
</script>

<div>
	<Ask {title} {name} {label} season={all && done ? season : undefined} disabled={!picked.length}>
		<PickEpisodes {title} {season} whole={all && done} {picked} pick={(list, whole) => ((picked = list), (all = whole))} />
	</Ask>
</div>

<style>
	div {
		flex: 1 0 100%;
	}
	div :global(form > button) {
		margin-top: 10px;
	}
</style>
