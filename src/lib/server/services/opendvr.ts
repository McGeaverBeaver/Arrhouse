import type { Card } from '#lib/types.ts';
import { connection } from './connections.js';
import { isPublicHost, join, request, ServiceError } from './http.js';
import { runtime } from '../text.js';

/** Recordings from OpenDVR, read with one token for everyone. It leaves out whatever is empty. */
export interface Recording {
	id: string;
	channel: string;
	channelName?: string;
	title: string;
	episodeTitle?: string;
	synopsis?: string;
	imageUrl?: string;
	/** Seconds, as listed in the guide. */
	airing: number;
	airingEnd: number;
	/** The same with the extra minutes around it. */
	start: number;
	end: number;
	durationSec?: number;
	status: 'scheduled' | 'conflict' | 'recording' | 'processing' | 'ready' | 'failed';
	ruleId?: string;
}

interface Ask { method?: 'GET' | 'POST' | 'DELETE'; query?: Record<string, string>; body?: object; timeout?: number }

const NEW_TOKEN = 'Create a new one on OpenDVR’s Admin page, under API token, and enter it in Settings > Connections.';
const wrong = () => new ServiceError('Something answered, but not OpenDVR. Check the address and port.');

/** What OpenDVR said about a refusal, in words that say what to do next. */
function explain(error: ServiceError): ServiceError {
	let said: { error?: string; code?: string };
	try {
		said = JSON.parse(error.detail);
	} catch {
		// Not from OpenDVR itself, or an address it doesn't have.
		return error;
	}
	const reason = String(said?.error ?? '').slice(0, 300).replace(/[\s.]+$/, '');
	const say = (message: string) => new ServiceError(message, error.status, error.detail);
	switch (said?.code) {
		case 'invalid_token': return say(`OpenDVR doesn’t accept this token. It was replaced or turned off, or it isn’t complete. ${NEW_TOKEN}`);
		case 'unauthenticated': return say(`OpenDVR didn’t get an API token from us. ${NEW_TOKEN}`);
		case 'source_not_allowed': return say(`The token is fine, but OpenDVR doesn’t take it from this app’s address. Add the address to the allowed ones on OpenDVR’s Admin page, under API token. OpenDVR says: “${reason}”`);
		case 'forbidden': return say('OpenDVR doesn’t let an API token do that.');
		case 'tuners_busy': return say('No tuner is free right now.');
	}
	return reason ? say(`OpenDVR didn’t accept that: ${reason}.`) : error;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The token can delete everything, so it only ever goes from here to the saved address, in a header. */
export async function askDvr<T>(url: string, token: string, path: string, { method = 'GET', query, body, timeout = 30_000 }: Ask = {}): Promise<T | null> {
	if (!token.startsWith('odvr_')) throw new ServiceError(`This isn’t an OpenDVR API token. Those start with odvr_. ${NEW_TOKEN}`);
	const headers = { accept: 'application/json', authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) };
	const send = () => request(join(url, path, query), headers, timeout, { method, body: body && JSON.stringify(body) });
	let response: Response;
	try {
		response = await send().catch(async (error) => {
			// Only reading may be tried again. Something that was sent could have arrived after all.
			const passing = error instanceof ServiceError && (error.status >= 500 || (error.cause instanceof Error && error.cause.name !== 'TimeoutError'));
			if (method !== 'GET' || !passing) throw error;
			await pause(1000);
			return send();
		});
	} catch (error) {
		throw error instanceof ServiceError ? explain(error) : error;
	}
	const text = await response.text();
	if (!text) return null;
	try {
		return JSON.parse(text) as T;
	} catch {
		throw wrong();
	}
}

/** An empty list can come as null. */
export async function listDvr<T>(url: string, token: string, path: string, options?: Ask): Promise<T[]> {
	const list = await askDvr<T[]>(url, token, path, options);
	if (list !== null && !Array.isArray(list)) throw wrong();
	return list ?? [];
}

/** A recording by channel and time isn't in the guide, so it can lack what the guide would say. */
export const complete = (r: Recording): Recording => ({ ...r, title: r.title || r.channelName || 'A recording', airing: r.airing || r.start || 0, airingEnd: r.airingEnd || r.end || 0, end: r.end || r.airingEnd || 0 });

