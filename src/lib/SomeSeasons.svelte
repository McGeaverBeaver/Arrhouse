<script lang="ts">
	import { fromAction } from 'svelte/attachments';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { untrack } from 'svelte';
	import Poster from './Poster.svelte';
	import type { RequestCard } from './types.ts';
	/** Approves only some of the seasons that were asked for. */
	let { r, quality = '', onclose }: { r: RequestCard; quality?: string | number; onclose: () => void } = $props();
	let dialog = $state<HTMLDialogElement>();
	/** As they were when this opened. */
	const all = untrack(() => r.seasons);
	let picked = $state<number[]>([]);
	let trouble = $state('');
	let busy = $state(false);
	/** The request isn't what it was anymore, so there is nothing to choose here. */
	let cut = $state(false);
	$effect(() => dialog?.showModal());
	const id = $props.id();
	const sending = fromAction(enhance, (): SubmitFunction<Record<string, unknown> | undefined, Record<string, unknown> | undefined> => () => {
		busy = true;
		trouble = '';
		return async ({ result, update }) => {
			busy = false;
			if (result.type === 'failure') return void ([trouble, cut] = [String(result.data?.message ?? ''), result.data?.cut === true]);
			dialog?.close();
			await update({ reset: false, navigate: false });
		};
	});
</script>

<!-- A click on the dimmed page around the dialog lands on the dialog itself. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby={id} onclose={() => (onclose(), cut && void invalidateAll())} onclick={(e) => e.target === dialog && dialog?.close()}>
	<form method="POST" action="/requests?/decide" {@attach sending}>
		<input type="hidden" name="id" value={r.id} />
		<input type="hidden" name="quality" value={quality} />
		<div class="top">
			<span class="pic"><Poster src={r.poster} title={r.title} /></span>
			<div><h2 {id}>{r.title}</h2><p class="soft">Asked for by {r.who}</p></div>
		</div>
		{#if !cut}<div class="grid">
			{#each all as n (n)}<label><input type="checkbox" name="season" value={n} bind:group={picked} /><span>{n ? `Season ${n}` : 'Specials'}</span></label>{/each}
		</div>
		<p class="soft">The others can be asked for later.</p>{/if}
		{#if trouble}<p class="warn" role="alert">{trouble}</p>{/if}
		<div class="acts">
			{#if !cut}<button class="btn pri" name="choice" value="approve" disabled={!picked.length || busy}>{busy ? 'Approving…' : 'Approve'}{busy ? '' : picked.length === all.length ? ' all' : picked.length ? ` ${picked.length} of ${all.length}` : ''}</button>{/if}
			<button type="button" class="btn sec" onclick={() => dialog?.close()}>{cut ? 'Close' : 'Cancel'}</button>
		</div>
	</form>
</dialog>

<style>
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 18px;
		padding: 20px 20px calc(20px + env(safe-area-inset-bottom));
	}
	.top {
		display: grid;
		grid-template-columns: 74px minmax(0, 1fr);
		gap: 16px;
		align-items: center;
		overflow-wrap: anywhere;
	}
	h2 {
		font-size: 28px;
		line-height: 1.1;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
		gap: 10px;
	}
	label {
		position: relative;
		display: grid;
		place-items: center;
		min-height: 46px;
		border: 1px solid #55555b;
		border-radius: 10px;
		font-weight: 600;
		cursor: pointer;
	}
	label:has(:checked) {
		border-color: var(--acc);
		background: color-mix(in srgb, var(--acc) 18%, transparent);
	}
	label:has(:focus-visible) {
		outline: 3px solid var(--acc);
	}
	input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}
	button:disabled {
		opacity: 0.5;
	}
	@media (min-width: 700px) {
		dialog {
			width: 560px;
		}
		form {
			padding: 26px 28px 28px;
		}
	}
</style>
