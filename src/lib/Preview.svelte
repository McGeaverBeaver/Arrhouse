<script lang="ts">
	import { failed } from './failed.ts';
	import { page } from '$app/state';
	import { mayManage } from './rights.ts';
	import { findTrailer } from './trailer.ts';
	import type { Extras, Peek } from './types.js';
	import Ask from './Ask.svelte';
	import Bell from './Bell.svelte';
	import AskSeasons from './AskSeasons.svelte';
	import Manage from './Manage.svelte';
	import Play from './Play.svelte';
	import Running from './Running.svelte';
	import TitleLink from './TitleLink.svelte';
	import StatusLine from './StatusLine.svelte';
	import Trailer from './Trailer.svelte';
	let { peek = $bindable() }: { peek: Peek | null } = $props();
	let broken = $state('');
	let dialog = $state<HTMLDialogElement>();
	$effect(() => {
		if (peek) dialog?.showModal();
		else dialog?.close();
	});
	/** Where more is looked up once the preview is open. */
	const at = $derived(peek?.href.startsWith('/title/') ? peek.href : '');
	/** It isn't in the library, so there is nothing to manage. */
	const missing = $derived(/^\/title\/(movie|tv)-/.test(at));
	const NOTHING: Extras = { trailers: [], run: '', year: '' };
	let extras = $state.raw(NOTHING);
	/** Until then nobody knows whether there is a trailer. */
	let looked = $state(false);
	/** What came of the bell. */
	let note = $state('');
	const trailers = $derived(extras.trailers);
	const run = $derived(peek?.kind === 'show' && (peek.run || extras.run));
	$effect(() => {
		extras = NOTHING;
		looked = false;
		note = '';
		if (!at) return;
		const stop = new AbortController();
		fetch(`${at}/extras`, { redirect: 'error', signal: stop.signal }).then((r) => (r.ok ? (r.json() as Promise<Extras>) : NOTHING)).catch(() => NOTHING).then((got) => {
			if (stop.signal.aborted) return;
			extras = got;
			looked = true;
		});
		return () => stop.abort();
	});
</script>

<!-- A click on the dimmed page around the dialog lands on the dialog itself. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby="peek" onclose={() => (peek = null)} onclick={(e) => e.target === dialog && dialog?.close()}>
	{#if peek}
		<div class="all">
			<button class="close" aria-label="Close" onclick={() => dialog?.close()}>
				<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
			</button>
			{#if peek.backdrop}<div class="art"><img src={peek.backdrop} alt="" /></div>{/if}
			<div class={['words', !peek.backdrop && 'bare']}>
				{#if peek.poster && !peek.backdrop && broken !== peek.poster}<img class="poster" src={peek.poster} alt="" width="110" height="165" {@attach failed(() => (broken = peek?.poster ?? ''))} />{/if}
				<h2 id="peek">{#if at}<TitleLink href={at} title={peek.title} />{:else}{peek.title}{/if}</h2>
				<div class="line"><p class="soft">{peek.line}</p>{#if run}<Running {run} />{/if}{#if typeof extras.bell === 'boolean'}{#key at}<Bell title={extras.slug || at.slice(7)} name={peek.title} on={extras.bell} small bind:note />{/key}{/if}</div>
				{#if note}<p class="soft" role="status">{note}</p>{/if}
				{#if peek.status}<StatusLine status={peek.status} pop />{/if}
				{#if peek.episode}<h3>{peek.episode}</h3>{/if}
				<p class="text">{peek.text || 'There’s no description yet.'}</p>
				<div class="acts">
					{#if peek.play}<Play href={peek.play} />{/if}
					{#if peek.request}<Ask title={peek.request} name={peek.title} />{/if}
					{#if peek.seasons}{#key peek.seasons}<AskSeasons title={peek.seasons} name={peek.title} />{/key}{/if}
					{#if peek.href}<a class={['btn', peek.play || peek.request || peek.seasons ? 'sec' : 'pri']} href={peek.href}>{peek.more}</a>{/if}
					{#if extras.series && page.url.pathname !== `/series/${extras.series.id}`}<a class="btn sec" href="/series/{extras.series.id}" data-sveltekit-preload-data="off">Go to the series</a>{/if}
					{#if trailers.length}<Trailer keys={trailers} title={peek.title} />
					{:else if looked}<a class="btn sec" href={findTrailer(peek.title, extras.year)} target="_blank" rel="noreferrer">Find a trailer</a>{/if}
					{#if !missing && mayManage(page.data.rights, peek.kind === 'show' ? 'tv' : 'movie') && peek.href.startsWith('/title/')}<Manage at={peek.href.slice(7)} title={peek.title} cover={peek.poster} />{/if}
				</div>
				{#if peek.play && peek.href.startsWith('/title/')}<a class="txt" href="{peek.href}#report">Report a problem</a>{/if}
			</div>
		</div>
	{/if}
</dialog>

<style>
	.all {
		position: relative;
	}
	.close {
		position: absolute;
		z-index: 1;
		top: 12px;
		right: 12px;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: rgb(0 0 0 / 0.6);
	}
	.art {
		position: relative;
	}
	.art img {
		width: 100%;
		aspect-ratio: 16 / 9;
		object-fit: cover;
		background: var(--card2);
	}
	.art::after {
		content: '';
		position: absolute;
		inset: 45% 0 -1px;
		background: linear-gradient(to top, var(--card), transparent);
	}
	/* While somebody picks seasons, the list and its button get the room. */
	.all:has(:global(fieldset)) .art img {
		aspect-ratio: auto;
		height: 130px;
	}
	.all:has(:global(fieldset)) :is(.text, .poster) {
		display: none;
	}
	.words {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 10px;
		margin-top: -36px;
		padding: 0 20px calc(24px + env(safe-area-inset-bottom));
	}
	.bare {
		margin-top: 0;
		padding-top: 28px;
	}
	.poster {
		border-radius: 8px;
		object-fit: cover;
	}
	h2 {
		font-size: 30px;
		overflow-wrap: anywhere;
	}
	.bare h2 {
		padding-right: 48px;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 12px;
	}
	h3 {
		margin-top: 6px;
	}
	.text {
		max-width: 62ch;
		line-height: 1.55;
	}
	.acts {
		align-self: stretch;
		gap: 10px;
		margin-top: 10px;
	}
	.acts > :global(.btn) {
		padding-inline: 16px;
	}
	/* They don't all fit next to each other on a phone, so each row is filled. */
	@media (max-width: 699px) {
		.acts > :global(:is(.btn, form)) {
			flex: 1 1 auto;
		}
		.acts > :global(form > .btn) {
			width: 100%;
		}
	}
	/* Wide enough for all four on one line. */
	@media (min-width: 700px) {
		.sheet {
			width: min(720px, calc(100vw - 32px));
			max-width: none;
		}
		.art img {
			aspect-ratio: 2 / 1;
		}
		.words {
			padding-inline: 32px;
			padding-bottom: 32px;
		}
		h2 {
			font-size: 36px;
		}
	}
</style>
