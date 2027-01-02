<script lang="ts">
	import { goto, snapshot } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import Back from '#lib/Back.svelte';
	import Channel from '#lib/Channel.svelte';
	import { goTo } from '#lib/found.ts';
	import { live } from '#lib/live.svelte.ts';
	import Poster from '#lib/Poster.svelte';
	import Preview from '#lib/Preview.svelte';
	import { SHORT } from '#lib/short.ts';
	import type { Coming, Peek } from '#lib/types.ts';
	let { data } = $props();
	const KINDS = [['all', 'All'], ['show', 'TV shows'], ['movie', 'Movies']] as const;
	let kind = $state<(typeof KINDS)[number][0]>('all');
	/** The day that was pressed, which counts for the month it is in. */
	let picked = $state({ offset: 0, date: '' });
	let coming = $state.raw<Coming | null>(null);
	// Somebody may leave it open for days.
	live(() => data.busy !== '' || !data.offset, () => (data.busy ? 3 : 600));
	const days = $derived(data.days.map((d) => ({ ...d, items: d.items.filter((u) => kind === 'all' || u.kind === kind) })));
	const mine = $derived(days.filter((d) => !d.out));
	const shown = $derived((picked.offset === data.offset && days.find((d) => d.date === picked.date)) || mine.find((d) => d.today) || mine.find((d) => d.items.length) || mine[0]);
	// Back from a title, the same day is there again.
	snapshot({ id: 'calendar', capture: () => ({ kind, ...picked }), restore: (was) => { kind = was.kind; picked = { offset: was.offset, date: was.date }; } });

	const peek = (u: Coming): Peek => ({ ...u, more: goTo(u.kind), status: u.play ? { state: 'ready', step: 4, text: SHORT.ready!, percent: null } : undefined });

	/** A phone goes to another month with a finger, too. */
	let from: { x: number; y: number } | null = null;
	function lift(e: TouchEvent) {
		if (!from || e.touches.length) return;
		const [x, y] = [e.changedTouches[0].clientX - from.x, e.changedTouches[0].clientY - from.y];
		from = null;
		const to = x < 0 ? data.after : data.before;
		if (to && Math.abs(x) > 70 && Math.abs(y) < 50) void goto(to.href, { reset: false, replace: true });
	}
</script>

<svelte:head><title>Calendar – {page.data.site.name}</title></svelte:head>

