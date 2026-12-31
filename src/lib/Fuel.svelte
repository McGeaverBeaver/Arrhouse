<script lang="ts">
	import { level } from './level.js';
	import type { Capacity } from './types.js';
	/** How much upload is left, as a tank: full when nothing at home is using it. */
	let { of }: { of: Capacity } = $props();
	/** What the page knows, until this has asked for itself. */
	let now = $derived<Capacity | null>(of);
	let busy = $state(false);
	const at = $derived(!now || now.left === null ? { word: now?.down ? 'Not known' : 'Checking…', color: 'var(--soft)' } : level(now.left));

	async function look(pressed = false) {
		if (busy || document.visibilityState !== 'visible') return;
		busy = pressed;
		const [answer] = await Promise.all([fetch(`/streams/capacity${pressed ? '?now' : ''}`, { redirect: 'error' }).then((r) => (r.ok ? (r.json() as Promise<Capacity | null>) : now)).catch(() => now), pressed && new Promise((r) => setTimeout(r, 500))]);
		now = answer;
		busy = false;
	}
	// Only when there is more to ask than what the page brings along by itself.
	const live = $derived(Boolean(of.live));
	$effect(() => {
		if (!live) return;
		void look();
		const timer = setInterval(look, 30_000);
		return () => clearInterval(timer);
	});
</script>

{#if now}
<div class={['fuel', { busy }]}>
	<div class={['side', { full: now.left !== null }]} aria-hidden="true">
		{#if now.left !== null}<b>{now.left}%</b>{/if}
		<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20V5.500A1.500 1.500 0 0 1 6.500 4h6A1.500 1.500 0 0 1 14 5.500V20M3.500 20h12M7.500 7.500h4v3.500h-4zM14 12h1.500a1.500 1.500 0 0 1 1.500 1.500V16a1.500 1.500 0 0 0 3 0V9l-3-3" /></svg>
	</div>
	<div class="rest">
		<p><strong>Internet capacity</strong><span style:color={at.color}>{at.word}</span></p>
		<div class="tank" role="meter" aria-label="Internet capacity left" aria-valuemin="0" aria-valuemax="100" aria-valuenow={now.left ?? 0} aria-valuetext={now.left === null ? at.word : `${now.left}%, ${at.word}`}><span style:width="{now.left ?? 0}%" style:background={at.color}></span></div>
		<p class="soft">
			{#if now.free !== undefined}<span>{now.used} Mbps used</span><span>{now.free} Mbps available</span>{:else}<span></span>{/if}
		</p>
		{#if now.warn}<p class="warn">{now.warn}</p>{/if}
	</div>
	<button class="again" type="button" aria-label="Check the capacity again" title="Check again" onclick={() => look(true)}></button>
</div>
{/if}

<style>
	.fuel {
		position: relative;
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 14px 0 16px;
		border-top: 1px solid var(--line);
	}
	/* The whole gauge can be pressed. */
	.again {
		position: absolute;
		inset: 4px -8px;
		border-radius: 12px;
	}
	.tank,
	svg {
		transition: opacity 0.2s;
	}
	.busy .tank,
	.busy svg {
		opacity: 0.45;
	}
	svg {
		flex: none;
		color: var(--acc);
	}
	/* As wide as 100%, so nothing moves when it changes. The number is beside the heading, and the icon beside the tank. */
	.side {
		flex: none;
		display: grid;
		justify-items: center;
		gap: 5px;
		width: 42px;
	}
	.full {
		align-self: flex-start;
	}
	b {
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.rest {
		flex: 1;
		min-width: 0;
	}
	p {
		display: flex;
		justify-content: space-between;
		gap: 12px;
	}
	strong,
	p span {
		font-weight: 600;
	}
	.soft {
		font-size: 15px;
	}
	.soft span {
		font-weight: 400;
	}
	.tank {
		position: relative;
		height: 12px;
		margin: 8px 0 6px;
		overflow: hidden;
		border-radius: 6px;
		background: #3a3a40;
	}
	.tank span {
		display: block;
		height: 100%;
		transition: width 0.6s ease;
	}
	/* The marks of a quarter, a half and three quarters. */
	.tank::after {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(to right, transparent calc(25% - 1px), var(--bg) 0 calc(25% + 1px), transparent 0 calc(50% - 1px), var(--bg) 0 calc(50% + 1px), transparent 0 calc(75% - 1px), var(--bg) 0 calc(75% + 1px), transparent 0);
	}
	/* The narrowest phones: both words still fit on one line. */
	@media (max-width: 359px) {
		.fuel {
			gap: 8px;
		}
		.side {
			width: 38px;
			font-size: 15px;
		}
		p {
			gap: 8px;
			font-size: 15px;
			white-space: nowrap;
		}
		.soft {
			flex-wrap: wrap;
			row-gap: 0;
		}
		.warn {
			white-space: normal;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.tank span {
			transition: none;
		}
	}
</style>
