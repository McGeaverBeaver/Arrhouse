<script lang="ts">
	import type { Leave, Rules } from './types.js';
	/** What someone may do. Used for everyone and for one person. */
	let { rules, seerr }: { rules: Rules; seerr: boolean } = $props();
	// Starts with what is saved, and then follows what is picked.
	// svelte-ignore state_referenced_locally
	let [movies, shows] = $state<[Leave, Leave]>([rules.movies, rules.shows]);
	const CHOICES: [Leave, string][] = [['seerr', 'As set in Seerr'], ['no', 'Can’t request'], ['ask', 'Needs your approval'], ['auto', 'Approved automatically']];
</script>

<label class="switch"><span>Extra apps<small>The Apps page, and those apps in the menu and on Home</small></span><input type="checkbox" name="apps" checked={rules.apps} /></label>
{#if seerr}
	<div class="two">
		<label class="field">Movie requests
			<select name="movies" bind:value={movies}>{#each CHOICES as [value, label] (value)}<option {value}>{label}</option>{/each}</select>
		</label>
		{#if movies === 'auto'}
			<label class="field">How many<input name="movieMax" type="number" inputmode="numeric" min="0" max="999" value={rules.movieMax || ''} placeholder="No limit" /></label>
		{/if}
	</div>
	<div class="two">
		<label class="field">Show requests
			<select name="shows" bind:value={shows}>{#each CHOICES as [value, label] (value)}<option {value}>{label}</option>{/each}</select>
		</label>
		{#if shows === 'auto'}
			<label class="field">How many seasons<input name="seasonMax" type="number" inputmode="numeric" min="0" max="999" value={rules.seasonMax || ''} placeholder="No limit" /></label>
		{/if}
	</div>
	{#if movies === 'auto' || shows === 'auto'}
		<div class="two">
			<label class="field">In how many days<input name="days" type="number" inputmode="numeric" min="1" max="365" value={rules.days} /></label>
		</div>
		<p class="soft">Over the limit, a request waits for approval.</p>
	{/if}
{:else}
	<input type="hidden" name="movies" value={rules.movies} /><input type="hidden" name="movieMax" value={rules.movieMax} />
	<input type="hidden" name="shows" value={rules.shows} /><input type="hidden" name="seasonMax" value={rules.seasonMax} /><input type="hidden" name="days" value={rules.days} />
{/if}

<style>
	.two {
		display: grid;
		gap: 14px;
	}
	.two:has(> :nth-child(2)) {
		grid-template-columns: 3fr 2fr;
	}
</style>
