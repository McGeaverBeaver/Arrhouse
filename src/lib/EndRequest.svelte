<script lang="ts">
	import { fromAction } from 'svelte/attachments';
	import { enhance, type SubmitFunction } from '$app/forms';
	import Poster from './Poster.svelte';
	import type { RequestCard } from './types.ts';
	/** Ends a request for whoever asked, and can block the title. */
	let { r, onclose }: { r: RequestCard; onclose: () => void } = $props();
	let dialog = $state<HTMLDialogElement>();
	let block = $state(false);
	let trouble = $state('');
	let busy = $state(false);
	$effect(() => dialog?.showModal());
	const id = $props.id();
	/** One that waits is declined. */
	const waits = $derived(r.canDecide);
	const sending = fromAction(enhance, (): SubmitFunction<Record<string, unknown> | undefined, Record<string, unknown> | undefined> => () => {
		busy = true;
		trouble = '';
		return async ({ result, update }) => {
			busy = false;
			if (result.type === 'failure') return void (trouble = String(result.data?.message ?? ''));
			await update({ reset: false, navigate: false });
			dialog?.close();
		};
	});
</script>

<!-- A click on the dimmed page around the dialog lands on the dialog itself. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby={id} {onclose} onclick={(e) => e.target === dialog && dialog?.close()}>
	<form method="POST" action="/requests?/end" {@attach sending}>
		<input type="hidden" name="title" value={r.canStop} />
		<div class="top">
			<span class="pic"><Poster src={r.poster} title={r.title} /></span>
			<div><h2 {id}>{r.title}</h2><p class="soft">{[r.part, `Asked for by ${r.who}`].filter(Boolean).join(' · ')}</p></div>
		</div>
		{#if waits}<input type="hidden" name="block" value="on" /><p>Nobody can request it until you allow it again. Anything on its way stops.</p>
		{:else}
			<p>The download stops{r.hears && r.who !== 'you' ? `, and ${r.who} ${/ and /.test(r.who) ? 'get' : 'gets'} a message` : ''}. Files that are here already stay.</p>
			<label class="switch full"><span>Block this title too<small>Nobody can request it until you allow it again.</small></span><input type="checkbox" name="block" bind:checked={block} /></label>
		{/if}
		{#if trouble}<p class="warn" role="alert">{trouble}</p>{/if}
		<div class="acts">
			<button type="button" class="btn sec" onclick={() => dialog?.close()}>Keep it</button>
			<button class="btn danger" disabled={busy}>{waits ? 'Decline and block' : block ? 'Cancel and block' : 'Cancel request'}</button>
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
	.danger {
		margin-left: auto;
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
