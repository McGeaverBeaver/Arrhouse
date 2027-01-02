<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import type LeavingPanel from './LeavingPanel.svelte';
	// Only fetched by somebody who opens it, so nobody else's page has anything of managing titles.
	let props: ComponentProps<typeof LeavingPanel> = $props();
	// A page from before an update asks for a file that isn't there anymore.
	const panel = import('./LeavingPanel.svelte').catch(() => (location.reload(), new Promise<never>(() => {})));
</script>

{#await panel then { default: Panel }}<Panel {...props} />{/await}
