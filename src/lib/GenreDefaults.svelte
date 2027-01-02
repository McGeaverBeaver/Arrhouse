<script lang="ts">
	import { untrack } from 'svelte';
	import { fromAction } from 'svelte/attachments';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { YEARS } from './browse.ts';
	import PickNames from './PickNames.svelte';
	import type { DefaultsForm } from './server/genre-defaults.ts';
	/** What every genre shows somebody first, for movies and for shows. */
	let { form, kind = 'movie', done }: { form: DefaultsForm; /** Which of the two shows first. */ kind?: 'movie' | 'tv'; /** In the popup: what happens once it is saved. Without it the page says so. */ done?: () => void } = $props();
	let at = $state(untrack(() => kind));
	let busy = $state(false);
	let trouble = $state('');
	let still = $state(untrack(() => !!form.filters.tv.young));
	const ORDERS = [['', 'Most popular'], ['new', 'Newest first'], ['score', 'Highest rated']];
	const sending = fromAction(enhance, (): SubmitFunction<Record<string, unknown> | undefined, Record<string, unknown> | undefined> => () => {
		busy = true;
		trouble = '';
		return async ({ result, update }) => {
			busy = false;
			if (result.type === 'failure') return void (trouble = String(result.data?.message ?? ''));
			if (done && result.type === 'success') done();
			else await update({ reset: false });
		};
	});
</script>

<form method="POST" action="/settings/genres?/save" {@attach sending}>
	<nav aria-label="Movies or shows">
		{#each [['movie', 'Movies'], ['tv', 'TV shows']] as const as [k, says] (k)}<button type="button" aria-pressed={at === k} onclick={() => (at = k)}>{says}</button>{/each}
	</nav>
	{#each ['movie', 'tv'] as const as k (k)}
		{const f = $derived(form.filters[k])}
		<div class="fields" hidden={at !== k}>
			<label class="field">Order
				<select name="{k}.sort" value={f.sort}>{#each ORDERS as [value, says] (value)}<option {value}>{says}</option>{/each}</select>
			</label>
			<label class="field">Not older than
				<select name="{k}.young" value={f.young ? String(f.young) : ''} onchange={(e) => k === 'tv' && (still = e.currentTarget.value !== '')}>
					<option value="">Any age</option>
					{#each YEARS as y (y)}<option value={String(y)}>{y === 1 ? '1 year' : `${y} years`}</option>{/each}
				</select>
			</label>
			{#if k === 'tv' && still}<label class="switch full"><span>Also older shows that still run</span><input type="checkbox" name="tv.still" value="1" checked={f.still} /></label>{/if}
			<label class="field">Show
				<select name="{k}.where" value={f.where}>
					<option value="">Everything</option>
					<option value="not">Not in the library</option>
					{#if form.history || f.where === 'unseen'}<option value="unseen">Hide what I’ve watched</option>{/if}
				</select>
			</label>
			<label class="field">Score
				<select name="{k}.score" value={f.score[0] ? `${f.score[0]}-10` : ''}>
					<option value="">Any score</option>
					{#each [5, 6, 7, 8] as n (n)}<option value="{n}-10">{n} or more</option>{/each}
				</select>
			</label>
			{#if form.genres[k].length}
				<fieldset class="picks">
					<legend>Leave out genres</legend>
					<div class="chips">{#each form.genres[k] as g (g.value)}<label><input type="checkbox" name="{k}.skip" value={g.value} checked={f.skip.includes(g.value)} /><span>{g.label}</span></label>{/each}</div>
				</fieldset>
			{/if}
			{#if k === 'movie'}<PickNames name="movie.studio" label="Only from studios" what="studio" value={f.studio} />
			{:else}<PickNames name="tv.channel" label="Only from a channel" what="channel" value={f.channel ? [f.channel] : []} single />{/if}
		</div>
	{/each}
	{#if trouble}<p class="warn" role="alert">{trouble}</p>{/if}
	<div class="acts">
		<button class="btn pri" disabled={busy}>Save</button>
		{#if form.on}<button class="btn sec" name="off" value="1" disabled={busy}>Turn off</button>{/if}
	</div>
</form>

<style>
	form,
	.fields {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 20px;
	}
	[hidden] {
		display: none;
	}
	nav {
		display: flex;
		gap: 22px;
	}
	nav button {
		min-height: 44px;
		font-weight: 600;
		color: var(--soft);
		border-bottom: 2px solid transparent;
	}
	nav [aria-pressed='true'] {
		color: var(--ink);
		border-color: var(--acc);
	}
</style>
