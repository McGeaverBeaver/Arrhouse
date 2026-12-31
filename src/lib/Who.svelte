<script lang="ts">
	import { initials } from './initials.ts';
	import type { Who } from './types.ts';
	/** Someone in the cast or behind the camera, or a studio. It goes to their page when they have one. */
	let { who: w }: { who: Who } = $props();
	const FAME = { star: 'Top star', trending: 'Trending now' };
</script>

<svelte:element this={w.href ? 'a' : 'div'} class="who" href={w.href || undefined}>
	<span class="pic">
		<span class={['face', w.studio && w.photo && 'logo']} aria-hidden="true">{#if !w.studio || !w.photo}{initials(w.name)}{/if}{#if w.photo}<span class="photo" style:background-image="url({w.photo})"></span>{/if}</span>
		{#if w.fame}
			<span class={['mark', w.fame]} role="img" aria-label={FAME[w.fame]} title={FAME[w.fame]}>
				{#if w.fame === 'star'}<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.800l3.100 6.700 7.300.9-5.400 5 1.400 7.200L12 18l-6.400 3.600L7 14.400l-5.400-5 7.300-.9z" /></svg>
				{:else}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l6-6 4 4 8-9M14.500 6H21v6.500" /></svg>{/if}
			</span>
		{/if}
	</span>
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
	.pic {
		flex: none;
		position: relative;
	}
	.mark {
		position: absolute;
		right: -5px;
		bottom: -4px;
		box-sizing: border-box;
		width: 24px;
		height: 24px;
		border: 3px solid var(--bg);
		border-radius: 50%;
		display: grid;
		place-items: center;
	}
	.mark svg {
		width: 12px;
		height: 12px;
	}
	.star {
		background: #f5c542;
		color: #2b1d00;
	}
	.trending {
		background: #7fdca4;
		color: #06301a;
	}
	.face {
		width: 48px;
		height: 48px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		font-size: 15px;
		font-weight: 600;
		background: var(--card2);
		color: var(--soft);
		position: relative;
		overflow: hidden;
	}
	/* Over the initials. A background, because browsers mark an <img> that can't load, and that would cover them. */
	.photo {
		position: absolute;
		inset: 0;
		background: 50% 20% / cover no-repeat;
	}
	.logo {
		background: #e8eeee;
	}
	.logo .photo {
		inset: 20%;
		background-position: center;
		background-size: contain;
	}
	@media (min-width: 900px) {
		.face {
			width: 56px;
			height: 56px;
		}
		.mark {
			width: 27px;
			height: 27px;
		}
		.mark svg {
			width: 14px;
			height: 14px;
		}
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
