<script lang="ts">
	let { src, title = '', eager = false, wide = false }: { src: string; title?: string; eager?: boolean; wide?: boolean } = $props();
</script>

{#if src}
	<img {src} class={{ wide }} alt="" width={wide ? 640 : 360} height={wide ? 360 : 540} loading={eager ? 'eager' : 'lazy'} decoding="async" />
{:else}
	<span class={['none', wide && 'wide']} aria-hidden="true">{title.slice(0, 1)}</span>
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
		display: grid;
		place-items: center;
		font-size: 28px;
		font-weight: 600;
		color: var(--soft);
	}
</style>
