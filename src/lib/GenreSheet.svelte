<script lang="ts">
	import GenreDefaults from './GenreDefaults.svelte';
	import type { DefaultsForm } from './server/genre-defaults.ts';
	/** The genre defaults as a popup, from the page of a genre. */
	let { kind, onclose, done }: { kind: 'movie' | 'tv'; onclose: () => void; done: () => void } = $props();
	let dialog = $state<HTMLDialogElement>();
	$effect(() => dialog?.showModal());
	const load = () => fetch('/browse/defaults', { redirect: 'error' }).then((r) => (r.ok ? (r.json() as Promise<DefaultsForm>) : Promise.reject(new Error())));
	let asked = $state.raw(load());
	const id = $props.id();
</script>

<!-- A click on the dimmed page around the dialog lands on the dialog itself. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby={id} {onclose} onclick={(e) => e.target === dialog && dialog?.close()}>
	<div class="in">
		<div><h2 {id}>Genre defaults</h2><p class="soft">What every genre shows first. Only for you.</p></div>
		{#await asked}<p class="soft">One moment…</p>
		{:then form}<GenreDefaults {form} {kind} {done} />
		{:catch}<p class="warn" role="alert">We can’t look that up right now. <button type="button" class="txt" onclick={() => (asked = load())}>Try again</button></p>{/await}
	</div>
</dialog>

<style>
	.in {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
		padding: 20px 20px calc(20px + env(safe-area-inset-bottom));
	}
	h2 {
		font-size: 22px;
	}
	@media (min-width: 700px) {
		dialog {
			width: 560px;
		}
		.in {
			padding: 26px 28px 28px;
		}
	}
</style>
