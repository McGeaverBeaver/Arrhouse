<script lang="ts">
	/** From here to there, with two handles. Without a limit it sends nothing. */
	let { name, label, min, max, step, value, say }: { name: string; label: string; min: number; max: number; step: number; value: readonly [number, number]; say: (from: number, to: number) => string } = $props();
	let from = $derived(value[0]);
	let to = $derived(value[1]);
	const set = $derived(from !== min || to !== max);
	const at = (v: number) => `${((v - min) / (max - min)) * 100}%`;
</script>

<div class="between" role="group" aria-label={label}>
	<p><strong>{label}</strong><span class="soft">{set ? say(from, to) : 'Any'}</span></p>
	<div class="line" style:--from={at(from)} style:--to={at(to)}>
		<input type="range" aria-label="{label}, from" {min} {max} {step} value={from} oninput={(e) => (e.currentTarget.value = String((from = Math.min(Number(e.currentTarget.value), to - step))))} />
		<input type="range" aria-label="{label}, to" {min} {max} {step} value={to} oninput={(e) => (e.currentTarget.value = String((to = Math.max(Number(e.currentTarget.value), from + step))))} />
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
