<script lang="ts">
	import Between from './Between.svelte';
	import { untrack } from 'svelte';
	import { AGES, LIMITS, YEARS, type BrowseFilters, type Choices, type Option } from './browse.ts';
	import PickNames from './PickNames.svelte';
	/** The filters that few people need, out of the way until somebody asks for them. */
	let { f, choices, genres }: { f: BrowseFilters; choices: Choices | null; genres: Option[] } = $props();
	const hours = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
	const range = (word: (n: number) => string, [min, max]: readonly [number, number]) => (from: number, to: number) => (from === min ? `Up to ${word(to)}` : to === max ? `${word(from)} or more` : `${word(from)} to ${word(to)}`);
	const ages = AGES.map((a): [string, string] => [a, a === 'NR' ? 'Not rated' : a]);
	/** The chosen one has to be there before the rest arrives. */
	const languages = $derived(choices?.languages ?? (/^..$/.test(f.language) ? [{ value: f.language, label: f.language }] : []));
	/** For what somebody was in, only some of these can be told. */
	let people = $state(untrack(() => f.who.length));
	$effect(() => void (people = f.who.length));
	let young = $state(untrack(() => String(f.young || '')));
	$effect(() => void (young = String(f.young || '')));
	const plain = (n: number) => n.toLocaleString('en');
</script>

{#snippet several(name: string, label: string, options: [string, string][], picked: string[])}
	<fieldset class="picks">
		<legend>{label}</legend>
		<div class="chips">{#each options as [value, says] (value)}<label><input type="checkbox" {name} {value} checked={picked.includes(value)} /><span>{says}</span></label>{/each}</div>
	</fieldset>
{/snippet}

<fieldset class="picks">
	<legend>Genres</legend>
	<div class="chips">{#each [['', 'Any of them'], ['all', 'All of them']] as [value, says] (value)}<label><input type="radio" name="mix" {value} checked={f.mix === value} /><span>{says}</span></label>{/each}</div>
</fieldset>
<PickNames name="who" label="Actor or director" what="person" value={f.who} most={4} changed={(n) => (people = n)} />
<div class="two">
	<label class="field">{f.kind === 'tv' ? 'First shown from' : 'Released from'}<input type="date" name="from" value={f.from} min="1900-01-01" max="2099-12-31" /></label>
	<label class="field">To<input type="date" name="to" value={f.to} min="1900-01-01" max="2099-12-31" /></label>
</div>
<label class="field">Not older than
	<select name="young" bind:value={young}>
		<option value="">Any age</option>
		{#each YEARS as y (y)}<option value={String(y)}>{y === 1 ? '1 year' : `${y} years`}</option>{/each}
	</select>
</label>
{#if f.kind === 'tv' && young}<label class="switch full"><span>Also older shows that still run</span><input type="checkbox" name="still" value="1" checked={f.still} /></label>{/if}
{#if f.kind !== 'tv' && !people}{@render several('age', 'Age rating', ages, f.age)}{/if}
{#if !people}<Between name="length" label="Length" min={LIMITS.length[0]} max={LIMITS.length[1]} step={10} value={f.length} say={range(hours, LIMITS.length)} />{/if}
<Between name="score" label="Score" min={LIMITS.score[0]} max={LIMITS.score[1]} step={1} value={f.score} say={range(plain, LIMITS.score)} />
<Between name="votes" label="Votes" min={LIMITS.votes[0]} max={LIMITS.votes[1]} step={50} value={f.votes} say={range(plain, LIMITS.votes)} />
<label class="field">Original language
	<select name="language" value={f.language}>
		<option value="">{people ? 'Any language' : 'Languages you watch'}</option>
		{#if !people || f.language === 'all'}<option value="all">Any language</option>{/if}
		{#each languages as l (l.value)}<option value={l.value}>{l.label}</option>{/each}
	</select>
</label>
{#if genres.length}{@render several('skip', 'Leave out genres', genres.map((g) => [g.value, g.label]), f.skip)}{/if}
{#if !people}
	{#if f.kind !== 'tv'}<PickNames name="studio" label="Studio" what="studio" value={f.studio} />
	{:else}<PickNames name="channel" label="Channel" what="channel" value={f.channel ? [f.channel] : []} single />{/if}
	<PickNames name="with" label="Keywords" what="keyword" value={f.with} />
	<PickNames name="without" label="Leave out keywords" what="keyword" value={f.without} />
{/if}

<style>
	.two {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}
	/* The little calendar is black otherwise. */
	[type='date'] {
		color-scheme: dark;
		min-width: 0;
	}
</style>
