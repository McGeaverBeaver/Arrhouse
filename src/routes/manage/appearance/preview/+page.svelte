<script lang="ts">
	/** The sign-in page as others see it, in a frame in Appearance or in a tab of its own. Nothing on it can be pressed. */
	import { onMount } from 'svelte';
	import type { Look } from '#lib/look.ts';
	import Choose from '../../../auth/choose/+page.svelte';
	import Jellyfin from '../../../auth/jellyfin/+page.svelte';
	let { data } = $props();
	/** What was picked in Appearance and isn't saved yet. */
	let look = $state.raw<Look>();
	const site = $derived({ ...data.site, ...look });
	const wall = $derived(look ? look.wall : data.wall);

	onMount(() => {
		const from: Window | null = window.opener ?? (window.parent === window ? null : window.parent);
		const hear = (e: MessageEvent) => {
			if (from && e.source === from && e.origin === location.origin) look = e.data;
		};
		window.addEventListener('message', hear);
		from?.postMessage('look', location.origin);
		return () => window.removeEventListener('message', hear);
	});
</script>

<div inert>
	{#if data.jellyfin}<Jellyfin data={{ ...data, ...data.jellyfin, site, wall }} form={null} />
	{:else}<Choose data={{ ...data, ...data.choose, site, wall }} />{/if}
</div>
