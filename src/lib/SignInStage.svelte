<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import Scenes from './Scenes.svelte';
	/** The page people sign in on: pictures all around, and next to them who runs this and what to press. */
	let { title, lead, show = true, children }: { title: string; lead: string; /** False keeps the page away for a moment longer. */ show?: boolean; children: Snippet } = $props();
</script>

<div class={['stage', show && 'now']}>
	<Scenes />
	<div class="shade"></div>
	<main>
		<img class="logo" src={page.data.site.logo} alt={page.data.site.name} />
		<h1>{title}</h1>
		{#if lead}<p class="lead">{lead}</p>{/if}
		{@render children()}
	</main>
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
		main {
			margin: auto 0;
			background: none;
			margin-left: max(0px, calc(50vw - 760px - 48px));
			max-width: 560px;
			padding: 48px 48px 48px max(48px, 5vw);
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
