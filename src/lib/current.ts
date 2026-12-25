import { onMount } from 'svelte';
import { version } from '$app/env';
import { beforeNavigate, refreshAll } from '$app/navigation';
import { updated } from '$app/state';

/** Someone may be typing, or reading a popup. That is no moment to start the page again. */
const busy = () => document.querySelector('dialog[open]') !== null || !!document.activeElement?.matches('input, select, textarea');

/**
 * Keeps an installed app up to date by itself. A phone can leave it open for weeks, and it has no reload button.
 * A new version is taken when someone goes to another page or comes back to the app.
 * Without a version of the icons, nothing is kept in the browser.
 */
export function stayCurrent(icons: () => string | null) {
	beforeNavigate(({ willUnload, to }) => {
		if (updated.current && !willUnload && to?.url) location.href = to.url.href;
	});
	onMount(() => {
		// A new logo counts too, because the page for no connection shows it.
		if (!import.meta.env.DEV && icons() !== null && 'serviceWorker' in navigator) void navigator.serviceWorker.register(`/service-worker.js?v=${version}-${icons()}`).catch(() => {});
		let left = 0;
		const look = async () => {
			if (document.visibilityState === 'hidden') return void (left = Date.now());
			if (!left || Date.now() - left < 60_000) return;
			left = 0;
			const newer = await updated.check().catch(() => false);
			if (busy()) return;
			if (newer) location.reload();
			else if (navigator.onLine) await refreshAll().catch(() => {});
		};
		document.addEventListener('visibilitychange', look);
		return () => document.removeEventListener('visibilitychange', look);
	});
}