export const readRecordings = async (url: string, token: string, status: 'library' | 'upcoming') =>
	(await listDvr<Recording>(url, token, '/api/dvr/recordings', { query: { status } })).map(complete);

export async function tryDvr(url: string, token: string): Promise<string> {
	const me = await askDvr<{ admin?: boolean; enabled?: boolean; user?: object }>(url, token, '/api/me');
	if (!me || typeof me !== 'object' || !('user' in me || 'admin' in me || 'enabled' in me)) throw wrong();
	if (me.enabled !== false && !me.admin) throw new ServiceError(`OpenDVR took the token, but not as an admin’s. ${NEW_TOKEN}`);
	const n = (await readRecordings(url, token, 'library')).filter((r) => r.status === 'ready').length;
	return `Connected. Found ${n} ${n === 1 ? 'recording' : 'recordings'}.${me.enabled === false ? ' Sign-in is turned off in OpenDVR, so it doesn’t check the token, and anyone on your network can use it.' : ''}`;
}

let kept: Recording[] = [];
/** When that was read, or 0 after it couldn't be. */
let readAt = 0;
export const recordings = () => ({ list: kept, at: readAt });

export async function refreshRecordings() {
	const c = connection('opendvr');
	try {
		kept = c ? await readRecordings(c.url, c.key, 'library') : [];
		readAt = c ? Date.now() : 0;
	} catch (error) {
		readAt = 0;
		console.error('Recordings could not be updated:', error instanceof Error ? error.message : error);
	}
}

export const clock = (at: number) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export function whenOn(at: number, now = Date.now()): string {
	const [then, today] = [new Date(at), new Date(now)];
	const days = Math.round((+new Date(today.getFullYear(), today.getMonth(), today.getDate()) - +new Date(then.getFullYear(), then.getMonth(), then.getDate())) / 864e5);
	if (days <= 0) return then.getHours() >= 17 ? 'Tonight' : 'Today';
	if (days === 1) return then.getHours() >= 17 ? 'Last night' : 'Yesterday';
	return days < 7 ? then.toLocaleDateString('en-US', { weekday: 'long' }) : then.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
}

export interface TvCard extends Card { href: string; badge: string }

/** One card for each program, the newest first. What is being recorded now comes before everything else. */
export function recorded(app: string, limit: number): TvCard[] {
	const now = kept.filter((r) => r.status === 'recording');
	const groups = new Map<string, Recording[]>();
	for (const r of kept.filter((r) => r.status === 'ready').sort((a, b) => b.airing - a.airing)) groups.set(r.title, [...(groups.get(r.title) ?? []), r]);
	const base = app.replace(/\/+$/, '');
	const card = (r: Recording, note: string, href: string, badge = ''): TvCard => ({
		key: r.id, title: r.title, note, meta: r.episodeTitle ?? '', summary: r.synopsis ?? '', poster: '', backdrop: pictureAt(r) ? `/img/tv/${encodeURIComponent(r.id)}` : '', href: base + href, badge
	});
	return [
		...now.map((r) => card(r, [`On until ${clock(r.airingEnd * 1000)}`, r.channelName].filter(Boolean).join(' · '), '/dvr', 'Recording')),
		...[...groups.values()].map((all) => {
			const r = all[0];
			const when = whenOn(r.airing * 1000);
			if (all.length > 1) return card(r, `${when} · ${all.length} recordings`, '/dvr');
			return card(r, [when, runtime((r.durationSec || r.airingEnd - r.airing) * 1000)].filter(Boolean).join(' · '), `/recordings/${encodeURIComponent(r.id)}`);
		})
	].slice(0, limit);
}

/** The TV guide's own picture. Addresses inside the house are never fetched, whatever the guide says. */
function pictureAt(r: Recording): URL | null {
	try {
		const url = new URL(r.imageUrl ?? '');
		if (process.env.GUIDE_IMAGE_URL) return new URL(url.pathname, process.env.GUIDE_IMAGE_URL);
		url.protocol = 'https:';
		return isPublicHost(url) ? url : null;
	} catch {
		return null;
	}
}
export function tvPicture(id: string): URL | null {
	const r = kept.find((r) => r.id === id);
	return r ? pictureAt(r) : null;
}
