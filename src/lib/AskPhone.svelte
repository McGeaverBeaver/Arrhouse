<script lang="ts">
	import { answer, iphoneLink, phone, PHONE_APPS } from './phone.svelte.js';
	let dialog = $state<HTMLDialogElement>();
	const app = $derived(phone.asking?.app ?? 'plex');
	const url = $derived(phone.asking?.url ?? '');
	const name = $derived(PHONE_APPS[app].name);
	$effect(() => {
		if (phone.asking) dialog?.showModal();
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog bind:this={dialog} class="sheet" aria-labelledby="ask-phone" onclick={(e) => e.target === dialog && dialog?.close()} onclose={() => (phone.asking = null)}>
	{#if phone.asking}
		<div class="stack">
			<h2 id="ask-phone">Do you have the {name} app?</h2>
			<p class="soft">We’ll remember it on this device. You can change it in Settings.</p>
			<div class="acts">
				<a class="btn pri" href={iphoneLink(app, url)} onclick={() => { answer(app, 'app'); dialog?.close(); }}>Yes, open the app</a>
				<a class="btn sec" href={url} target="_blank" rel="noreferrer" onclick={() => { answer(app, 'web'); dialog?.close(); }}>No, use the website</a>
			</div>
		</div>
	{/if}
</dialog>

<style>
	.stack {
		padding: 28px 20px calc(28px + env(safe-area-inset-bottom));
	}
</style>
