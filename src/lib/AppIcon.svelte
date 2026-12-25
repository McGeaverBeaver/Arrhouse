<script lang="ts">
	import type { Tile } from './types.js';
	let { app }: { app: Pick<Tile, 'name' | 'icon'> } = $props();
	/** The address that didn't load, so a newer icon gets its own try. */
	let broken = $state('');
	/** Also catches a picture that failed before the page's script was ready. */
	const watch = (img: HTMLImageElement) => {
		const lost = () => (broken = app.icon);
		if (img.complete && !img.naturalWidth) lost();
		img.addEventListener('error', lost);
		return () => img.removeEventListener('error', lost);
	};
</script>

<!-- A tiny icon keeps its own size, because stretched it would only be blurry. -->
{#if app.icon && broken !== app.icon}
	<span class={['face', app.icon.endsWith('small') && 'small']}><img src={app.icon} alt="" width="52" height="52" {@attach watch} /></span>
{:else}
	<span class="face letter" aria-hidden="true">{app.name.slice(0, 1).toUpperCase()}</span>
{/if}

<style>
	.face {
		--size: var(--icon, 52px);
		flex: none;
		width: var(--size);
		height: var(--size);
		display: grid;
		place-items: center;
		border-radius: calc(var(--size) * 0.18);
		overflow: hidden;
		font-size: calc(var(--size) * 0.42);
		font-weight: 600;
	}
	.letter,
	.small {
		background: var(--card2);
		color: var(--ink);
	}
	img {
		width: 100%;
		height: 100%;
		object-fit: contain;
	}
	.small img {
		width: 60%;
		height: 60%;
	}
</style>
