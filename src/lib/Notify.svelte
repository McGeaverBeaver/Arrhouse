<script lang="ts">
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { install } from './install.svelte.js';
	import { resumePush, tellPush } from './push.js';
	let { key, title = '' }: { key: string; title?: string } = $props();
	let phase = $state<'unknown' | 'off' | 'on' | 'blocked' | 'install'>('unknown');
	let problem = $state('');
	const also = $derived([...(page.data.rights.includes('requests') ? ['when a request waits for your approval'] : []), ...(page.data.rights.includes('reports') ? ['when someone reports a problem'] : [])]);

	onMount(async () => {
		if (!('serviceWorker' in navigator)) return;
		if (!('PushManager' in window)) {
			// iPhones only allow this once the site is on the Home Screen.
			if (/iPhone|iPad/.test(navigator.userAgent)) phase = 'install';
			return;
		}
		if (Notification.permission === 'denied') return void (phase = 'blocked');
		const on = await resumePush();
		const registration = await navigator.serviceWorker.ready;
		phase = on || (await registration.pushManager.getSubscription()) ? 'on' : 'off';
	});

	async function turnOn() {
		problem = '';
		if ((await Notification.requestPermission()) !== 'granted') return void (phase = Notification.permission === 'denied' ? 'blocked' : 'off');
		try {
			const registration = await navigator.serviceWorker.ready;
			const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
			if (!(await tellPush('POST', subscription)).ok) {
				await subscription.unsubscribe();
				throw new Error('refused');
			}
			phase = 'on';
		} catch {
			problem = 'That didn’t work in this browser. Please try again, or use another one.';
		}
	}
	async function turnOff() {
		const subscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
		if (subscription) {
			await tellPush('DELETE', subscription).catch(() => {});
			await subscription.unsubscribe();
		}
		phase = 'off';
	}
</script>

{#if phase !== 'unknown'}
	<div class="panel">
		{#if title}<header><h2>{title}</h2></header>{/if}
		<div class="stack">
		{#if phase === 'on'}
			<p>This device will tell you when something you asked for is approved, declined or ready{also.length ? `, ${also.join(', ')}` : ''}.</p>
			<div><button class="txt" onclick={turnOff}>Turn off notifications</button></div>
		{:else if phase === 'off'}
			<p>Want to know when something you asked for is approved or ready{also.length ? `, ${also.join(', ')}` : ''}?</p>
			<div><button class="btn sec" onclick={turnOn}>Notify me on this device</button></div>
		{:else if phase === 'install'}
			<p>On an iPhone or iPad, notifications work once this site is on your Home Screen.</p>
			<div><button class="btn sec" onclick={() => (install.asking = true)}>Show me how</button></div>
		{:else}
			<p>Notifications are blocked for this site. You can allow them in your browser’s settings.</p>
		{/if}
		{#if problem}<p class="warn" role="alert">{problem}</p>{/if}
		</div>
	</div>
{/if}
