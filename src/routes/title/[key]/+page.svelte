<script lang="ts">
	import type { Component } from 'svelte';
	import type { Status } from '#lib/types.ts';
	import { out } from '#lib/phone.svelte.ts';
	import Ask from '#lib/Ask.svelte';
	import AskSeasons from '#lib/AskSeasons.svelte';
	import AskEpisodes from '#lib/AskEpisodes.svelte';
	import Back from '#lib/Back.svelte';
	import Bell from '#lib/Bell.svelte';
	import { page } from '$app/state';
	import { keep } from '#lib/keep.ts';
	import { arrived, live } from '#lib/live.svelte.ts';
	import { mayManage } from '#lib/rights.ts';
	import Few from '#lib/Few.svelte';
	import Play from '#lib/Play.svelte';
	import Remind from '#lib/Remind.svelte';
	import Remove from '#lib/Remove.svelte';
	import Running from '#lib/Running.svelte';
	import StatusLine from '#lib/StatusLine.svelte';
	import Leaving from '#lib/Leaving.svelte';
	import Steps from '#lib/Steps.svelte';
	import Tell from '#lib/Tell.svelte';
	import Trailer from '#lib/Trailer.svelte';
	import Toast from '#lib/Toast.svelte';
	import Who from '#lib/Who.svelte';
	import { fromFound } from '#lib/found.ts';
	import Preview from '#lib/Preview.svelte';
	import Series from '#lib/Series.svelte';
	import ToAsk from '#lib/ToAsk.svelte';
	let { data, form } = $props();
	/** The title whose whole cast shows. */
	let whole = $state('');
	const FEW = 8;
	/** What came of the bell. */
	let heard = $state('');
	const later = arrived(() => data.more, () => data.item.key);
	const more = $derived(later.value);
	/** In place of the genre in the line under the title. */
	const genres = $derived(more?.genres.length ? more.genres : data.genres);
	const facts = $derived((more?.meta || data.item.meta).split(' · '));
	const rotten = arrived(() => data.rotten, () => data.item.key);
	const ratings = $derived([...data.imdb, ...(rotten.value ?? [])]);
	const series = arrived(() => data.series, () => data.item.key);
	const like = arrived(() => data.like, () => data.item.key);
	const missing = $derived(series.value?.cards.some((c) => c.request) ?? false);
	/** The movies of the series are in a row of their own. */
	const others = $derived(like.value?.filter((c) => !series.value?.cards.some((s) => s.key === c.key)) ?? null);
	let going = $state(false);
	let pickedKey = $state('');
	const picked = $derived([...(series.value?.cards ?? []), ...(others ?? [])].find((c) => c.key === pickedKey));
	const moving = (step: number) => step > 0 && step < 4;
	live(() => moving(data.status.step) || (more?.seasons.some((s) => moving(s.status?.step ?? 0)) ?? false));
	const t = $derived(data.item);
	const run = $derived(more?.run || data.run);
	const may = $derived(mayManage(data.rights, data.show ? 'tv' : 'movie') && !data.request);
	/** The address says it, so it stays after a reload. What isn't in the library has only this. */
	const managing = $derived(may && (data.only || page.url.searchParams.has('manage')));
	let Mode = $state.raw<Component<{ at: string }>>();
	let stuck = $state(false);
	$effect(() => {
		// Nobody else ever loads it.
		if (managing && !Mode) void import('#lib/ManageMode.svelte').then((m) => (Mode = m.default), again);
	});
	/** Mostly the site was updated since this page was opened, and a fresh page helps. Once, because anything else would go on without end. */
	function again() {
		try {
			if (Date.now() - Number(sessionStorage.getItem('manage-again')) > 60_000) {
				sessionStorage.setItem('manage-again', String(Date.now()));
				return location.reload();
			}
		} catch {
			// Nothing can be kept here, so it isn't tried by itself.
		}
		stuck = true;
	}
	/** The words IMDb asks for. */
	const CREDIT = 'Information courtesy of IMDb (https://www.imdb.com). Used with permission.';
	/** The season whose episodes show. */
	let shown = $state(-1);
	$effect(() => {
		if (form?.ok) shown = -1;
	});
	/** Says for how long, when it's their own. */
	function late(status: Status): Status {
		const waits = data.cancel.find((c) => c.waits)?.waits;
		return waits && status.state === 'waiting' ? { ...status, text: `${status.text} for ${waits.days}` } : status;
	}
	const episodes = (n: number) => `${n} ${n === 1 ? 'episode' : 'episodes'}`;
</script>

