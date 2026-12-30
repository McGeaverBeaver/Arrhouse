<script lang="ts">
	import { out } from '#lib/phone.svelte.ts';
	import { afterNavigate } from '$app/navigation';
	import Ask from '#lib/Ask.svelte';
	import { page } from '$app/state';
	import { keep } from '#lib/keep.ts';
	import { arrived, live } from '#lib/live.svelte.ts';
	import Manage from '#lib/Manage.svelte';
	import Play from '#lib/Play.svelte';
	import StatusLine from '#lib/StatusLine.svelte';
	import Steps from '#lib/Steps.svelte';
	import Tell from '#lib/Tell.svelte';
	import Toast from '#lib/Toast.svelte';
	let { data, form } = $props();
	const later = arrived(() => data.more, () => data.item.key);
	const more = $derived(later.value);
	const rotten = arrived(() => data.rotten, () => data.item.key);
	const ratings = $derived([...data.imdb, ...(rotten.value ?? [])]);
	const moving = (step: number) => step > 0 && step < 4;
	live(() => moving(data.status.step) || (more?.seasons.some((s) => moving(s.status?.step ?? 0)) ?? false));
	const t = $derived(data.item);
	const initials = (name: string) => name.split(' ').filter(Boolean).map((w) => w[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join('');
	/** The words IMDb asks for. */
	const CREDIT = 'Information courtesy of IMDb (https://www.imdb.com). Used with permission.';
	const FAME = { star: 'Top star', trending: 'Trending now' };
	const episodes = (n: number) => `${n} ${n === 1 ? 'episode' : 'episodes'}`;

	let cameFromHere = $state(false);
	afterNavigate(({ from }) => {
		if (from) cameFromHere = true;
	});
	function back(e: MouseEvent) {
		if (!cameFromHere) return;
		e.preventDefault();
		history.back();
	}
</script>

<svelte:head><title>{t.title} – {data.site.name}</title></svelte:head>

{#if t.backdrop}<div class="art" aria-hidden="true"><img src={t.backdrop} alt="" fetchpriority="high" /><div></div></div>{/if}

<main>
	<div class="back">
		<a href="/" onclick={back}>
			<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>Back
		</a>
		<a class="phone-only find" href="/search" aria-label="Search">
			<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.500 15.500 5 5" /></svg>
		</a>
	</div>
	<div class={['pad about', t.backdrop && 'low']}>
		<h1>{t.title}</h1>
		<p class="soft">{more?.meta || t.meta}</p>
		{#if ratings.length}
			<p class="ratings">
				{#each ratings as r (r.name)}
					{#if r.href}<a href={r.href} target="_blank" rel="noopener noreferrer" title={r.name === 'IMDb' ? CREDIT : undefined}>{r.name} <b>{r.value}</b></a>{:else}<span>{r.name} <b>{r.value}</b></span>{/if}
				{/each}
			</p>
		{/if}
		{#if t.summary}<p class="long">{t.summary}</p>{/if}
		{#if data.play || data.status.step === 0}<StatusLine status={data.status} />{/if}
		{#if data.note}<p class="warn">{data.note}</p>{/if}
		<div class="acts">
			{#if data.play}<Play href={data.play} big />{/if}
			{#if data.request}<Ask title={data.request} name={t.title} label={(more?.seasons.length ?? 0) > 1 ? (more?.seasons.every((s) => s.canRequest) ? 'Request all seasons' : 'Request the rest') : 'Request'} big />
			{:else if more?.request}<Ask title={more.request} name={t.title} label="Request the rest" kind="sec" big />{/if}
			<a class="btn sec big" href={more?.trailer || data.trailer} target="_blank" rel="noreferrer">{more?.trailer ? 'Watch the trailer' : 'Find a trailer'}</a>
			{#if data.library && !data.request}{#key page.params.key}<Manage at={page.params.key!} title={t.title} big />{/key}{/if}
			{#if data.canReport}{#key page.params.key}<Tell title={t.title} show={data.show} seasons={more?.seasons.filter((s) => s.url) ?? []} {form} />{/key}{/if}
		</div>
		{#if data.reported}<p class="soft">You reported a problem. It’s being looked at.</p>{/if}
	</div>
	{#if data.status.step > 0}
		<section class="pad progress" aria-label="Progress">
			<div class="panel stack">
				<Steps status={data.status} />
				<div class="where">
					<div class="stack-s"><StatusLine status={data.status} />{#if data.asked}<span class="soft">Requested by {data.asked}</span>{/if}</div>
					{#if data.cancel}
						<form method="POST" action="?/cancel" {@attach keep}><input type="hidden" name="id" value={data.cancel} /><button class="txt">Cancel request</button></form>
					{/if}
				</div>
			</div>
		</section>
	{/if}
	{#if more && (more.cast.length || more.seasons.length)}
			<div class={['pad cols', (!more.seasons.length || !more.cast.length) && 'one']}>
				{#if more.seasons.length}
					<section>
						<h2>Seasons</h2>
						{#if more.asked && data.status.step === 0}<p class="soft">Requested by {more.asked}</p>{/if}
						{#each more.seasons as s (s.number + s.url)}
							<div class="sea">
								<div class="stack-s">
									<h3>{s.name}</h3><span class="soft">{episodes(s.episodes)}</span>
									{#if s.status}<StatusLine status={s.status} />{/if}
								</div>
								{#if s.url}<a class="btn sec" {...out(data.plexApp ? 'plex' : '', s.url)} aria-label="Open {s.name} in {data.server}">Open in {data.server}</a>
								{:else if s.canRequest}<Ask title={more.request} name={`${t.title}, ${s.name}`} season={s.number} kind="sec" />{/if}
							</div>
						{/each}
					</section>
				{/if}
				{#if more.cast.length}
					<section>
						<h2>Cast</h2>
						<ul>
							{#each more.cast as c, i (i)}
								<li>
									<span class="who">
										<span class="face" aria-hidden="true">{initials(c.name)}{#if c.photo}<span class="photo" style:background-image="url({c.photo})"></span>{/if}</span>
										{#if c.fame}
											<span class={['mark', c.fame]} role="img" aria-label={FAME[c.fame]} title={FAME[c.fame]}>
												{#if c.fame === 'star'}<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.800l3.100 6.700 7.300.9-5.400 5 1.400 7.200L12 18l-6.400 3.600L7 14.400l-5.400-5 7.300-.9z" /></svg>
												{:else}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l6-6 4 4 8-9M14.500 6H21v6.500" /></svg>{/if}
											</span>
										{/if}
									</span>
									<span><strong>{c.name}</strong>{#if c.role}<span class="soft">{c.role}</span>{/if}</span>
								</li>
							{/each}
						</ul>
					</section>
				{/if}
			</div>
	{/if}
</main>
<Toast {form} />

<style>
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
	.back {
		position: absolute;
		z-index: 4;
		top: calc(16px + var(--top));
		inset-inline: max(16px, var(--edge));
		display: flex;
		justify-content: space-between;
	}
	.back a {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		padding: 0 18px 0 12px;
		border-radius: 24px;
		background: var(--bg);
		font-weight: 600;
	}
	.back .find {
		width: 44px;
		padding: 0;
		justify-content: center;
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
	h1 {
		font-size: clamp(42px, 5.4vw, 76px);
		line-height: 1;
		max-width: 100%;
		overflow-wrap: anywhere;
	}
	.long {
		font-size: 18px;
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
		min-height: 72px;
		padding: 12px 0;
	}
	.sea + .sea {
		border-top: 1px solid var(--line);
	}
	ul {
		list-style: none;
		margin: 18px 0 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px 14px;
	}
	li {
		display: flex;
		align-items: center;
		gap: 12px;
		line-height: 1.25;
		min-width: 0;
	}
	li > span:last-child {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	li strong {
		display: block;
		font-weight: 600;
	}
	li .soft {
		font-size: 14px;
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
	.who {
		flex: none;
		position: relative;
	}
	.mark {
		position: absolute;
		right: -5px;
		bottom: -4px;
		box-sizing: border-box;
		width: 24px;
		height: 24px;
		border: 3px solid var(--bg);
		border-radius: 50%;
		display: grid;
		place-items: center;
	}
	.mark svg {
		width: 12px;
		height: 12px;
	}
	.star {
		background: #f5c542;
		color: #2b1d00;
	}
	.trending {
		background: #7fdca4;
		color: #06301a;
	}
	.face {
		flex: none;
		width: 48px;
		height: 48px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		font-size: 15px;
		font-weight: 600;
		background: var(--card2);
		color: var(--soft);
		position: relative;
		overflow: hidden;
	}
	/* Over the initials. A background, because browsers mark an <img> that can't load, and that would cover them. */
	.photo {
		position: absolute;
		inset: 0;
		background: 50% 20% / cover no-repeat;
	}
	@media (min-width: 900px) {
		.face {
			width: 56px;
			height: 56px;
		}
		.mark {
			width: 27px;
			height: 27px;
		}
		.mark svg {
			width: 14px;
			height: 14px;
		}
		.art {
			height: 700px;
		}
		.art div {
			background:
				linear-gradient(to top, #111113 0, rgba(17, 17, 19, 0) 40%), var(--under-menu),
				linear-gradient(to right, rgba(17, 17, 19, 0.92) 0, rgba(17, 17, 19, 0.72) 36%, rgba(17, 17, 19, 0) 64%);
		}
		.back .find {
			display: none;
		}
		.back {
			position: relative;
			inset: auto;
			display: flex;
			padding: 8px var(--side) 0;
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
		.one ul {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}
</style>
