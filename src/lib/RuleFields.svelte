<script lang="ts">
	import type { Leave, Rules } from './types.js';
	/** What someone may do. Used for everyone and for one person. */
	let { rules, seerr }: { rules: Rules; seerr: boolean } = $props();
	// Starts with what is saved, and then follows what is picked.
	// svelte-ignore state_referenced_locally
	let [movies, shows] = $state<[Leave, Leave]>([rules.movies, rules.shows]);
	/** Nothing is approved by itself then, so the numbers wait for another choice. */
	const held = (leave: Leave) => leave === 'no' || leave === 'ask';
	const CHOICES: [Leave, string][] = [['seerr', 'As set in Seerr'], ['no', 'Can’t request'], ['ask', 'Needs your approval'], ['auto', 'Approved automatically']];
</script>

<label class="switch"><span>Extra apps</span><input type="checkbox" name="apps" checked={rules.apps} /></label>
{#if seerr}
	<label class="field">Movie requests
		<select name="movies" bind:value={movies}>{#each CHOICES as [value, label] (value)}<option {value}>{label}</option>{/each}</select>
	</label>
	<label class="field">Show requests
		<select name="shows" bind:value={shows}>{#each CHOICES as [value, label] (value)}<option {value}>{label}</option>{/each}</select>
	</label>
	<fieldset>
		<legend>Approved automatically, at most</legend>
		<div class="two">
			<label class={['field', held(movies) && 'idle']}>Movies<input name="movieMax" type="number" inputmode="numeric" min="0" max="999" value={rules.movieMax || ''} placeholder="No limit" /></label>
			<label class={['field', held(shows) && 'idle']}>Seasons, all shows<input name="seasonMax" type="number" inputmode="numeric" min="0" max="999" value={rules.seasonMax || ''} placeholder="No limit" /></label>
			<label class={['field', held(shows) && 'idle']}>Seasons, one show<input name="showMax" type="number" inputmode="numeric" min="0" max="999" value={rules.showMax || ''} placeholder="No limit" /></label>
			<label class={['field', held(movies) && held(shows) && 'idle']}>In how many days<input name="days" type="number" inputmode="numeric" min="1" max="365" value={rules.days} /></label>
		</div>
		<p class="soft">Everything over it waits for you.</p>
	</fieldset>
{:else}
	<input type="hidden" name="movies" value={rules.movies} /><input type="hidden" name="movieMax" value={rules.movieMax} />
	<input type="hidden" name="shows" value={rules.shows} /><input type="hidden" name="seasonMax" value={rules.seasonMax} /><input type="hidden" name="showMax" value={rules.showMax} /><input type="hidden" name="days" value={rules.days} />
{/if}

<style>
	fieldset {
		display: grid;
		gap: 14px;
		min-width: 0;
		margin: 4px 0 0;
		padding: 18px 0 0;
		border: 0;
		border-top: 1px solid var(--line);
	}
	legend {
		float: left;
		padding: 0;
		font-weight: 600;
	}
	.two {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 14px;
	}
	.idle {
		opacity: 0.5;
	}
</style>
