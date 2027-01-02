<script lang="ts">
	import { untrack, type Component } from 'svelte';
	import { enhance } from '$app/forms';
	import { fromAction, type Attachment } from 'svelte/attachments';
	import { goto, refreshAll } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { between, noMarking } from '#lib/between.ts';
	import BulkPanel from '#lib/BulkPanel.svelte';
	import Choose from '#lib/Choose.svelte';
	import { live } from '#lib/live.svelte.ts';
	import NewTitles from '#lib/NewTitles.svelte';
	import Poster from '#lib/Poster.svelte';
	import Tasks from '#lib/Tasks.svelte';
	import Toast from '#lib/Toast.svelte';
	import { gigabytes } from '#lib/size.ts';
	import { VIEWS, type LibraryItem, type LibraryView, type Picked } from '#lib/types.ts';
	let { data } = $props();
	const f = $derived(data.filters);
	const shown = $derived(data.shown);
	const word = $derived(f.kind === 'movie' ? 'movies' : 'shows');
	const SHOW = { missing: 'Missing', monitored: 'Monitored', off: 'Not monitored' };
	const SORT = { title: 'By title', added: 'Added last', year: 'Newest', size: 'Biggest files first', small: 'Smallest files first' };
	const options = (all: Record<string, string>) => Object.entries(all).map(([value, label]) => ({ value, label }));
	const filtered = $derived([f.show, f.quality, f.genre, f.year].filter((x) => x.length).length);

	let form = $state<HTMLFormElement>();
	let text = $state(untrack(() => f.q));
	/** What was typed when it was last sent. An answer to that leaves alone what was typed since. */
	let sent = untrack(() => f.q);
	let seen = untrack(() => f.q);
	$effect(() => {
		if (f.q === seen) return;
		seen = f.q;
		if (f.q !== sent) sent = text = f.q;
	});
	/** Only reads the page again. Going to the address the form was sent from would take back what was typed or chosen since. */
	const turn: Attachment<HTMLFormElement> = fromAction(enhance, () => () => async ({ result, update }) => void (await (result.type === 'success' ? refreshAll() : update())));
	/** What else has this name. The order and the page don't matter there. */
	const more = $derived.by(() => {
		if (f.q.length < 2) return '';
		const q = new URLSearchParams(page.url.search);
		for (const k of ['sort', 'page']) q.delete(k);
		q.set('kind', f.kind);
		return q.toString();
	});
	let toAdd = $state(0);
	/** On a phone the filters are out of the way until they are needed. */
	let unfolded = $state(false);
	let timer: ReturnType<typeof setTimeout>;
	/** The address says everything that was chosen, so it can be kept, and going back works. */
	function send() {
		clearTimeout(timer);
		if (!form) return;
		sent = text.trim().slice(0, 100);
		const chosen = [...new FormData(form)].filter(([k, v]) => v !== '' && !(k === 'sort' && v === 'title')) as [string, string][];
		void goto(`/library?${new URLSearchParams(chosen)}`, { replace: true, reset: false });
	}
	const typed = () => {
		clearTimeout(timer);
		timer = setTimeout(send, 250);
	};
	const to = (change: Record<string, string>) => {
		const q = new URLSearchParams(page.url.search);
		for (const [k, v] of Object.entries(change)) if (v) q.set(k, v);
			else q.delete(k);
		return `/library?${q}`;
	};

	// ---- Grid, list or overview.
	const view = $derived(data.view);
	const LOOKS: Record<LibraryView, string> = {
		grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', list: 'M4 6h16M4 12h16M4 18h16', overview: 'M4 5h5v6H4zM4 14h5v6H4zM13 6h7M13 10h5M13 15h7M13 19h5'
	};

	// ---- One title.
	let open = $state<LibraryItem | null>(null);
	let Panel = $state.raw<Component<{ at: string; cover?: string; onclose: () => void }>>();
	async function show(t: LibraryItem) {
		open = t;
		// Only fails when the site was updated since this page was opened.
		Panel ??= await import('#lib/ManagePanel.svelte').then((m) => m.default, () => (location.reload(), undefined));
	}

	// ---- Several at once. What is selected stays selected on other pages and while searching. With other filters, only what they show does.
	let selecting = $state(false);
	let picked = $state.raw<ReadonlyMap<number, Picked>>(new Map());
	let changing = $state(false);
	let said = $state.raw<{ ok: boolean; message: string } | null>(null);
	/** Where a press with Shift goes on from: the last one pressed without it, and whether that selected it. */
	let last: { id: number; on: boolean } | null = null;
	async function pick(t: LibraryItem, shift: boolean) {
		const from = last;
		if (shift && from) {
			const range = <T,>(list: readonly T[], id: (x: T) => number) => between(list, (x) => id(x) === from.id, (x) => id(x) === t.id);
			let some: [number, Picked][] = range(shown!.items, (x) => x.id).map((x) => [x.id, { title: x.title, size: x.size }]);
			if (!some.length) {
				// It began on another page.
				const answer = await everything();
				if (!answer || last !== from) return;
				some = range(answer, ([id]) => id);
			}
			if (some.length) {
				const next = new Map(picked);
				for (const [id, x] of some) if (from.on) next.set(id, x); else next.delete(id);
				picked = next;
				return;
			}
		}
		const next = new Map(picked);
		const on = !next.delete(t.id);
		if (on) next.set(t.id, { title: t.title, size: t.size });
		last = { id: t.id, on };
		picked = next;
	}
	let checking = $state(false);
	const filtersOf = () => JSON.stringify([f.kind, f.show, f.quality, f.genre, f.year]);
	let before = untrack(filtersOf);
	let kind = untrack(() => f.kind);
	$effect(() => {
		const now = filtersOf();
		if (now === before) return;
		before = now;
		checking = false;
		if (kind !== f.kind) {
			// Movies and shows are changed in different places, and their numbers are the same.
			kind = f.kind;
			last = null;
			picked = new Map();
			changing = false;
		} else if (untrack(() => picked.size)) void keepShown(now);
	});
	async function keepShown(now: string) {
		checking = true;
		const q = new URLSearchParams(page.url.search);
		q.delete('q');
		const answer = await idsAt(q);
		if (now !== before) return;
		const shown = new Set(answer?.map(([id]) => id));
		picked = new Map([...picked].filter(([id]) => shown.has(id)));
		checking = false;
	}
	const idsAt = (q: URLSearchParams): Promise<[number, Picked][] | null> => fetch(`/library/ids?${q}`, { redirect: 'error' }).then(async (r) => (r.ok ? (await r.json()).ids : null), () => null);
	/** All that the filters show, also on the other pages, and nothing once that is too late. */
	async function everything() {
		const asked = () => filtersOf() + f.q;
		const [at, mine] = [asked(), round];
		const answer = await idsAt(new URLSearchParams(page.url.search));
		// It can come late, and then it is about other titles than the ones on the page.
		if (!selecting || mine !== round || at !== asked()) return null;
		if (!answer) said = { ok: false, message: 'The site didn’t answer. Try again in a moment.' };
		return answer;
	}
	async function pickAll() {
		const answer = await everything();
		if (!answer) return;
		last = null;
		picked = new Map([...picked, ...answer]);
	}
	/** Goes up when selecting stops, so an answer from before counts for nothing. */
	let round = 0;
	function stop() {
		round++;
		last = null;
		selecting = false;
		picked = new Map();
	}
	/** What is being removed can't be changed anymore. */
	function begun(removes: boolean) {
		if (!removes) return;
		last = null;
		picked = new Map();
	}
	live(() => !open && !changing);
