<script lang="ts">
	import { keep } from './keep.ts';
	import type { TvCardRow } from './types.ts';
	/** A recording that somebody asked for. */
	let { r, who = false }: { r: TvCardRow; who?: boolean } = $props();
	const look = $derived(r.state === 'waiting' ? 'wait' : ['declined', 'late', 'failed', 'cancelled'].includes(r.state) || r.text.startsWith('No tuner') ? 'warn' : 'good');
</script>

<article>
	<span class="tile"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h18v12H3zM8 3l4 4 4-4" /></svg></span>
	<div class="words">
		<strong>{r.title}</strong>
		<span class="soft">{[r.line, who ? `Asked for by ${r.who}` : ''].filter(Boolean).join(' · ')}</span>
		<span class={look}>{r.state === 'waiting' ? 'Recording, waiting for approval' : r.text}</span>
	</div>
	{#if r.canDecide}
		<form class="acts" method="POST" action="/requests?/decideTv" {@attach keep}>
			<input type="hidden" name="id" value={r.id} />
			<button class="btn pri" name="choice" value="approve" aria-label="Approve recording {r.title}, {r.line}">Approve</button>
			<button class="btn sec" name="choice" value="decline" aria-label="Decline recording {r.title}, {r.line}">Decline</button>
		</form>
	{:else if r.canCancel}
		<form method="POST" action="/requests?/cancelTv" {@attach keep}>
			<input type="hidden" name="id" value={r.id} />
			<button class="txt" aria-label="Cancel the request for {r.title}, {r.line}">Cancel request</button>
		</form>
	{/if}
</article>

<style>
	article {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 14px;
		padding: 14px 0;
		border-top: 1px solid var(--line);
	}
	.words {
		flex: 1 1 200px;
		min-width: 0;
		display: grid;
		gap: 5px;
		font-size: 15px;
		overflow-wrap: anywhere;
	}
	strong {
		font-size: 17px;
		font-weight: 600;
		line-height: 1.2;
	}
	.wait {
		font-weight: 600;
		color: #f0c766;
	}
	.tile {
		display: grid;
		place-items: center;
		width: 52px;
		height: 78px;
		border-radius: 10px;
		background: var(--card2);
		color: var(--soft);
	}
</style>
