<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	/** A walk past the real pages of the public demo. The part it's about stays bright, and nothing else can be pressed until it ends. */
	let { admin }: { admin: boolean } = $props();

	interface Stop { at: string; find: string; /** Which one of those, by a heading in it. */ about?: string; title: string; text: string }
	const stops = $derived<Stop[]>([
		{ at: '/', find: 'main > section', about: 'New movies', title: 'What’s new comes first', text: 'People open the site and see the latest movies and episodes, and how far their own requests are. One press plays it.' },
		{ at: '/', find: 'header form', title: 'One search for everything', text: 'If you have it, it plays. If you don’t, they can ask for it right there. No second site to explain.' },
		{ at: '/apps', find: '#main section', title: 'Your other apps', text: 'Photos, recipes, files: whatever else you run. Everyone sees only the apps you give them.' },
		...(admin
			? [
					{ at: '/activity', find: '#main section', title: 'Your side of it', text: 'Requests to approve, downloads that need you, and who’s watching. Family and friends never see this page.' },
					{ at: '/settings', find: 'nav[aria-label="Settings"] > div', about: 'Site', title: 'Make it yours', text: 'Connect your apps, choose who gets in, and give it your own name, logo and colour.' }
				]
			: [{ at: '/settings', find: 'nav[aria-label="Settings"] > div', about: 'You', title: 'Little to set up', text: 'People choose what comes first and which apps they see. Everything else stays with you.' }]),
		{ at: '/', find: '.mark.inside', title: 'Now look around', text: `Press Demo to see it as ${admin ? 'a friend' : 'the admin'}, start over, or take this tour again.` }
	]);

	let dialog = $state<HTMLDialogElement>();
	let card = $state<HTMLElement>();
	let on = $state(false);
	let n = $state(0);
	let hole = $state<{ x: number; y: number; w: number; h: number } | null>(null);
	let place = $state<{ x: number; y: number } | null>(null);
	const stop = $derived(stops[Math.min(n, stops.length - 1)]);

	const seen = (s: Stop) =>
		[...document.querySelectorAll<HTMLElement>(s.find)].find((e) => e.getClientRects().length > 0 && (!s.about || [...e.querySelectorAll('h2')].some((h) => h.textContent.trim() === s.about)));

	export async function start() {
		on = true;
		await tick();
		dialog?.showModal();
		card?.querySelector<HTMLElement>('.pri')?.focus();
		await go(0);
	}
	async function go(to: number) {
		n = to;
		hole = null;
		if (page.url.pathname === stops[to].at) return;
		await goto(stops[to].at, { replaceState: true });
		// A new page takes the focus with it, and then the keys do nothing here.
		if (dialog?.open) card?.querySelector<HTMLElement>('.pri')?.focus({ preventScroll: true });
	}
	const next = () => (n < stops.length - 1 ? go(n + 1) : dialog?.close());
	const back = () => n > 0 && go(n - 1);
	function keys(e: KeyboardEvent) {
		if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
		e.preventDefault();
		if (e.key === 'ArrowLeft') void back();
		else if (n < stops.length - 1) void next();
	}

	/** Rows arrive and pictures load while it's open, so it keeps looking where the part is now. */
	$effect(() => {
		if (!on || !card) return;
		const s = stop;
		const box = card;
		const since = performance.now();
		const GAP = 14;
		const EDGE = 12;
		let scrolled: HTMLElement | undefined;
		let frame = 0;
		const look = () => {
			frame = requestAnimationFrame(look);
			const [W, H] = [document.documentElement.clientWidth, innerHeight];
			const [w, h] = [box.offsetWidth, box.offsetHeight];
			const fit = (v: number, most: number) => Math.round(Math.max(EDGE, Math.min(v, most - EDGE)));
			const el = page.url.pathname === s.at ? seen(s) : undefined;
			if (!el) {
				// Without the part, such as a row someone turned off, it still tells its story.
				if (!place || performance.now() - since > 1500) place = { x: fit((W - w) / 2, W - w), y: fit((H - h) / 2, H - h) };
				return;
			}
			const head = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
			const bar = document.querySelector('nav.tabs')!.getBoundingClientRect();
			// On a phone the menu is at the bottom.
			const floor = bar.top > H / 2 ? bar.top : H;
			if (scrolled !== el) {
				scrolled = el;
				if (!el.closest('header') && getComputedStyle(el).position !== 'fixed') {
					const r = el.getBoundingClientRect();
					const free = floor - head;
					// In the upper part when the card still fits below it, or else right under the menu.
					scrollBy({ top: r.top - head - Math.max(GAP, (free - r.height - h - GAP) / 2), behavior: 'instant' });
				}
			}
			const r = el.getBoundingClientRect();
			const fixed = el.closest('header') !== null || getComputedStyle(el).position === 'fixed';
			const [top, low] = fixed ? [0, H] : [head, floor];
			const x = Math.max(4, r.left - 8);
			const y = Math.max(top, r.top - 8);
			const now = { x, y, w: Math.min(W - 4, r.right + 8) - x, h: Math.max(0, Math.min(low - 4, r.bottom + 8) - y) };
			const mid = fit(Math.min(now.x, W - w), W - w);
			const spots = [
				{ x: mid, y: now.y + now.h + GAP },
				{ x: mid, y: now.y - GAP - h },
				{ x: now.x + now.w + GAP, y: fit(now.y, H - h) }
			];
			const free = spots.find((p) => p.y >= EDGE && p.y + h <= floor - EDGE / 2 && p.x + w <= W - EDGE + 1) ?? { x: fit(W - w, W - w), y: Math.round(floor - h - EDGE) };
			if (!hole || Object.keys(now).some((k) => Math.abs(now[k as 'x'] - hole![k as 'x']) > 0.5)) hole = now;
			if (!place || place.x !== Math.round(free.x) || place.y !== Math.round(free.y)) place = { x: Math.round(free.x), y: Math.round(free.y) };
		};
		look();
		return () => cancelAnimationFrame(frame);
	});
