/// <reference lib="webworker" />
import { version } from '$app/env';
const worker = self as unknown as ServiceWorkerGlobalScope;

/** Holds only the site's own code and the page for no connection. Never a page about someone. */
const CACHE = `home-${version}`;
const OFFLINE = '/offline';

worker.addEventListener('install', (event) => {
	void worker.skipWaiting();
	event.waitUntil(caches.open(CACHE).then((cache) => cache.add(new Request(OFFLINE, { cache: 'reload' }))));
});

worker.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
			await worker.registration.navigationPreload?.enable();
			await worker.clients.claim();
		})()
	);
});

/** Answers that come from Cloudflare or the web server when the app itself doesn't respond, such as during an update. */
const isDown = (r: Response) => !r.headers.has('x-home') && ([502, 503, 504].includes(r.status) || (r.status >= 520 && r.status <= 530));

async function open(event: FetchEvent): Promise<Response> {
	const offline = async () => (await caches.match(OFFLINE)) ?? Response.error();
	try {
		const response = ((await event.preloadResponse) as Response | undefined) ?? (await fetch(event.request));
		return isDown(response) ? await offline() : response;
	} catch {
		return offline();
	}
}

/** These files never change under the same name. */
async function code(event: FetchEvent): Promise<Response> {
	const kept = await caches.match(event.request);
	if (kept) return kept;
	const response = await fetch(event.request);
	if (response.ok) {
		const copy = response.clone();
		event.waitUntil(caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => {}));
	}
	return response;
}

worker.addEventListener('fetch', (event) => {
	const { request } = event;
	const url = new URL(request.url);
	if (request.method !== 'GET' || url.origin !== worker.location.origin) return;
	if (request.mode === 'navigate') event.respondWith(open(event));
	else if (url.pathname.startsWith('/_app/immutable/')) event.respondWith(code(event));
});

worker.addEventListener('push', (event) => {
	const { title, body, url } = event.data?.json() ?? {};
	event.waitUntil(worker.registration.showNotification(title ?? 'Ready to watch', { body, icon: '/app-icon/192.png', data: { url } }));
});

worker.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const url = new URL(event.notification.data?.url ?? '/', worker.location.origin).href;
	event.waitUntil(
		(async () => {
			const [there] = await worker.clients.matchAll({ type: 'window' });
			// A window that is on another site by now, such as the sign-in page, can't be sent anywhere.
			const moved = await there?.navigate(url).catch(() => null);
			if (moved) await moved.focus();
			else await worker.clients.openWindow(url);
		})()
	);
});
