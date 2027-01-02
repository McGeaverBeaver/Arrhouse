<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { fromAction, type Attachment } from 'svelte/attachments';
	import Choose from '#lib/Choose.svelte';
	import { fromFound } from '#lib/found.ts';
	import Mark from '#lib/Mark.svelte';
	import { plain } from '#lib/plain.ts';
	import KindMark from '#lib/KindMark.svelte';
	import Poster from '#lib/Poster.svelte';
	import Preview from '#lib/Preview.svelte';
	import Running from '#lib/Running.svelte';
	import StatusLine from '#lib/StatusLine.svelte';
	import { VIEWS, type Facts, type Found, type LibraryView, type OnTvShow } from '#lib/types.ts';
	import { arrived } from '#lib/live.svelte.ts';
	import NoLibrary from '#lib/NoLibrary.svelte';
	import { arranged, datedFirst } from '#lib/series.ts';
	import { toneOf } from '#lib/genres.ts';
	import Series from '#lib/Series.svelte';
	import Result from '#lib/Result.svelte';
	import Toast from '#lib/Toast.svelte';
	import OnTv from '#lib/OnTv.svelte';
	import Who from '#lib/Who.svelte';
	let { data, form } = $props();
	const later = arrived(() => data.outside, () => data.q);
	const outside = $derived(later.value);
	const looking = $derived(data.requests && data.q.length > 1 && !outside);
	const f = $derived(data.f);
	// ---- The TV guide comes last, and only when it has something.
	let onTv = $state.raw<{ q: string; shows: OnTvShow[]; may: 'record' | 'ask' | '' } | null>(null);
	const tv = $derived(onTv?.q === data.q ? onTv : null);
	$effect(() => {
		const q = data.q;
		// Again after something was pressed.
		void form;
		if (!data.tv || q.length < 2 || data.person || looking) return;
		const stop = new AbortController();
		void fetch(`/search/tv?${new URLSearchParams({ q })}`, { signal: stop.signal }).then(async (r) => r.ok && (onTv = { q, ...(await r.json()) })).catch(() => {});
		return () => stop.abort();
	});
	/** Only what is on TV. */
	const guideOnly = $derived(f.kind === 'guide' && !!tv?.shows.length);
	const guesses = $derived(outside?.exact || outside?.fits ? [] : [...data.near, ...(outside?.near ?? [])]);
	const who = $derived(outside?.exact?.who);

	// ---- Everything that was found, and what is left of it with the filters.
	const all = $derived([...new Map([...(outside?.exact?.titles ?? []), ...data.results, ...(outside?.titles ?? []), ...(outside?.rest ?? [])].map((r) => [r.key, { ...r, place: outside?.places[r.key] ?? r.place }])).values()]);
	const NONE: Facts = { genres: [], date: '', language: '', score: 0 };
	const facts = (r: Found): Facts => outside?.facts[r.key] ?? data.facts[r.key] ?? { ...NONE, date: r.meta.match(/\b(19|20)\d\d\b/)?.[0] ?? '' };
	const isShow = (r: Found) => r.meta.startsWith('Show');
	const KINDS = $derived({ all: 'All', movie: 'Movies', tv: 'TV shows', ...(tv?.shows.length ? { guide: 'On TV' } : {}) });
	const WHERE = { here: 'In the library', not: 'Not in the library', asked: 'Requested' };
	const SORTS = [['', 'Best match'], ['new', 'Newest first'], ['old', 'Oldest first'], ['score', 'Highest rated'], ['title', 'By title']].map(([value, label]) => ({ value, label }));
	const whereOf = (r: Found) => (r.play || ['ready', 'partial', 'elsewhere'].includes(r.status.state) ? 'here' : r.status.step > 0 ? 'asked' : 'not');
	const ofKind = $derived(all.filter((r) => !['movie', 'tv'].includes(f.kind) || isShow(r) === (f.kind === 'tv')));
	const many = (values: string[]) => [...new Set(values.filter(Boolean))].sort().map((v) => ({ value: v, label: v }));
	const genres = $derived(many(ofKind.flatMap((r) => facts(r).genres)));
	const years = $derived(many(ofKind.map((r) => facts(r).date.slice(0, 4))).reverse());
	const languages = $derived(many(ofKind.map((r) => facts(r).language)));
	/** Only what was found for this person, in a fixed order. */
	const roles = $derived(data.roles.filter((role) => ofKind.some((r) => facts(r).roles?.includes(role))).map((value) => ({ value, label: value })));
	const line = (r: Found) => { const [kind, year] = r.meta.split(' · '); return [...(r.job ? [] : [kind]), year, r.job].filter(Boolean).join(' · '); };
	const has = (list: string[], ...values: string[]) => !list.length || values.some((v) => list.includes(v));
	const SORT: Record<string, (a: Found, b: Found) => number> = {
		new: (a, b) => facts(b).date.localeCompare(facts(a).date), old: (a, b) => (facts(a).date || '9').localeCompare(facts(b).date || '9'), score: (a, b) => facts(b).score - facts(a).score, title: (a, b) => a.title.localeCompare(b.title)
	};
	const fits = $derived.by(() => {
		const some = ofKind.filter((r) => has(f.role, ...(facts(r).roles ?? [])) && has(f.genre, ...facts(r).genres) && has(f.year, facts(r).date.slice(0, 4)) && has(f.language, facts(r).language) && (!f.where.length || f.where[0] === whereOf(r) || (f.where[0] === 'not' && whereOf(r) === 'asked')));
		return Object.hasOwn(SORT, f.sort) ? some.sort(SORT[f.sort]) : datedFirst(some);
	});
	const set = $derived([f.role, f.genre, f.year, f.where, f.language].filter((x) => x.length).length);
	const count = $derived(all.length + (outside?.people.length ?? 0) + (outside?.namesakes.length ?? 0) + (who ? 1 : 0) + (tv?.shows.length ?? 0));
	const head = $derived(
		data.person && who ? `Everything with ${who.name}` : !data.q ? 'New in the library' : count ? `Results for “${data.q}”` : looking ? `Looking for “${data.q}”…` : guesses.length ? `Nothing is called “${data.q}”` : outside?.failed ? `“${data.q}” isn’t in the library` : `Nothing found for “${data.q}”`
	);
	/** A series stays in one piece, unless somebody chose another order. */
	const shown = $derived(f.sort ? { first: [], series: [], others: fits } : arranged(fits, data.q));
	/** The series with a movie that can still be asked for, also when a filter hides it. */
	const open = $derived(new Set(all.flatMap((r) => (r.place && r.request ? [r.place.id] : []))));
	const showFresh = $derived(data.fresh.length > 0 && (!data.q || (!looking && !count && !guesses.length)));
	const LOOKS: Record<LibraryView, string> = {
		grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', list: 'M4 6h16M4 12h16M4 18h16', overview: 'M4 5h5v6H4zM4 14h5v6H4zM13 6h7M13 10h5M13 15h7M13 19h5'
	};
	let bar = $state<HTMLFormElement>();
	let unfolded = $state(false);
	const at = (kind: string) => `?${new URLSearchParams([['q', data.q], ...(data.person ? [['person', String(data.person)]] : []), ...f.role.map((r) => ['role', r]), ...(kind === 'all' ? [] : [['kind', kind]]), ...f.where.map((w) => ['where', w]), ...(f.sort ? [['sort', f.sort]] : [])])}`;
	const send = () => void goto(`/search?${new URLSearchParams([...new FormData(bar!)].filter(([, v]) => v !== '') as [string, string][])}`, { replace: true, reset: false });
	const turn: Attachment<HTMLFormElement> = fromAction(enhance, () => () => async ({ result, update }) => void (await (result.type === 'success' ? refreshAll() : update())));
	let pickedKey = $state('');
	const picked = $derived([...all, ...guesses, ...data.fresh].find((c) => c.key === pickedKey));
