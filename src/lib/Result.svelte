<script lang="ts">
	import type { Found } from './types.js';
	import Ask from './Ask.svelte';
	import Play from './Play.svelte';
	import Poster from './Poster.svelte';
	import StatusLine from './StatusLine.svelte';
	let { r, partial = false }: { r: Found; partial?: boolean } = $props();
	const status = $derived(partial ? { ...r.status, state: 'partial' as const, text: 'Some seasons ready' } : r.status);
	const link = $derived(r.status.state === 'downloading' ? 'View progress' : r.status.step > 0 ? 'View request' : r.status.state === 'none' ? 'Choose seasons' : 'More about it');
</script>

<article>
	<a class="pic" href={r.href} tabindex="-1" aria-hidden="true"><Poster src={r.poster} title={r.title} /></a>
	<div class="info">
		<h2><a href={r.href}>{r.title}</a></h2>
		<span class="soft">{r.meta}</span>
		<p class="soft">{r.summary}</p>
		<StatusLine {status} />
		{#if r.asked}<span class="soft">Requested by {r.asked}</span>{/if}
	</div>
	<div class="act">
		{#if r.play}
			<Play href={r.play} kind="sec" />
			{#if partial}<a class="txt" href={r.href}>Request the rest</a>{/if}
		{:else if r.request}
			<Ask title={r.request} name={r.title} kind="sec" />
		{:else}
			<a class="btn sec" href={r.href}>{link === 'Choose seasons' && r.meta.startsWith('Movie') ? 'More about it' : link}</a>
		{/if}
	</div>
</article>

<style>
	article {
		display: grid;
		grid-template-columns: 92px minmax(0, 1fr);
		gap: 6px 16px;
		padding: 16px 0;
		border-top: 1px solid var(--line);
	}
	article:first-of-type {
		border-top: 0;
	}
	.pic {
		grid-row: 1 / 3;
	}
	.info {
		display: flex;
		flex-direction: column;
		gap: 5px;
		font-size: 15px;
	}
	h2 {
		font-size: 18px;
		font-weight: 600;
		line-height: 1.2;
		letter-spacing: 0;
		overflow-wrap: anywhere;
	}
	h2 a {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		margin-block: -9px;
	}
	p {
		display: none;
	}
	.act {
		align-self: end;
		display: flex;
		flex-wrap: wrap;
		gap: 4px 16px;
		margin-top: 4px;
	}
	@media (min-width: 900px) {
		article {
			grid-template-columns: 104px minmax(0, 1fr) auto;
			gap: 28px;
			padding: 20px 0;
			align-items: center;
		}
		.pic {
			grid-row: auto;
		}
		p {
			display: -webkit-box;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 3;
			line-clamp: 3;
			overflow: hidden;
			max-width: 60ch;
			font-size: 16px;
		}
		.act {
			align-self: center;
			flex-direction: column;
			align-items: stretch;
			text-align: center;
			min-width: 160px;
		}
		.act :global(.btn) {
			width: 100%;
		}
		.act .txt {
			justify-content: center;
		}
	}
</style>
