<script lang="ts">
	import { untrack, type Component } from 'svelte';
	import { goto, refreshAll } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import BulkPanel from '#lib/BulkPanel.svelte';
	import Choose from '#lib/Choose.svelte';
	import { live } from '#lib/live.svelte.ts';
	import Poster from '#lib/Poster.svelte';
	import Toast from '#lib/Toast.svelte';
	import type { LibraryItem, Picked } from '#lib/types.ts';
	let { data } = $props();
	const f = $derived(data.filters);
	const shown = $derived(data.shown);
	const word = $derived(f.kind === 'movie' ? 'movies' : 'shows');
	const SHOW = { missing: 'Missing', monitored: 'Monitored', off: 'Not monitored' };
	const SORT = { title: 'By title', added: 'Added last', year: 'Newest', size: 'Biggest files first', small: 'Smallest files first' };
	const options = (all: Record<string, string>) => Object.entries(all).map(([value, label]) => ({ value, label }));
	const filtered = $derived([f.show, f.quality, f.genre, f.year].filter((x) => x.length).length);

	let form = $state<HTMLFormElement>();
	let text = $derived(f.q);
	/** On a phone the filters are out of the way until they are needed. */
	let unfolded = $state(false);
	let timer: ReturnType<typeof setTimeout>;
	/** The address says everything that was chosen, so it can be kept, and going back works. */
	function send() {
		clearTimeout(timer);
		if (!form) return;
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

	// ---- One title.
	let open = $state<LibraryItem | null>(null);
	let Panel = $state.raw<Component<{ at: string; onclose: () => void }>>();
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
	function pick(t: LibraryItem) {
		const next = new Map(picked);
		if (!next.delete(t.id)) next.set(t.id, { title: t.title, size: t.size });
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
	async function pickAll() {
		const asked = () => filtersOf() + f.q;
		const [at, mine] = [asked(), round];
		const answer = await idsAt(new URLSearchParams(page.url.search));
		// It can come late, and then it is about other titles than the ones on the page.
		if (!selecting || mine !== round || at !== asked()) return;
		if (answer) picked = new Map([...picked, ...answer]);
		else said = { ok: false, message: 'The site didn’t answer. Try again in a moment.' };
	}
	/** Goes up when selecting stops, so an answer from before counts for nothing. */
	let round = 0;
	function stop() {
		round++;
		selecting = false;
		picked = new Map();
	}
	function done(ids: number[], removed: boolean) {
		if (removed) picked = new Map([...picked].filter(([id]) => !ids.includes(id)));
	}
	live(() => !open && !changing);
</script>

<svelte:head><title>Library – {data.site.name}</title></svelte:head>

{#snippet cross()}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>{/snippet}

<main class={['pad', selecting && 'selecting']}>
	<div class="head">
		<h1>Library</h1>
		{#if data.on.movie && data.on.tv}
			<nav aria-label="Movies or shows">
				<a href="/library?kind=movie" aria-current={f.kind === 'movie' ? 'page' : undefined}>Movies</a>
				<a href="/library?kind=tv" aria-current={f.kind === 'tv' ? 'page' : undefined}>TV shows</a>
			</nav>
		{/if}
		<div class="acts">
			{#if shown?.total}<button class="btn sec" onclick={() => (selecting ? stop() : (selecting = true))}>{selecting ? 'Stop selecting' : 'Select'}</button>{/if}
			<a class="btn pri" href="/library/add?kind={f.kind}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>Add a {f.kind === 'movie' ? 'movie' : 'show'}</a>
		</div>
	</div>

	{#if !data.on.movie && !data.on.tv}
		<p class="panel">Movies and shows appear here once Radarr or Sonarr is connected.{#if data.manages.includes('connections')} <a class="txt" href="/manage">Connections</a>{/if}</p>
	{:else if data.problem}
		<p class="warn" role="alert">{data.problem}</p>
	{:else if shown}
		<form bind:this={form} role="search" action="/library" onsubmit={(e) => { e.preventDefault(); send(); }}>
			<input type="hidden" name="kind" value={f.kind} />
			<div class="find">
				<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500" /><path d="m15.500 15.500 5 5" /></svg>
				<input name="q" type="search" bind:value={text} oninput={typed} placeholder="Find in {shown.total.toLocaleString('en')} {word}" aria-label="Find in the library" autocomplete="off" enterkeyhint="search" />
			</div>
			<button type="button" class="btn sec phone-only fold" aria-expanded={unfolded} aria-controls="filters" onclick={() => (unfolded = !unfolded)}>Filters{filtered ? ` (${filtered})` : ''}</button>
			<div id="filters" class={['filters', unfolded && 'open']} onchange={send}>
				<Choose name="show" label="Show" any="Everything" options={options(SHOW)} picked={f.show} />
				<Choose name="quality" label="Quality" any="Any quality" many="qualities" options={shown.profiles.map((p) => ({ value: String(p.id), label: p.name }))} picked={f.quality.map(String)} />
				<Choose name="genre" label="Genre" any="Any genre" many="genres" options={shown.genres.map((g) => ({ value: g, label: g }))} picked={f.genre} />
				<Choose name="year" label="Year" any="Any year" many="years" options={shown.years.map((y) => ({ value: String(y), label: String(y) }))} picked={f.year.map(String)} />
				<Choose name="sort" label="Order" any="By title" options={options(SORT)} picked={[f.sort]} single />
			</div>
		</form>

		<div class="count">
			<p class="soft" role="status">
				{#if shown.guessed}Nothing is called “{f.q}”. Did you mean one of these?
				{:else}{shown.found.toLocaleString('en')} {shown.found === 1 ? word.slice(0, -1) : word}{shown.size && ` · ${shown.size}`}{/if}
			</p>
			{#if filtered || f.q}<a class="txt" href="/library?kind={f.kind}">Clear</a>{/if}
		</div>

		{#if shown.items.length}
			<ul class="grid">
				{#each shown.items as t (t.id)}
					<li>
						<button class={['title', picked.has(t.id) && 'picked']} aria-pressed={selecting ? picked.has(t.id) : undefined} aria-haspopup={selecting ? undefined : 'dialog'} onclick={() => (selecting ? pick(t) : show(t))}>
							<span class="pic">
								<Poster src={t.poster} title={t.title} />
								{#if selecting}<span class="box" aria-hidden="true">{#if picked.has(t.id)}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.500l5 5 9-11" /></svg>{/if}</span>{/if}
							</span>
							<strong>{t.title}</strong>
							<span class="soft">{t.year}{t.year && !t.monitored ? ' · ' : ''}{t.monitored ? '' : 'Not monitored'}</span>
							<span class={['state', t.missing && 'lacks']}>{t.copy.replace(/ (?=[GMT]B$)/, '\u00a0')}</span>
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
			<p class="none">{shown.total ? `No ${word} match.` : `There are no ${word} in ${data.app} yet.`}</p>
		{/if}
		{#if f.q}<p class="more">Not here yet? <a class="btn sec" href="/library/add?{new URLSearchParams({ kind: f.kind, q: f.q })}">Look for “{f.q}” to add it</a></p>{/if}
	{/if}
</main>

{#if selecting && shown}
	<div class="bar" role="region" aria-label="Selected titles">
		<button class="x" aria-label="Stop selecting" onclick={stop}>{@render cross()}</button>
		<strong role="status">{picked.size.toLocaleString('en')} selected</strong>
		{#if shown.found && picked.size < shown.found}<button class="txt" onclick={pickAll}>Select all {shown.found.toLocaleString('en')}</button>
		{:else if picked.size}<button class="txt" onclick={() => (picked = new Map())}>Select none</button>{/if}
		<button class="btn pri" disabled={!picked.size || checking || navigating.to !== null} onclick={() => (changing = true)}>Change {picked.size === 1 ? 'it' : 'them'}</button>
	</div>
{/if}
{#if changing && shown}<BulkPanel kind={f.kind} app={data.app} {picked} profiles={shown.profiles} ondone={done} onclose={() => { changing = false; void refreshAll(); }} />{/if}
{#if open && Panel}<Panel at={open.at} onclose={() => (open = null)} />{/if}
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
	.head .acts {
		margin-left: auto;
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
		gap: 12px;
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
	.fold {
		min-height: 48px;
	}
	.filters {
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
	.more {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 16px;
		padding-top: 10px;
	}
	.more .btn {
		height: auto;
		padding-block: 8px;
		white-space: normal;
		overflow-wrap: anywhere;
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
		.find {
			flex: 0 1 360px;
		}
		.filters {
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