</script>

<svelte:head><title>Search – {data.site.name}</title></svelte:head>

{#snippet titles(list: Found[])}
	{#if data.view === 'overview'}
		<div>{#each list as r (r.key)}<Result {r} partial={outside?.partial.includes(r.key)} />{/each}</div>
	{:else}
		<ul class={data.view}>
			{#each list as r (r.key)}
				<li>
					<a href={r.href} aria-haspopup="dialog" data-sveltekit-preload-data="off" onclick={(e) => plain(e) && (pickedKey = r.key)}>
						{#if data.view === 'list'}
							<strong>{r.title}</strong><span class="soft">{line(r)}</span><span class="soft wide">{facts(r).genres.slice(0, 2).join(', ')}</span><span class="stand"><StatusLine status={r.status} /></span>
						{:else}
							<span class="pic"><Poster src={r.poster} title={r.title} />{#if f.kind === 'all'}<KindMark of={r} />{/if}</span>
							<span class="title"><h3>{r.title}</h3><Mark of={r} /></span>
							<span class="soft line"><span>{line(r)}</span>{#if r.run}<Running run={r.run} small />{/if}</span>
						{/if}
					</a>
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

<main class="pad">
	{#if (!data.matched && !data.requests) || (!data.fresh.length && !data.q)}
		<NoLibrary admin={data.admin} connected={data.connected} known={data.known} email={data.user?.email ?? ''} />
	{:else}
		<div class="head">
			<h1 role="status">{head}</h1>
			{#if all.length}<nav aria-label="Movies or shows">{#each Object.entries(KINDS) as [k, label] (k)}<a href={at(k)} data-sveltekit-preload-data="off" data-sveltekit-replacestate data-sveltekit-reset="false" aria-current={f.kind === k ? 'page' : undefined}>{label}</a>{/each}</nav>{/if}
		</div>
		{#if data.q && !count && !looking && !guesses.length && !outside?.failed}
			<p class="soft hint">Try fewer words, or just the first few letters.{showFresh ? ' Here is what’s new instead.' : ''}</p>
		{/if}
		{#if !guideOnly}
		{#if data.genres.length}<div class="genres">{#each data.genres as g (g.href)}<a href={g.href} style:--tone={toneOf(Number(g.tone))} data-sveltekit-preload-data="off"><span class="soft">Genre</span>{g.title}<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg></a>{/each}</div>{/if}
		{#if who}<div class="person"><Who {who} /><a class="btn sec" href={who.href} data-sveltekit-preload-data="off">About {who.name}</a></div>{/if}
		{#each outside?.namesakes ?? [] as w (w.href)}<div class="person"><Who who={w} /><a class="btn sec" href={w.href} data-sveltekit-preload-data="off">About {w.name}</a></div>{/each}
		{#if all.length}
			<form bind:this={bar} class="bar" onchange={send} onsubmit={(e) => e.preventDefault()}>
				<input type="hidden" name="q" value={data.q} />
				{#if data.person}<input type="hidden" name="person" value={data.person} />{/if}
				{#if f.kind !== 'all'}<input type="hidden" name="kind" value={f.kind} />{/if}
				<button type="button" class="btn sec phone-only small" aria-expanded={unfolded} onclick={() => (unfolded = !unfolded)}>Filters{set ? ` (${set})` : ''}</button>
				<div class={['menus', unfolded && 'open']}>
					{#if who && (roles.length > 1 || f.role.length)}<Choose name="role" label="Role" any="Any role" many="roles" options={roles} picked={f.role} />{/if}
					<Choose name="genre" label="Genre" any="Any genre" many="genres" options={genres} picked={f.genre} />
					<Choose name="year" label="Year" any="Any year" many="years" options={years} picked={f.year} />
					<Choose name="where" label="Show" any="Everything" options={[{ value: '', label: 'Everything' }, ...Object.entries(WHERE).map(([value, label]) => ({ value, label }))]} picked={[f.where[0] ?? '']} single filters />
					{#if languages.length > 1}<Choose name="language" label="Language" any="Any language" many="languages" options={languages} picked={f.language} />{/if}
					<Choose name="sort" label="Order" any="Best match" options={SORTS} picked={[f.sort]} single />
				</div>
			</form>
			<div class="count">
				<p class="soft" role="status">{fits.length} {fits.length === 1 ? 'title' : 'titles'}{looking ? ', still looking…' : ''}</p>
				{#if set}<a class="txt" href={`?q=${encodeURIComponent(data.q)}${data.person ? `&person=${data.person}` : ''}${f.kind === 'all' ? '' : `&kind=${f.kind}`}`} data-sveltekit-replacestate>Clear</a>{/if}
				<form class="looks" method="POST" action="?/view{page.url.search.replace(/^\?/, '&')}" aria-label="View" {@attach turn}>
					{#each Object.entries(VIEWS) as [name, label] (name)}<button name="view" value={name} aria-label={label} title={label} aria-pressed={data.view === name}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={LOOKS[name as LibraryView]} /></svg></button>{/each}
				</form>
			</div>
			{#if shown.first.length}{@render titles(shown.first)}{/if}
			{#each shown.series as g (g.place.id)}
				<section class="series" aria-label={g.place.name}>
					<header><div><h2><a class="to" href="/series/{g.place.id}" data-sveltekit-preload-data="off">{g.place.name}<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg></a></h2><span class="soft">{g.place.of} movies</span></div>{#if outside?.mayAsk && open.has(g.place.id)}<Series of={g.place} />{/if}</header>
					{@render titles(g.titles)}
				</section>
			{/each}
			{#if shown.others.length}
				{#if shown.series.length}<h2 class="others">Other titles</h2>{/if}
				{@render titles(shown.others)}
			{/if}
			{#if !fits.length}<p class="hint">Nothing matches these filters.</p>{/if}
		{/if}
		{#if showFresh}{@render titles(data.fresh)}{/if}
		{/if}
		{#if tv?.shows.length}
			{#if !guideOnly}<h2 class="others">On TV</h2>{/if}
			<OnTv shows={tv.shows} may={tv.may} />
		{/if}
		{#if !guideOnly}
		{#if outside?.people.length}
			<h2>People and studios</h2>
			<ul class="people">{#each outside.people as who (who.href)}<li><Who {who} /></li>{/each}</ul>
		{/if}
		{#if guesses.length && !looking}
			<h2>Did you mean one of these?</h2>
			{@render titles(guesses)}
		{/if}
		{/if}
		{#if outside?.failed}<p class="soft hint">We can’t look beyond the library right now. Please try again in a few minutes.</p>{/if}
	{/if}
</main>
<Preview bind:peek={() => (picked ? fromFound(picked) : null), () => (pickedKey = '')} />
<Toast {form} />

<style>
	.pic {
		position: relative;
		display: block;
	}
	main {
		padding-top: 24px;
	}
	h1 {
		margin-bottom: 12px;
		overflow-wrap: anywhere;
	}
	h2 {
		margin: 20px 0 4px;
	}
	.series {
		margin: 14px 0;
		padding: 16px 18px 2px;
		border-radius: 16px;
		background: var(--card);
	}
	.to {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 44px;
	}
	.to svg {
		color: var(--acc);
	}
	.series header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px 20px;
		padding-bottom: 14px;
	}
	.others {
		margin: 26px 0 14px;
	}
	.series h2 {
		margin: 0;
	}
	.genres {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
		gap: 12px;
		padding: 6px 0 16px;
	}
	.genres a {
		position: relative;
		display: grid;
		gap: 2px;
		padding: 16px 48px 16px 18px;
		border-radius: 14px;
		background: color-mix(in srgb, var(--tone) 34%, var(--card));
		font-size: 20px;
		font-weight: 600;
	}
	.genres span {
		font-size: 15px;
		font-weight: 400;
	}
	.genres svg {
		position: absolute;
		right: 16px;
		top: calc(50% - 10px);
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 28px;
		margin-bottom: 14px;
	}
	.head h1 {
		margin: 0;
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
	.person {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px 24px;
		margin-bottom: 18px;
		padding: 14px 18px;
		border-radius: 16px;
		background: var(--card);
		font-size: 18px;
	}
	.small {
		height: 48px;
		padding-inline: 14px;
		font-size: 16px;
	}
	.menus {
		display: none;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
		margin-top: 10px;
	}
	.open {
		display: grid;
	}
	.count {
		display: flex;
		align-items: center;
		gap: 18px;
		min-height: 44px;
		margin: 6px 0 10px;
	}
	.looks {
		margin-left: auto;
		display: flex;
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
	.grid,
	.list {
		margin: 0 0 28px;
		padding: 0;
		list-style: none;
	}
	.grid {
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
	.list li {
		border-top: 1px solid var(--line);
	}
	.list a {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 2px 16px;
		min-height: 48px;
		padding: 8px 0;
	}
	.list .wide {
		display: none;
	}
	.list .stand {
		grid-column: 1 / -1;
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
		.menus {
			display: flex;
			flex-wrap: wrap;
			margin: 0;
		}
		.list a {
			grid-template-columns: minmax(0, 2fr) 150px minmax(0, 1fr) minmax(0, 1fr);
			padding: 4px 10px;
		}
		.list .wide {
			display: block;
		}
		.list .stand {
			grid-column: auto;
		}
	}
	.people {
		list-style: none;
		margin: 0;
		padding: 14px 0 20px;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
		gap: 16px 24px;
	}
	.hint {
		padding: 8px 0 12px;
		font-size: 17px;
	}
</style>
