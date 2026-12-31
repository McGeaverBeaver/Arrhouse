<script lang="ts">
	/** From here to there, with two handles. Without a limit it sends nothing. */
	let { name, label, min, max, step, value, say }: { name: string; label: string; min: number; max: number; step: number; value: readonly [number, number]; say: (from: number, to: number) => string } = $props();
	let from = $derived(value[0]);
	let to = $derived(value[1]);
	const set = $derived(from !== min || to !== max);
	/** A handle is 26 wide, so its middle never gets closer to the end than half of that. */
	const at = (v: number) => `calc(13px + (100% - 26px) * ${(v - min) / (max - min)})`;

	// A press on the line brings the nearest handle there, and it can be dragged on from there.
	let first = $state<HTMLInputElement>();
	let last = $state<HTMLInputElement>();
	let held: '' | 'from' | 'to' = '';
	/** Where a finger came down, until it's clear that it isn't scrolling. */
	let finger: { x: number; y: number } | null = null;
	let before: [number, number] = [0, 0];
	const lower = (v: number) => Math.max(min, Math.min(v, to - step));
	const upper = (v: number) => Math.min(max, Math.max(v, from + step));
	const under = (e: PointerEvent) => {
		const line = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const part = Math.min(1, Math.max(0, (e.clientX - line.left - 13) / (line.width - 26)));
		return min + Math.round((part * (max - min)) / step) * step;
	};
	function put(e: PointerEvent) {
		if (held === 'from') from = lower(under(e));
		else if (held === 'to') to = upper(under(e));
	}
	function move(e: PointerEvent) {
		if (!held) return;
		if (finger) {
			const [x, y] = [Math.abs(e.clientX - finger.x), Math.abs(e.clientY - finger.y)];
			if (x < 8 || x < y * 2) return;
			finger = null;
		}
		put(e);
	}
	function press(e: PointerEvent) {
		if (e.button || e.target instanceof HTMLInputElement) return;
		const v = under(e);
		held = Math.abs(v - from) < Math.abs(v - to) || v < from ? 'from' : 'to';
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		before = [from, to];
		// With a finger this can still become scrolling, so it waits until it moves sideways or lets go.
		finger = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY } : null;
		if (!finger) put(e);
	}
	function release(e: PointerEvent) {
		if (!held) return;
		put(e);
		(held === 'from' ? first : last)?.focus({ preventScroll: true });
		held = '';
	}
	/** It became scrolling after all. */
	function cancel() {
		if (held) [from, to] = before;
		held = '';
	}
</script>

<div class="between" role="group" aria-label={label}>
	<p><strong>{label}</strong><span class="soft">{set ? say(from, to) : 'Any'}</span></p>
	<!-- The handles work with the keyboard. -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="line" onpointerdown={press} onpointermove={move} onpointerup={release} onpointercancel={cancel} style:--from={at(from)} style:--to={at(to)}>
		<input bind:this={first} type="range" aria-label="{label}, from" {min} {max} {step} value={from} oninput={(e) => (e.currentTarget.value = String((from = lower(Number(e.currentTarget.value)))))} />
		<input bind:this={last} type="range" aria-label="{label}, to" {min} {max} {step} value={to} oninput={(e) => (e.currentTarget.value = String((to = upper(Number(e.currentTarget.value)))))} />
	</div>
	{#if set}<input type="hidden" {name} value="{from}-{to}" />{/if}
</div>

<style>
	p {
		display: flex;
		justify-content: space-between;
		gap: 16px;
	}
	strong {
		font-weight: 600;
	}
	.line {
		position: relative;
		height: 44px;
		cursor: pointer;
		touch-action: pan-y;
		user-select: none;
		-webkit-user-select: none;
	}
	.line::before {
		content: '';
		position: absolute;
		inset: 20px 0 auto;
		height: 4px;
		border-radius: 4px;
		background: linear-gradient(to right, #55555b var(--from), var(--acc) var(--from) var(--to), #55555b var(--to));
	}
	input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 44px;
		margin: 0;
		appearance: none;
		background: none;
		pointer-events: none;
		outline: 0;
	}
	input::-webkit-slider-thumb {
		appearance: none;
		pointer-events: auto;
		width: 26px;
		height: 26px;
		border: 0;
		border-radius: 50%;
		background: #fff;
		cursor: pointer;
	}
	input::-moz-range-thumb {
		pointer-events: auto;
		width: 26px;
		height: 26px;
		border: 0;
		border-radius: 50%;
		background: #fff;
		cursor: pointer;
	}
	input:focus-visible::-webkit-slider-thumb {
		outline: 3px solid var(--acc);
		outline-offset: 2px;
	}
	input:focus-visible::-moz-range-thumb {
		outline: 3px solid var(--acc);
		outline-offset: 2px;
	}
</style>
