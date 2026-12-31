<script lang="ts">
	import { motionStyle, USUAL, type Motion } from './motion.ts';
	let { motion = USUAL.drawn }: { motion?: Motion } = $props();
	/**
	 * The wall behind the sign-in page. These pictures are drawn here and belong to no film: people who aren't
	 * signed in don't get to see what is in the library.
	 */
	const COLUMNS = [
		[6, 0, 8, 4, 5],
		[7, 2, 4, 6, 3],
		[0, 3, 6, 1, 8],
		[4, 7, 2, 5, 0],
		[8, 1, 5, 3, 6],
		[2, 6, 0, 7, 4],
		[5, 8, 3, 4, 1],
		[1, 5, 7, 0, 2],
		[3, 0, 8, 2, 6]
	];
</script>

<div class="wall" aria-hidden="true">
	<svg width="0" height="0" style="position: absolute">
		<defs>
			<linearGradient id="w0" x2="0" y2="1"><stop stop-color="#1b2b4b" /><stop offset=".55" stop-color="#8b4a4c" /><stop offset="1" stop-color="#e8a261" /></linearGradient>
			<linearGradient id="w1" x2="0" y2="1"><stop stop-color="#08202a" /><stop offset="1" stop-color="#1f6467" /></linearGradient>
			<linearGradient id="w2" x2="0" y2="1"><stop stop-color="#f0c27a" /><stop offset="1" stop-color="#b9502f" /></linearGradient>
			<linearGradient id="w3" x2="0" y2="1"><stop stop-color="#0d1326" /><stop offset="1" stop-color="#33466f" /></linearGradient>
			<linearGradient id="w4" x2="0" y2="1"><stop stop-color="#cfd9cf" /><stop offset="1" stop-color="#5f8576" /></linearGradient>
			<linearGradient id="w5" x2="0" y2="1"><stop stop-color="#3a0f16" /><stop offset="1" stop-color="#a02c2c" /></linearGradient>
			<linearGradient id="w6" x2="0" y2="1"><stop stop-color="#0b0d14" /><stop offset="1" stop-color="#27304a" /></linearGradient>
			<linearGradient id="w7" x2="0" y2="1"><stop stop-color="#9cc3d3" /><stop offset="1" stop-color="#e9dcc3" /></linearGradient>
			<linearGradient id="w8" x2="0" y2="1"><stop stop-color="#14281f" /><stop offset="1" stop-color="#3f6b45" /></linearGradient>
			<linearGradient id="beam" x2="0" y2="1"><stop stop-color="#fff3cf" stop-opacity=".9" /><stop offset="1" stop-color="#fff3cf" stop-opacity="0" /></linearGradient>
		</defs>
		<!-- Hills at dusk -->
		<symbol id="s0" viewBox="0 0 200 300"><path fill="url(#w0)" d="M0 0h200v300H0z" /><circle cx="128" cy="168" r="30" fill="#ffe0a6" /><path fill="#7a3b45" d="M0 205q50-42 96-14t104-22v131H0z" /><path fill="#40243a" d="M0 236q62-34 112-8t88-14v86H0z" /><path fill="#1c1526" d="M0 272q58-26 200-8v36H0z" /></symbol>
		<!-- A boat under the moon -->
		<symbol id="s1" viewBox="0 0 200 300"><path fill="url(#w1)" d="M0 0h200v300H0z" /><circle cx="100" cy="92" r="40" fill="#e6efe2" /><path fill="#0a2b33" d="M0 190h200v110H0z" /><path fill="#e6efe2" opacity=".5" d="M78 200h44v3H78zM68 214h64v3H68zM84 228h32v3H84zM74 244h52v3H74z" /><path fill="#04141a" d="M70 184h60l-12 14H82zM99 132h3v52h-3zM104 138l24 40h-24z" /></symbol>
		<!-- One person in the desert -->
		<symbol id="s2" viewBox="0 0 200 300"><path fill="url(#w2)" d="M0 0h200v300H0z" /><circle cx="60" cy="74" r="22" fill="#fff0cf" /><path fill="#a24227" d="M0 210Q90 120 200 196v104H0z" /><path fill="#6f2a20" d="M0 262Q120 160 200 236v64H0z" /><path fill="#2a1013" d="M117 196q0-5 4-5t4 5l3 22h-4l-1 16h-4l-1-16h-4zM121 183a4 4 0 1 1 0 8a4 4 0 0 1 0-8" /></symbol>
		<!-- A lighthouse -->
		<symbol id="s3" viewBox="0 0 200 300"><path fill="url(#w3)" d="M0 0h200v300H0z" /><path fill="url(#beam)" transform="rotate(68 128 104)" d="M124 104h8l46 190H78z" /><path fill="#e9e6dc" d="M118 118h20l7 122h-34z" /><path fill="#b23a34" d="M116.700 146h22.600l1.300 24h-25.300zM114 196h28l1.500 22h-31z" /><path fill="#f7d98c" d="M119 98h18v18h-18z" /><path fill="#0a0e1b" d="M115 94l13-14 13 14zM114 114h28v5h-28zM0 248q90-26 200-8v60H0z" /></symbol>
		<!-- Mist between trees -->
		<symbol id="s4" viewBox="0 0 200 300"><path fill="url(#w4)" d="M0 0h200v300H0z" /><path fill="#7fa090" d="M20 220l22-96 22 96zM80 220l20-116 20 116zM140 220l22-90 22 90z" /><path fill="#3f6458" d="M-14 262l32-142 32 142zM54 262l26-120 26 120zM108 262l34-150 34 150zM164 262l24-112 24 112z" /><path fill="#17302a" d="M0 300v-48q100-22 200 0v48zM26 266l24-104 24 104zM128 268l20-88 20 88z" /></symbol>
		<!-- A door left open -->
		<symbol id="s5" viewBox="0 0 200 300"><path fill="url(#w5)" d="M0 0h200v300H0z" /><path fill="#ffcf8a" d="M76 96h52v124H76z" /><path fill="#ffcf8a" opacity=".28" d="M76 220h52l44 80H22z" /><path fill="#24070c" d="M128 96l30-14v152l-30-14z" /><path fill="#24070c" d="M97 160q0-7 5-7t5 7l4 30h-4l-1 30h-8l-1-30h-4zM102 141a6 6 0 1 1 0 12a6 6 0 0 1 0-12" /></symbol>
		<!-- A city at night -->
		<symbol id="s6" viewBox="0 0 200 300"><path fill="url(#w6)" d="M0 0h200v300H0z" /><circle cx="150" cy="58" r="16" fill="#d8dcec" /><path fill="#1a2136" d="M0 170h34v-40h38v60h28v-84h40v70h26v-34h34v158H0z" /><path fill="#0a0d17" d="M0 214h48v-46h34v70h40v-52h44v40h34v74H0z" /><path stroke="#f3bf66" stroke-width="5" stroke-dasharray="4 9" d="M56 180v52M68 180v52M132 198v80M144 198v80M156 198v80M14 226v52M26 226v52" /><path stroke="#c96c4e" stroke-width="4" stroke-dasharray="4 14" d="M112 118v66M126 118v60M48 140v24" /></symbol>
		<!-- A balloon -->
		<symbol id="s7" viewBox="0 0 200 300"><path fill="url(#w7)" d="M0 0h200v300H0z" /><path fill="#c5523c" d="M100 52c34 0 52 24 52 50 0 30-28 50-40 72H88c-12-22-40-42-40-72 0-26 18-50 52-50" /><path fill="#efc37a" d="M100 52c14 0 22 24 22 50 0 30-10 50-14 72H92c-4-22-14-42-14-72 0-26 8-50 22-50" /><path fill="#5a3426" d="M91 190h18v14H91z" /><path fill="none" stroke="#5a3426" stroke-width="1.500" d="M89 174l3 17M111 174l-3 17" /><path fill="#8aa07c" d="M0 262q54-30 112-10t88-12v60H0z" /></symbol>
		<!-- A road through the forest -->
		<symbol id="s8" viewBox="0 0 200 300"><path fill="url(#w8)" d="M0 0h200v300H0z" /><path fill="#dfe7b4" d="M0 0h200L108 150H92z" opacity=".5" /><path fill="#1b3526" d="M0 60l92 100v140H0zM200 60l-92 100v140h92z" /><path fill="#0d1d16" d="M0 130l66 80-30 90H0zM200 130l-66 80 30 90h36z" /><path fill="#53605a" d="M94 158h12l54 142H40z" /><path stroke="#e9dfae" stroke-width="4" stroke-dasharray="16 14" d="M100 176v124" /></symbol>
	</svg>
	<div class="tilt" style={motionStyle(motion)}>
		{#each COLUMNS as column, c (c)}
			<div class="column" style="--c: {c}">
				<!-- Three times, so it goes on without a seam and is always taller than the screen. -->
				{#each [...column, ...column, ...column] as scene, i (i)}<svg viewBox="0 0 200 300"><use href="#s{scene}" /></svg>{/each}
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
	.tilt {
		--wide: max(134px, 25vw);
		--gap: 12px;
		--far: 2925px;
		--count: 7;
		position: absolute;
		top: 50%;
		left: 50%;
		display: grid;
		grid-template-columns: repeat(var(--count), var(--wide));
		gap: var(--gap);
		/* The columns move by a third of their length, some up and some down. From here both always fill the screen. */
		transform-origin: 50% 33.300%;
		transform: translate(-50%, -33.300%) perspective(var(--far)) rotateX(calc(var(--depth) * 0.82)) rotate(var(--angle));
	}
	.column {
		display: grid;
		gap: var(--gap);
	}
	.column:nth-child(even) {
		margin-top: -110px;
	}
	.column > svg {
		display: block;
		width: 100%;
		border-radius: 8px;
	}
	@media (max-width: 899.980px) {
		.column:nth-child(n + 8) {
			display: none;
		}
	}
	@media (min-width: 900px) {
		.tilt {
			--wide: max(165px, 10.700vw + 41px, 13vh);
			--gap: 16px;
			--far: max(110vw + 1800px, 220vh);
			--count: 9;
			left: 71%;
			transform: translate(-50%, -33.300%) perspective(var(--far)) rotateX(var(--depth)) rotate(var(--angle));
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		.column {
			animation: drift calc(120s / var(--speed)) linear infinite;
		}
		.column:nth-child(even) {
			animation-direction: reverse;
			animation-duration: calc(150s / var(--speed));
		}
	}
	/* A third of it, and a third of a gap. */
	@keyframes drift {
		to {
			transform: translateY(calc((-100% - var(--gap)) / 3));
		}
	}
</style>
