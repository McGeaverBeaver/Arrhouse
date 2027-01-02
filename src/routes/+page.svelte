<script lang="ts">
	import type { Coming, Found, Peek } from '#lib/types.ts';
	import { fromFound, goTo } from '#lib/found.ts';
	import { toneOf } from '#lib/genres.ts';
	import { PAGES, SECTIONS } from '#lib/home.ts';
	import { arrived, live } from '#lib/live.svelte.ts';
	import { plain } from '#lib/plain.ts';
	import Channel from '#lib/Channel.svelte';
	import NoLibrary from '#lib/NoLibrary.svelte';
	import FavoriteHome from '#lib/FavoriteHome.svelte';
	import Play from '#lib/Play.svelte';
	import Preview from '#lib/Preview.svelte';
	import RequestRow from '#lib/RequestRow.svelte';
	import Reported from '#lib/Reported.svelte';
	import Leaving from '#lib/Leaving.svelte';
	import Row from '#lib/Row.svelte';
	import { SHORT } from '#lib/short.ts';
	import Toast from '#lib/Toast.svelte';
	import ToAsk from '#lib/ToAsk.svelte';
	let { data, form } = $props();
	let going = $state.raw<(typeof data.leaving)[number] | null>(null);
	const popular = arrived(() => data.popular, () => 'popular');
	const forYou = arrived(() => data.forYou, () => 'forYou');
	const genres = arrived(() => data.genres, () => 'genres');
	const showGenres = arrived(() => data.showGenres, () => 'genres');
	let genresOf = $state<'movie' | 'tv'>('movie');
	const tiles = $derived(genresOf === 'tv' ? showGenres.value : genres.value);
	const moving = $derived(data.asked.some((r) => r.status.step > 0 && r.status.step < 4));
	live(() => moving);
	// A new report shows up by itself.
	live(() => (data.admin || data.rights.includes('reports')) && !moving, 60);
	const f = $derived(data.feature);
	/** In the demo, the first movie turns out to be about installing Arrhouse. */
	const bottle = $derived(data.demo && f?.title === 'The Long Tide');
	const empty = $derived(!f && !data.movies.length && !data.episodes.length);

	let coming = $state.raw<Coming | null>(null);
	/** Only the key is kept, so the preview follows along when a request goes in. */
	let pickedKey = $state('');
	/** What the rows of favorites have, as they come in. */
	let mine = $state.raw<Record<string, Found[]>>({});
	const found = $derived([...(f ? [f] : []), ...data.movies, ...data.episodes, ...data.watched, ...(forYou.value?.cards ?? []), ...(popular.value?.cards ?? []), ...Object.values(mine).flat()].find((c) => c.key === pickedKey));

	const pick = (c: Found) => (pickedKey = c.key);

	/** A phone shows one day of the week at a time: the one picked, or else the first with something on it. */
	const FEW = 5;
	let picked = $state('');
	let allOfDay = $state(false);
	const shown = $derived((data.week.find((d) => d.date === picked) ?? data.week.find((d) => d.items.length))?.date);

	const fromComing = (u: Coming): Peek => ({ ...u, more: goTo(u.kind), status: u.play ? { state: 'ready', step: 4, text: SHORT.ready!, percent: null } : undefined });
</script>

