import { dealtWith } from '../follow.js';
import { audit } from '../db.js';
import { inTurn } from '../turns.js';
import { connection } from './connections.js';
import { clearEpisodes, episodesWaiting, forgetEpisodes, showWith } from './episodes.js';
import { drop, queues, read, send, works, type Arr, type Queued, type Work } from './arr.js';
import { ServiceError } from './http.js';
import { allRequests, checkLibrarySoon, hasShowLimit, isOpen, isPending, isReady, removeRequests, REQUEST, resetTitle, titleDetails, type Kind, type Request } from './seerr.js';
import { told } from './told.js';

/** Keeps the requests in step with what Sonarr and Radarr have: when a title is deleted there, and when somebody cancels. */

export const arrOf = (kind: Kind): Arr => (kind === 'movie' ? 'radarr' : 'sonarr');
const APP = { radarr: 'Radarr', sonarr: 'Sonarr' } as const;
type Numbers = Pick<Work, 'tmdbId' | 'tvdbId'> & { id?: number };
const same = (kind: Kind, m: Pick<Request['media'], 'tmdbId' | 'tvdbId'>, w: Numbers) => (Boolean(w.tmdbId) && w.tmdbId === m.tmdbId) || (kind === 'tv' && Boolean(w.tvdbId) && w.tvdbId === m.tvdbId);

/**
 * Seerr can use more than one Sonarr, such as one for anime, and this site knows only one of them. It says which one a
 * request went to, but not where that is. So the titles it sent there tell: how many of them are here under the number
 * that Seerr knows, or none at all when one of those numbers belongs to another title.
 */
function proof(kind: Kind, server: number | null | undefined, list: Work[]): number {
	const known = new Map(list.map((w) => [w.id, w]));
	const sent = [...new Map(allRequests().filter((r) => r.type === kind && r.media.serviceId === server && known.has(r.media.externalServiceId ?? 0)).map((r) => [r.media.tmdbId, r.media])).values()];
	return sent.every((m) => same(kind, m, known.get(m.externalServiceId!)!)) ? sent.length : 0;
}

// ---- After something was deleted here.

/** Somebody is waiting, so a Seerr that hangs gets only so long. It goes on behind the scenes. */
const WAIT = 8000;
export const briefly = (work: Promise<void>): Promise<void> => {
	let timer: ReturnType<typeof setTimeout> | undefined;
	return Promise.race([work, new Promise<void>((go) => (timer = setTimeout(go, WAIT)))]).finally(() => clearTimeout(timer));
};
/** What was deleted can be asked for again. A failure is only logged, because the title is gone either way. */
export async function forgetAsked(kind: Kind, work: Numbers, what: { files: boolean; season?: number }): Promise<void> {
	// An older Sonarr knows a show only by its number at TVDB.
	const tmdb = work.tmdbId || allRequests().find((r) => r.type === kind && same(kind, r.media, work))?.media.tmdbId || (kind === 'tv' && work.id ? showWith(work.id) : 0);
	if (!tmdb) return;
	if (kind === 'movie') dealtWith(tmdb);
	try {
		if (kind === 'tv') await forgetEpisodes(tmdb, what);
		if (!connection('seerr')) return;
		if (await resetTitle(kind, tmdb, { ...what, here: work.id })) checkLibrarySoon();
	} catch (error) {
		console.error('The requests for a deleted title could not be reset:', error instanceof Error ? error.message : error);
	}
}

// ---- Titles that were deleted somewhere else.

/** When each one was first missed. */
const missed = new Map<number, number>();
const SURE = 9 * 60_000;
/** Clocks of two computers are never quite the same. */
const CLOCKS = 5 * 60_000;
/**
 * Takes away approved requests for titles that Sonarr or Radarr doesn't have anymore. Being away, or being another
 * Sonarr than the one Seerr sent them to, must not look like that. So it has to answer, be proven to be the same one by
 * at least as many titles as are missing, and miss this one twice with some minutes in between. An older backup that was
 * put back misses the newest ones too. So something newer has to be there, or it has been running since before the request.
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
			const gone = waiting.filter((r) => !list.some((w) => same(kind, r.media, w)));
			for (const r of waiting) if (!gone.includes(r)) missed.delete(r.id);
			if (!gone.length) continue;
			for (const r of gone) if (!missed.has(r.id)) missed.set(r.id, Date.now());
			// Each Sonarr that Seerr uses is proven on its own.
			const proven = new Set([...new Set(gone.map((r) => r.media.serviceId))].filter((server) => proof(kind, server, list) >= new Set(gone.filter((r) => r.media.serviceId === server).map((r) => r.media.tmdbId)).size));
			const newest = Math.max(0, ...list.map((w) => w.id));
			const due = gone.filter((r) => proven.has(r.media.serviceId) && Date.now() - missed.get(r.id)! >= sure && Date.now() - Date.parse(r.updatedAt) >= sure);
			// Putting a backup back needs a restart.
			const started = due.some((r) => r.media.externalServiceId! > newest) ? Date.parse((await read<{ startTime?: string }>(arr, '/system/status')).startTime ?? '') : NaN;
			for (const r of due.splice(0)) if (r.media.externalServiceId! < newest || started + CLOCKS < Date.parse(r.createdAt)) due.push(r);
			if (!due.length) continue;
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
	await clearEpisodes(sure, CLOCKS);
}

// ---- Cancelling.

/** Seerr needs a moment to send something that was approved to Sonarr or Radarr, and only then it knows the number there. */
const SENDING = 3 * 60_000;
/** What is on its way can only be cancelled when it can be stopped from here. */
export const canStop = (r: Request) => isPending(r) || (isOpen(r) && !isReady(r) && connection(arrOf(r.type)) !== null);

