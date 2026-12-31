<script lang="ts">
	import { motionStyle, USUAL, type Motion } from './motion.ts';
	/** Posters from the library behind the sign-in page, in tilted columns that move past each other. */
	let { posters, motion = USUAL.posters }: { posters: string[]; motion?: Motion } = $props();
	const LONG = 8;
	/** Seconds for each column to go round, about four for a poster. All a bit different, so they never move as one. */
	const TAKES = [33, 29, 36, 31, 38, 30, 34, 28];
	/** Lying flatter or more askew takes more of them to fill the corners. The same ones come again, so nothing more is loaded. */
	const more = $derived(motion.depth > 0 || Math.abs(motion.angle) > USUAL.posters.angle);
	const own = $derived(Array.from({ length: Math.floor(posters.length / LONG) }, (_, c) => posters.slice(c * LONG, (c + 1) * LONG)));
	const columns = $derived(more ? [...own, ...own.slice(0, 3)] : own);
</script>

<div class="wall posters" aria-hidden="true">
	<div class={['tilt', more && 'more']} style={motionStyle(motion)}>
		{#each columns as column, c (c)}
			<div class="column" style="--c: {c % own.length}; --takes: {TAKES[c % TAKES.length]}">
				<!-- Twice or more, so it goes on without a seam. A phone has five columns, and doesn't load the rest. -->
				{#each more ? [...column, ...column, ...column] : [...column, ...column] as poster, i (i)}<div><img src={poster} alt="" decoding="async" fetchpriority="low" loading={c < 5 ? 'eager' : 'lazy'} /></div>{/each}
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
		/* How far a column goes before it is where it began, and where the middle of the screen is on it. */
		--round: 50%;
		--middle: 25%;
		--far: 2925px;
		position: absolute;
		top: 50%;
		left: 50%;
		display: grid;
		grid-template-columns: repeat(5, var(--wide));
		/* What is on the screen is always there, however far a column has moved. */
		transform-origin: 50% var(--middle);
		transform: translate(-50%, calc(-1 * var(--middle))) perspective(var(--far)) rotateX(calc(var(--depth) * 0.82)) rotate(var(--angle));
	}
	.more {
		--round: 33.3333%;
		--middle: 33.3333%;
		grid-template-columns: repeat(7, var(--wide));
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
		transform: translateY(calc(var(--at) * var(--round) / 3));
	}
	@media (max-width: 899.980px) {
		.tilt:not(.more) > .column:nth-child(n + 6),
		.column:nth-child(n + 8) {
			display: none;
		}
	}
	@media (min-width: 900px) {
		.tilt {
			--wide: calc(11vw + 3.400vh);
			left: auto;
			right: calc(-2vw - 11vh);
			--far: max(110vw + 1800px, 220vh);
			transform-origin: calc(var(--wide) * 4) var(--middle);
			transform: translateY(calc(-1 * var(--middle))) perspective(var(--far)) rotateX(var(--depth)) rotate(var(--angle));
			grid-template-columns: repeat(8, var(--wide));
		}
		/* The three more are on the right. On the left it is dark. */
		.more {
			right: calc(-2vw - 11vh - var(--wide) * 3);
			grid-template-columns: repeat(11, var(--wide));
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		.column {
			animation: pass calc(var(--takes) * 1s / var(--speed)) calc(var(--c) * -5.300s / var(--speed)) linear infinite;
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
			transform: translateY(calc(-1 * var(--round)));
		}
	}
</style>
