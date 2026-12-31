<script lang="ts">
	import { initials } from './initials.ts';
	/** The round photo of a person or the logo of a studio, with initials for whoever has none. */
	let { name, photo, studio = false, fame = '', small = false }: { name: string; photo: string; studio?: boolean; fame?: 'star' | 'trending' | ''; small?: boolean } = $props();
	const FAME = { star: 'Top star', trending: 'Trending now' };
</script>

<span class={{ pic: true, small }}>
	<span class={['face', studio && photo && 'logo']} aria-hidden="true">{#if !studio || !photo}{initials(name)}{/if}{#if photo}<span class="photo" style:background-image="url({photo})"></span>{/if}</span>
	{#if fame}
		<span class={['mark', fame]} role="img" aria-label={FAME[fame]} title={FAME[fame]}>
			{#if fame === 'star'}<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.800l3.100 6.700 7.300.9-5.400 5 1.400 7.200L12 18l-6.400 3.600L7 14.400l-5.400-5 7.300-.9z" /></svg>
			{:else}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l6-6 4 4 8-9M14.500 6H21v6.500" /></svg>{/if}
		</span>
	{/if}
</span>

<style>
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
		.pic:not(.small) .face {
			width: 56px;
			height: 56px;
		}
		.pic:not(.small) .mark {
			width: 27px;
			height: 27px;
		}
		.pic:not(.small) .mark svg {
			width: 14px;
			height: 14px;
		}
	}
</style>
