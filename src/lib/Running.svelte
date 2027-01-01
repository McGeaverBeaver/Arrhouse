<script lang="ts">
	import type { Run } from './types.ts';
	/** Whether a show goes on. Small is for under a poster. */
	let { run, small = false }: { run: Run; small?: boolean } = $props();
	const WORDS = { running: 'Running', ended: 'Ended', cancelled: 'Cancelled' };
</script>

<span class={['run', run, small && 'small']}>
	<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
		{#if run === 'running'}<circle cx="12" cy="12" r="3.5" fill="currentColor" stroke="none" /><path d="M6.300 17.700a8 8 0 0 1 0-11.400M17.700 6.300a8 8 0 0 1 0 11.400" />
		{:else if run === 'ended'}<rect x="5.500" y="5.500" width="13" height="13" rx="2" fill="currentColor" stroke="none" />
		{:else}<circle cx="12" cy="12" r="8.500" /><path d="m6.500 6.500 11 11" />{/if}
	</svg>{WORDS[run]}
</span>

<style>
	.run {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 3px 11px 3px 8px;
		border-radius: 20px;
		font-size: 15px;
		font-weight: 700;
		line-height: 1.4;
		white-space: nowrap;
		color: #101418;
		background: var(--tone);
	}
	svg {
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.6;
		stroke-linecap: round;
	}
	.running {
		--tone: #8cc8ff;
	}
	.ended {
		--tone: #d2d2ce;
	}
	.cancelled {
		--tone: #ffa99c;
	}
	.small {
		gap: 4px;
		padding: 0;
		font-size: inherit;
		font-weight: 600;
		background: none;
		color: var(--tone);
	}
	.small svg {
		width: 14px;
		height: 14px;
	}
</style>
