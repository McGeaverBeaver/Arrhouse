<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import Back from '#lib/Back.svelte';
	import { KINDS, setBehind, written, type Choices, type Favorite } from '#lib/browse.ts';
	import Choose from '#lib/Choose.svelte';
	import GenreSheet from '#lib/GenreSheet.svelte';
	import Favorites from '#lib/Favorites.svelte';
	import FilterSheet from '#lib/FilterSheet.svelte';
	import { SECTIONS } from '#lib/home.ts';
	import { fromFound } from '#lib/found.ts';
	import { arrived, live } from '#lib/live.svelte.ts';
	import MoreFilters from '#lib/MoreFilters.svelte';
	import { plain } from '#lib/plain.ts';
	import KindMark from '#lib/KindMark.svelte';
	import Poster from '#lib/Poster.svelte';
	import Running from '#lib/Running.svelte';
	import Preview from '#lib/Preview.svelte';
	import SaveFavorite from '#lib/SaveFavorite.svelte';
	import Services from '#lib/Services.svelte';
	import Mark from '#lib/Mark.svelte';
	import Toast from '#lib/Toast.svelte';
	import type { Found, Run } from '#lib/types.ts';
	let { data, form: answer } = $props();
	const f = $derived(data.filters);
	const popular = $derived(data.row === 'popular');
	/** These are all in the library, so where they stand needs no words. */
	const here = $derived(data.row !== 'popular' && data.row !== 'forYou');
	/** Seerr can look for a name or use filters, not both. */
	const filters = $derived(!(popular && (f.q || data.problem)));
	const behind = $derived(setBehind(f));
	const set = $derived(behind + (f.where ? 1 : 0) + [f.genre, f.year, f.service, f.state].filter((x) => x.length).length);
	live(() => data.looking, 4);
	const word = $derived(f.kind === 'all' || (popular && f.q) ? 'title' : f.kind === 'tv' ? 'show' : 'movie');
	const others = arrived(() => data.others ?? Promise.resolve<Found[]>([]), () => `${page.url.pathname} ${f.q}`);

	/** Which shows go on, for those that weren't known with the page. */
	const runs = arrived(() => data.runs ?? Promise.resolve<Record<string, Run>>({}), () => page.url.href);
	const runOf = (c: Found) => c.run || runs.value?.[c.key];

	/** What is on, and the saved filters that are the same, or that it began with. */
	const query = $derived(written(f));
	const began = $derived(data.favorites.find((x) => String(x.id) === page.url.searchParams.get('fav')));
	const bare = $derived(query === `kind=${f.kind}`);
	/** The other tab shows the same favorite. */
	const same = (x?: Favorite) => x?.query === query || x?.also?.query === query;
	const active = $derived(bare && !same(began) ? undefined : same(began) ? began : (data.favorites.find(same) ?? began));
	const unsaved = $derived(!bare && !same(active));
	const why = $derived(active?.also && active.query !== query && active.also.query === query ? active.also.why : '');
	/** One studio or channel and nothing else, as from its page. */
	const only = $derived(set === 1 && f.studio.length === 1 ? `Movies by ${f.studio[0].name}` : set === 1 && f.channel ? `Shows from ${f.channel.name}` : '');
	/** A favorite goes by its own name. */
	const title = $derived(active ? active.name : popular && data.title === SECTIONS.popular && set && !f.q ? only || 'Custom search' : data.title);
	let saving = $state.raw<{ edit?: Favorite } | null>(null);

	let form = $state<HTMLFormElement>();
	let text = $state(untrack(() => f.q));
	/** What was typed when it was last sent. An answer to that leaves alone what was typed since. */
	let sent = untrack(() => f.q);
	$effect(() => {
		if (f.q === sent) return;
		sent = text = f.q;
	});
	let unfolded = $state(false);
	let timer: ReturnType<typeof setTimeout>;
	const clean = (q: URLSearchParams) => new URLSearchParams([...q].filter(([, v]) => v !== ''));
	/** The address says everything that was chosen, so it can be kept, and going back works. */
	function send() {
		clearTimeout(timer);
		if (!form) return;
		sent = text.trim().slice(0, 100);
		const chosen = clean(new URLSearchParams([...new FormData(form)] as [string, string][]));
		const now = clean(new URLSearchParams(page.url.search));
		now.delete('page');
		now.delete('fav');
		now.delete('own');
		const fav = chosen.get('fav');
		chosen.delete('fav');
		const sorted = (q: URLSearchParams) => [...q].map(String).sort().join();
		if (sorted(chosen) === sorted(now)) return;
		if (fav) chosen.set('fav', fav);
		// Without it, somebody's defaults for genres would come back.
		else if (['on', 'off'].includes(data.genreDefaults) && chosen.has('genre')) chosen.set('own', '1');
		void goto(`${page.url.pathname}?${chosen}`, { replace: true, reset: false });
	}
	const typed = () => {
		clearTimeout(timer);
		timer = setTimeout(send, 400);
	};
	const to = (n: number) => {
		const q = new URLSearchParams(page.url.search);
		q.set('page', String(n));
		return `?${q}`;
	};
	/** What movies and shows both have stays. */
	const kindAt = (kind: string) => popular && !f.q ? `?${kind === f.kind ? query : active && same(active) ? (active.query === query ? active.also!.query : active.query) : data.other}${active ? `&fav=${active.id}` : ''}` : `?${clean(new URLSearchParams([['kind', kind], ...[...page.url.searchParams].filter(([k]) => ['q', 'year', 'sort', 'service', 'country', 'language', 'score'].includes(k))]))}`;

	// ---- What is behind a button.
	let sheet = $state<'' | 'services' | 'more'>('');
	let choices = $state.raw<Choices | null>(null);
	let trouble = $state(false);
	let asked = '';
	let services = $derived(f.service);
	let country = $derived(f.country);
	async function open(which: 'services' | 'more') {
		sheet = which;
		await choose();
	}
	async function choose() {
		const about = `${f.kind} ${country}`;
		if (asked === about && choices) return;
		asked = about;
		trouble = false;
		const got = await fetch(`/browse/choices?${new URLSearchParams({ kind: f.kind, country })}`, { redirect: 'error' }).then((r) => (r.ok ? (r.json() as Promise<Choices>) : null), () => null);
		if (asked !== about) return;
		if (got) {
			choices = got;
			// A service that isn't there would leave nothing.
			services = services.filter((id) => got.services.some((s) => s.id === id));
		} else {
			asked = '';
			trouble = true;
		}
	}
	const done = () => tick().then(send);
	async function empty() {
		for (const i of form!.querySelectorAll<HTMLInputElement>('dialog[open] input[name]')) if (i.type === 'checkbox') i.checked = false;
			else if (i.type === 'radio') i.checked = !i.value;
			else i.value = '';
		for (const s of form!.querySelectorAll<HTMLSelectElement>('dialog[open] select')) s.value = '';
		sheet = '';
	}

	/** The same genres, as somebody has set them up, or with everything. */
	const genreOnly = $derived(query.split('&').filter((p) => /^(kind|genre|mix)=/.test(p)).join('&'));
	let setting = $state(false);

	let pickedKey = $state('');
	const picked = $derived([...data.items, ...(others.value ?? [])].find((c) => c.key === pickedKey));
