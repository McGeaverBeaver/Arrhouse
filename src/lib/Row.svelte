<script lang="ts" generics="T extends Card & { href?: string; badge?: string; run?: Run | '' }">
	import { enhance, type SubmitFunction } from '$app/forms';
	import type { Snippet } from 'svelte';
	import { fromAction } from 'svelte/attachments';
	import type { Card, Run } from './types.js';
	import { glide, step } from './glide.ts';
	import { plain } from './plain.ts';
	import KindMark from './KindMark.svelte';
	import Poster from './Poster.svelte';
	import Running from './Running.svelte';
	let { title, cards, side, pick, beside, wide = false, dated = false, others = '', href = '', tile, mixed = false }: { title: string; /** The whole list. */ href?: string; /** Whether movies and shows can both be in it. */ mixed?: boolean; /** Next to the name. */ beside?: Snippet; /** Instead of a poster with the title under it. */ tile?: Snippet<[T]>; cards: T[] | null; /** To the right of the title. */ side?: Snippet<[T]>; pick?: (card: T) => void; wide?: boolean; /** Says "Movie · 2012" under the title, as the search does. */ dated?: boolean; /** Which row to show others in, when there are any. */ others?: string } = $props();
	let busy = $state(false);
	const again = () => {
		busy = true;
		return async ({ update }: Parameters<Exclude<Awaited<ReturnType<SubmitFunction>>, void>>[0]) => {
			await update();
			busy = false;
			list?.scrollTo({ left: 0 });
		};
	};

	let list = $state<HTMLUListElement>();
	let ends = $state({ start: true, end: true });
	const measure = () => {
		if (list) ends = { start: list.scrollLeft < 8, end: list.scrollLeft + list.clientWidth > list.scrollWidth - 8 };
	};
	$effect(() => {
		void cards;
		measure();
	});

</script>

<svelte:window onresize={measure} />

