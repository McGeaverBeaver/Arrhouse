<script lang="ts">
	import type { Capacity } from './types.js';
	/** How much upload is left, as a tank: full when nothing at home is using it. */
	let { of }: { of: Capacity } = $props();
	/** What the page knows, until this has asked for itself. */
	let now = $derived<Capacity | null>(of);
	let busy = $state(false);
	const level = $derived(!now || now.left === null ? { word: now?.down ? 'Not known right now' : 'Checking…', color: 'var(--soft)' } : now.left >= 50 ? { word: 'Lots available', color: '#8fd3a5' } : now.left >= 20 ? { word: 'Some available', color: '#f2c879' } : { word: 'Almost empty', color: '#ff9d8a' });

	/** The part that streams away from home take. Whatever else is gone went to the rest of the home. */
	const away = $derived(now && now.left !== null && now.used && now.total ? Math.min(100 - now.left, (now.used / now.total) * 100) : 0);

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
	<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 20V5.500A1.500 1.500 0 0 1 6.500 4h6A1.500 1.500 0 0 1 14 5.500V20M3.500 20h12M7.500 7.500h4v3.500h-4zM14 12h1.500a1.500 1.500 0 0 1 1.500 1.500V16a1.500 1.500 0 0 0 3 0V9l-3-3" /></svg>
	<div>
		<p><strong>Upload capacity</strong><span style:color={level.color}>{level.word}</span></p>
		<div class="tank" role="meter" aria-label="Upload capacity left" aria-valuemin="0" aria-valuemax="100" aria-valuenow={now.left ?? 0} aria-valuetext={now.left === null ? level.word : `${now.left}%, ${level.word}`}><span style:width="{now.left ?? 0}%" style:background={level.color}></span>{#if away}<span class="away" style:width="{away}%"></span>{/if}</div>
		<p class="soft">
			<span>{now.left === null ? '' : `${now.left}% left`}</span>
			<span class="both">
				{#if now.total !== undefined && now.left !== null}<span class="upload">Away from home {now.used} of {now.total} Mbps</span>{/if}
				{#if now.home}<span>Whole home {now.home.used} of {now.home.total} Mbps</span>{/if}
			</span>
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
		gap: 16px;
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
	.soft > span:first-child {
		flex: none;
	}
	.both {
		display: flex;
		flex-wrap: wrap;
		justify-content: end;
		gap: 0 18px;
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
		display: flex;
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
	.tank .away {
		background: color-mix(in srgb, var(--upload) 50%, #3a3a40);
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
