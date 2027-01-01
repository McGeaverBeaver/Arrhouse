import { audit } from '../db.js';
import { connection } from './connections.js';
import { drop, queues, read, send, works, type Arr, type Work } from './arr.js';
import { ServiceError } from './http.js';
import { allRequests, checkLibrarySoon, hasShowLimit, isOpen, isPending, isReady, removeRequests, REQUEST, resetTitle, titleDetails, type Kind, type Request } from './seerr.js';
import { told } from './told.js';

/** Keeps the requests in step with what Sonarr and Radarr have: when a title is deleted there, and when somebody cancels. */

export const arrOf = (kind: Kind): Arr => (kind === 'movie' ? 'radarr' : 'sonarr');
const APP = { radarr: 'Radarr', sonarr: 'Sonarr' } as const;
type Numbers = Pick<Work, 'tmdbId' | 'tvdbId'>;
const same = (kind: Kind, m: Request['media'], w: Numbers) => (Boolean(w.tmdbId) && w.tmdbId === m.tmdbId) || (kind === 'tv' && Boolean(w.tvdbId) && w.tvdbId === m.tvdbId);

// ---- After something was deleted here.

/** What was deleted can be asked for again. A failure is only logged, because the title is gone either way. */
export async function forgetAsked(kind: Kind, work: Numbers, what: { files: boolean; season?: number }): Promise<void> {
	if (!connection('seerr')) return;
	// An older Sonarr knows a show only by its number at TVDB.
	const tmdb = work.tmdbId || allRequests().find((r) => r.type === kind && same(kind, r.media, work))?.media.tmdbId;
	if (!tmdb) return;
	try {
		if (await resetTitle(kind, tmdb, what)) checkLibrarySoon();
	} catch (error) {
		console.error('The requests for a deleted title could not be reset:', error instanceof Error ? error.message : error);
	}
}

// ---- Titles that were deleted somewhere else.

/** When each one was first missed. */
const missed = new Map<number, number>();
const SURE = 9 * 60_000;
/**
 * Takes away approved requests for titles that Sonarr or Radarr doesn't have anymore. Being away, or having another
 * Sonarr than Seerr uses, must not look like that. So it has to answer, still have other titles under the same number
 * that Seerr knows them by, more than are missing, and miss this one twice with some minutes in between.
 */
export async function clearLeftBehind(sure = SURE): Promise<void> {
	for (const kind of ['movie', 'tv'] as const) {
		const arr = arrOf(kind);
		// Only what Seerr has added there itself has a number.
		const waiting = allRequests().filter((r) => r.type === kind && r.status === REQUEST.approved && !isReady(r) && r.media.externalServiceId);
		for (const [id] of missed) if (!allRequests().some((r) => r.id === id)) missed.delete(id);
		if (!waiting.length || !connection(arr)) continue;
		try {
			const list = await works(arr);
			const known = new Map(list.map((w) => [w.id, w]));
			const gone = waiting.filter((r) => !list.some((w) => same(kind, r.media, w)));
			for (const r of waiting) if (!gone.includes(r)) missed.delete(r.id);
			if (!gone.length) continue;
			for (const r of gone) if (!missed.has(r.id)) missed.set(r.id, Date.now());
			const due = gone.filter((r) => Date.now() - missed.get(r.id)! >= sure && Date.now() - Date.parse(r.updatedAt) >= sure);
			if (!due.length) continue;
			const servers = new Set(due.map((r) => r.media.serviceId));
			const others = [...new Map(allRequests().filter((r) => r.type === kind && servers.has(r.media.serviceId) && known.has(r.media.externalServiceId ?? 0)).map((r) => [r.media.tmdbId, r.media])).values()];
			const right = others.filter((m) => same(kind, m, known.get(m.externalServiceId!)!)).length;
			if (right < others.length || right < new Set(gone.map((r) => r.media.tmdbId)).size) continue;
			await removeRequests(due.map((r) => r.id));
			for (const r of due) {
				missed.delete(r.id);
				const d = await titleDetails(kind, r.media.tmdbId).catch(() => null);
				audit('Arrhouse', `Took back the request for ${d?.title ?? d?.name ?? 'a title'}, because ${APP[arr]} doesn’t have it anymore`);
			}
		} catch (error) {
			console.error(`The requests could not be compared with ${APP[arr]}:`, error instanceof Error ? error.message : error);
		}
	}
}

// ---- Cancelling.

/** What is on its way can only be cancelled when it can be stopped from here. */
export const canStop = (r: Request) => isPending(r) || (isOpen(r) && !isReady(r) && connection(arrOf(r.type)) !== null);

interface Full extends Work { monitored: boolean; hasFile?: boolean; seasons?: { seasonNumber: number; monitored: boolean; statistics?: { episodeFileCount?: number } }[] }

/**
 * Stops what was approved: it isn't looked for anymore, and its downloads end. Nothing that is there already is deleted.
 * It throws when that isn't possible, and then the request stays, or people could go round their limit.
 */
export async function stop(r: Request): Promise<void> {
	const arr = arrOf(r.type);
	const movie = r.type === 'movie';
	const list = movie ? await told(read<Full[]>(arr, '/movie', { tmdbId: String(r.media.tmdbId) }, 15_000)) : r.media.tvdbId ? await told(read<Full[]>(arr, '/series', { tvdbId: String(r.media.tvdbId) }, 15_000)) : ((await told(works(arr))) as Full[]);
	const work = list.find((w) => same(r.type, r.media, w));
	if (!work) {
		if (r.media.downloadStatus?.length) throw new ServiceError('This is being downloaded and can’t be stopped from here.');
		return;
	}
	if (movie && work.hasFile) throw new ServiceError('It has already been downloaded, so it can’t be cancelled anymore.');
	// What somebody else asked for goes on.
	const theirs = new Set(allRequests().filter((o) => o.id !== r.id && o.type === 'tv' && o.media.tmdbId === r.media.tmdbId && isOpen(o) && !isReady(o)).flatMap((o) => o.seasons?.map((s) => s.seasonNumber) ?? []));
	const seasons = new Set((r.seasons ?? []).map((s) => s.seasonNumber).filter((n) => !theirs.has(n)));
	const some = work.seasons?.some((s) => seasons.has(s.seasonNumber) && s.statistics?.episodeFileCount);
	if (some && (await hasShowLimit(r.requestedBy.id))) throw new ServiceError('A part of it is already here, so it can’t be cancelled anymore.');

	if (movie) await told(send(arr, 'PUT', '/movie/editor', {}, { movieIds: [work.id], monitored: false }));
	else {
		const full = await told(read<Full>(arr, `/series/${work.id}`));
		await told(send(arr, 'PUT', `/series/${work.id}`, {}, { ...full, seasons: full.seasons?.map((s) => (seasons.has(s.seasonNumber) ? { ...s, monitored: false } : s)) }));
	}
	queues[arr].forget();
	const queue = await queues[arr].get();
	if (queue.error) throw new ServiceError(queue.error);
	const rows = (queue.value ?? []).filter((q) => (movie ? q.movieId : q.seriesId) === work.id);
	const mine = (q: (typeof rows)[number]) => movie || (q.episode !== undefined && seasons.has(q.episode.seasonNumber));
	// A download can hold several episodes, and goes as a whole.
	const ended = new Set<string | number>();
	for (const q of rows) {
		const one = q.downloadId ?? q.id;
		if (ended.has(one) || !rows.filter((x) => (x.downloadId ?? x.id) === one).every(mine)) continue;
		ended.add(one);
		await told(drop(arr, q.id, false));
	}
	queues[arr].forget();
}
