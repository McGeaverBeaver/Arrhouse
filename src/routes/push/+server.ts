import { error, json } from '@sveltejs/kit';
import { goodEndpoint, publicKey, resume, subscribe, unsubscribe } from '#lib/server/push.ts';
import { sessionOf } from '#lib/server/sessions.ts';
import type { RequestHandler } from './$types';

const read = async (request: Request) => {
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Send JSON.');
	const body = await request.json().catch(() => null);
	if (!goodEndpoint(body?.endpoint)) error(400, 'This browser’s notifications aren’t supported.');
	return body;
};

export const GET: RequestHandler = () => json({ key: publicKey() });

export const POST: RequestHandler = async ({ request, locals, cookies, url }) => {
	const { endpoint, keys } = await read(request);
	const ok = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{10,200}=*$/.test(v);
	if (!ok(keys?.p256dh) || !ok(keys?.auth)) error(400, 'This browser’s notifications aren’t supported.');
	subscribe(locals.user!.id, sessionOf(cookies, url.protocol === 'https:'), endpoint, { p256dh: keys.p256dh, auth: keys.auth });
	return json({ ok: true });
};

/** A browser that already has notifications asks whether they are for whoever is signed in. */
export const PUT: RequestHandler = async ({ request, locals, cookies, url }) => json({ on: resume(locals.user!.id, sessionOf(cookies, url.protocol === 'https:'), (await read(request)).endpoint) });

export const DELETE: RequestHandler = async ({ request, locals }) => {
	unsubscribe(locals.user!.id, (await read(request)).endpoint);
	return json({ ok: true });
};
