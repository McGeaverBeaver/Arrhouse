<script lang="ts">
	import { page } from '$app/state';
	import type { Problem } from './types.js';
	/** What came next to what should have come, and what Sonarr or Radarr said about it. */
	let { problem: p }: { problem: Problem } = $props();
	const rows = $derived([['Got', p.got], ['File', p.file], ['Expected', p.expected]].filter(([, value]) => value));
	const said = $derived(p.said.filter((s) => s !== p.reason));
</script>

{#if p.likely}<p class="soft">{page.data.admin ? 'Complete the import, then play a little of it to be sure.' : 'An admin can complete the import.'}</p>{/if}
{#if rows.length}
	<dl>
		{#each rows as [name, value] (name)}<div><dt>{name}</dt><dd>{value}</dd></div>{/each}
	</dl>
{/if}
{#if said.length}
	<details>
		<summary class="txt">What {p.app} said</summary>
		{#each said as line (line)}<p>{line}</p>{/each}
	</details>
{/if}

<style>
	dl {
		display: grid;
		gap: 6px;
		margin: 4px 0;
	}
	dl div {
		display: grid;
		grid-template-columns: 76px minmax(0, 1fr);
		gap: 8px;
	}
	dt,
	details p {
		color: var(--soft);
	}
	dd {
		margin: 0;
	}
	dd,
	details p {
		overflow-wrap: anywhere;
	}
	summary {
		cursor: pointer;
	}
</style>
