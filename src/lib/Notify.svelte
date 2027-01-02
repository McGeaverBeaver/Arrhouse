<script lang="ts">
	import { devicePush } from './device-push.svelte.ts';
	import { install } from './install.svelte.js';
	/** Offers notifications where people ask for things. Which ones they get is in Settings. */
	let { key }: { key: string } = $props();
	const push = devicePush(() => key);
</script>

{#if push.phase !== 'unknown' && push.phase !== 'none'}
	<div class="panel stack">
		{#if push.phase === 'on'}
			<p>This device shows your notifications.</p>
			<div><a class="txt" href="/settings#notifications">Choose which ones</a></div>
		{:else if push.phase === 'off'}
			<p>Want to hear when something you asked for is ready?</p>
			<div><button class="btn sec" disabled={push.busy} onclick={() => push.turn(true)}>Notify me on this device</button></div>
		{:else if push.phase === 'install'}
			<p>On an iPhone or iPad, notifications work once this site is on your Home Screen.</p>
			<div><button class="btn sec" onclick={() => (install.asking = true)}>Show me how</button></div>
		{:else}
			<p>Notifications are blocked for this site. You can allow them in your browser’s settings.</p>
		{/if}
		{#if push.problem}<p class="warn" role="alert">{push.problem}</p>{/if}
	</div>
{/if}
