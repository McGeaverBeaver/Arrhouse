<script lang="ts">
	import Photo from './Photo.svelte';
	import type { Who } from './types.ts';
	/** Someone in the cast or behind the camera, or a studio. It goes to their page when they have one. */
	let { who: w }: { who: Who } = $props();
</script>

<svelte:element this={w.href ? 'a' : 'div'} class="who" href={w.href || undefined} data-sveltekit-preload-data="off">
	<Photo name={w.name} photo={w.photo} studio={w.studio} fame={w.fame} />
	<span class="words"><strong>{w.name}</strong>{#if w.role}<span class="soft">{w.role}</span>{/if}</span>
</svelte:element>

<style>
	.who {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
		line-height: 1.25;
		border-radius: 8px;
	}
	.words {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	strong {
		display: block;
		font-weight: 600;
	}
	.soft {
		font-size: 14px;
	}
	@media (hover: hover) {
		a:hover strong {
			text-decoration: underline;
			text-decoration-color: var(--acc);
			text-decoration-thickness: 2px;
			text-underline-offset: 4px;
		}
	}
</style>
