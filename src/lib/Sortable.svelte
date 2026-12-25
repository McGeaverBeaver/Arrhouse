<script lang="ts" generics="T extends string | number">
	import type { Snippet } from 'svelte';
	import { flip } from 'svelte/animate';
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
	let dragged = $state<T | null>(null);
	let moved = false;
	let said = $state('');

	function put(id: T, to: number) {
		if (to < 0 || to >= ids.length) return;
		ids = ids.toSpliced(ids.indexOf(id), 1).toSpliced(to, 0, id);
		said = `${nameOf(id)} is now number ${to + 1}`;
		moved = true;
	}
	function drag(e: PointerEvent) {
		if (dragged === null) return;
		// Measured in the list itself, because the rows are still sliding to their new places.
		const y = e.clientY - list!.getBoundingClientRect().top;
		const over = [...list!.children].findIndex((li) => y < (li as HTMLElement).offsetTop + (li as HTMLElement).offsetHeight);
		const to = over < 0 ? ids.length - 1 : over;
		if (ids.indexOf(dragged) !== to) put(dragged, to);
	}
	function done() {
		dragged = null;
		if (moved) dropped?.();
		moved = false;
	}
</script>

<ol bind:this={list}>
	{#each ids as id, i (id)}
		<li class={{ held: dragged === id }} animate:flip={{ duration: 160 }}>
			<!-- The arrows do the same without a mouse. -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<span
				class="grip"
				onpointerdown={(e) => { dragged = id; e.currentTarget.setPointerCapture(e.pointerId); }}
				onpointermove={drag}
				onpointerup={done}
				onpointercancel={done}
			>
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
		touch-action: none;
		user-select: none;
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
