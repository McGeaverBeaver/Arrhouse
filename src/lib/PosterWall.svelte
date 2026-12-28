<script lang="ts">
	/** Posters from the library behind the sign-in page, in tilted columns that move past each other. */
	let { posters }: { posters: string[] } = $props();
	const LONG = 8;
	/** Seconds for each column to go round, about four for a poster. All a bit different, so they never move as one. */
	const TAKES = [33, 29, 36, 31, 38, 30, 34, 28];
	const columns = $derived(Array.from({ length: Math.floor(posters.length / LONG) }, (_, c) => posters.slice(c * LONG, (c + 1) * LONG)));
</script>

<div class="wall posters" aria-hidden="true">
	<div class="tilt">
		{#each columns as column, c (c)}
			<div class="column" style="--c: {c}; --takes: {TAKES[c % TAKES.length]}">
				<!-- Twice, so it goes on without a seam. A phone has five columns, and doesn't load the rest. -->
				{#each [...column, ...column] as poster, i (i)}<div><img src={poster} alt="" decoding="async" fetchpriority="low" loading={c < 5 ? 'eager' : 'lazy'} /></div>{/each}
			</div>
		{/each}
	</div>
</div>

<style>
	.wall {
		position: absolute;
		inset: 0;
		overflow: hidden;
	}
	/* Posters can be bright and busy anywhere, so all of them are dimmed a little. */
	.wall::after {
		content: '';
		position: absolute;
		inset: 0;
		background: rgb(17 17 19 / 0.16);
		pointer-events: none;
	}
	/* Wide enough together to fill the corners of any screen, also tilted. */
	.tilt {
		--wide: calc(26vw + 5vh);
		--gap: calc(var(--wide) * 0.07);
		position: absolute;
		top: 50%;
		left: 50%;
		display: grid;
		grid-template-columns: repeat(5, var(--wide));
		/* What is on the screen is always in the first half of a column, however far it has moved. */
		transform-origin: 50% 25%;
		transform: translate(-50%, -25%) rotate(11deg);
	}
	.column > div {
		padding: 0 var(--gap) var(--gap) 0;
	}
	img {
		display: block;
		width: 100%;
		aspect-ratio: 2 / 3;
		object-fit: cover;
		border-radius: 6px;
		background: #1c1c1f;
	}
	/* Where each stands for people who want less motion. */
	.column {
		--at: calc(var(--c) * -0.37);
		transform: translateY(calc(var(--at) * 17%));
	}
	@media (max-width: 899.980px) {
		.column:nth-child(n + 6) {
			display: none;
		}
	}
	@media (min-width: 900px) {
		.tilt {
			--wide: calc(11vw + 3.400vh);
			left: auto;
			right: calc(-2vw - 11vh);
			transform: translateY(-25%) rotate(11deg);
			grid-template-columns: repeat(8, var(--wide));
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		.column {
			animation: pass calc(var(--takes) * 1s) calc(var(--c) * -5.300s) linear infinite;
		}
		.column:nth-child(even) {
			animation-direction: reverse;
		}
	}
	@keyframes pass {
		from {
			transform: none;
		}
		to {
			transform: translateY(-50%);
		}
	}
</style>
