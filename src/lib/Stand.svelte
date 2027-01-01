<script lang="ts">
	import type { Status } from './types.ts';
	import { shortOf } from './short.ts';
	/** Where a title stands that isn't here yet, in a line under its name. What is here has a mark instead. */
	let { status: s }: { status: Status } = $props();
	const words = $derived(s.state === 'ready' || s.state === 'partial' ? '' : shortOf(s));
</script>

{#if words}<span class={{ warn: s.state === 'stuck' }} title={s.text}>{words}</span>{/if}

<style>
	span {
		display: block;
		margin-top: 2px;
		font-size: 14px;
		line-height: 1.35;
		font-weight: 500;
		color: var(--soft);
	}
	.warn {
		color: var(--warn);
	}
</style>
