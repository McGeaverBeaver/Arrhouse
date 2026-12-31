<script lang="ts">
	import type { Found } from './types.ts';
	import Ask from './Ask.svelte';
	import { SHORT } from './short.ts';
	/** Under a title: a button to ask for it, or where it stands. */
	let { card: c, pick }: { card: Found; pick: (key: string) => void } = $props();
</script>

{#if c.request}<Ask title={c.request} name={c.title} kind="plus" />
{:else if SHORT[c.status.state]}<span class={['state', c.status.state]}>{SHORT[c.status.state]}</span>
{:else}<button class="state" aria-haspopup="dialog" onclick={() => pick(c.key)}>{c.meta.startsWith('Show') ? 'Choose seasons' : 'See details'}</button>{/if}

<style>
	.state {
		text-align: left;
		line-height: 1.3;
		min-height: 44px;
		display: flex;
		align-items: center;
		font-size: 14px;
		font-weight: 500;
		color: var(--soft);
	}
	.ready,
	.partial {
		color: var(--good);
	}
	@media (hover: hover) {
		button.state:hover {
			color: var(--ink);
			text-decoration: underline;
			text-decoration-color: var(--acc);
			text-decoration-thickness: 2px;
			text-underline-offset: 5px;
		}
	}
</style>