</script>

{#if on}
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<dialog bind:this={dialog} class={['tour', !hole && 'dim']} aria-labelledby="stop" onkeydown={keys} onclose={() => ((on = false), (hole = place = null))}>
		{#if hole}<div class="hole" style="left:{hole.x}px; top:{hole.y}px; width:{hole.w}px; height:{hole.h}px"></div>{/if}
		<div class="card" bind:this={card} style="left:{place?.x ?? 0}px; top:{place?.y ?? 0}px" style:visibility={place ? null : 'hidden'}>
			<div class="top"><span class="soft">{n + 1} of {stops.length}</span><button class="txt" type="button" onclick={() => dialog?.close()}>End the tour</button></div>
			<div aria-live="polite">
				<h2 id="stop">{stop.title}</h2>
				<p>{stop.text}</p>
			</div>
			<div class="acts">
				<button class="btn pri" type="button" onclick={next}>{n < stops.length - 1 ? 'Next' : 'Done'}</button>
				{#if n}<button class="btn sec" type="button" onclick={back}>Back</button>{/if}
			</div>
		</div>
	</dialog>
{/if}

<style>
	.tour {
		position: fixed;
		inset: 0;
		width: 100%;
		height: 100%;
		max-width: none;
		max-height: none;
		margin: 0;
		padding: 0;
		border: 0;
		background: none;
		color: var(--ink);
		overflow: hidden;
	}
	.tour::backdrop {
		background: none;
	}
	.dim {
		background: rgb(0 0 0 / 0.66);
	}
	.hole {
		position: absolute;
		border-radius: 14px;
		box-shadow:
			0 0 0 2px var(--ink),
			0 0 0 200vmax rgb(0 0 0 / 0.66);
	}
	.card {
		position: absolute;
		width: min(380px, calc(100% - 24px));
		padding: 12px 20px 20px;
		border: 1px solid var(--line);
		border-radius: 16px;
		background: var(--card);
		box-shadow: 0 18px 50px rgb(0 0 0 / 0.6);
	}
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 15px;
	}
	h2 {
		margin: 2px 0 8px;
	}
	.acts {
		margin-top: 18px;
	}
	@media (prefers-reduced-motion: no-preference) {
		.hole,
		.card {
			transition:
				left 0.25s,
				top 0.25s,
				width 0.25s,
				height 0.25s;
		}
	}
</style>
