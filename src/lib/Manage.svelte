<script lang="ts">
	import type { Component } from 'svelte';
	import type { Part } from './types.js';
	/** For library managers only. Everything else is in manage mode, on the title's own page. The panel is fetched when it is first opened, so nobody else ever loads it. */
	let { at, title, cover = '', label = 'Quick manage', start }: { at: string; title: string; cover?: string; label?: string; /** Opens where a bad copy can be fixed. */ start?: Part } = $props();
	let open = $state(false);
	let Panel = $state.raw<Component<{ at: string; cover?: string; start?: Part; onclose: () => void }>>();

	async function show() {
		open = true;
		// Only fails when the site was updated since this page was opened.
		Panel ??= await import('./ManagePanel.svelte').then((m) => m.default, () => (location.reload(), undefined));
	}
</script>

<button type="button" class="btn sec" aria-haspopup="dialog" aria-label="{label} {title}" onclick={show}>
	<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.600" /><circle cx="8" cy="17" r="2.600" /></svg>{label}
</button>
{#if open && Panel}<Panel {at} {cover} {start} onclose={() => (open = false)} />{/if}