<div class="pad head">
	<div class="name">
		<h2>{#if href}<a class="all" {href} data-sveltekit-preload-data="off">{title}<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg></a>{:else}{title}{/if}</h2>
		{@render beside?.()}
		{#if others}
			<form
				method="POST"
				action="?/others"
				{@attach fromAction(enhance, () => again)}
			>
				<input type="hidden" name="row" value={others} />
				<button class={{ busy }} disabled={busy} aria-label="Show others in {title}" title="Show others"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.7M20 5v6h-6" /></svg></button>
			</form>
		{/if}
	</div>
	{#if !ends.start || !ends.end}
		<div class="arrows">
			<button aria-label="Back in {title}" disabled={ends.start} onclick={() => list && step(list, -1)}><svg width="20" height="20" viewBox="0 0 24 24"><path d="m15 5-7 7 7 7" /></svg></button>
			<button aria-label="More {title}" disabled={ends.end} onclick={() => list && step(list, 1)}><svg width="20" height="20" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7" /></svg></button>
		</div>
	{/if}
</div>
<ul bind:this={list} class={['row', wide && 'wide', !ends.start && 'before', !ends.end && 'after']} onscroll={measure} {@attach glide}>
	{#each cards ?? [] as c (c.key)}
		<li>
			<a href={c.href ?? `/title/${c.key}`} onclick={(e) => pick && plain(e) && pick(c)} aria-haspopup={pick ? 'dialog' : undefined} {...c.href?.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {}} data-sveltekit-preload-data={tile || pick ? 'off' : undefined}>
				{#if tile}<span class="pic">{@render tile(c)}</span>{:else}
				<span class="pic"><Poster src={wide ? c.backdrop : c.poster} title={c.title} {wide} />{#if c.badge}<span class="badge">{c.badge}</span>{/if}{#if mixed}<KindMark of={c} />{/if}</span>
				<span class="title"><h3>{c.title}</h3>{@render side?.(c)}</span>
				{#if dated}<span class="note dated"><span>{c.meta.split(' · ').slice(0, 2).join(' · ')}</span>{#if c.run}<Running run={c.run} small />{/if}</span>{/if}
				{#if c.note}<span class="note">{c.note}</span>{/if}
				{/if}
			</a>
		</li>
	{:else}
		{#each { length: 10 }}<li aria-hidden="true"><span class={['blank', tile && 'low']}></span></li>{/each}
	{/each}
</ul>

<style>
	@property --before {
		syntax: '<length>';
		inherits: false;
		initial-value: 0px;
	}
	@property --after {
		syntax: '<length>';
		inherits: false;
		initial-value: 0px;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 44px;
	}
	.name {
		display: flex;
		align-items: center;
		gap: 4px;
		min-width: 0;
	}
	.name button {
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		color: var(--soft);
	}
	.all {
		min-height: 44px;
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.all svg {
		flex: none;
		color: var(--soft);
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	ul {
		list-style: none;
		margin: 0;
		display: flex;
		gap: 12px;
		overflow-x: auto;
		scroll-snap-type: x proximity;
		padding: 6px var(--side) 12px;
		scroll-padding-left: var(--side);
		scrollbar-width: none;
		--fade: 56px;
		mask-image: linear-gradient(to right, transparent, #000 var(--before), #000 calc(100% - var(--after)), transparent);
		transition: --before 0.2s, --after 0.2s;
	}
	.before {
		--before: var(--fade);
	}
	.after {
		--after: var(--fade);
	}
	.row:global(.dragging) {
		cursor: grabbing;
		user-select: none;
	}
	.row:global(.dragging) a {
		pointer-events: none;
	}
	li {
		flex: none;
		width: 128px;
		scroll-snap-align: start;
	}
	a {
		display: block;
		border-radius: 8px;
	}
	.pic {
		display: block;
		border-radius: 8px;
	}
	.pic {
		position: relative;
	}
	.badge {
		position: absolute;
		top: 8px;
		left: 8px;
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 3px 9px;
		border-radius: 6px;
		background: rgb(17 17 19 / 0.82);
		font-size: 13px;
		font-weight: 600;
	}
	.badge::before {
		content: '';
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: #ff5a4f;
	}
	.wide li {
		width: 232px;
	}
	/* One line each, so whatever comes under the titles lines up. */
	h3,
	.note {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.dated {
		display: flex;
		gap: 8px;
	}
	.title {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-top: 10px;
	}
	.note {
		display: block;
		font-size: 14px;
		color: var(--soft);
	}
	.blank {
		display: block;
		aspect-ratio: 2 / 3;
		margin-bottom: 52px;
		border-radius: 8px;
		background: var(--card);
	}
	.low {
		aspect-ratio: 16 / 9;
		margin-bottom: 0;
	}
	.arrows {
		display: none;
	}
	@media (min-width: 900px) {
		/* Rows end where the header does. The 8px leave room for the focus outline. */
		ul {
			gap: 20px;
			margin-inline: calc(var(--side) - 8px);
			padding-inline: 8px;
			scroll-padding-inline: 8px 150px;
			--fade: 150px;
		}
		li {
			width: 172px;
		}
		.wide li {
			width: 300px;
		}
	}
	@media (hover: hover) {
		ul {
			scroll-snap-type: none;
		}
	}
	@media (min-width: 900px) and (hover: hover) {
		.arrows {
			display: flex;
			gap: 4px;
		}
		.arrows button {
			width: 44px;
			height: 44px;
			display: grid;
			place-items: center;
			border-radius: 50%;
		}
		.arrows button:not(:disabled):hover {
			background: var(--card2);
		}
		.arrows button:disabled {
			opacity: 0.25;
			cursor: default;
		}
	}
	@media (hover: hover) {
		.all:hover svg {
			color: var(--acc);
			translate: 3px 0;
		}
		.name button:hover {
			background: var(--card2);
			color: var(--ink);
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		.busy svg {
			animation: round 0.7s linear infinite;
		}
		@keyframes round {
			to {
				transform: rotate(1turn);
			}
		}
	}
	@media (hover: hover) and (prefers-reduced-motion: no-preference) {
		.pic {
			transition: transform 0.25s cubic-bezier(0.2, 0.7, 0.3, 1), box-shadow 0.25s;
		}
		a:hover .pic {
			transform: translateY(-4px);
			box-shadow: 0 14px 28px -8px rgb(0 0 0 / 0.7);
		}
	}
</style>