{#snippet alert()}
	{#if data.alert}<div class="pad alert"><Reported {...data.alert} /></div>{/if}
{/snippet}

{#snippet toAsk(id: 'forYou' | 'popular', row: { cards: Found[]; more: boolean } | null)}
	<section>
		<ToAsk title={SECTIONS[id]} cards={row?.cards ?? null} href="/browse/{PAGES[id]}" others={row?.more ? id : ''} mixed pick={(key) => (pickedKey = key)} />
	</section>
{/snippet}

{#if f}
	<div class="hero">
		<img src={f.backdrop} alt="" fetchpriority="high" />
		<div class="shade"></div>
		{@render alert()}
		<section class="pad words" aria-label="Newest movie">
			<h2>{f.title}</h2>
			<p class="meta">{f.meta}</p>
			{#if bottle}
				<p class="text whole">A lighthouse keeper on a remote coast finds a message in a bottle, written in her own handwriting:</p>
				<p class="note"><code>docker compose up -d</code></p>
				<p class="text whole">By nightfall, the whole family is streaming.</p>
				<div class="acts"><a class="btn pri" href="https://ca.unraid.net/apps/arrhouse-1qxsz3m0rir9o6" target="_blank" rel="noopener" data-out>Get it on Unraid</a><a class="btn sec" href="https://github.com/McGeaverBeaver/Arrhouse#install" target="_blank" rel="noopener" data-out>Other ways to install</a></div>
			{:else}
				<p class="text">{f.summary}</p>
				<div class="acts"><Play href={f.play} /><a class="btn sec" href={f.href} aria-haspopup="dialog" data-sveltekit-preload-data="off" onclick={(e) => plain(e) && pick(f)}>More about it</a></div>
			{/if}
		</section>
	</div>
{:else}
	{@render alert()}
{/if}

<main class={{ low: !f }}>
	<h1 class="hidden">{data.site.name}</h1>
	{#if empty || !data.matched}
		<section class="pad"><NoLibrary admin={data.admin} connected={data.connected} known={data.known} email={data.user?.email ?? ''} /></section>
	{/if}
	{#each data.order as id (id)}
		{#if id === 'requests' && data.asked.length}
			<section class="pad">
				<h2 class="top"><a href="/requests">Your requests <span class="see">See all<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg></span></a></h2>
				<div class="asked">{#each data.asked as r (r.id)}<RequestRow {r} />{/each}</div>
			</section>
		{:else if id === 'leaving' && data.leaving.length}
			<section><Row title="Leaving soon" cards={data.leaving.map((l) => ({ ...l, meta: l.when, note: l.when, summary: '', backdrop: '' }))} pick={(c) => (going = data.leaving.find((l) => l.key === c.key) ?? null)} /></section>
		{:else if id === 'movies' && data.movies.length}
			<section><Row title="New movies" href="/browse/{PAGES.movies}" cards={data.movies} {pick} /></section>
		{:else if id === 'episodes' && data.episodes.length}
			<section><Row title="New episodes" href="/browse/{PAGES.episodes}" cards={data.episodes} {pick} /></section>
		{:else if id === 'watched' && data.watched.length > 2}
			<section><Row title="Popular here" href="/browse/{PAGES.watched}" cards={data.watched} mixed {pick} /></section>
		{:else if id === 'tv' && data.tv.length}
			<section><Row title="Recorded from TV" href={data.rights.includes('tv') ? '/activity/tv' : ''} cards={data.tv} wide /></section>
		{:else if id === 'week' && (data.calendar || data.weekProblem)}
			<section class="pad">
				<h2 class="line"><a class="cal" href="/calendar">Calendar<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg></a></h2>
				{#if data.weekProblem}<p class="soft">{data.weekProblem}</p>{:else if !data.week.length}<p class="soft">Nothing new this week.</p>{/if}
				{#if data.week.length}<div class="strip phone-only" role="group" aria-label="Days">
					{#each data.week as d (d.date)}
						<button class={{ some: d.items.length }} aria-pressed={d.date === shown} aria-label="{d.name}, {d.date}, {d.items.length || 'nothing'} new" onclick={() => { picked = d.date; allOfDay = false; }}>
							{d.short}<strong>{d.number}</strong>
						</button>
					{/each}
				</div>
				<div class="days">
					{#each data.week as d (d.date)}
						<!-- Empty days are shown too, so people can see that a show skips a week. -->
						<div class={['day', d.date === shown && 'shown', allOfDay && 'all']}>
							<h3>{d.name}<span>{d.date}</span></h3>
							<ul>
								{#each d.items as u, i (i)}
									<li>
										<button aria-haspopup="dialog" onclick={() => (coming = u)}>
											<span class="when">{u.time}{#if u.channel}<span><Channel name={u.channel} logo={u.logo} /></span>{/if}</span>
											<span class="what">
												<strong>{u.title}</strong>
												{#if u.number}<span class="ep">{u.number}{u.episode ? ` · ${u.episode}` : ''}</span>{/if}
												{#if u.kind === 'movie'}<span class="kind">Movie</span>{/if}
												<span class="brief phone-only">{u.kind === 'movie' ? 'Movie · ' : ''}{u.time}{#if u.channel}{' · '}<Channel name={u.channel} logo={u.logo} />{/if}{u.number ? ` · ${u.number}` : ''}</span>
												{#if u.play}<span class="there"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12.5l5 5 10-11" /></svg>{SHORT.ready}</span>{/if}
											</span>
											<svg class="phone-only" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
										</button>
									</li>
								{:else}<li class="soft">Nothing new</li>
								{/each}
							</ul>
							{#if d.items.length > FEW && !allOfDay}<button class="btn sec more phone-only" onclick={() => (allOfDay = true)}>Show all {d.items.length}</button>{/if}
						</div>
					{/each}
				</div>{/if}
			</section>
		{:else if id === 'forYou' && forYou.value?.cards.length}
			{@render toAsk('forYou', forYou.value)}
		{:else if id === 'popular' && data.requests && (!popular.value || popular.value.cards.length)}
			{@render toAsk('popular', popular.value)}
		{:else if (id === 'soonMovies' || id === 'soonShows') && data.requests}
			<FavoriteHome row={{ id, name: SECTIONS[id], mixed: false, ...data[id] }} pick={(key) => (pickedKey = key)} came={(cards) => (mine = { ...mine, [id]: cards })} />
		{:else if id === 'genres' && data.requests && (!genres.value || genres.value.length)}
			<section>
				<Row title={SECTIONS.genres} cards={tiles?.map((g) => ({ ...g, meta: '', note: '', summary: '', poster: '', href: `/browse/${PAGES.popular}?kind=${genresOf}&genre=${g.key}` })) ?? null} wide>
					{#snippet beside()}<span class="kinds">{#each [['movie', 'Movies'], ['tv', 'TV shows']] as const as [k, label] (k)}<button aria-pressed={genresOf === k} onclick={() => (genresOf = k)}>{label}</button>{/each}</span>{/snippet}
					{#snippet tile(g)}
						<span class="genre" style:--tone={toneOf(Number(g.key))}>{#if g.backdrop}<img src={g.backdrop} alt="" loading="lazy" decoding="async" />{/if}<strong>{g.title}</strong></span>
					{/snippet}
				</Row>
			</section>
		{:else if id.startsWith('fav')}
			{const row = $derived(data.favorites.find((r) => r.id === id))}
			{#if row}<FavoriteHome {row} pick={(key) => (pickedKey = key)} came={(cards) => (mine = { ...mine, [row.id]: cards })} />{/if}
		{/if}
	{/each}
</main>

<Preview bind:peek={() => (coming ? fromComing(coming) : found ? fromFound(found) : null), () => { coming = null; pickedKey = ''; }} />
{#if going}<Leaving at={going.key} cover={going.poster} line={going.line.split(' · ').slice(1).join(' · ')} days={going.days} onclose={() => (going = null)} />{/if}
<Toast {form} />

<style>
	.kinds {
		display: flex;
		gap: 4px;
		margin-left: 14px;
	}
	.kinds button {
		min-height: 44px;
		padding: 0 14px;
		border-radius: 22px;
		font-weight: 600;
		color: var(--soft);
	}
	.kinds [aria-pressed='true'] {
		background: var(--card2);
		color: var(--ink);
	}
	.hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	/* The picture starts behind the header. */
	.hero {
		position: relative;
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		min-height: min(78svh, 620px);
		margin-top: calc(-1 * var(--head));
		overflow: hidden;
	}
	.hero img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: 50% 20%;
	}
	.shade {
		position: absolute;
		inset: 0 0 -1px;
		background:
			linear-gradient(to top, var(--bg) 4%, rgb(17 17 19 / 0.82) 30%, transparent 68%),
			var(--under-menu);
	}
	.alert {
		position: relative;
		padding-top: 8px;
	}
	/* The picture grows with it, so the words stay clear of it. */
	.hero .alert {
		margin-bottom: auto;
		padding-block: calc(var(--head) + 8px) 28px;
	}
	.words {
		position: relative;
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding-bottom: 12px;
	}
	.hero h2 {
		max-width: 14ch;
		font-size: clamp(40px, 5.4vw, 76px);
		line-height: 0.98;
		letter-spacing: -0.035em;
		overflow-wrap: anywhere;
	}
	.meta {
		font-size: 15px;
		font-weight: 500;
	}
	.text {
		max-width: 56ch;
		color: #d9d9d6;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
	}
	.whole {
		display: block;
	}
	/* What was in the bottle, as if somebody types it. */
	.note {
		width: fit-content;
		padding: 10px 14px;
		border-radius: 8px;
		background: rgb(17 17 19 / 0.8);
	}
	.note code {
		padding: 0;
		border-radius: 0;
		background: none;
		color: var(--acc);
		font-size: 16px;
		display: block;
		width: 20ch;
		overflow: hidden;
		border-right: 0.55ch solid var(--acc);
		white-space: nowrap;
		box-sizing: content-box;
	}
	@media (prefers-reduced-motion: no-preference) {
		.note code {
			animation: typed 1.6s steps(20) 0.7s backwards, waits 1.1s steps(1) 2.3s infinite;
		}
		@keyframes typed {
			from {
				width: 0;
			}
		}
		@keyframes waits {
			50% {
				border-color: transparent;
			}
		}
	}
	.hero .acts {
		margin-top: 8px;
	}
	main {
		display: flex;
		flex-direction: column;
		gap: 36px;
		padding-top: 28px;
	}
	.top a {
		min-height: 44px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		border-radius: 8px;
	}
	.see {
		font-size: 16px;
		font-weight: 600;
		letter-spacing: 0;
		color: var(--soft);
		text-decoration: underline;
		text-decoration-color: var(--line);
		text-underline-offset: 5px;
	}
	.see svg {
		display: none;
	}
	.asked {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
		gap: 0 32px;
	}
	/* The picture in one colour, so the names read the same on all of them. */
	.genre {
		position: relative;
		display: grid;
		place-items: center;
		aspect-ratio: 16 / 9;
		border-radius: 8px;
		overflow: hidden;
		isolation: isolate;
		background: var(--tone);
	}
	.genre img {
		position: absolute;
		inset: 0;
		z-index: -1;
		width: 100%;
		height: 100%;
		object-fit: cover;
		filter: grayscale(1) contrast(1.1) brightness(1.7);
		mix-blend-mode: multiply;
	}
	.genre::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		background: rgb(17 17 19 / 0.22);
	}
	.genre strong {
		padding: 0 14px;
		font-size: 21px;
		line-height: 1.15;
		font-weight: 700;
		text-align: center;
		color: #fff;
		text-shadow: 0 1px 10px rgb(0 0 0 / 0.55);
	}
	.line {
		padding-bottom: 12px;
	}
	.cal {
		min-height: 44px;
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.cal svg {
		color: var(--soft);
	}
	@media (hover: hover) {
		.cal:hover svg {
			color: var(--acc);
			translate: 3px 0;
		}
	}
	.days {
		display: grid;
		gap: 22px;
	}
	.day h3 {
		display: flex;
		flex-wrap: wrap;
		gap: 0 8px;
		padding-bottom: 10px;
		font-size: 16px;
	}
	.day h3 span {
		font-weight: 400;
		color: var(--soft);
	}
	.day ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 2px;
		border-radius: 8px;
		overflow: hidden;
	}
	.day li button {
		width: 100%;
		height: 100%;
		display: grid;
		grid-template-columns: 92px minmax(0, 1fr);
		gap: 4px 14px;
		align-content: start;
		padding: 13px 14px;
		text-align: left;
		line-height: 1.3;
		overflow-wrap: anywhere;
		background: var(--card);
	}
	.day li button:focus-visible {
		outline-offset: -3px;
	}
	.when {
		font-size: 14px;
		font-weight: 600;
	}
	.when span,
	.ep,
	.kind {
		display: block;
		font-size: 14px;
		font-weight: 400;
		color: var(--soft);
	}
	.what strong {
		font-weight: 600;
	}
	.ep {
		margin-top: 2px;
		color: #d0d0cd;
	}
	.kind {
		margin-top: 2px;
	}
	.there {
		display: flex;
		align-items: center;
		gap: 5px;
		margin-top: 6px;
		font-size: 14px;
		font-weight: 600;
		color: var(--good);
	}
	@media (max-width: 899px) {
		.strip {
			display: grid;
			grid-template-columns: repeat(7, minmax(0, 1fr));
			gap: 5px;
			padding-bottom: 20px;
		}
		.strip button {
			position: relative;
			min-height: 68px;
			padding-bottom: 8px;
			border-radius: 10px;
			font-size: 13px;
			font-weight: 500;
			color: var(--soft);
		}
		.strip strong {
			display: block;
			font-size: 19px;
			line-height: 1.2;
			font-weight: 600;
		}
		.strip .some {
			background: var(--card2);
			color: var(--ink);
		}
		.strip .some::after {
			content: '';
			position: absolute;
			bottom: 7px;
			left: calc(50% - 3px);
			width: 6px;
			height: 6px;
			border-radius: 50%;
			background: var(--acc);
		}
		.strip [aria-pressed='true'] {
			background: var(--ink);
			color: var(--bg);
		}
		.day:not(.shown),
		.day:not(.all) li:nth-child(n + 6),
		.when,
		.ep,
		.kind {
			display: none;
		}
		.day h3 {
			font-size: 17px;
		}
		.day li button {
			display: flex;
			align-items: center;
			gap: 12px;
			min-height: 64px;
			padding: 10px 12px 10px 14px;
		}
		.what {
			flex: 1;
			min-width: 0;
		}
		.what strong {
			font-size: 17px;
		}
		.brief {
			display: block;
			margin-top: 2px;
			font-size: 15px;
			color: #d0d0cd;
		}
		.there {
			margin-top: 4px;
			font-size: 15px;
		}
		.day button > svg {
			flex: none;
			color: var(--soft);
		}
		.more {
			width: 100%;
			margin-top: 10px;
		}
	}
	@media (min-width: 900px) {
		.hero {
			min-height: clamp(520px, 80vh, 860px);
		}
		.shade {
			background:
				linear-gradient(to top, var(--bg) 0, transparent 42%), var(--under-menu),
				linear-gradient(to right, rgb(17 17 19 / 0.86), rgb(17 17 19 / 0.4) 38%, rgb(17 17 19 / 0.29) 44%, rgb(17 17 19 / 0.17) 51%, rgb(17 17 19 / 0.07) 58%, rgb(17 17 19 / 0.02) 65%, transparent 72%);
		}
		/* On a wide screen the far end is easy to miss, so it sits next to the words. */
		.top a {
			width: fit-content;
			gap: 16px;
		}
		.see {
			display: inline-flex;
			align-items: center;
			gap: 4px;
			padding: 6px 10px 6px 14px;
			border-radius: 999px;
			background: var(--card2);
			color: var(--ink);
			font-size: 15px;
			line-height: 1.3;
			text-decoration: none;
		}
		.see svg {
			display: block;
			color: var(--acc);
		}
		.words {
			gap: 14px;
			padding-bottom: 28px;
		}
		.text {
			font-size: 18px;
		}
		main {
			gap: 52px;
			padding-top: 32px;
		}
		.days {
			grid-template-columns: repeat(4, minmax(0, 1fr));
			gap: 28px 12px;
		}
		.day li button {
			display: flex;
			flex-direction: column;
			gap: 8px;
		}
		.when {
			display: flex;
			flex-wrap: wrap;
			justify-content: space-between;
			gap: 0 10px;
			width: 100%;
		}
	}
	@media (min-width: 1200px) {
		.days {
			grid-template-columns: repeat(7, minmax(0, 1fr));
		}
	}
	@media (hover: hover) {
		.day li button:hover {
			background: var(--line);
		}
	}
	@media (min-width: 900px) and (hover: hover) {
		.top a:hover .see {
			background: var(--line);
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		.hero img {
			animation: settle 1.2s cubic-bezier(0.2, 0.7, 0.2, 1);
		}
		@keyframes settle {
			from {
				opacity: 0;
				transform: scale(1.04);
			}
		}
	}
</style>
