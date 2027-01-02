<script lang="ts">
	import { page } from '$app/state';
	import type { RequestCard } from './types.js';
	import EndRequest from './EndRequest.svelte';
	import { keep } from './keep.ts';
	import More from './More.svelte';
	import Poster from './Poster.svelte';
	import Remind from './Remind.svelte';
	import Remove from './Remove.svelte';
	import SomeSeasons from './SomeSeasons.svelte';
	import StatusLine from './StatusLine.svelte';
	let { r, who = false, actions = false }: { r: RequestCard; who?: boolean; actions?: boolean } = $props();
	/** The same list shows again after a button. */
	const at = $derived(page.url.pathname === '/requests' ? [...page.url.searchParams].filter(([k]) => !k.startsWith('/')).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('') : '');
	let ending = $state(false);
	let choosing = $state(false);
	let quality = $state('');
</script>

<article>
	<a href={r.href}>
		<span class="pic"><Poster src={r.poster} title={r.title} /></span>
		<span class="words">
			<strong>{r.title}</strong>
			{#if r.part || (who && r.who)}<span class="soft">{[r.part, who && r.who ? `Asked for by ${r.who}` : ''].filter(Boolean).join(' · ')}</span>{/if}
			<StatusLine status={r.waits ? { ...r.status, text: `${r.status.text} for ${r.waits.days}` } : r.status} />
			{#if r.reminded}<span class="soft">{r.reminded}</span>{/if}
		</span>
	</a>
	{#if actions && (r.canDecide || r.canRetry)}
		<form method="POST" action="/requests?/decide{at}" class="acts" {@attach keep}>
			<input type="hidden" name="id" value={r.id} />
			{#if r.canDecide}
				{#if r.qualities.length > 1}
					<select name="quality" onchange={(e) => (quality = e.currentTarget.value)} aria-label="Quality for {r.title}">
						<option value="">{r.usual || 'Usual quality'}</option>
						{#each r.qualities.filter((q) => q.name !== r.usual) as q (q.id)}<option value={q.id}>{q.name}</option>{/each}
					</select>
				{/if}
				<button class="btn pri" name="choice" value="approve" aria-label="Approve {r.title}">Approve</button>
				{#if r.seasons.length}<button type="button" class="btn sec" aria-haspopup="dialog" aria-label="Choose seasons of {r.title}" onclick={() => (choosing = true)}>Choose seasons</button>{/if}
				<button class="btn sec" name="choice" value="decline" aria-label="Decline {r.title}">Decline</button>
				{#if r.canStop}<More label="More for {r.title}" items={[{ name: 'Decline and block', bad: true, press: () => (ending = true) }]} />{/if}
			{:else}
				<button class="btn pri" name="choice" value="retry" aria-label="Try {r.title} again">Try again</button>
			{/if}
		</form>
	{:else if actions && r.canStop}
		<button class="btn sec" aria-label="Cancel the request for {r.title}" onclick={() => (ending = true)}>Cancel request</button>
	{:else if actions && r.canCancel}
		{#if r.waits}<Remind id={r.id} title={r.title} waits={r.waits} to="/requests" {at} />{/if}
		<form method="POST" action="/requests?/cancel{at}" {@attach keep}>
			<input type="hidden" name="id" value={r.id} />
			{#if r.started}<Remove title={r.title} what="Cancel request" ask="Stop and cancel" words />
			{:else}<button class="txt" aria-label="Cancel the request for {r.title}">Cancel request</button>{/if}
		</form>
	{/if}
</article>
{#if choosing}<SomeSeasons {r} {quality} onclose={() => (choosing = false)} />{/if}
{#if ending}<EndRequest {r} onclose={() => (ending = false)} />{/if}

<style>
	article {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 16px;
		padding: 14px 0;
		border-top: 1px solid var(--line);
	}
	a {
		flex: 1 1 260px;
		min-width: 0;
		display: grid;
		grid-template-columns: 52px minmax(0, 1fr);
		gap: 14px;
		align-items: center;
		border-radius: 10px;
	}
	@media (max-width: 699px) {
		select {
			flex: 1 1 100%;
		}
	}
	select {
		max-width: 100%;
		min-height: 46px;
		padding: 0 12px;
		border: 1px solid #55555b;
		border-radius: 8px;
		background: var(--bg);
	}
	.words {
		display: flex;
		flex-direction: column;
		gap: 5px;
		font-size: 15px;
		overflow-wrap: anywhere;
	}
	strong {
		font-size: 17px;
		font-weight: 600;
		line-height: 1.2;
	}
</style>
