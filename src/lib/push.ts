/** This browser's own part of the notifications. */
const mine = async () => ('serviceWorker' in navigator && 'PushManager' in window ? ((await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null) : null);

export const tellPush = (method: 'POST' | 'PUT' | 'DELETE', subscription: PushSubscription) =>
	fetch('/push', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(subscription) });

let asked: Promise<boolean> | null = null;
/**
 * Whether this browser gets the notifications of whoever is signed in. Each sign-in has to ask once, so the
 * notifications go on after signing in again. Those of someone who was here before are ended.
 */
export const resumePush = () => (asked ??= (async () => {
	const subscription = await mine();
	if (!subscription) return false;
	const r = await tellPush('PUT', subscription);
	if (!r.ok) return false;
	const { on } = await r.json();
	if (!on) await subscription.unsubscribe();
	return on === true;
})().catch(() => ((asked = null), false)));

/** After signing out. */
export const endPush = async () => void (await (await mine().catch(() => null))?.unsubscribe().catch(() => {}));