</script>

<svelte:head><title>Library – {data.site.name}</title></svelte:head>

{#snippet by(name: string, sort: string)}<a href={to({ sort: sort === 'title' ? '' : sort, page: '' })} aria-current={f.sort === sort || (name === 'Size' && f.sort === 'size') ? 'true' : undefined} data-sveltekit-replacestate data-sveltekit-reset="false" data-sveltekit-preload-data="off">{name}</a>{/snippet}
{#snippet box(t: LibraryItem)}{#if selecting}<span class="box" aria-hidden="true">{#if picked.has(t.id)}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.500l5 5 9-11" /></svg>{/if}</span>{/if}{/snippet}
{#snippet cross()}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>{/snippet}

{#snippet others()}{#if more && !selecting}<NewTitles kind={f.kind} on={data.on} onadded={(x) => (said = x)} search={more} q={f.q} typing={text.trim().slice(0, 100) !== f.q} episodes={data.episodes} meant={(q) => to({ q, page: '' })} bind:found={toAdd} />{/if}{/snippet}

<main class={['pad', selecting && 'selecting']}>
	<div class="head">
		<h1>Library</h1>
		{#if data.on.movie && data.on.tv}
			<nav aria-label="Movies or shows">
				<a href="/library?kind=movie" aria-current={f.kind === 'movie' ? 'page' : undefined}>Movies</a>
				<a href="/library?kind=tv" aria-current={f.kind === 'tv' ? 'page' : undefined}>TV shows</a>
			</nav>
		{/if}
	</div>

	<Tasks start={data.tasks} onend={() => void refreshAll()} />

	{#if !data.on.movie && !data.on.tv}
		<p class="panel">Movies and shows appear here once Radarr or Sonarr is connected.{#if data.manages.includes('connections')} <a class="txt" href="/manage">Connections</a>{/if}</p>
	{:else if data.problem}
		<p class="warn" role="alert">{data.problem}</p>
	{:else if shown}
		<form bind:this={form} role="search" action="/library" onsubmit={(e) => { e.preventDefault(); send(); }}>
			<input type="hidden" name="kind" value={f.kind} />
			<div class="find">
				<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500" /><path d="m15.500 15.500 5 5" /></svg>
				<input name="q" type="search" bind:value={text} oninput={typed} placeholder="Find or add" aria-label="Find or add a title" autocomplete="off" enterkeyhint="search" />
			</div>
			<button type="button" class="btn sec phone-only small" aria-expanded={unfolded} aria-controls="filters" onclick={() => (unfolded = !unfolded)}>Filters{filtered ? ` (${filtered})` : ''}</button>
			<div id="filters" class={['filters', unfolded && 'open']} onchange={send}>
				<Choose name="show" label="Show" any="Everything" options={options(SHOW)} picked={f.show} />
				<Choose name="quality" label="Quality" any="Any quality" many="qualities" options={shown.profiles.map((p) => ({ value: String(p.id), label: p.name }))} picked={f.quality.map(String)} />
				<Choose name="genre" label="Genre" any="Any genre" many="genres" options={shown.genres.map((g) => ({ value: g, label: g }))} picked={f.genre} />
				<Choose name="year" label="Year" any="Any year" many="years" options={shown.years.map((y) => ({ value: String(y), label: String(y) }))} picked={f.year.map(String)} />
				<Choose name="sort" label="Order" any="By title" options={options(SORT)} picked={[f.sort]} single />
			</div>
			{#if shown.total}<button type="button" class="btn sec small select" aria-label={selecting ? 'Done, stop selecting' : 'Select'} onclick={() => (selecting ? stop() : (selecting = true))}>{selecting ? 'Done' : 'Select'}</button>{/if}
		</form>

		<div class="count">
			<p class="soft" role="status">
				{#if shown.guessed}Nothing is called “{f.q}”. Did you mean one of these?
				{:else}{shown.found.toLocaleString('en')} {shown.found === 1 ? word.slice(0, -1) : word}{shown.size && ` · ${shown.size}`}{/if}
			</p>
			{#if filtered || f.q}<a class="txt" href="/library?kind={f.kind}">Clear</a>{/if}
			{#if more && !selecting && toAdd && !shown.guessed && shown.items.length > 3}<a class="txt" href="#more">{toAdd} more to add</a>{/if}
			<form class="looks" method="POST" action="?/view{page.url.search.replace(/^\?/, '&')}" aria-label="View" {@attach turn}>
				{#each Object.entries(VIEWS) as [name, label] (name)}
					<button name="view" value={name} aria-label={label} title={label} aria-pressed={view === name}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={LOOKS[name as LibraryView]} /></svg></button>
				{/each}
			</form>
		</div>
		{#if shown.guessed}{@render others()}{/if}

		{#if shown.items.length}
			{#if view === 'list'}
				<div class="line names">
					{@render by('Title', 'title')}{@render by('Year', 'year')}<span>{f.kind === 'movie' ? 'File' : 'Episodes'}</span><span>Quality</span>{@render by('Size', f.sort === 'size' ? 'small' : 'size')}
				</div>
			{/if}
			<ul class={view}>
				{#each shown.items as t (t.id)}
					<li>
						<button class={['title', picked.has(t.id) && 'picked']} aria-pressed={selecting ? picked.has(t.id) : undefined} aria-haspopup={selecting ? undefined : 'dialog'} onmousedown={selecting ? noMarking : undefined} onclick={(e) => (selecting ? pick(t, e.shiftKey) : show(t))}>
							{#if view === 'list'}
								<span class={['line', selecting && 'boxes']}>
									<strong>{@render box(t)}{t.title}</strong>
									<span class="year">{t.year}</span>
									<span class={['stand', t.missing && 'lacks']}>{t.stand}{#if !t.monitored}<small> · Not monitored</small>{/if}</span>
									<span class="quality">{t.quality}</span>
									<span class="size">{t.size ? gigabytes(t.size) : ''}</span>
								</span>
							{:else}
							<span class="pic">
								<Poster src={t.poster} title={t.title} />
								{@render box(t)}
							</span>
							{#if view === 'overview'}
								<span class="about">
									<strong>{t.title}</strong>
									<span class="soft">{[t.year, ...t.genres].filter(Boolean).join(' · ')}</span>
									<span><span class={['state', t.missing && 'lacks']}>{t.copy}</span><span class="soft">{[t.quality, t.monitored ? '' : 'Not monitored'].filter(Boolean).map((x) => ` · ${x}`).join('')}</span></span>
									{#if t.summary}<span class="text">{t.summary}</span>{/if}
								</span>
							{:else}
							<strong>{t.title}</strong>
							<span class="soft">{t.year}{t.year && !t.monitored ? ' · ' : ''}{t.monitored ? '' : 'Not monitored'}</span>
							<span class={['state', t.missing && 'lacks']}>{t.copy.replace(/ (?=[GMT]B$)/, '\u00a0')}</span>
							{/if}
							{/if}
						</button>
					</li>
				{/each}
			</ul>
			{#if shown.pages > 1}
				<nav class="pages" aria-label="Pages">
					{#if shown.page > 1}<a class="btn sec" href={to({ page: String(shown.page - 1) })}>Previous</a>{/if}
					<span class="soft">Page {shown.page} of {shown.pages}</span>
					{#if shown.page < shown.pages}<a class="btn sec" href={to({ page: String(shown.page + 1) })}>Next</a>{/if}
				</nav>
			{/if}
		{:else}
			<p class="none">{shown.total ? `No ${word} in the library match.` : `There are no ${word} in ${data.app} yet.`}</p>
		{/if}
		{#if !shown.guessed}{@render others()}{/if}
	{/if}
</main>

{#if selecting && shown}
	<div class="bar" role="region" aria-label="Selected titles">
		<button class="x" aria-label="Stop selecting" onclick={stop}>{@render cross()}</button>
		<strong role="status">{picked.size.toLocaleString('en')} selected</strong>
		{#if shown.found && picked.size < shown.found}<button class="txt" onclick={pickAll}>Select all {shown.found.toLocaleString('en')}</button>
		{:else if picked.size}<button class="txt" onclick={() => { last = null; picked = new Map(); }}>Select none</button>{/if}
		<button class="btn pri" disabled={!picked.size || checking || navigating.to !== null} onclick={() => (changing = true)}>Change {picked.size === 1 ? 'it' : 'them'}</button>
	</div>
{/if}
{#if changing && shown}<BulkPanel kind={f.kind} app={data.app} {picked} profiles={shown.profiles} onbegin={begun} onclose={() => { changing = false; void refreshAll(); }} />{/if}
{#if open && Panel}<Panel at={open.at} cover={open.poster} onclose={() => (open = null)} />{/if}
<Toast form={said} />

<style>
	main {
		padding-top: 24px;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 18px;
	}
	.selecting {
		padding-bottom: 90px;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 28px;
	}
	.head nav {
		display: flex;
		gap: 22px;
	}
	.head nav a {
		min-height: 44px;
		display: flex;
		align-items: center;
		font-weight: 600;
		color: var(--soft);
		border-bottom: 2px solid transparent;
	}
	.head nav [aria-current] {
		color: var(--ink);
		border-color: var(--acc);
	}
	form {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.find {
		flex: 1 1 0;
		min-width: 0;
		position: relative;
	}
	.find svg {
		position: absolute;
		left: 14px;
		top: 14px;
		color: var(--soft);
		pointer-events: none;
	}
	.find input {
		width: 100%;
		min-height: 48px;
		padding: 0 14px 0 44px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--card);
		font-size: 17px;
	}
	.find input::placeholder {
		color: #929296;
		opacity: 1;
	}
	.small {
		height: 48px;
		padding-inline: 14px;
		font-size: 16px;
	}
	.filters {
		order: 1;
		flex: 1 0 100%;
		display: none;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}
	.open {
		display: grid;
	}
	.count {
		display: flex;
		align-items: center;
		gap: 18px;
		min-height: 44px;
		margin-block: -8px;
	}
	/* On a phone the links have a line of their own, below the count and the views. */
	@media (max-width: 899px) {
		.count {
			flex-wrap: wrap;
			row-gap: 0;
		}
		.count p {
			flex: 1 0 calc(100% - 150px);
			width: 0;
		}
		.count a {
			order: 1;
		}
	}
	.grid {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 20px 12px;
	}
	.title {
		width: 100%;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		text-align: left;
		font-size: 14px;
		line-height: 1.35;
	}
	.pic {
		position: relative;
		margin-bottom: 8px;
	}
	.title strong {
		font-weight: 600;
		font-size: 15px;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		overflow-wrap: anywhere;
	}
	.state {
		color: var(--soft);
	}
	.lacks {
		color: var(--warn);
	}
	.box {
		position: absolute;
		top: 8px;
		right: 8px;
		width: 30px;
		height: 30px;
		display: grid;
		place-items: center;
		border: 2px solid #fff;
		border-radius: 50%;
		background: rgb(0 0 0 / 0.55);
		color: var(--on-acc);
	}
	.picked .box {
		background: var(--acc);
		border-color: var(--acc);
	}
	.picked .pic > :global(:first-child) {
		outline: 3px solid var(--acc);
		outline-offset: -3px;
	}
	.looks {
		flex: none;
		margin-left: auto;
		display: flex;
		flex-wrap: nowrap;
		gap: 0;
	}
	.looks button {
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 8px;
		color: var(--soft);
	}
	.looks [aria-pressed='true'] {
		background: var(--card2);
		color: var(--ink);
	}
	.list,
	.overview {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.list li,
	.overview li {
		border-top: 1px solid var(--line);
	}
	/* On a phone each title has two lines, with the size at the end. */
	.line {
		display: grid;
		grid-template: 'title size' auto 'stand size' auto / minmax(0, 1fr) auto;
		align-items: center;
		column-gap: 14px;
		padding: 9px 0;
		font-size: 15px;
		color: var(--soft);
	}
	.line strong {
		grid-area: title;
		color: var(--ink);
	}
	.stand {
		grid-area: stand;
	}
	.size {
		grid-area: size;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.year,
	.quality,
	.names {
		display: none;
	}
	small {
		font-size: inherit;
		color: var(--soft);
	}
	.list .box,
	.overview .pic .box {
		width: 26px;
		height: 26px;
	}
	.line.boxes {
		position: relative;
		padding-left: 38px;
	}
	.list .box {
		inset: 50% auto auto 0;
		translate: 0 -50%;
	}
	.list .picked {
		background: color-mix(in srgb, var(--acc) 14%, transparent);
	}
	.overview .title {
		grid-template-columns: 84px minmax(0, 1fr);
		gap: 16px;
		padding: 14px 0;
	}
	.overview .pic {
		margin: 0;
	}
	.about {
		display: grid;
		align-content: start;
		gap: 3px;
		font-size: 15px;
		overflow-wrap: anywhere;
	}
	.about strong {
		font-size: 18px;
	}
	.text {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
		margin-top: 4px;
		line-height: 1.45;
	}
	.pages {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 18px;
		padding-top: 14px;
	}
	.none {
		padding: 28px 0;
		font-size: 18px;
	}
	.bar {
		position: fixed;
		z-index: 5;
		left: 0;
		right: 0;
		bottom: calc(72px + env(safe-area-inset-bottom));
		display: flex;
		align-items: center;
		gap: 4px 14px;
		padding: 10px 14px;
		background: var(--card2);
		border-top: 1px solid var(--line);
	}
	.bar .btn {
		margin-left: auto;
	}
	.bar strong {
		white-space: nowrap;
	}
	.bar .txt {
		font-size: 15px;
		text-align: left;
		line-height: 1.25;
	}
	.bar :disabled {
		opacity: 0.45;
	}
	.x {
		flex: none;
		width: 40px;
		height: 44px;
		margin: 0 -8px;
		display: grid;
		place-items: center;
	}
	@media (max-width: 359px) {
		.small,
		.bar .btn {
			padding-inline: 10px;
			font-size: 15px;
		}
		.find svg {
			left: 9px;
		}
		.find input {
			padding: 0 4px 0 35px;
			font-size: 16px;
		}
		.bar {
			column-gap: 10px;
		}
	}
	@media (min-width: 600px) {
		.grid {
			grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
			gap: 28px 20px;
		}
		.title strong {
			font-size: 16px;
		}
		.title {
			font-size: 15px;
		}
	}
	@media (min-width: 900px) {
		.line {
			grid-template: 'title year stand quality size' auto / minmax(0, 1fr) 70px minmax(0, 260px) 150px 80px;
			column-gap: 24px;
			min-height: 46px;
			padding: 4px 10px;
		}
		.line.boxes {
			padding-left: 48px;
		}
		.list .box {
			left: 10px;
		}
		.year,
		.quality {
			display: block;
		}
		.names {
			display: grid;
			margin-bottom: -18px;
			font-weight: 600;
		}
		.names a {
			min-height: 44px;
			display: flex;
			align-items: center;
		}
		.names a:last-child {
			justify-content: flex-end;
		}
		.names [aria-current] {
			color: var(--ink);
		}
		.overview .title {
			grid-template-columns: 110px minmax(0, 1fr);
			gap: 22px;
			padding-block: 18px;
		}
		.about {
			max-width: 110ch;
		}
		.find {
			flex: 0 1 clamp(200px, 24vw, 360px);
		}
		form {
			gap: 12px;
		}
		.filters {
			order: 0;
			flex: 1 1 0;
			display: flex;
			flex-wrap: wrap;
		}
		.selecting {
			padding-bottom: 60px;
		}
		.bar {
			left: 50%;
			right: auto;
			bottom: 28px;
			translate: -50%;
			gap: 20px;
			min-width: 520px;
			border: 1px solid var(--line);
			border-radius: 14px;
			box-shadow: 0 16px 48px rgb(0 0 0 / 0.6);
		}
	}
	@media (hover: hover) {
		.list .title:hover:not(.picked),
		.overview .title:hover {
			background: rgb(255 255 255 / 0.05);
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		@media (hover: hover) {
			.pic :global(img) {
				transition: opacity 0.15s;
			}
			.title:hover .pic :global(img) {
				opacity: 0.8;
			}
		}
	}
</style>
