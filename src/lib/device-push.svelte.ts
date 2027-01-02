import { onMount } from 'svelte';
import { resumePush, tellPush } from './push.js';

/** Whether this browser shows notifications, and turning that on and off. `none` is a browser that can't. */
export function devicePush(key: () => string) {
	let phase = $state<'unknown' | 'none' | 'off' | 'on' | 'blocked' | 'install'>('unknown');
	let problem = $state('');
	let busy = $state(false);

	onMount(async () => {
		if (!('serviceWorker' in navigator)) return void (phase = 'none');
		// iPhones only allow this once the site is on the Home Screen.
		if (!('PushManager' in window)) return void (phase = /iPhone|iPad/.test(navigator.userAgent) ? 'install' : 'none');
		if (Notification.permission === 'denied') return void (phase = 'blocked');
		const on = await resumePush();
		const registration = await navigator.serviceWorker.ready;
		phase = on || (await registration.pushManager.getSubscription()) ? 'on' : 'off';
	});

	async function turnOn() {
		if ((await Notification.requestPermission()) !== 'granted') return void (phase = Notification.permission === 'denied' ? 'blocked' : 'off');
		try {
			const registration = await navigator.serviceWorker.ready;
			const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key() });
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
	return {
		get phase() { return phase; },
		get problem() { return problem; },
		get busy() { return busy; },
		async turn(on: boolean) {
			if (busy) return;
			[busy, problem] = [true, ''];
			await (on ? turnOn() : turnOff()).finally(() => (busy = false));
		}
	};
}
