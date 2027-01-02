<script lang="ts">
	import { page } from '$app/state';
	import { keep } from './keep.ts';
	import type { OnTvShow, OnTvTime } from './types.ts';
	/** What is on TV, one line per show. Who may not record it asks for it. */
	let { shows, may }: { shows: OnTvShow[]; may: 'record' | 'ask' | '' } = $props();
	let unfolded = $state<string[]>([]);
	/** Back to the same page, with its filters. */
	const action = $derived(`/search?/tv${page.url.search.replace(/^\?/, '&').replace(/&?\/tv(?=&|$)/, '')}`);
	const id = (s: OnTvShow) => s.series || s.title;
</script>

{#snippet one(s: OnTvShow, t: OnTvTime, kind: string)}
	{#if t.state}<span class={t.state === 'Requested' ? 'wait' : 'good'}>{t.state}</span>
	{:else if may}
		<form method="POST" {action} {@attach keep}>
			<input type="hidden" name="title" value={s.title} /><input type="hidden" name="series" value={s.series} /><input type="hidden" name="channel" value={t.channel} /><input type="hidden" name="airing" value={t.airing} />
			<button class="btn {kind}" aria-label="{may === 'ask' ? 'Request a recording of' : 'Record'} {s.title}, {t.line}">{may === 'ask' ? 'Request recording' : 'Record'}</button>
		</form>
	{/if}
{/snippet}

<div>
	{#each shows as s (id(s))}
		{const rest = $derived(s.times.slice(1))}
		<article>
			<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h18v12H3zM8 3l4 4 4-4" /></svg>
			<div class="about">
				<h3>{s.title}</h3>
				<p class="soft">{s.times[0].line}</p>
				{#if rest.length}<button class="txt" aria-expanded={unfolded.includes(id(s))} onclick={() => (unfolded = unfolded.includes(id(s)) ? unfolded.filter((x) => x !== id(s)) : [...unfolded, id(s)])}>{rest.length} more {rest.length === 1 ? 'time' : 'times'}</button>{/if}
			</div>
			<div class="do">
				{@render one(s, s.times[0], 'pri')}
				{#if s.state}{#if s.times[0].state !== s.state}<span class={s.state === 'Requested' ? 'wait' : 'good'}>{s.state === 'Requested' ? 'Series requested' : s.state}</span>{/if}
				{:else if may}
					<form method="POST" {action} {@attach keep}>
						<input type="hidden" name="title" value={s.title} /><input type="hidden" name="series" value={s.series} />
						<button class="btn sec" aria-label="{may === 'ask' ? 'Request' : 'Record'} every new episode of {s.title}">{may === 'ask' ? 'Request series' : 'Record series'}</button>
					</form>
				{/if}
			</div>
			{#if rest.length && unfolded.includes(id(s))}
				<ul>{#each rest as t (t.channel + t.airing)}<li><span>{t.line}</span>{@render one(s, t, 'sec')}</li>{/each}</ul>
			{/if}
		</article>
	{/each}
</div>

<style>
	article {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 16px;
		padding: 14px 0;
		border-top: 1px solid var(--line);
	}
	svg {
		flex: none;
		color: var(--soft);
	}
	.about {
		flex: 1 1 240px;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	h3 {
		font-size: 17px;
	}
	.do {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}
	.good,
	.wait {
		font-weight: 600;
	}
	.wait {
		color: #f0c766;
	}
	ul {
		flex-basis: 100%;
		margin: 0;
		padding: 0 0 0 42px;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px 16px;
		padding: 8px 0;
	}
	li > :global(*) {
		flex: none;
	}
	li > span:first-child {
		flex: 1;
		min-width: 0;
	}
	@media (max-width: 699px) {
		ul {
			padding-left: 0;
		}
	}
</style>