</script>

<svelte:head><title>{title} – {page.data.site.name}</title></svelte:head>

{#snippet grid(list: Found[], stands: boolean)}
	<ul class="grid">
		{#each list as c (c.key)}
			<li>
				<a href={c.href} aria-haspopup="dialog" data-sveltekit-preload-data="off" onclick={(e) => plain(e) && (pickedKey = c.key)}>
					<span class="pic"><Poster src={c.poster} title={c.title} />{#if f.kind === 'all' || f.q}<KindMark of={c} />{/if}</span>
					<span class="title"><h3>{c.title}</h3>{#if stands}<Mark of={c} />{/if}</span>
					{const run = $derived(stands ? runOf(c) : undefined)}
					<span class="soft line"><span>{c.note && !stands ? c.note : c.meta.split(' · ').slice(f.kind === 'all' || f.q ? 0 : 1, 2).concat(c.job ?? []).join(' · ')}</span>{#if run}<Running {run} small />{/if}</span>
				</a>
			</li>
		{/each}
	</ul>
{/snippet}

<Back />
<main class="pad">
	<div class="head">
		<h1>{title}</h1>
		{#if data.kinds.length && !(popular && f.q)}
			<nav aria-label="Movies or shows">
				{#each data.kinds as k (k)}<a href={kindAt(k)} data-sveltekit-preload-data="off" data-sveltekit-replacestate aria-current={f.kind === k ? 'page' : undefined}>{KINDS[k]}</a>{/each}
			</nav>
		{/if}
	</div>

	<form bind:this={form} role="search" onsubmit={(e) => { e.preventDefault(); send(); }}>
		{#if data.kinds.length}<input type="hidden" name="kind" value={f.kind} />{/if}
		{#if active}<input type="hidden" name="fav" value={active.id} />{/if}
		<div class="find">
			<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500" /><path d="m15.500 15.500 5 5" /></svg>
			<input name="q" type="search" bind:value={text} oninput={typed} placeholder={data.asks ? 'Find or request' : 'Find'} aria-label="{data.asks ? 'Find or request' : 'Find'} a title" autocomplete="off" enterkeyhint="search" />
		</div>
		{#if filters}
			<button type="button" class="btn sec phone-only small" aria-expanded={unfolded} aria-controls="filters" onclick={() => (unfolded = !unfolded)}>Filters{set ? ` (${set})` : ''}</button>
			<div id="filters" class={['filters', unfolded && 'open']}>
				<!-- What is chosen in a popup counts once it closes. -->
				<div class="menus" onchange={send}>
					{#if data.genres.length}<Choose name="genre" label="Genre" any="Any genre" many="genres" options={data.genres} picked={f.genre} />{/if}
					{#if data.years.length}<Choose name="year" label="Year" any="Any year" many="years" options={data.years} picked={popular ? [f.year[0] ?? ''] : f.year} single={popular} />{/if}
					{#if data.states.length}<Choose name="state" label="Status" any="Any status" options={data.states} picked={f.state} />{/if}
					{#if popular}<Choose name="where" label="Show" any="Everything" options={[{ value: '', label: 'Everything' }, { value: 'not', label: 'Not in the library' }, ...(data.history || f.where === 'unseen' ? [{ value: 'unseen', label: 'Hide what I’ve watched' }] : [])]} picked={[f.where]} single filters />{/if}
					{#if popular}<button type="button" class={['says', f.service.length && 'set']} aria-haspopup="dialog" onclick={() => open('services')}>{f.service.length ? `${f.service.length} ${f.service.length === 1 ? 'service' : 'services'}` : 'Streaming on'}</button>{/if}
					<Choose name="sort" label="Order" any={data.sorts[0].label} options={data.sorts} picked={[f.sort]} single />
					{#if popular}<button type="button" class={['says', behind && 'set']} aria-haspopup="dialog" onclick={() => open('more')}>More filters{behind ? ` (${behind})` : ''}</button>{/if}
					{#if data.favorites.length}<Favorites list={data.favorites} {active} edit={(edit) => (saving = { edit })} />{/if}
					{#if unsaved}<button type="button" class="btn sec save" aria-haspopup="dialog" onclick={() => (saving = {})}>Save favorite</button>{/if}
				</div>
				{#if popular}
					<!-- One that Seerr didn't name stays too. -->
					{#each f.genre.filter((g) => !data.genres.some((o) => o.value === g)) as g (g)}<input type="hidden" name="genre" value={g} />{/each}
					{#each services as id (id)}<input type="hidden" name="service" value={id} />{/each}
					{#if services.length && country}<input type="hidden" name="country" value={country} />{/if}
					<FilterSheet title="Streaming on" bind:open={() => sheet === 'services', (v) => !v && sheet === 'services' && (sheet = '')} clear={services.length ? () => { services = []; sheet = ''; } : undefined} ondone={done}>
						{#if trouble}<p class="warn" role="alert">We can’t look that up right now. <button type="button" class="txt" onclick={choose}>Try again</button></p>
						{:else}<Services {choices} bind:picked={services} country={(code) => { country = code; void choose(); }} />{/if}
					</FilterSheet>
					<FilterSheet title="More filters" bind:open={() => sheet === 'more', (v) => !v && sheet === 'more' && (sheet = '')} clear={behind ? empty : undefined} ondone={done}>
						<MoreFilters {f} {choices} genres={data.genres} />
					</FilterSheet>
				{/if}
			</div>
		{/if}
	</form>

	{#if data.problem}<p class="warn" role="alert">{data.problem}</p>
	{:else}
		{#if set || f.q}
			<div class="count">
				{#if data.genreDefaults === 'on' && !active}
					<p role="status" class="own">Your genre defaults are on</p>
					<a class="txt" href="?{genreOnly}&own=1" data-sveltekit-preload-data="off" data-sveltekit-replacestate>Show everything</a>
					<button type="button" class="txt" aria-haspopup="dialog" onclick={() => (setting = true)}>Change</button>
				{:else}
					<p class="soft" role="status">{data.found < 0 ? (f.where === 'not' ? 'Not in the library' : f.where ? 'Not watched yet' : data.pages > f.page ? `More than ${(f.page * 40).toLocaleString('en')} ${word}s` : `${data.items.length} ${word}s`) : `${data.found.toLocaleString('en')} ${word}${data.found === 1 ? '' : 's'}`}{#if data.looking}, still looking…{/if}</p>
					<a class="txt" href="?{data.kinds.length ? `kind=${f.kind}` : ''}" data-sveltekit-preload-data="off" data-sveltekit-replacestate>Clear</a>
					{#if data.genreDefaults && !active}<button type="button" class="txt" aria-haspopup="dialog" onclick={() => (setting = true)}>Genre defaults</button>{/if}
				{/if}
				{#if why}<span class="soft">{why}</span>{/if}
			</div>
		{/if}
		<div class={{ busy: navigating.to?.url.pathname === page.url.pathname }}>
			{#if data.items.length}
				{@render grid(data.items, !here)}
			{:else}<p class="none">{data.looking ? 'One moment…' : set || f.q ? `No ${word}s match.` : 'There’s nothing here yet.'}</p>{/if}
			{#if data.pages > 1}
				<nav class="pages" aria-label="Pages">
					{#if f.page > 1}<a class="btn sec" href={to(f.page - 1)} data-sveltekit-preload-data="off">Previous</a>{/if}
					<span class="soft">Page {f.page.toLocaleString('en')} {#if data.found >= 0}of {data.pages.toLocaleString('en')}{/if}</span>
					{#if f.page < data.pages}<a class="btn sec" href={to(f.page + 1)} data-sveltekit-preload-data="off">Next</a>{/if}
				</nav>
			{/if}
			{#if others.value?.length}<h2 class="more">More titles</h2>{@render grid(others.value, true)}{/if}
		</div>
	{/if}
</main>

<Preview bind:peek={() => (picked ? fromFound({ ...picked, run: runOf(picked) }) : null), () => (pickedKey = '')} />
{#if saving}<SaveFavorite edit={saving.edit} from={active} {query} onclose={() => (saving = null)} />{/if}
{#if setting}<GenreSheet kind={f.kind === 'tv' ? 'tv' : 'movie'} onclose={() => (setting = false)} done={() => { setting = false; void goto(`?${genreOnly}`, { replace: true, reset: false, invalidateAll: true }); }} />{/if}
<Toast form={answer} />

<style>
	.pic {
		position: relative;
		display: block;
	}
	main {
		padding-top: 76px;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 18px;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 28px;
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
		flex: 1 0 100%;
		display: none;
	}
	.open {
		display: block;
	}
	.menus {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}
	.says {
		min-height: 48px;
		padding: 0 14px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--card);
		font-weight: 550;
		text-align: left;
		white-space: nowrap;
	}
	.save {
		min-height: 48px;
	}
	/* The last one alone in its line takes all of it. */
	.menus > :global(:last-child:nth-child(odd)) {
		grid-column: 1 / -1;
	}
	.set {
		border-color: var(--acc);
	}
	/* On a phone the two buttons stay together under it. */
	@media (max-width: 480px) {
		.own {
			flex-basis: 100%;
			padding-top: 8px;
		}
	}
	.count {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 18px;
		min-height: 44px;
		margin-block: -8px;
		white-space: nowrap;
	}
	.grid {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 18px 12px;
	}
	.grid a {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		border-radius: 8px;
		font-size: 14px;
		line-height: 1.35;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		gap: 0 9px;
	}
	.title {
		display: flex;
		align-items: start;
		justify-content: space-between;
		gap: 8px;
		margin-top: 8px;
	}
	h3 {
		font-size: 15px;
		line-height: 1.3;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		overflow-wrap: anywhere;
	}
	.busy {
		opacity: 0.5;
	}
	.more {
		padding: 36px 0 16px;
	}
	.pages {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 18px;
		padding-top: 28px;
	}
	.none {
		padding: 28px 0;
		font-size: 18px;
	}
	@media (min-width: 600px) {
		.grid {
			grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
			gap: 28px 20px;
		}
		.grid a {
			font-size: 15px;
		}
		h3 {
			font-size: 16px;
		}
	}
	@media (min-width: 900px) {
		main {
			padding-top: 14px;
		}
		.find {
			flex: 0 1 clamp(200px, 24vw, 360px);
		}
		form {
			gap: 12px;
		}
		.filters {
			flex: 1 1 0;
			display: block;
		}
		.menus {
			display: flex;
			flex-wrap: wrap;
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		.busy {
			transition: opacity 0.2s 0.15s;
		}
		@media (hover: hover) {
			.grid :global(img) {
				transition: opacity 0.15s;
			}
			.grid a:hover :global(img) {
				opacity: 0.8;
			}
		}
	}
</style>
