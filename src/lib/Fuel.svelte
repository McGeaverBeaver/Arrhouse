<script lang="ts">
	import type { Capacity } from './types.js';
	/** How much upload is left, as a tank: full when nobody away from home is watching. */
	let { of }: { of: Capacity } = $props();
	const level = $derived(of.left >= 50 ? { word: 'Lots available', color: '#8fd3a5' } : of.left >= 20 ? { word: 'Some available', color: '#f2c879' } : { word: 'Almost empty', color: '#ff9d8a' });
</script>

<div class="fuel">
	<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 20V5.500A1.500 1.500 0 0 1 6.500 4h6A1.500 1.500 0 0 1 14 5.500V20M3.500 20h12M7.500 7.500h4v3.500h-4zM14 12h1.500a1.500 1.500 0 0 1 1.500 1.500V16a1.500 1.500 0 0 0 3 0V9l-3-3" /></svg>
	<div>
		<p><strong>Capacity</strong><span style:color={level.color}>{level.word}</span></p>
		<div class="tank" role="meter" aria-label="Bandwidth available" aria-valuemin="0" aria-valuemax="100" aria-valuenow={of.left} aria-valuetext="{of.left}%, {level.word}"><span style:width="{of.left}%" style:background={level.color}></span></div>
		<p class="soft"><span>{of.left}% left</span>{#if of.total !== undefined}<span>{of.used} of {of.total} Mbps in use</span>{/if}</p>
	</div>
</div>

<style>
	.fuel {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 14px 0 16px;
		border-top: 1px solid var(--line);
	}
	svg {
		flex: none;
		color: var(--acc);
	}
	.fuel > div {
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
	@media (prefers-reduced-motion: reduce) {
		.tank span {
			transition: none;
		}
	}
</style>
