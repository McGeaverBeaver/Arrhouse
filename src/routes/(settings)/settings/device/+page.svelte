<script lang="ts">
	import InstallPanel from '#lib/InstallPanel.svelte';
	import OnThisPhone from '#lib/OnThisPhone.svelte';
	import { NATIVES } from '#lib/types.ts';
	let { data } = $props();
	const natives = $derived(NATIVES.filter((n) => (n === 'plex' && data.plexApp) || data.natives.includes(n)));
</script>

<InstallPanel />
<OnThisPhone apps={natives} />
<p class="none">There’s nothing to set in this browser.</p>

<style>
	/* What a device can do is only known in the browser. */
	:global(.panel) ~ .none {
		display: none;
	}
</style>
