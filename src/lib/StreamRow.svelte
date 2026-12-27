<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { level } from './level.js';
	import type { Watching } from './types.js';
	import ActivityRow from './ActivityRow.svelte';
	let { stream, left = null }: { stream: Watching; /** What the gauge above says, for its colour. */ left?: number | null } = $props();
	const USUAL = 'The server needs a short break. Please try again later.';
	let asking = $state(false);
	let message = $state(USUAL);
	let busy = $state(false);
	let said = $state.raw<{ ok: boolean; message: string } | null>(null);

	async function stop(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		const r = await fetch('/manage/streams', { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: stream.id, message }) }).catch(() => null);
		const answer = await r?.json().catch(() => null);
		said = { ok: r?.ok ?? false, message: answer?.message ?? 'The site didn’t answer. Try again in a moment.' };
		busy = false;
		if (!said.ok) return;
		asking = false;
		void invalidateAll();
	}
</script>

<ActivityRow line={stream} who={stream.who} note={stream.note} percent={stream.percent} warn={stream.warn}>
	{#snippet more()}
		<dl>
			{#each stream.facts as f (f.name)}<div><dt>{f.name}</dt><dd>{#if f.counted && left !== null}{f.value.slice(0, -f.counted.length)}<span style:color={level(left).color}>{f.counted}</span>{:else}{f.value}{/if}</dd></div>{/each}
		</dl>
		{#if asking}
			<form onsubmit={stop}>
				<label class="field">What they see on their screen<input bind:value={message} maxlength="200" placeholder={USUAL} /></label>
				<div class="acts">
					<button class="btn danger" disabled={busy}>{busy ? 'Stopping…' : 'Stop this stream'}</button>
					<button class="btn sec" type="button" onclick={() => (asking = false)}>Let it play</button>
				</div>
			</form>
		{:else if !said?.ok && stream.canStop}
			<div><button class="txt" aria-label="Stop {[stream.title, stream.who, stream.note].filter(Boolean).join(', ')}" onclick={() => ((asking = true), (said = null))}>Stop this stream</button></div>
		{/if}
		{#if said}<p class={said.ok ? 'good' : 'warn'} role="status">{said.message}</p>{/if}
	{/snippet}
</ActivityRow>

<style>
	dl {
		display: grid;
		gap: 4px;
		margin: 6px 0 0;
	}
	dl div {
		display: grid;
		grid-template-columns: 86px minmax(0, 1fr);
		gap: 12px;
	}
	dt {
		color: var(--soft);
	}
	dd {
		margin: 0;
	}
	form {
		display: grid;
		gap: 12px;
		padding: 10px 0 4px;
	}
	.danger {
		background: #c2341c;
		color: #fff;
	}
	button:disabled {
		opacity: 0.5;
	}
</style>
