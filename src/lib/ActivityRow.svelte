<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Line } from './types.js';
	import Poster from './Poster.svelte';
	let { line, who = '', note, percent = null, warn = '', good = '', more, children }: { line: Line; /** A person's name, in front of the note. */ who?: string; note: string; percent?: number | null; warn?: string; good?: string; more?: Snippet; children?: Snippet } = $props();
</script>

<article class={{ tall: more }}>
	<span class="pic"><Poster src={line.poster} title={line.title} /></span>
	<div class="words">
		<h3>{#if line.href}<a href={line.href}>{line.title}</a>{:else}{line.title}{/if}</h3>
		{#if percent !== null}
			<span class="bar" role="progressbar" aria-label="How far {line.title} is" aria-valuenow={percent} aria-valuemin="0" aria-valuemax="100"><span style="width: {percent}%"></span></span>
		{/if}
		{#if who || note}<p class="soft">{#if who}<strong>{who}</strong>{#if note}{' · '}{/if}{/if}{note}</p>{/if}
		{#if warn}<p class="why">{warn}</p>{/if}
		{#if good}<p class="good">{good}</p>{/if}
		{@render more?.()}
	</div>
	{#if children}<div class="does">{@render children()}</div>{/if}
</article>

<style>
	article {
		display: grid;
		grid-template-columns: 52px minmax(0, 1fr);
		gap: 12px 18px;
		align-items: center;
		padding: 14px 0;
		border-top: 1px solid var(--line);
	}
	.tall {
		align-items: start;
	}
	.words {
		display: grid;
		gap: 5px;
		font-size: 15px;
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	h3 {
		font-size: 17px;
	}
	strong {
		color: var(--ink);
		font-weight: 700;
	}
	h3 a {
		display: inline-block;
		min-width: 44px;
		padding: 12px 0;
		margin: -12px 0;
	}
	h3 a:hover {
		text-decoration: underline;
		text-underline-offset: 4px;
	}
	.why {
		color: var(--warn);
	}
	.good {
		font-weight: inherit;
	}
	.bar {
		display: block;
		height: 4px;
		margin: 3px 0 2px;
		border-radius: 8px;
		background: var(--line);
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		border-radius: 8px;
		background: var(--acc);
		transition: width 0.6s;
	}
	.does {
		grid-column: 2;
	}
	.does,
	.does :global(form) {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}
	.does :global(.btn) {
		min-height: 44px;
		min-width: 44px;
		padding: 0 16px;
		font-size: 15px;
	}
	.does :global(.icon) {
		padding: 0;
	}
	@media (min-width: 700px) {
		article {
			grid-template-columns: 52px minmax(0, 1fr) auto;
		}
		.does {
			grid-column: auto;
		}
		/* A row with more to read keeps its buttons under it. */
		.tall .does {
			grid-column: 2 / -1;
		}
		.tall .words {
			grid-column: 2 / -1;
		}
	}
</style>
