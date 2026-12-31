<script lang="ts">
	import { untrack } from 'svelte';
	import { fromAction } from 'svelte/attachments';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { MAX_FAVORITE, type Favorite } from './browse.ts';
	import WithRemove from './WithRemove.svelte';
	/** The popup to save the filters that are on, or to change the name of saved ones. */
	let { edit, from, query, onclose }: { /** The one to change. Otherwise this saves what is on. */ edit?: Favorite; /** The one that what is on began with. */ from?: Favorite; query: string; onclose: () => void } = $props();
	let dialog = $state<HTMLDialogElement>();
	let name = $state(untrack(() => (edit ?? from)?.name ?? ''));
	let trouble = $state('');
	let busy = $state(false);
	$effect(() => dialog?.showModal());
	const id = $props.id();
	const sending = fromAction(enhance, (): SubmitFunction<Record<string, unknown> | undefined, Record<string, unknown> | undefined> => () => {
		busy = true;
		trouble = '';
		return async ({ result, update }) => {
			busy = false;
			if (result.type === 'failure') return void (trouble = String(result.data?.message ?? ''));
			// The filters are in the address, so that has to stay.
			await update({ reset: false, navigate: false });
			dialog?.close();
		};
	});
</script>

<!-- A click on the dimmed page around the dialog lands on the dialog itself. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby={id} {onclose} onclick={(e) => e.target === dialog && dialog?.close()}>
	<form method="POST" action={edit ? '?/rename' : '?/save'} {@attach sending}>
		<h2 {id}>{edit ? 'Edit favorite' : 'Save favorite'}</h2>
		<input type="hidden" name={edit ? 'id' : 'query'} value={edit ? edit.id : query} />
		<label class="field">Name<input name="name" bind:value={name} maxlength={MAX_FAVORITE} required autocomplete="off" enterkeyhint="done" /></label>
		{#if trouble}<p class="warn" role="alert">{trouble}</p>{/if}
		{#if edit}<WithRemove name={edit.name} lost="Your other favorites stay."><button class="btn pri" disabled={busy}>Save</button></WithRemove>
		{:else}
			<div class="acts">
				{#if from}<button class="btn pri" name="over" value={from.id} disabled={busy}>Save changes</button><button class="btn sec" disabled={busy}>Save as new</button>
				{:else}<button class="btn pri" disabled={busy}>Save</button>{/if}
			</div>
		{/if}
	</form>
</dialog>

<style>
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 22px;
		padding: 20px 20px calc(20px + env(safe-area-inset-bottom));
	}
	h2 {
		font-size: 22px;
	}
	@media (min-width: 700px) {
		dialog {
			width: 480px;
		}
		form {
			padding: 26px 28px 28px;
		}
	}
</style>
