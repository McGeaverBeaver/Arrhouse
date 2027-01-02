<script lang="ts">
	import { tick } from 'svelte';
	import type { AskSeason } from './types.ts';
	import Ask from './Ask.svelte';
	import Few from './Few.svelte';
	import PickEpisodes from './PickEpisodes.svelte';
	/** Asks for a show. Somebody picks the seasons first, or only some episodes. */
	let { title, name }: { title: string; name: string } = $props();
	let seasons = $state.raw<AskSeason[] | null>(null);
	let picked = $state.raw<number[]>([]);
	/** Episodes of seasons that aren't picked as a whole. */
	let single = $state.raw<Record<number, number[]>>({});
	let shown = $state.raw<number[]>([]);
	let busy = $state(false);
	let problem = $state('');
	let box = $state<HTMLDivElement>();
	const open = $derived(seasons?.filter((s) => s.canRequest) ?? []);
	const all = $derived(picked.length === open.length);
	const loose = $derived(Object.values(single).flat().length);
	const label = $derived.by(() => {
		if (all && open.length > 1) return 'Request all seasons';
		const some = [picked.length === 1 ? `season ${picked[0]}` : picked.length ? `${picked.length} seasons` : '', loose ? `${loose} ${loose === 1 ? 'episode' : 'episodes'}` : ''].filter(Boolean);
		return some.length ? `Request ${some.join(' and ')}` : 'Request';
	});
	function season(n: number, whole: boolean, episodes: number[] = []) {
		picked = open.map((s) => s.number).filter((x) => (x === n ? whole : picked.includes(x)));
		single = { ...single, [n]: whole ? [] : episodes };
	}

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
		if (got.length === 1 && open.length && !open[0].pick) {
			// By its button, which then waits for the answer and can't be pressed twice.
			const form = box?.querySelector('form');
			form?.requestSubmit(form.querySelector('button'));
		} else box?.querySelector<HTMLInputElement>('input[type=checkbox]')?.focus({ preventScroll: true });
	}
</script>

{#if seasons && open.length}
	<div class={['box', seasons.length === 1 && !open[0].pick && 'one']} bind:this={box}>
		<Ask {title} {name} {label} disabled={!picked.length && !loose}>
			<fieldset aria-label="Seasons">
				{#if open.length > 1}<label><input type="checkbox" checked={all} indeterminate={!all && picked.length + loose > 0} onchange={(e) => ((picked = e.currentTarget.checked ? open.map((s) => s.number) : []), (single = {}))} /><strong>All seasons</strong></label>{/if}
				{#each seasons as s (s.number)}
					{#if s.canRequest}
						<div class="row">
							<label><input type="checkbox" name="season" value={s.number} checked={picked.includes(s.number)} indeterminate={Boolean(single[s.number]?.length)} onchange={(e) => season(s.number, e.currentTarget.checked)} /><span>{s.name}</span>{#if !s.pick}<small>{s.episodes} {s.episodes === 1 ? 'episode' : 'episodes'}</small>{/if}</label>
							{#if s.pick}<Few n={s.episodes} of={s.name} open={shown.includes(s.number)} press={() => (shown = shown.includes(s.number) ? shown.filter((n) => n !== s.number) : [...shown, s.number])} />{/if}
						</div>
						{#if shown.includes(s.number)}<div class="inner"><PickEpisodes {title} season={s.number} whole={picked.includes(s.number)} picked={single[s.number] ?? []} pick={(list, whole) => season(s.number, whole, list)} /></div>{/if}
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
	@media (max-width: 699px) {
		.box :global(form > button) {
			width: 100%;
		}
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
	fieldset > :global(* + *) {
		border-top: 1px solid var(--line);
	}
	.row {
		display: flex;
	}
	.row label {
		flex: 1;
		min-width: 0;
	}
	.row :global(button) {
		padding: 0 8px 0 16px;
		font-size: 15px;
	}
	.inner {
		padding-left: 34px;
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
