<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { keep } from './keep.ts';
	import { TROUBLES } from './types.js';
	/** Lets anyone say that something is wrong with a title. */
	let { title, show, seasons, form }: { title: string; show: boolean; seasons: { number: number; name: string }[]; form: { ok: boolean; message: string; about?: string } | null } = $props();
	let dialog = $state<HTMLDialogElement>();
	let what = $state('');
	let season = $state('');
	// The preview on Home links straight to the question.
	onMount(() => {
		if (location.hash === '#report') dialog?.showModal();
	});
	$effect(() => {
		if (form?.about === 'report' && form.ok) dialog?.close();
	});
</script>

<button class="btn sec big" aria-haspopup="dialog" onclick={() => dialog?.showModal()}>
	<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4M5 4h13l-3 4.500 3 4.500H5" /></svg>Report a problem
</button>

<!-- A click on the dimmed page around the dialog lands on the dialog itself. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby="tell" onclick={(e) => e.target === dialog && dialog?.close()}>
	<form method="POST" action="?/report" {@attach keep}>
		<h2 id="tell">What’s wrong with {title}?</h2>
		<fieldset>
			<legend class="hide">What’s wrong</legend>
			{#each Object.entries(TROUBLES) as [value, label] (value)}
				<label class="check"><input type="radio" name="what" {value} bind:group={what} /><span>{label}</span></label>
			{/each}
		</fieldset>
		{#if show && what}
			<div class="two">
				<label class="field">Season
					<select name="season" bind:value={season}><option value="">All or not sure</option>{#each seasons as s (s.number)}<option value={String(s.number)}>{s.name}</option>{/each}</select>
				</label>
				{#if season !== ''}<label class="field">Episode number<input name="episode" type="number" inputmode="numeric" min="0" max="9999" placeholder="All or not sure" /></label>{/if}
			</div>
		{/if}
		{#if what}
			<label class="field">{what === 'other' ? 'Tell us more' : 'Anything else? You can leave this empty'}
				<textarea name="note" rows="3" maxlength="500" required={what === 'other'}></textarea>
			</label>
		{/if}
		{#if page.data.test && (what === 'play' || what === 'picture')}<p class="soft">It could be the connection. The <a href="/settings/test" data-sveltekit-reload>streaming test</a> tells in 20 seconds.</p>{/if}
		{#if form?.about === 'report' && !form.ok}<p class="warn" role="alert">{form.message}</p>{/if}
		<div class="acts">
			<button class="btn pri" disabled={!what}>Send</button>
			<button class="btn sec" type="button" onclick={() => dialog?.close()}>Cancel</button>
		</div>
	</form>
</dialog>

<style>
	form {
		display: grid;
		gap: 18px;
		padding: 24px 20px calc(24px + env(safe-area-inset-bottom));
	}
	h2 {
		font-size: 24px;
		line-height: 1.25;
		overflow-wrap: anywhere;
	}
	p a {
		color: var(--ink);
		text-decoration: underline;
		text-underline-offset: 4px;
	}
	fieldset {
		border: 0;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 4px;
	}
	.hide {
		position: absolute;
		clip-path: inset(50%);
		width: 1px;
		height: 1px;
		overflow: hidden;
	}
	.two {
		display: grid;
		gap: 14px;
	}
	textarea {
		width: 100%;
		border: 1px solid #55555b;
		border-radius: 8px;
		background: var(--bg);
		color: var(--ink);
		padding: 12px 14px;
		font: inherit;
		font-weight: 500;
		resize: vertical;
	}
	button:disabled {
		opacity: 0.5;
	}
	@media (min-width: 700px) {
		form {
			padding: 28px 32px 32px;
		}
		.two {
			grid-template-columns: 1fr 1fr;
		}
	}
</style>
