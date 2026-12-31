<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Motion, Wall } from './motion.ts';
	import PosterWall from './PosterWall.svelte';
	import Scenes from './Scenes.svelte';
	/** The page people sign in on: pictures all around, and next to them who runs this and what to press. */
	let { site, wall, title, hush = false, lead, show = true, more = '', children }: { site: { name: string; logo: string; background: string | null; motion: Record<Wall, Motion> }; wall: string[] | null; title: string; /** Leaves the title to screen readers. */ hush?: boolean; lead: string; /** False keeps the page away for a moment longer. */ show?: boolean; /** What a link at the bottom says, when the page goes on below this. */ more?: string; children: Snippet } = $props();
</script>

<div class={['stage', show && 'now', (wall || site.background) && 'own', more && 'part']}>
	{#if wall}<PosterWall posters={wall} motion={site.motion.posters} />{:else if site.background}<img class="photo" src={site.background} alt="" />{:else}<Scenes motion={site.motion.drawn} />{/if}
	<div class="shade"></div>
	<main>
		<img class="logo" src={site.logo} alt={site.name} />
		<h1 class={{ hush }}>{title}</h1>
		{#if lead}<p class="lead">{lead}</p>{/if}
		{@render children()}
	</main>
	{#if more}<a class="more" href="#about">{more}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg></a>{/if}
</div>

<style>
	.stage {
		position: fixed;
		inset: 0;
		overflow: auto;
		display: flex;
		flex-direction: column;
		background: var(--bg);
		visibility: hidden;
		animation: appear 0.5s 1.5s ease-out forwards;
	}
	.part {
		position: relative;
		inset: auto;
		min-height: 100svh;
		overflow: hidden;
	}
	.part :global(.wall),
	.part .shade {
		position: absolute;
	}
	.more {
		position: relative;
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 60px;
		padding: 0 max(var(--side), calc(50% - 220px)) 16px;
		background: var(--bg);
		font-weight: 600;
	}
	.stage.now {
		animation-delay: 0s;
	}
	@keyframes appear {
		from {
			visibility: visible;
			opacity: 0;
		}
		to {
			visibility: visible;
			opacity: 1;
		}
	}
	.stage :global(.wall),
	.shade {
		position: fixed;
	}
	.shade {
		inset: 0;
		background: linear-gradient(rgb(17 17 19 / 0.25), transparent 22%, rgb(17 17 19 / 0.6) 62%);
	}
	/* Someone's own picture can be bright or busy anywhere, so it is dimmed, and gets darker sooner towards the words. */
	.photo {
		position: fixed;
		inset: 0;
		width: 100%;
		height: 78%;
		object-fit: cover;
		filter: brightness(0.86);
		mask-image: linear-gradient(#000 55%, transparent);
	}
	.own .shade {
		background: linear-gradient(rgb(17 17 19 / 0.3), rgb(17 17 19 / 0.05) 24%, rgb(17 17 19 / 0.6) 62%);
	}
	main {
		position: relative;
		margin-top: auto;
		padding: calc(40px + var(--top)) max(var(--side), calc(50% - 220px)) calc(28px + env(safe-area-inset-bottom, 0px));
		/* The pictures end where the words begin, however many there are. */
		background: linear-gradient(transparent, rgb(17 17 19 / 0.82) 110px, var(--bg) 200px);
		display: flex;
		flex-direction: column;
		overflow-wrap: anywhere;
	}
	.own main {
		padding-top: calc(110px + var(--top));
		background: linear-gradient(transparent, rgb(17 17 19 / 0.24) 36px, rgb(17 17 19 / 0.62) 78px, rgb(17 17 19 / 0.84) 120px, var(--bg) 230px);
	}
	.logo {
		height: 84px;
		max-width: 220px;
		object-fit: contain;
		align-self: flex-start;
		margin-bottom: 24px;
	}
	h1 {
		font-size: 38px;
	}
	.hush {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.lead {
		margin-top: 12px;
		font-size: 18px;
		color: #d6d6d4;
		text-wrap: pretty;
	}
	@media (min-width: 900px) {
		.shade {
			background:
				linear-gradient(90deg, var(--bg) 30%, rgb(17 17 19 / 0.72) 50%, rgb(17 17 19 / 0.08) 78%),
				linear-gradient(transparent 70%, rgb(17 17 19 / 0.7));
		}
		/* The middle of the picture is in the middle of what stays free. */
		.photo {
			left: 25%;
			width: 75%;
			height: 100%;
			mask-image: none;
		}
		.own .shade {
			--words: calc(max(0px, 50vw - 808px) + 560px);
			background:
				linear-gradient(
					90deg,
					var(--bg) 28%,
					rgb(17 17 19 / 0.95) 34%,
					rgb(17 17 19 / 0.78) max(48%, var(--words)),
					rgb(17 17 19 / 0.42) max(62%, var(--words) + 14%),
					rgb(17 17 19 / 0.14) max(76%, var(--words) + 28%),
					rgb(17 17 19 / 0.04) 100%
				),
				linear-gradient(rgb(17 17 19 / 0.35), transparent 24%, transparent 66%, rgb(17 17 19 / 0.7));
		}
		main,
		.own main {
			margin: auto 0;
			background: none;
			margin-left: max(0px, calc(50vw - 760px - 48px));
			max-width: 560px;
			padding: 48px 48px 48px max(48px, 5vw);
		}
		/* Room for the link at the bottom, also on a low screen. */
		.part main {
			padding-bottom: 80px;
		}
		.more {
			position: absolute;
			bottom: 20px;
			left: calc(max(0px, 50vw - 808px) + max(48px, 5vw));
			min-height: 44px;
			padding: 0;
			background: none;
		}
		.logo {
			height: 104px;
			margin-bottom: 30px;
		}
		h1 {
			font-size: 56px;
		}
		.lead {
			font-size: 20px;
		}
	}
</style>
