<script lang="ts">
	import { failed } from './failed.ts';
	/** A poster, or the title on a plain one when there is no picture of it. */
	let { src, title = '', eager = false, wide = false }: { src: string; title?: string; eager?: boolean; wide?: boolean } = $props();
	let broken = $state('');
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
