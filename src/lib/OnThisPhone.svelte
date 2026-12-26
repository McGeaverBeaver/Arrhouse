<script lang="ts">
	import { answer, canOpen, OPENS_WEB_APPS, opensApp, phone, PHONE_APPS } from './phone.svelte.js';
	import type { Native } from './types.js';
	let { apps }: { apps: Native[] } = $props();
	const here = $derived(apps.filter(canOpen));
</script>

{#if here.length}
	<section class="panel">
		<h2>On this device</h2>
		<p class="soft">Open these in their own app instead of the website.</p>
		{#each here as app (app)}
			<label class="switch">{PHONE_APPS[app].name}<input type="checkbox" checked={opensApp(app)} onchange={(e) => answer(app, e.currentTarget.checked ? 'app' : 'web')} /></label>
		{/each}
	</section>
{/if}
{#if phone.chrome}
	<section class="panel">
		<h2>Web apps on this phone</h2>
		{#if phone.chrome >= OPENS_WEB_APPS}
			<p class="soft">Sites you installed with Chrome open as their own app.</p>
			<p class="soft">Still opens as a website? Hold its icon, then tap App info > Open by default, and turn on supported links.</p>
		{:else}
			<p class="soft">Update Chrome to open installed sites as their own app.</p>
		{/if}
	</section>
{/if}

<style>
	p {
		margin: 6px 0 8px;
	}
</style>
