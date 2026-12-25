<script lang="ts">
	/** Someone's initials, always in the same colour. */
	let { name, size = 40 }: { name: string; size?: number } = $props();
	const letters = $derived(
		name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).filter((_, i, all) => i === 0 || i === all.length - 1).map((w) => [...w][0]).join('').toUpperCase() || '?'
	);
	const hue = $derived([...name].reduce((n, c) => (n * 31 + c.codePointAt(0)!) % 360, 7));
</script>

<span aria-hidden="true" style="--h: {hue}; width: {size}px; height: {size}px; font-size: {Math.round(size * 0.38)}px">{letters}</span>

<style>
	span {
		flex: none;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: hsl(var(--h) 32% 27%);
		color: hsl(var(--h) 75% 88%);
		font-weight: 650;
		letter-spacing: 0.01em;
		line-height: 1;
	}
</style>
