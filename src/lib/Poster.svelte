<script lang="ts">
	import { failed } from './failed.ts';
	/** A poster, or the title on a plain one when there is no picture of it. */
	let { src, title = '', eager = false, wide = false }: { src: string; title?: string; eager?: boolean; wide?: boolean } = $props();
	let broken = $state('');
	/** A cover may still be looked up. The title stands there meanwhile. */
	const LATER = [3000, 8000, 20_000, 45_000];
	$effect(() => {
		const at = broken;
		if (!at || at !== src || !at.startsWith('/img/cover/')) return;
		const probe = new Image();
		let turn = 0;
		let wait: ReturnType<typeof setTimeout>;
		const next = () => turn < LATER.length && (wait = setTimeout(() => (probe.src = at), LATER[turn++]));
		probe.onerror = next;
		probe.onload = () => (broken = '');
		next();
		return () => {
			clearTimeout(wait);
			probe.onerror = probe.onload = null;
		};
	});
</script>

{#if src && broken !== src}
	<img {src} class={{ wide }} alt="" width={wide ? 640 : 360} height={wide ? 360 : 540} loading={eager ? 'eager' : 'lazy'} decoding="async" {@attach failed(() => (broken = src))} />
{:else}
	<span class={['none', wide && 'wide']} aria-hidden="true"><b>{title.slice(0, 1)}</b><span>{title}</span></span>
{/if}

<style>
	img,
	.none {
		width: 100%;
		height: auto;
		aspect-ratio: 2 / 3;
		object-fit: cover;
		border-radius: 8px;
		background: var(--card2);
	}
	.wide {
		aspect-ratio: 16 / 9;
	}
	.none {
		container-type: size;
		display: grid;
		place-items: center;
		overflow: hidden;
		background: linear-gradient(160deg, #34343c, #202025);
		font-size: 28px;
		font-weight: 600;
		color: var(--soft);
	}
	.none span {
		display: none;
	}
	/* There is no room for words on the small ones in lists. */
	@container (min-width: 76px) {
		.none b {
			display: none;
		}
		.none span {
			display: -webkit-box;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 5;
			line-clamp: 5;
			overflow: hidden;
			max-width: 86cqw;
			color: #e6e6e3;
			font-size: clamp(13px, 13cqw, 24px);
			line-height: 1.2;
			text-align: center;
			text-wrap: balance;
			overflow-wrap: anywhere;
		}
	}
</style>
