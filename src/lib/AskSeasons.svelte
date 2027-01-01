<script lang="ts">
	import { tick } from 'svelte';
	import type { AskSeason } from './types.ts';
	import Ask from './Ask.svelte';
	/** Asks for a show. With more than one season to ask for, somebody picks them first. */
	let { title, name }: { title: string; name: string } = $props();
	let seasons = $state.raw<AskSeason[] | null>(null);
	let picked = $state<number[]>([]);
	let busy = $state(false);
	let problem = $state('');
	let box = $state<HTMLDivElement>();
	const open = $derived(seasons?.filter((s) => s.canRequest) ?? []);
	const all = $derived(picked.length === open.length);
	const label = $derived(all && open.length > 1 ? 'Request all seasons' : picked.length === 1 ? `Request season ${picked[0]}` : picked.length ? `Request ${picked.length} seasons` : 'Request');

	async function look() {
		busy = true;
		problem = '';
		const got = await fetch(`/title/${title}/seasons`, { redirect: 'error' }).then((r) => (r.ok ? (r.json() as Promise<AskSeason[]>) : null), () => null);
		busy = false;
		if (!got) return void (problem = 'We can’t look that up right now. Please try again.');
		seasons = got;
		picked = open.map((s) => s.number);
		if (!open.length) problem = 'There’s nothing left to request here.';
		await tick();
		// Nothing to choose.
		if (got.length === 1 && open.length) {
			// By its button, which then waits for the answer and can't be pressed twice.
			const form = box?.querySelector('form');
			form?.requestSubmit(form.querySelector('button'));
		} else box?.querySelector<HTMLInputElement>('input[type=checkbox]')?.focus({ preventScroll: true });
	}
</script>

{#if seasons && open.length}
	<div class={['box', seasons.length === 1 && 'one']} bind:this={box}>
		<Ask {title} {name} {label} disabled={!picked.length}>
			<fieldset aria-label="Seasons">
				{#if open.length > 1}<label><input type="checkbox" checked={all} indeterminate={!all && picked.length > 0} onchange={(e) => (picked = e.currentTarget.checked ? open.map((s) => s.number) : [])} /><strong>All seasons</strong></label>{/if}
				{#each seasons as s (s.number)}
					{#if s.canRequest}<label><input type="checkbox" name="season" value={s.number} bind:group={picked} /><span>{s.name}</span><small>{s.episodes} {s.episodes === 1 ? 'episode' : 'episodes'}</small></label>
					{:else}<p><span>{s.name}</span><small>{s.text}</small></p>{/if}
				{/each}
			</fieldset>
		</Ask>
	</div>
{:else}
	<button type="button" class="btn pri" disabled={busy} aria-label="Request {name}" onclick={look}>{busy ? 'One moment…' : 'Request'}</button>
{/if}
{#if problem}<p class="warn box" role="alert">{problem}</p>{/if}

<style>
	.box {
		flex: 1 0 100%;
		order: 1;
	}
	/* With a long name in a low window, it waits at the edge. */
	.box :global(form > button) {
		position: sticky;
		z-index: 1;
		bottom: 12px;
		box-shadow: 0 0 0 12px var(--card);
		/* The list may be right behind it. */
		opacity: 1;
	}
	.box :global(form > button:disabled) {
		filter: brightness(0.55);
	}
	.one fieldset {
		display: none;
	}
	fieldset {
		margin: 0 0 14px;
		padding: 0;
		border: 0;
		/* The button below it stays in sight, also in a low window. */
		max-height: clamp(144px, 100dvh - 510px, 290px);
		overflow-y: auto;
		scrollbar-width: thin;
	}
	label,
	fieldset p {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 48px;
		padding-right: 8px;
		cursor: pointer;
	}
	fieldset p {
		padding-left: 34px;
		cursor: default;
		color: var(--soft);
	}
	label + label,
	label + p,
	p + label,
	p + p {
		border-top: 1px solid var(--line);
	}
	input {
		flex: none;
		width: 22px;
		height: 22px;
		margin: 0;
		accent-color: var(--acc);
	}
	small {
		margin-left: auto;
		font-size: 15px;
		color: var(--soft);
	}
	button:disabled {
		opacity: 0.6;
	}
</style>