interface Full extends Work { monitored: boolean; hasFile?: boolean; seasons?: { seasonNumber: number; monitored: boolean; statistics?: { episodeFileCount?: number } }[] }

/**
 * Stops what was approved: it isn't looked for anymore, and its downloads end. Nothing that is there already is deleted.
 * It throws when that isn't possible, and then the request stays, or people could go round their limit. For one title it
 * may only run once at a time, until the request is gone too. `forThem` is when somebody who decides about requests does
 * it, and then the limit of whoever asked doesn't matter.
 */
export async function stop(r: Request, forThem = false): Promise<void> {
	const arr = arrOf(r.type);
	const movie = r.type === 'movie';
	const all = async () => (await told(works(arr))) as Full[];
	const list = movie ? await told(read<Full[]>(arr, '/movie', { tmdbId: String(r.media.tmdbId) }, 15_000)) : r.media.tvdbId ? await told(read<Full[]>(arr, '/series', { tvdbId: String(r.media.tvdbId) }, 15_000)) : await all();
	const work = list.find((w) => same(r.type, r.media, w));
	const { externalServiceId: there, serviceId: server } = r.media;
	// Seerr may have sent it to another Sonarr, which goes on with it.
	if (there ? work?.id !== there && !proof(r.type, server, await all()) : Date.now() - Date.parse(r.updatedAt) < SENDING) throw new ServiceError(there ? 'This is looked after somewhere else, so it can’t be cancelled here.' : 'This was approved just now. Please try again in a few minutes.');
	if (!work) {
		if (r.media.downloadStatus?.length) throw new ServiceError('This is being downloaded and can’t be stopped from here.');
		return;
	}
	const here = (w: Full) => (movie ? w.hasFile : w.seasons?.some((x) => seasons.has(x.seasonNumber) && x.statistics?.episodeFileCount));
	// What was approved for somebody else goes on.
	const theirs = new Set(allRequests().filter((o) => o.id !== r.id && o.type === 'tv' && !o.episodes && o.media.tmdbId === r.media.tmdbId && o.status === REQUEST.approved && !isReady(o)).flatMap((o) => o.seasons?.map((s) => s.seasonNumber) ?? []));
	const own = (r.seasons ?? []).map((s) => s.seasonNumber);
	const seasons = new Set(own.filter((n) => !theirs.has(n)));
	const single = new Set(movie ? [] : episodesWaiting(r.media.tmdbId));
	// Cancelling gives room back in a limit, so then nothing of it may arrive anymore.
	const limited = !movie && !forThem && (await hasShowLimit(r.requestedBy.id));
	const arrived = (w: Full) => {
		if (!here(w)) return;
		if (movie) throw new ServiceError('It has already been downloaded, so it can’t be cancelled anymore.');
		if (limited) throw new ServiceError('A part of it is already here, so it can’t be cancelled anymore.');
	};
	arrived(work);
	if (limited && seasons.size < own.length) throw new ServiceError('A part of it comes for somebody else too, so it can’t be cancelled.');

	/** Its downloads. One can hold several episodes, and goes as a whole. */
	const downloads = async () => {
		queues[arr].forget();
		const queue = await queues[arr].get();
		if (queue.error) throw new ServiceError(queue.error);
		const all = new Map<string | number, Queued[]>();
		for (const q of queue.value ?? []) if ((movie ? q.movieId : q.seriesId) === work.id) all.set(q.downloadId ?? q.id, [...(all.get(q.downloadId ?? q.id) ?? []), q]);
		const mine = (q: Queued) => movie || (q.episode !== undefined && seasons.has(q.episode.seasonNumber) && !single.has(q.episode.id));
		const some = [...all.values()].filter((rows) => rows.some(mine));
		if (some.flat().some((q) => /^import(ing|ed)$/i.test(q.trackedDownloadState ?? ''))) throw new ServiceError('It has already been downloaded, so it can’t be cancelled anymore.');
		const whole = some.filter((rows) => rows.every(mine));
		if (limited && whole.length < some.length) throw new ServiceError('A part of it comes for somebody else too, so it can’t be cancelled.');
		return whole.map((rows) => rows[0].id);
	};
	await downloads();
	const now = () => told(read<Full>(arr, `/${movie ? 'movie' : 'series'}/${work.id}`));
	const before = movie ? work : await now();
	const monitor = async (on: boolean) => {
		if (movie) return void (await told(send(arr, 'PUT', '/movie/editor', {}, { movieIds: [work.id], monitored: on && before.monitored })));
		const was = (n: number) => on && Boolean(before.seasons?.find((s) => s.seasonNumber === n)?.monitored);
		await inTurn(`sonarr ${work.id}`, async () => {
			const full = await now();
			await told(send(arr, 'PUT', `/series/${work.id}`, {}, { ...full, seasons: full.seasons?.map((s) => (seasons.has(s.seasonNumber) ? { ...s, monitored: was(s.seasonNumber) } : s)) }));
			if (!on && single.size) await told(send(arr, 'PUT', '/episode/monitor', {}, { episodeIds: [...single], monitored: true }));
		});
	};
	await monitor(false);
	try {
		// Something may have begun in the meantime, or arrived.
		for (const id of await downloads())
			await told(drop(arr, id, false)).catch((error) => {
				// It's gone already, which is what this is for.
				if (!(error instanceof ServiceError && error.status === 404)) throw error;
			});
		arrived(await now());
	} catch (error) {
		// The request stays, so it goes on.
		await monitor(true).catch(() => {});
		throw error;
	} finally {
		queues[arr].forget();
	}
}
