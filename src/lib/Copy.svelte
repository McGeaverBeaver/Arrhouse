<script lang="ts">
	import { onMount } from 'svelte';
	let { text }: { text: string } = $props();
	// Browsers only allow this on a secure address. The text can always be selected.
	let can = $state(false);
	let done = $state(false);
	onMount(() => (can = Boolean(navigator.clipboard)));
	async function copy() {
		await navigator.clipboard.writeText(text).then(() => (done = true), () => (can = false));
		setTimeout(() => (done = false), 2500);
	}
</script>

<div>
	<code>{text}</code>
	{#if can}<button type="button" class="btn sec" onclick={copy}>{done ? 'Copied' : 'Copy'}</button>{/if}
	<span class="hear" role="status">{done ? 'Copied' : ''}</span>
</div>

<style>
	div {
		position: relative;
		display: flex;
		align-items: center;
		gap: 12px;
	}
	code {
		flex: 1;
		min-width: 0;
		padding: 12px 14px;
		border-radius: 10px;
		background: var(--bg);
		overflow-wrap: anywhere;
		user-select: all;
	}
	.hear {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
</style>
