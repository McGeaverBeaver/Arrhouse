<script lang="ts">
	import Between from './Between.svelte';
	import { AGES, LIMITS, STATES, type BrowseFilters, type Choices } from './browse.ts';
	import PickNames from './PickNames.svelte';
	/** The filters that few people need, out of the way until somebody asks for them. */
	let { f, choices }: { f: BrowseFilters; choices: Choices | null } = $props();
	const hours = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
	const range = (word: (n: number) => string, [min, max]: readonly [number, number]) => (from: number, to: number) => (from === min ? `Up to ${word(to)}` : to === max ? `${word(from)} or more` : `${word(from)} to ${word(to)}`);
	const ages = AGES.map((a): [string, string] => [a, a === 'NR' ? 'Not rated' : a]);
	/** The chosen one has to be there before the rest arrives. */
	const languages = $derived(choices?.languages ?? (/^..$/.test(f.language) ? [{ value: f.language, label: f.language }] : []));
	const plain = (n: number) => n.toLocaleString('en');
</script>

{#snippet several(name: string, label: string, options: [string, string][], picked: string[])}
	<fieldset>
		<legend>{label}</legend>
		<div class="chips">{#each options as [value, says] (value)}<label><input type="checkbox" {name} {value} checked={picked.includes(value)} /><span>{says}</span></label>{/each}</div>
	</fieldset>
{/snippet}

<div class="two">
	<label class="field">{f.kind === 'tv' ? 'First shown from' : 'Released from'}<input type="date" name="from" value={f.from} min="1900-01-01" max="2099-12-31" /></label>
	<label class="field">To<input type="date" name="to" value={f.to} min="1900-01-01" max="2099-12-31" /></label>
</div>
{#if f.kind === 'tv'}{@render several('state', 'Status', Object.entries(STATES), f.state)}
{:else}{@render several('age', 'Age rating', ages, f.age)}{/if}
<Between name="length" label="Length" min={LIMITS.length[0]} max={LIMITS.length[1]} step={10} value={f.length} say={range(hours, LIMITS.length)} />
<Between name="score" label="Score" min={LIMITS.score[0]} max={LIMITS.score[1]} step={1} value={f.score} say={range(plain, LIMITS.score)} />
<Between name="votes" label="Votes" min={LIMITS.votes[0]} max={LIMITS.votes[1]} step={50} value={f.votes} say={range(plain, LIMITS.votes)} />
<label class="field">Original language
	<select name="language" value={f.language}>
		<option value="">Languages you watch</option>
		<option value="all">Any language</option>
		{#each languages as l (l.value)}<option value={l.value}>{l.label}</option>{/each}
	</select>
</label>
{#if f.kind !== 'tv'}<PickNames name="studio" label="Studio" what="studio" value={f.studio ? [f.studio] : []} single />{/if}
<PickNames name="with" label="Keywords" what="keyword" value={f.with} />
<PickNames name="without" label="Leave out keywords" what="keyword" value={f.without} />

<style>
	.two {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}
	fieldset {
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}
	legend {
		padding: 0 0 10px;
		font-weight: 600;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.chips input {
		position: absolute;
		opacity: 0;
	}
	.chips span {
		min-height: 44px;
		display: flex;
		align-items: center;
		padding: 0 16px;
		border: 1px solid var(--line);
		border-radius: 99px;
		background: var(--card2);
		font-weight: 550;
		cursor: pointer;
	}
	.chips :checked + span {
		border-color: var(--acc);
		background: var(--acc);
		color: var(--on-acc);
	}
	.chips :focus-visible + span {
		outline: 2px solid var(--ink);
		outline-offset: 2px;
	}
	/* The little calendar is black otherwise. */
	[type='date'] {
		color-scheme: dark;
		min-width: 0;
	}
</style>
