<script lang="ts">
	import type { Snippet } from 'svelte';
	/**
	 * The buttons at the bottom of a drawer, with Remove at the other end. It asks before anything goes, without
	 * JavaScript too. Keep it comes where Remove was, so a double click removes nothing.
	 */
	let { name, lost, form, children }: { name: string; /** What goes, in a line. */ lost: string; /** The form that removes it, when that isn't the one around this. */ form?: string; children: Snippet } = $props();
</script>

<!-- What's hidden stays in the page, because Enter in a field presses the first button of its form. That has to be Save. -->
<div class="acts bar">
	<div class="words" role="alert">
		<p><strong>Are you sure you want to remove {name}?</strong></p>
		<p class="soft">{lost}</p>
	</div>
	<div class="acts rest">{@render children()}</div>
	<button class="btn danger yes" {form} formaction="?/remove" formnovalidate>Yes, remove it</button>
	<details>
		<summary class="btn"><span class="ask">Remove</span><span class="keep">Keep it</span></summary>
	</details>
</div>

<style>
	.words,
	.yes,
	.keep,
	.bar:has(details[open]) :is(.rest, .ask) {
		display: none;
	}
	.bar:has(details[open]) .words {
		display: grid;
		gap: 4px;
		flex-basis: 100%;
		overflow-wrap: anywhere;
	}
	.bar:has(details[open]) .yes {
		display: inline-flex;
	}
	.bar:has(details[open]) .keep {
		display: inline;
	}
	details {
		margin-left: auto;
	}
	summary {
		cursor: pointer;
		list-style: none;
		background: #c2341c;
		color: #fff;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	details[open] summary {
		background: rgb(255 255 255 / 0.13);
		color: inherit;
	}
</style>
