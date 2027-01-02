<script lang="ts">
	import type { Status } from './types.js';
	let { status, bar = true, pop = false }: { status: Status; bar?: boolean; /** Where there is room, what comes out later stands on a bright badge. */ pop?: boolean } = $props();
	const ICON = {
		ready: 'M5 12.500l4.500 4.500L19 7.500', none: 'M12 5v14M5 12h14', clock: 'M12 7v5l3.500 2M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0',
		soon: 'M4 6.500h16V20H4zM4 11h16M8.500 3.500v5M15.500 3.500v5', down: 'M12 4v11M7 11l5 5 5-5M5 20h14', alert: 'M12 7v6M12 16.500v.2M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0'
	};
	const LOOK = {
		ready: ['ready', 'good'], partial: ['ready', 'good'], none: ['none', 'calm'], waiting: ['clock', 'warm'], approved: ['clock', 'warm'],
		downloading: ['down', 'cool'], stuck: ['alert', 'warm'], declined: ['alert', 'calm'], blocked: ['alert', 'calm'], elsewhere: ['alert', 'calm']
	} as const;
	const look = $derived(status.soon ? (['soon', 'warm'] as const) : LOOK[status.state]);
</script>

<span class={['line', look[1], pop && status.soon && 'pop']}>
	<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={ICON[look[0]]} /></svg>{status.text}
</span>
{#if bar && status.percent !== null}
	<span class="bar" role="progressbar" aria-label="Download" aria-valuenow={status.percent} aria-valuemin="0" aria-valuemax="100"><span style="width: {status.percent}%"></span></span>
{/if}

<style>
	.line {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		font-weight: 600;
		font-size: 15px;
		line-height: 1.3;
	}
	svg {
		flex: none;
	}
	.good {
		color: var(--good);
	}
	.calm {
		color: var(--soft);
	}
	.warm {
		color: var(--warn);
	}
	.cool {
		color: var(--ink);
	}
	.pop {
		gap: 9px;
		padding: 8px 16px 8px 12px;
		border-radius: 10px;
		background: var(--warn);
		color: #1d1503;
		font-size: 18px;
		font-weight: 700;
	}
	.pop svg {
		width: 22px;
		height: 22px;
	}
	.bar {
		display: block;
		width: 100%;
		max-width: 320px;
		height: 4px;
		border-radius: 8px;
		background: var(--line);
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		border-radius: 8px;
		background: var(--acc);
	}
</style>
