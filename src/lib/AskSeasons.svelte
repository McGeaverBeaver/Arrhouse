<script lang="ts">
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import type { AskSeason, AskShow, Room } from './types.ts';
	import { fits } from './fits.ts';
	import Ask from './Ask.svelte';
	import Few from './Few.svelte';
	import PickEpisodes from './PickEpisodes.svelte';
	/** Asks for a show. It offers the first seasons or the latest one, and behind that is the list with every season and episode. */
	let { title, name, sheet = false, words = 'Request', kind = 'pri' }: { title: string; name: string; /** In a popup of its own, on a page. */ sheet?: boolean; words?: string; kind?: 'pri' | 'sec' } = $props();
	const id = $props.id();
	let dialog = $state<HTMLDialogElement>();
	let room = $state.raw<Room>({ itself: false, had: [], show: 0, left: null });
	/** Whether the whole list shows. */
	let listed = $state(false);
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
		if (listed && all && open.length > 1) return 'Request all seasons';
		const some = [!picked.length ? '' : listed && picked.length > 1 ? `${picked.length} seasons` : named(picked), loose ? `${loose} ${loose === 1 ? 'episode' : 'episodes'}` : ''].filter(Boolean);
		return some.length ? `Request ${some.join(' and ')}` : 'Request';
	});
	const named = (n: number[]) => (n.length === 1 ? `season ${n[0]}` : n.length < 4 ? `seasons ${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : `${n.length} seasons`);
	/** What is approved by itself of some seasons. */
	const says = (n: number[]) => {
		const sure = fits(room, n);
		return sure.length === n.length ? 'Approved right away' : sure.length ? `${named(sure).replace('s', 'S')} ${sure.length === 1 ? 'is' : 'are'} approved right away. The ${n.length - sure.length === 1 ? 'other waits' : 'others wait'} for approval.` : 'Waits for approval';
	};
	/** As many as go through at once, and two at most. */
	const first = $derived.by(() => {
		const out = open.filter((s) => s.year);
		const some = (out.length ? out : open).slice(0, 2).map((s) => s.number);
		return some.slice(0, fits(room, some).length || 2);
	});
	const latest = $derived(open.findLast((s) => s.year) ?? open.at(-1));
	const choices = $derived(latest ? [
		{ what: `${first[0] === 1 ? 'Start' : 'Continue'} with ${named(first)}`, line: says(first), seasons: first },
		...(first.length > 1 || first[0] !== latest.number ? [{ what: 'Latest season', line: [`Season ${latest.number}${latest.year && `, ${latest.year}`}`, ...(fits(room, [latest.number]).length ? [] : ['Waits for approval'])].join(' · '), seasons: [latest.number] }] : [])
	] : []);
	const wanted = $derived([...new Set([...picked, ...Object.entries(single).filter(([, e]) => e.length).map(([n]) => Number(n))])].sort((a, b) => a - b));
	// The answer shows on the page, and the list is out of date by then.
	$effect(() => {
		if (sheet && page.form?.slug === title) dialog?.close();
	});
	function season(n: number, whole: boolean, episodes: number[] = []) {
		picked = open.map((s) => s.number).filter((x) => (x === n ? whole : picked.includes(x)));
		single = { ...single, [n]: whole ? [] : episodes };
	}

	async function look() {
		busy = true;
		problem = '';
		const got = await fetch(`/title/${title}/seasons`, { redirect: 'error' }).then((r) => (r.ok ? (r.json() as Promise<AskShow>) : null), () => null);
		busy = false;
		if (!got) return void (problem = 'We can’t look that up right now. Please try again.');
		[seasons, room, single, shown] = [got.seasons, got.room, {}, []];
		listed = open.length < 2;
		picked = listed ? open.map((s) => s.number) : first;
		if (!open.length) problem = 'There’s nothing left to request here.';
		await tick();
		// Nothing to choose.
		if (got.seasons.length === 1 && open.length && !open[0].pick) {
			// By its button, which then waits for the answer and can't be pressed twice.
			const form = box?.querySelector('form');
			form?.requestSubmit(form.querySelector('button'));
		} else if (sheet) dialog?.showModal();
		else {
			box?.querySelector<HTMLInputElement>('input:checked, input[type=checkbox]')?.focus({ preventScroll: true });
			// Under a picture and a long name it would begin out of sight.
			box?.scrollIntoView({ block: 'nearest' });
		}
	}
	async function list() {
		listed = true;
		await tick();
		box?.querySelector<HTMLInputElement>('input[type=checkbox]')?.focus({ preventScroll: true });
	}
</script>

{#snippet choose(seasons: AskSeason[])}
	<div class={['box', sheet && 'wide', seasons.length === 1 && !open[0].pick && 'one']} bind:this={box}>
		<Ask {title} {name} {label} disabled={!picked.length && !loose}>
			{#if !listed}
				<div class="ways" role="radiogroup" aria-label="What would you like to watch?">
					<h3>What would you like to watch?</h3>
					{#each choices as c (c.what)}
						<label><input type="radio" name="way" checked={c.seasons.join() === picked.join()} onchange={() => (picked = c.seasons)} /><span><strong>{c.what}</strong><span class="soft">{c.line}</span></span></label>
					{/each}
					<button type="button" class="way" onclick={list}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></svg><span><strong>Choose seasons{open.some((s) => s.pick) ? ' or episodes' : ''}</strong><span class="soft">{open.length} seasons</span></span></button>
				</div>
				{#each picked as n (n)}<input type="hidden" name="season" value={n} />{/each}
			{:else}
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
			{#if wanted.length && fits(room, wanted).length < wanted.length}<p class="soft waits">{says(wanted)}</p>{/if}
			{/if}
		</Ask>
	</div>
{/snippet}

{#if seasons && open.length && !sheet}{@render choose(seasons)}
{:else}
	<button type="button" class={['btn', kind, sheet && 'big']} disabled={busy} aria-haspopup={sheet ? 'dialog' : undefined} aria-label="{words} {name}" onclick={look}>{busy ? 'One moment…' : words}</button>
{/if}
{#if sheet}
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
	<dialog class="sheet" bind:this={dialog} aria-labelledby={id} onclick={(e) => e.target === dialog && dialog?.close()}>
		<div class="all">
			<header>
				<h2 {id}>{name}</h2>
				<button type="button" class="close" aria-label="Close" onclick={() => dialog?.close()}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
			</header>
			{#if seasons && open.length}{@render choose(seasons)}{/if}
		</div>
	</dialog>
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
	.all {
		padding: 22px 24px calc(24px + env(safe-area-inset-bottom));
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 14px;
		margin-bottom: 8px;
	}
	h2 {
		font-size: 26px;
		overflow-wrap: anywhere;
	}
	.close {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: rgb(255 255 255 / 0.08);
	}
	.wide :global(form > button) {
		width: 100%;
	}
	.ways {
		margin-bottom: 14px;
	}
	h3 {
		padding: 4px 0 10px;
		font-size: 17px;
	}
	.way {
		width: 100%;
		text-align: left;
	}
	.way svg {
		flex: none;
		color: var(--soft);
	}
	.ways label,
	.way {
		display: flex;
		align-items: center;
		gap: 14px;
		min-height: 64px;
		padding: 8px 0;
		border-top: 1px solid var(--line);
	}
	.ways label > span,
	.way > span {
		display: grid;
		gap: 2px;
		min-width: 0;
	}
	.ways .soft {
		font-size: 15px;
	}
	.waits {
		margin-bottom: 14px;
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
