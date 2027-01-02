<script lang="ts" generics="T extends string | number">
	import type { Snippet } from 'svelte';
	import { onDestroy } from 'svelte';
	import { flip } from 'svelte/animate';
	import { holding } from './holding.svelte.ts';
	let { ids = $bindable(), nameOf, row, extra, dropped }: {
		ids: T[];
		nameOf: (id: T) => string;
		/** What a row shows. */
		row: Snippet<[T, number]>;
		/** What comes after it, and doesn't move the row. */
		extra?: Snippet<[T]>;
		/** Called once the person lets go, or used an arrow. */
		dropped?: () => void;
	} = $props();

	let list = $state<HTMLOListElement>();
	let moved = false;
	let said = $state('');

	function put(id: T, to: number) {
		if (to < 0 || to >= ids.length) return;
		ids = ids.toSpliced(ids.indexOf(id), 1).toSpliced(to, 0, id);
		said = `${nameOf(id)} is now number ${to + 1}`;
		moved = true;
	}
	function drag(id: T, at: number) {
		// Measured in the list itself, because the rows are still sliding to their new places.
		const y = at - list!.getBoundingClientRect().top;
		const over = [...list!.children].findIndex((li) => y < (li as HTMLElement).offsetTop + (li as HTMLElement).offsetHeight);
		const to = over < 0 ? ids.length - 1 : over;
		if (ids.indexOf(id) !== to) put(id, to);
	}
	function done() {
		if (moved) dropped?.();
		moved = false;
	}
	const rows = holding<T>(drag, done);
	onDestroy(rows.stop);
</script>

<ol bind:this={list}>
	{#each ids as id, i (id)}
		<li class={{ held: rows.held === id }} animate:flip={{ duration: 160 }}>
			<!-- The arrows do the same without a mouse. -->
			<span class="grip" {@attach rows.grip(id)}>
				<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5h12M2 11h12" /></svg>{@render row(id, i)}
			</span>
			{@render extra?.(id)}
			<button type="button" aria-label="Move {nameOf(id)} up" disabled={i === 0} onclick={() => (put(id, i - 1), done())}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 15 7-7 7 7" /></svg></button>
			<button type="button" aria-label="Move {nameOf(id)} down" disabled={i === ids.length - 1} onclick={() => (put(id, i + 1), done())}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 9 7 7 7-7" /></svg></button>
		</li>
	{/each}
</ol>
<p class="said" aria-live="polite">{said}</p>

<style>
	ol {
		position: relative;
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		align-items: center;
		border-bottom: 1px solid var(--line);
	}
	.held {
		position: relative;
		z-index: 1;
		background: var(--card2);
		border-radius: 10px;
		box-shadow: 0 0 0 2px var(--acc), 0 10px 28px rgba(0, 0, 0, 0.55);
	}
	.held .grip {
		cursor: grabbing;
	}
	.grip {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 14px;
		min-height: 52px;
		font-weight: 550;
		cursor: grab;
		touch-action: manipulation;
		user-select: none;
		-webkit-touch-callout: none;
	}
	svg {
		flex: none;
	}
	.grip > svg {
		color: var(--soft);
	}
	li > button {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
	}
	li > button:disabled {
		opacity: 0.25;
		cursor: default;
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.said {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
</style>
