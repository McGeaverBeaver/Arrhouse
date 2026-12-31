import type { SessionUser, Watched } from '#lib/types.ts';
import { getSetting } from '../db.js';
import { ago, plural } from '../text.js';
import { connection } from './connections.js';
import { getJson, join, ServiceError } from './http.js';
import { accountNumber, type Item } from './media.js';

/** What was watched on Plex, from Tautulli. history.ts says who gets to see what of it. */

interface Answer<T> { response?: { result?: string; message?: string | null; data?: T } }

async function ask<T>(url: string, key: string, cmd: string, query: Record<string, string> = {}): Promise<T> {
	let answer: Answer<T>;
	try {
		answer = await getJson<Answer<T>>(join(url, '/api/v2', { cmd, ...query }), { 'x-api-key': key }, 15_000);
	} catch (error) {
		throw error instanceof ServiceError ? explain(error) : error;
	}
	if (answer?.response?.result !== 'success') throw new ServiceError('Something answered, but not Tautulli. Check the address and port.');
	return answer.response.data as T;
}

function explain(error: ServiceError): ServiceError {
	const says = (words: string) => error.detail.includes(words);
	if (says('Parameter apikey is required')) return new ServiceError('This Tautulli is too old. Update it to version 2.18 or later.', error.status);
	if (says('API not enabled')) return new ServiceError('The API is turned off in Tautulli. Turn on “Enable API” in its Settings, under Web Interface.', error.status);
	if (says('API key not generated')) return new ServiceError('Tautulli has no API key yet. Make one in its Settings, under Web Interface.', error.status);
	return error;
}

export async function tryTautulli(url: string, key: string): Promise<string> {
	const server = await ask<{ pms_identifier?: string; pms_name?: string } | null>(url, key, 'get_server_info');
	if (!server?.pms_identifier) throw new ServiceError('Tautulli isn’t set up with a Plex server yet.');
	const ours = getSetting('plex_machine');
	// Titles are only known by their number on one server.
	if (ours && server.pms_identifier !== ours) throw new ServiceError(`This Tautulli follows another Plex server, ${server.pms_name || 'without a name'}.`);
	return `Connected. It follows ${server.pms_name || 'your Plex server'}.`;
}

// ---- For everyone.

interface Stat { stat_id: string; rows?: { rating_key?: number | string; grandparent_rating_key?: number | string; users_watched?: number | string; total_plays?: number; live?: number }[] }

/** With one viewer, the row would tell what that person watches. */
export const FEWEST = 2;
export const DAYS = 30;

export async function popular(): Promise<string[]> {
	const c = connection('tautulli');
	if (!c) return [];
	const kinds = await Promise.all(['popular_movies', 'popular_tv'].map((stat_id) => ask<Stat[] | Stat | null>(c.url, c.key, 'get_home_stats', { stat_id, time_range: String(DAYS), stats_count: '40' })));
	return kinds
		.flatMap((k) => (Array.isArray(k) ? k : k ? [k] : []))
		.flatMap((s) => (s.rows ?? []).map((r) => ({ key: String((s.stat_id === 'popular_tv' && r.grandparent_rating_key) || r.rating_key || ''), people: Number(r.users_watched) || 0, plays: Number(r.total_plays) || 0, live: Boolean(Number(r.live)) })))
		.filter((r) => r.key && !r.live && r.people >= FEWEST)
		.sort((a, b) => b.people - a.people || b.plays - a.plays)
		.map((r) => r.key);
}

// ---- For the person who watched it.

interface Play { date: number; full_title?: string; title?: string; grandparent_title?: string; media_type: string; media_index?: number | string; parent_media_index?: number | string; percent_complete?: number; /** 1 once it counts as watched, by the limits set in Tautulli. */ watched_status?: number; rating_key?: number | string; grandparent_rating_key?: number | string }
interface History { recordsFiltered?: number; data?: Play[] }

const history = (query: Record<string, string>): Promise<History> | null => {
	const c = connection('tautulli');
	return c && ask<History>(c.url, c.key, 'get_history', { include_activity: '0', order_column: 'date', order_dir: 'desc', ...query });
};

/** What someone watched, latest first, each title once. Only for choosing what to suggest to that same person. */
export async function watchedBy(user: Pick<SessionUser, 'id' | 'email'>): Promise<{ key: string; title: string; at: number }[]> {
	const id = await accountNumber(user);
	const got = id ? await history({ user_id: id, length: '300' }) : null;
	const seen = new Map<string, { key: string; title: string; at: number }>();
	for (const p of got?.data ?? []) {
		const show = p.media_type === 'episode';
		// What was turned off soon says nothing about what they like.
		if (!show && (p.media_type !== 'movie' || Number(p.percent_complete) < 40)) continue;
		const key = String((show ? p.grandparent_rating_key : p.rating_key) || '');
		if (key && !seen.has(key)) seen.set(key, { key, title: (show ? p.grandparent_title : p.full_title || p.title) || '', at: p.date * 1000 });
	}
	return [...seen.values()];
}

/** What someone watched to the end since then: "2x4" for an episode, "movie" for a movie. Only for that same person's Home. */
export async function finishedBy(user: Pick<SessionUser, 'id' | 'email'>, kind: 'movie' | 'tv', keys: string[], since: number): Promise<Set<string>> {
	const id = await accountNumber(user);
	const got = id
		? await history({
				user_id: id, [kind === 'movie' ? 'rating_key' : 'grandparent_rating_key']: keys.join(','), grouping: '0', length: '2000',
				// Tautulli counts whole days, in its own time zone.
				after: new Date(since - 86_400_000).toISOString().slice(0, 10)
			})
		: null;
	const plays = (got?.data ?? []).filter((p) => Number(p.watched_status) === 1 && p.date * 1000 >= since);
	return new Set(plays.map((p) => (kind === 'movie' ? 'movie' : `${p.parent_media_index}x${p.media_index}`)));
}

// ---- For admins only.

/** What someone watched last. Null when it isn't known who they are on Plex. */
export async function lastWatchedBy(user: Pick<SessionUser, 'id' | 'email'>): Promise<Watched[] | null> {
	const id = await accountNumber(user);
	if (!id) return null;
	const got = await history({ user_id: id, length: '40' });
	return (got?.data ?? []).filter((p) => ['movie', 'episode', 'live'].includes(p.media_type)).slice(0, 6).map((p) => ({
		title: (p.media_type === 'episode' && p.grandparent_title) || p.full_title || p.title || 'Something',
		note: [
			p.media_type === 'episode' && p.parent_media_index && p.media_index && `S${p.parent_media_index} E${p.media_index}`,
			p.media_type === 'live' && 'Live TV',
			ago(p.date * 1000),
			// The credits are rarely watched.
			p.media_type !== 'live' && Number(p.percent_complete) < 85 && `stopped at ${Number(p.percent_complete) || 0}%`
		].filter(Boolean).join(' · ')
	}));
}

/** When a title was last watched, in words. Empty when Tautulli isn't connected or can't know. */
export async function lastWatched(item: Pick<Item, 'key' | 'type'>): Promise<string> {
	const got = await history({ [item.type === 'show' ? 'grandparent_rating_key' : 'rating_key']: item.key, length: '1' });
	if (!got) return '';
	const last = got.data?.[0];
	// It only knows what happened since it was installed, and forgets a title that was added again.
	return last ? `Last watched ${ago(last.date * 1000)} · ${plural(got.recordsFiltered || 1, 'play')} in all` : 'Tautulli has no record of anyone watching this.';
}