{#snippet tick(says = '')}<svg class="ok" role={says ? 'img' : undefined} aria-label={says || undefined} aria-hidden={says ? undefined : 'true'} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.500 12.500l5 5 10-11" /></svg>{/snippet}
{#snippet arrow(d: string)}<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>{/snippet}

<div class="wide"><Back /></div>
<main class="pad">
	<div class="head">
		<h1>{data.name} <span>{data.year}</span></h1>
		<div class="go">
			{#if data.before}<a href={data.before.href} aria-label={data.before.name} data-sveltekit-reset="false" data-sveltekit-replacestate>{@render arrow('M15 5l-7 7 7 7')}</a>{/if}
			{#if data.after}<a class="next" href={data.after.href} aria-label={data.after.name} data-sveltekit-reset="false" data-sveltekit-replacestate><span>{data.after.name}</span>{@render arrow('M9 5l7 7-7 7')}</a>{/if}
			{#if data.offset}<a class="today" href="/calendar" data-sveltekit-reset="false" data-sveltekit-replacestate onclick={() => (picked = { offset: 0, date: '' })}>Today</a>{/if}
		</div>
		<div class="kinds" role="group" aria-label="What to show">{#each KINDS as [id, name] (id)}<button aria-pressed={kind === id} onclick={() => (kind = id)}>{name}</button>{/each}</div>
	</div>
	{#if data.missing}<p class="warn">Something may be missing here. Please try again in a few minutes.</p>{:else if data.busy === 'new'}<p class="soft" role="status">Still loading…</p>{/if}
	<div class={['both', navigating.to?.url.pathname === '/calendar' && 'busy']}>
		<div class="month" role="group" aria-label="Days" ontouchstart={(e) => (from = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null)} ontouchend={lift}>
			{#each days.slice(0, 7) as d (d.long)}<div class="w" aria-hidden="true">{d.long.slice(0, 3)}</div>{/each}
			{#each days as d (d.date)}
				<button class={['cell', { out: d.out, now: d.today, past: d.past }]} aria-pressed={d.date === shown.date} aria-label="{d.long}, {d.date}, {d.items.length || 'nothing'} new" onclick={() => (picked = { offset: data.offset, date: d.date })}>
					<span class="n">{d.number}</span>
					<span class="lines">
						{#each d.items.slice(0, d.items.length > 3 ? 2 : 3) as u, i (i)}
							<span class="one"><Poster src={u.poster} title={u.title} /><span><b>{u.title}</b><small>{u.kind === 'movie' ? 'Movie' : u.time}{#if u.play}{@render tick('Ready to watch')}{/if}</small></span></span>
						{/each}
						{#if d.items.length > 3}<span class="plus">+{d.items.length - 2} more</span>{/if}
					</span>
					{#if d.items.length}<span class="little"><Poster src={d.items[0].poster} title={d.items[0].title} />{#if d.items.length > 1}<b>{d.items.length}</b>{/if}</span>{/if}
				</button>
			{/each}
		</div>
		<section class="day" aria-labelledby="day">
			<h2 id="day">{shown.today ? 'Today' : shown.long} <span>{shown.date}</span></h2>
			<ul>
				{#each shown.items as u, i (i)}
					<li><button aria-haspopup="dialog" onclick={() => (coming = u)}>
						<Poster src={u.poster} title={u.title} />
						<span>
							<strong>{u.title}</strong>
							{#if u.kind === 'movie'}<span>Movie · {u.time}</span>
							{:else}<span>{u.number}{u.episode && ` · ${u.episode}`}</span><span>{u.time}{#if u.channel}{' · '}<Channel name={u.channel} logo={u.logo} />{/if}</span>{/if}
							{#if u.play}<span class="there">{@render tick()}{SHORT.ready}</span>{/if}
						</span>
					</button></li>
				{:else}<li class="soft none">Nothing new</li>
				{/each}
			</ul>
		</section>
	</div>
</main>
<Preview bind:peek={() => (coming ? peek(coming) : null), () => (coming = null)} />

<style>
	.wide {
		display: none;
	}
	main {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
		padding-top: 12px;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 8px;
	}
	h1 {
		font-size: 25px;
	}
	h1 span,
	h2 span {
		color: var(--soft);
		font-weight: 500;
	}
	.go {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-left: auto;
	}
	.go a {
		min-width: 44px;
		height: 44px;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		border-radius: 99px;
		background: var(--card2);
		font-weight: 600;
	}
	.go .next span {
		display: none;
	}
	.go .today {
		padding: 0 15px;
		background: var(--acc);
		color: var(--on-acc);
	}
	.kinds {
		width: 100%;
		display: flex;
		gap: 22px;
	}
	.kinds button {
		min-height: 44px;
		font-weight: 600;
		color: var(--soft);
		border-bottom: 2px solid transparent;
	}
	.kinds [aria-pressed='true'] {
		color: var(--ink);
		border-color: var(--acc);
	}
	.busy {
		opacity: 0.5;
	}
	.month {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 4px;
		touch-action: pan-y pinch-zoom;
	}
	.w {
		padding-bottom: 2px;
		font-size: 13px;
		text-align: center;
		color: var(--soft);
	}
	.cell {
		min-height: 74px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		padding: 4px;
		border-radius: 9px;
		background: var(--card);
	}
	.out {
		background: none;
	}
	.out > *,
	.past > :not(.n) {
		opacity: 0.55;
	}
	.cell[aria-pressed='true'] {
		outline: 2px solid var(--ink);
	}
	.cell:focus-visible {
		outline: 3px solid var(--acc);
	}
	.n {
		min-width: 24px;
		border-radius: 99px;
		font-size: 13px;
		font-weight: 600;
		line-height: 20px;
		text-align: center;
	}
	.now .n {
		background: var(--acc);
		color: var(--on-acc);
	}
	.lines {
		display: none;
	}
	.little {
		position: relative;
		width: 30px;
	}
	.cell :global(:is(img, .none)) {
		display: grid;
		border-radius: 4px;
		font-size: 14px;
	}
	.little b {
		position: absolute;
		right: -7px;
		bottom: -3px;
		min-width: 18px;
		padding: 0 4px;
		border-radius: 99px;
		background: var(--ink);
		color: var(--bg);
		font-size: 12px;
		line-height: 18px;
		text-align: center;
	}
	h2 {
		padding: 8px 0;
		font-size: 22px;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		border-top: 1px solid var(--line);
	}
	li button {
		width: 100%;
		display: grid;
		grid-template-columns: 50px minmax(0, 1fr);
		gap: 14px;
		align-items: center;
		padding: 10px 0;
		text-align: left;
	}
	li button > span:last-child {
		display: grid;
		gap: 1px;
		font-size: 15px;
		color: var(--soft);
		overflow-wrap: anywhere;
	}
	strong {
		font-size: 17px;
		line-height: 1.25;
		color: var(--ink);
	}
	li .there {
		display: flex;
		align-items: center;
		gap: 6px;
		font-weight: 600;
		color: var(--good);
	}
	.ok {
		flex: none;
		color: var(--good);
	}
	.none {
		padding: 14px 0;
	}
	@media (min-width: 900px) {
		.wide {
			display: block;
		}
		main {
			gap: 18px;
			padding-top: 14px;
		}
		.head {
			gap: 6px 20px;
		}
		h1 {
			min-width: 7.500em;
			font-size: 40px;
		}
		.go {
			margin-left: 0;
		}
		.go .next {
			padding: 0 12px 0 18px;
		}
		.go .next span {
			display: inline;
		}
		.kinds {
			width: auto;
			margin-left: auto;
		}
		.both {
			display: grid;
			grid-template-columns: minmax(0, 1fr) 330px;
			gap: 28px;
			align-items: start;
		}
		.month {
			gap: 6px;
		}
		.w {
			padding-left: 10px;
			font-size: 14px;
			text-align: left;
		}
		.cell {
			min-height: 154px;
			align-items: stretch;
			gap: 5px;
			padding: 7px 7px 8px;
			text-align: left;
		}
		.n {
			align-self: flex-start;
			min-width: 26px;
			font-size: 15px;
			line-height: 24px;
		}
		.little {
			display: none;
		}
		.lines {
			display: grid;
			gap: 5px;
		}
		.one {
			display: grid;
			grid-template-columns: 24px minmax(0, 1fr);
			gap: 7px;
			align-items: center;
		}
		.one > span:last-child {
			display: grid;
			line-height: 1.2;
		}
		.one b {
			overflow: hidden;
			font-size: 13px;
			font-weight: 600;
			white-space: nowrap;
			text-overflow: ellipsis;
		}
		.one small {
			display: flex;
			align-items: center;
			gap: 5px;
			font-size: 12px;
			color: var(--soft);
		}
		.plus {
			padding-left: 2px;
			font-size: 13px;
			font-weight: 600;
			color: var(--soft);
		}
		.day {
			position: sticky;
			top: 100px;
			max-height: calc(100vh - 120px);
			overflow-y: auto;
			padding: 8px 18px 12px;
			border-radius: 14px;
			background: var(--card);
		}
		li button {
			grid-template-columns: 62px minmax(0, 1fr);
		}
	}
	@media (hover: hover) {
		.cell:hover,
		.go a:not(.today):hover {
			background: #3a3a40;
		}
	}
</style>