{#snippet tick()}<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.500 4.500 4.500L19 7.500" /></svg>{/snippet}
{#snippet sliders()}<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.600" /><circle cx="8" cy="17" r="2.600" /></svg>{/snippet}

{#snippet cancels(started?: boolean)}
	{const list = $derived(data.cancel.filter((c) => started === undefined || c.started === started))}
	{#each list as c (c.id)}
		{const what = $derived(c.part && list.length > 1 ? `Cancel ${c.part.toLowerCase()}` : 'Cancel request')}
		{#if c.waits}<Remind id={c.id} title={c.part && list.length > 1 ? `${t.title}, ${c.part.toLowerCase()}` : t.title} waits={c.waits} />{/if}
		<form method="POST" action="?/cancel" {@attach keep}>
			<input type="hidden" name="id" value={c.id} />
			{#if c.started}<Remove title={t.title} {what} ask="Stop and cancel" words />{:else}<button class="txt">{what}</button>{/if}
		</form>
	{/each}
{/snippet}

<svelte:head><title>{t.title} – {data.site.name}</title></svelte:head>

{#if t.backdrop}<div class={['art', managing && 'short']} aria-hidden="true"><img src={t.backdrop} alt="" fetchpriority="high" /><div></div></div>{/if}

<main>
	<Back />
	<div class={['pad about', t.backdrop && 'low', managing && 'managed']}>
		<h1>{t.title}</h1>
		<div class="line"><p class="soft">{#each facts as fact, i (i)}{i ? ' · ' : ''}{#if genres.length && fact === data.genre}{#each genres as g, n (g.href)}{n ? ' · ' : ''}<a class="genre" href={g.href} data-sveltekit-preload-data="off">{g.name}</a>{/each}{:else}{fact}{/if}{/each}</p>{#if run}<Running {run} />{/if}</div>
		{#if !managing}
		{#if ratings.length}
			<p class="ratings">
				{#each ratings as r (r.name)}
					{#if r.href}<a href={r.href} target="_blank" rel="noopener noreferrer" title={r.name === 'IMDb' ? CREDIT : undefined}>{r.name} <b>{r.value}</b></a>{:else}<span>{r.name} <b>{r.value}</b></span>{/if}
				{/each}
			</p>
		{/if}
		{#if t.summary}<p class="long">{t.summary}</p>{/if}
		{#if more?.streams.length}<div class="streams"><span class="soft">Streaming on</span>{#each more.streams as s (s.name)}{#if s.logo}<img src={s.logo} alt={s.name} title={s.name} width="42" height="42" />{:else}<b>{s.name}</b>{/if}{/each}<small>JustWatch</small></div>{/if}
		{#if data.play || data.status.step === 0}<div class="stands"><StatusLine status={data.status} pop />{#if data.leaves}<button class="leaves" aria-haspopup="dialog" onclick={() => (going = true)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 7v5l3.500 2M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0" /></svg>{data.leaves.when}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg></button>{/if}</div>{/if}
		{#if going && data.leaves}<Leaving at={data.item.key} cover={t.poster} line={data.leaves.line.split(' · ').slice(1).join(' · ')} days={data.leaves.days} onclose={() => (going = false)} />{/if}
		{#if data.note}<p class="warn">{data.note}</p>{/if}
		{/if}
		<div class="acts">
			{#if managing}
				<a class="btn pri" href={data.only ? '/library' : page.url.pathname} data-sveltekit-preload-data="off" data-sveltekit-replacestate={data.only ? undefined : ''} data-sveltekit-reset="false">{@render tick()}Done</a>
			{:else}
			{#if data.play}<Play href={data.play} big />{/if}
			{#if data.request && data.show}{#key data.request}<AskSeasons title={data.request} name={t.title} sheet words={more && !more.seasons.every((s) => s.canRequest) ? 'Request the rest' : 'Request'} />{/key}
			{:else if data.request}<Ask title={data.request} name={t.title} big />
			{:else if more?.request}{#key more.request}<AskSeasons title={more.request} name={t.title} sheet words="Request the rest" kind="sec" />{/key}{/if}
			{#if series.value && missing}{#key data.item.key}<Series of={series.value.place} big />{/key}{/if}
			{#if more?.trailers.length}<Trailer keys={more.trailers} title={t.title} label="Watch the trailer" big />
			{:else}<a class="btn sec big" href={data.trailer} target="_blank" rel="noreferrer">Find a trailer</a>{/if}
			{#if data.bell !== null}{#key data.slug}<Bell title={data.slug} name={t.title} on={data.bell} bind:note={heard} />{/key}{/if}
			{#if may}<a class="btn sec big" href="?manage" aria-label="Manage {data.show ? 'show' : 'movie'}: {t.title}" data-sveltekit-preload-data="off" data-sveltekit-replacestate data-sveltekit-reset="false">{@render sliders()}Manage {data.show ? 'show' : 'movie'}</a>{/if}
			{#if data.canReport}{#key page.params.key}<Tell title={t.title} show={data.show} seasons={more?.seasons.filter((s) => s.url) ?? []} {form} />{/key}{/if}
			{/if}
		</div>
		{#if heard && !managing}<p class="soft" role="status">{heard}</p>{/if}
		{#if data.reported && !managing}<p class="soft">You reported a problem. It’s being looked at.</p>{/if}
	</div>
	{#if managing}
		{#if Mode}{#key page.params.key}<Mode at={page.params.key!} />{/key}
		{:else if stuck}<div class="pad stack stuck"><p class="warn" role="alert">This can’t be loaded right now.</p><div><button class="btn sec" onclick={() => location.reload()}>Try again</button></div></div>
		{:else}<p class="pad soft" role="status">One moment…</p>{/if}
	{:else}
	{#if data.status.step > 0}
		<section class="pad progress" aria-label="Progress">
			<div class="panel stack">
				<Steps status={data.status} />
				{#each data.parts as p (p.started)}
					<div class="where part">
						<div class="stack-s"><StatusLine status={p.started ? p.status : late(p.status)} /><span class="soft">Requested by {p.asked}</span></div>
						{@render cancels(p.started)}
					</div>
				{:else}
					<div class="where">
						<div class="stack-s"><StatusLine status={late(data.status)} />{#if data.asked}<span class="soft">Requested by {data.asked}</span>{/if}</div>
						{@render cancels()}
					</div>
				{/each}
			</div>
		</section>
	{/if}
	{#if series.value}<section class="shelf"><ToAsk title={series.value.place.name} href="/series/{series.value.place.id}" cards={series.value.cards} dated pick={(key) => (pickedKey = key)} /></section>{/if}
	{#if more && (more.cast.length || more.made.length || more.seasons.length)}
			<div class={['pad cols', !more.seasons.length && 'one']}>
				{#if more.seasons.length}
					<section>
						<h2>Seasons</h2>
						{#if more.asked && data.status.step === 0}<div class="where"><p class="soft">Requested by {more.asked}</p>{@render cancels()}</div>{/if}
						{#each more.seasons as s (s.number + s.url)}
							<div class="sea">
								<div class="stack-s">
									<h3>{s.name}</h3>
									{#if s.pick}<Few n={s.episodes} of={s.name} open={shown === s.number} press={() => (shown = shown === s.number ? -1 : s.number)} />
									{:else}<span class="soft">{episodes(s.episodes)}</span>{/if}
									{#if s.status}<StatusLine status={s.status} />{/if}
								</div>
								{#if s.url}<a class="btn sec" {...out(data.plexApp ? 'plex' : '', s.url)} aria-label="Open {s.name} in {data.server}">Open in {data.server}</a>
								{:else if s.canRequest}<Ask title={more.request} name={`${t.title}, ${s.name}`} season={s.number} kind="sec" />{/if}
								{#if s.pick && shown === s.number}<AskEpisodes title={more.single} name={`${t.title}, ${s.name}`} season={s.number} done={s.canRequest} />{/if}
							</div>
						{/each}
					</section>
				{/if}
				{#if more.cast.length || more.made.length}
					<div class="people">
						{#each [['Cast', more.cast], ['Made by', more.made]] as const as [name, list] (name)}
							{#if list.length}
								<section>
									<h2>{name}</h2>
									<ul>{#each name === 'Cast' && whole !== t.key ? list.slice(0, FEW) : list as who, i (i)}<li><Who {who} /></li>{/each}</ul>
									{#if name === 'Cast' && list.length > FEW}<button class="btn sec every" aria-expanded={whole === t.key} onclick={() => (whole = whole === t.key ? '' : t.key)}>{whole === t.key ? 'Show fewer' : `Show all ${list.length}`}</button>{/if}
								</section>
							{/if}
						{/each}
					</div>
				{/if}
			</div>
	{/if}
	{#if others?.length}<section class="shelf"><ToAsk title="More like this" cards={others} dated pick={(key) => (pickedKey = key)} /></section>{/if}
	{/if}
</main>
<Preview bind:peek={() => (picked ? fromFound(picked) : null), () => (pickedKey = '')} />
<Toast {form} />

<style>
	/* Easy to press, without making the line taller. */
	.genre {
		margin: -12px 0;
		padding: 12px 0;
		color: var(--ink);
		text-decoration: underline;
		text-decoration-color: #6b6b72;
		text-underline-offset: 4px;
	}
	.every {
		margin-top: 18px;
	}
	.stands {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 18px;
	}
	.leaves {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		min-height: 44px;
		padding: 0 14px;
		border: 0;
		border-radius: 22px;
		background: color-mix(in srgb, var(--acc) 18%, transparent);
		color: var(--acc);
		font: inherit;
		font-size: 15px;
		font-weight: 600;
		cursor: pointer;
	}
	/* Above the picture behind the title. */
	.stuck {
		position: relative;
	}
	.art {
		position: absolute;
		inset: 0 0 auto;
		height: 430px;
	}
	.art img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.art div {
		position: absolute;
		inset: 0 0 -2px;
		background: linear-gradient(to top, #111113 4%, rgba(17, 17, 19, 0.8) 26%, rgba(17, 17, 19, 0) 58%);
	}
	.about {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 14px;
		padding-top: 90px;
		font-size: 17px;
	}
	.low {
		padding-top: 320px;
	}
	/* The seasons and settings come sooner. */
	.art.short {
		height: 260px;
	}
	.low.managed {
		padding-top: 130px;
	}
	.managed h1 {
		font-size: clamp(32px, 4vw, 48px);
	}
	h1 {
		font-size: clamp(42px, 5.4vw, 76px);
		line-height: 1;
		max-width: 100%;
		overflow-wrap: anywhere;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 14px;
	}
	.long {
		font-size: 18px;
	}
	.shelf {
		position: relative;
		z-index: 1;
		margin-top: 36px;
	}
	.progress {
		position: relative;
		z-index: 1;
		margin-top: 32px;
	}
	.progress .panel {
		max-width: 820px;
	}
	.where {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 4px 20px;
	}
	.part + .part {
		padding-top: 16px;
		border-top: 1px solid var(--line);
	}
	.stack-s {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
		flex: 1 1 200px;
	}
	.cols {
		position: relative;
		z-index: 1;
		display: grid;
		gap: 36px;
		margin-top: 36px;
	}
	.cols h2 {
		margin-bottom: 10px;
	}
	.sea {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-wrap: wrap;
		min-height: 72px;
		padding: 12px 0;
	}
	.sea + .sea {
		border-top: 1px solid var(--line);
	}
	.people {
		display: grid;
		align-content: start;
		gap: 36px;
	}
	ul {
		list-style: none;
		margin: 18px 0 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px 14px;
	}
	.streams {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 10px;
	}
	.streams img {
		border-radius: 10px;
	}
	.streams b {
		padding: 9px 14px;
		border-radius: 10px;
		background: var(--card2);
		font-size: 15px;
	}
	.streams small {
		font-size: 13px;
		color: var(--soft);
	}
	.ratings {
		display: flex;
		flex-wrap: wrap;
		gap: 0 20px;
		margin: -10px 0 0;
		font-size: 15px;
		color: var(--soft);
	}
	.ratings > * {
		padding: 4px 0;
		color: inherit;
		text-decoration: none;
	}
	.ratings b {
		margin-left: 3px;
		font-size: 17px;
		font-weight: 700;
		color: var(--ink);
	}
	@media (hover: hover) {
		.ratings a:hover {
			text-decoration: underline;
		}
	}
	@media (min-width: 900px) {
		.art {
			height: 700px;
		}
		.art div {
			background:
				linear-gradient(to top, #111113 0, rgba(17, 17, 19, 0) 40%), var(--under-menu),
				linear-gradient(to right, rgba(17, 17, 19, 0.92) 0, rgba(17, 17, 19, 0.72) 36%, rgba(17, 17, 19, 0) 64%);
		}
		.art.short {
			height: 400px;
		}
		.about {
			padding-top: 40px;
			gap: 18px;
			justify-content: flex-end;
		}
		.low {
			padding-top: 72px;
			min-height: 470px;
		}
		.low.managed {
			padding-top: 24px;
			min-height: 0;
		}
		.about > * {
			max-width: 600px;
		}
		.cols {
			grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
			gap: 72px;
			margin-top: 44px;
		}
		.one {
			grid-template-columns: minmax(0, 1fr);
		}
		/* Close together, also on a wide screen. */
		.one .people {
			grid-template-columns: minmax(0, 860px) minmax(0, 300px);
			gap: 72px;
		}
		.one .people > :first-child ul {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
		.one .people > :last-child:not(:first-child) ul {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
