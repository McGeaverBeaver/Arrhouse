import { SHORT } from '#lib/short.ts';
import type { AskEpisode, SessionUser } from '#lib/types.ts';
import { audit, db } from '../db.js';
import { rulesFor, takeRoom } from '../rules.js';
import { inTurn } from '../turns.js';
import { connection } from './connections.js';
import { ServiceError } from './http.js';
import { drop, lookAgain, queues, read, send, works, type Episode, type Queued, type Work } from './arr.js';
import { approvesItself, ruleOf } from './permissions.js';
import { accountFor, allRequests, away, inLibrary, isOpen, isReady, notOutYet, longDate, REQUEST, reread, seasonEpisodes, showQuota, titleDetails, toTitle, usualSonarr, withRequests, type Account, type Outcome, type Request } from './seerr.js';
import { minutes } from './slots.js';
import { told } from './told.js';

/**
 * Requests for single episodes. Seerr takes whole seasons only, so these are kept here. They go through the same rules
 * and lists as the others, under numbers below zero, and Sonarr gets the episodes once they are approved.
 */

const DAY = 86_400_000;
/** So long a show that was only just added may take to get its episodes, and Sonarr to come back. */
const PATIENCE = 60 * 60_000;
/** How often Sonarr is asked about an episode that isn't downloading. */
const LOOK = 5 * 60_000;
/** TMDB adds this to everything made in Japan as anime. Seerr goes by it too. */
const ANIME = 210_024;

interface Wanted { number: number; date: string }
interface Row { id: number; user_id: string; who: string; tmdb: number; season: number; episodes: string; status: number; paid: number; series: number; ids: string; made: number; changed: number; whole: number }
interface Show extends Work { monitored?: boolean }
interface Known extends Episode { monitored: boolean; hasFile: boolean; airDate?: string }

export const episodesReady = () => connection('sonarr') !== null;
const rows = (where: string, ...values: (string | number)[]) => db.prepare(`SELECT * FROM episode_requests WHERE ${where} ORDER BY id DESC`).all(...values) as unknown as Row[];
const wantedIn = (r: Row) => JSON.parse(r.episodes) as Wanted[];
const set = (id: number, status: number) => void db.prepare('UPDATE episode_requests SET status = ?, changed = ? WHERE id = ?').run(status, Date.now(), id);
const OPEN = `status IN (${REQUEST.pending}, ${REQUEST.approved}, ${REQUEST.failed})`;

// ---- What there is to ask for.

const showIn = async (tmdb: number, timeout = 15_000): Promise<Show | null> => {
	const tvdb = (await titleDetails('tv', tmdb)).externalIds?.tvdbId;
	return tvdb ? ((await read<Show[]>('sonarr', '/series', { tvdbId: String(tvdb) }, timeout)).find((s) => s.tvdbId === tvdb) ?? null) : null;
};
const episodesIn = (series: number) => read<Known[]>('sonarr', '/episode', { seriesId: String(series) }, 15_000);

const days = (a: string, b: string) => Math.abs(Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / DAY;
/** The same episode in Sonarr, which goes by TVDB. That can count them differently, and then the date decides. */
function same({ number, date }: Wanted, season: number, all: Known[]): Known | undefined {
	const exact = all.find((e) => e.seasonNumber === season && e.episodeNumber === number);
	if (exact && (!date || !exact.airDate || days(date, exact.airDate) <= 3)) return exact;
	const then = date ? all.filter((e) => e.seasonNumber > 0 && e.airDate && days(date, e.airDate) <= 1) : [];
	return then.length === 1 ? then[0] : undefined;
}

/** The episodes of a season, and which ones can be asked for. `sections` is what this person may see of the library. */
export async function episodesToAsk(tmdb: number, season: number, sections: string[]): Promise<(AskEpisode & Wanted)[]> {
	const [list, show] = await Promise.all([seasonEpisodes(tmdb, season), showIn(tmdb)]);
	const all = show ? await episodesIn(show.id) : [];
	const there = inLibrary('tv', tmdb, sections) ? 'In the library' : away(toTitle(await titleDetails('tv', tmdb), 'tv'), sections).text;
	const says: Record<number, string> = { [REQUEST.pending]: SHORT.waiting!, [REQUEST.approved]: SHORT.approved!, [REQUEST.failed]: SHORT.stuck! };
	const asked = new Map(rows(`tmdb = ? AND season = ? AND ${OPEN}`, tmdb, season).flatMap((r) => wantedIn(r).map((w) => [w.number, says[r.status]] as const)));
	return list.map(({ number, title, date }) => {
		const here = same({ number, date }, season, all);
		const text = here?.hasFile ? there
			: !date ? 'No date yet'
			: notOutYet(date) ? `Comes out ${longDate(date)}`
			: here?.monitored && show?.monitored ? SHORT.approved! : (asked.get(number) ?? '');
		return { number, title, date, text, canRequest: text === '' };
	});
}

// ---- Asking.

/** Whether it goes through without an admin. One season costs the same as when all of it is asked for, and then its other episodes are free. */
async function allowed(user: SessionUser, account: Account, tmdb: number, season: number): Promise<{ yes: boolean; take: () => number | null }> {
	const rules = rulesFor(user);
	const { leave, most } = ruleOf(rules, 'tv');
	const freely = { yes: true, take: () => 0 };
	const never = { yes: false, take: () => null };
	if (leave !== 'auto' && (leave !== 'seerr' || !approvesItself(account.permissions, 'tv'))) return never;
	// Seerr counts only what it was asked itself. With a limit there, an admin has a look, whatever the rule is here.
	const { limit, restricted } = await showQuota(account.id);
	if (restricted) throw new ServiceError('You’ve reached your request limit for now. Try again in a few days.');
	if (limit) return never;
	if (leave === 'auto' && most)
		return {
			yes: true,
			take: () => {
				if (rows('user_id = ? AND tmdb = ? AND season = ? AND paid > ?', user.id, tmdb, season, Date.now() - rules.days * DAY).length) return 0;
				return takeRoom(user, 'tv', 1) ? Date.now() : null;
			}
		};
	return freely;
}

export async function askEpisodes(user: SessionUser, account: Account, tmdb: number, season: number, wanted: Wanted[], whole = false): Promise<Outcome & { approved: boolean; none?: boolean }> {
	const { take } = await allowed(user, account, tmdb, season);
	// Nothing waits from here on, so two presses at once can't both get through.
	const asked = new Set(rows(`tmdb = ? AND season = ? AND ${OPEN}`, tmdb, season).flatMap((r) => wantedIn(r).map((w) => w.number)));
	const left = wanted.filter((w) => !asked.has(w.number));
	if (!left.length) return { ok: false, approved: false, none: true, message: 'Someone has already asked for this one.' };
	const paid = take();
	const approved = paid !== null;
	const now = Date.now();
	db.prepare('DELETE FROM episode_requests WHERE changed < ?').run(now - 366 * DAY);
	db.prepare("INSERT INTO episode_requests (user_id, who, tmdb, season, episodes, status, paid, made, changed, whole) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
		.run(user.id, account.displayName || user.name, tmdb, season, JSON.stringify(left.map(({ number, date }) => ({ number, date }))), approved ? REQUEST.approved : REQUEST.pending, paid ?? 0, now, now, whole ? 1 : 0);
	await soon();
	return { ok: true, approved, message: approved ? 'Requested and approved.' : 'Requested. It’s waiting for approval.' };
}

/** Those that are being cancelled. Nothing new is started for them. */
const stopping = new Set<number>();
/**
 * People can take back their own. Once it was approved, Sonarr stops looking for it and its downloads end, but nothing
 * that is there already is deleted. It throws when that isn't possible, and then the request stays.
 */
export async function takeBackEpisodes(request: number): Promise<Outcome> {
	const id = -request;
	const no = { ok: false, message: 'That request can’t be cancelled any more.' };
	return inTurn(`episodes ${id}`, async () => {
		stopping.add(id);
		try {
			await working;
			const [r] = rows('id = ?', id);
			if (!r) return { ok: true, message: 'Request cancelled.' };
			if (r.status === REQUEST.approved || r.status === REQUEST.failed) await stop(r);
			else if (r.status !== REQUEST.pending) return no;
			// What was paid for it stays paid, or a limit could be passed this way.
			db.prepare('DELETE FROM episode_requests WHERE id = ?').run(id);
			return { ok: true, message: 'Request cancelled.' };
		} finally {
			stopping.delete(id);
			await reread();
		}
	});
}
async function stop(r: Row): Promise<void> {
	const show = await told(showIn(r.tmdb, 5000));
	if (!show) return;
	// The whole season is on its way for somebody. One that still waits for approval can be declined.
	if (allRequests().some((o) => o.type === 'tv' && !o.episodes && o.media.tmdbId === r.tmdb && o.status === REQUEST.approved && !isReady(o) && o.seasons?.some((s) => s.seasonNumber === r.season))) return;
	await inTurn(`sonarr ${show.id}`, async () => {
		const all = await told(episodesIn(show.id));
		const mine = new Set(wantedIn(r).map((w) => same(w, r.season, all)).filter((e) => e && !e.hasFile).map((e) => e!.id));
		if (!mine.size) return;
		const monitor = (monitored: boolean) => told(send('sonarr', 'PUT', '/episode/monitor', {}, { episodeIds: [...mine], monitored }));
		/** One can hold several episodes, and goes only when all of them are from here. */
		const downloads = async () => {
			queues.sonarr.forget();
			const queue = await queues.sonarr.get();
			if (queue.error) throw new ServiceError(queue.error);
			const each = Map.groupBy((queue.value ?? []).filter((q) => q.seriesId === show.id), (q) => q.downloadId ?? q.id);
			const some = [...each.values()].filter((list) => list.some((q) => q.episode && mine.has(q.episode.id)));
			if (some.flat().some((q) => /^import(ing|ed)$/i.test(q.trackedDownloadState ?? ''))) throw new ServiceError('It has already been downloaded, so it can’t be cancelled anymore.');
			return some.filter((list) => list.every((q) => q.episode && mine.has(q.episode.id))).map((list) => list[0].id);
		};
		await downloads();
		await monitor(false);
		try {
			// Something may have begun in the meantime.
			for (const one of await downloads())
				await told(drop('sonarr', one, false)).catch((error) => {
					if (!(error instanceof ServiceError && error.status === 404)) throw error;
				});
		} catch (error) {
			await monitor(true).catch(() => {});
			throw error;
		} finally {
			queues.sonarr.forget();
		}
	});
}
/** The episodes of a show that somebody is waiting for, by their numbers in Sonarr. */
export const episodesWaiting = (tmdb: number) => rows('tmdb = ? AND status = ?', tmdb, REQUEST.approved).flatMap((r) => JSON.parse(r.ids) as number[]);

/** Which show has this number in Sonarr, as far as somebody asked for episodes of it. */
export const showWith = (series: number) => rows('series = ?', series)[0]?.tmdb;

/** After a show, or a season of it, was deleted here. What still waits for approval stays. */
export async function forgetEpisodes(tmdb: number, { files, season }: { files: boolean; season?: number }): Promise<void> {
	const over = [REQUEST.approved, REQUEST.failed, ...(files ? [REQUEST.completed] : [])].join(', ');
	const { changes } = db.prepare(`DELETE FROM episode_requests WHERE tmdb = ? AND status IN (${over})${season === undefined ? '' : ' AND season = ?'}`).run(tmdb, ...(season === undefined ? [] : [season]));
	if (changes) await reread();
}

/** When each show was first missed. */
const missed = new Map<number, number>();
/** Takes away what waits for a show that was deleted in Sonarr itself. The same rules hold as for the other requests, in gone.ts. */
export async function clearEpisodes(sure: number, clocks: number): Promise<void> {
	if (!episodesReady()) return;
	const waiting = rows('status IN (?, ?) AND series > 0', REQUEST.approved, REQUEST.failed);
	for (const [tmdb] of missed) if (!waiting.some((r) => r.tmdb === tmdb)) missed.delete(tmdb);
	if (!waiting.length) return;
	try {
		const list = await works('sonarr');
		const at = new Map(list.map((w) => [w.id, w]));
		const newest = Math.max(0, ...at.keys());
		// Other shows have to prove that it is still the same Sonarr.
		const others = [
			...allRequests().filter((r) => r.type === 'tv' && !r.episodes && at.has(r.media.externalServiceId ?? 0)).map((r) => ({ tmdb: r.media.tmdbId, tvdb: r.media.tvdbId, work: at.get(r.media.externalServiceId!)! })),
			...rows('series > 0').filter((r) => at.has(r.series)).map((r) => ({ tmdb: r.tmdb, tvdb: undefined, work: at.get(r.series)! }))
		];
		const proven = new Set(others.filter((o) => o.work.tmdbId === o.tmdb || (o.tvdb && o.work.tvdbId === o.tvdb)).map((o) => o.tmdb)).size;
		const due: Row[] = [];
		for (const r of waiting) {
			const tvdb = (await titleDetails('tv', r.tmdb).catch(() => null))?.externalIds?.tvdbId;
			if (!tvdb || list.some((w) => w.id === r.series || w.tvdbId === tvdb || w.tmdbId === r.tmdb)) {
				missed.delete(r.tmdb);
				continue;
			}
			if (!missed.has(r.tmdb)) missed.set(r.tmdb, Date.now());
			if (Date.now() - missed.get(r.tmdb)! >= sure && Date.now() - r.changed >= sure) due.push(r);
		}
		if (!due.length || proven < new Set(due.map((r) => r.tmdb)).size) return;
		const started = due.some((r) => r.series > newest) ? Date.parse((await read<{ startTime?: string }>('sonarr', '/system/status')).startTime ?? '') : NaN;
		for (const r of due) {
			if (!(r.series < newest || started + clocks < r.made)) continue;
			if (!db.prepare('DELETE FROM episode_requests WHERE id = ? AND changed = ?').run(r.id, r.changed).changes) continue;
			const d = await titleDetails('tv', r.tmdb).catch(() => null);
			audit('Arrhouse', `Took back the request for ${d?.name ?? 'a title'}, because Sonarr doesn’t have it anymore`);
		}
		await reread();
	} catch (error) {
		console.error('The requests for episodes could not be compared with Sonarr:', error instanceof Error ? error.message : error);
	}
}

export async function decideEpisodes(request: number, choice: 'approve' | 'decline' | 'retry'): Promise<Outcome> {
	const [from, to] = { approve: [REQUEST.pending, REQUEST.approved], decline: [REQUEST.pending, REQUEST.declined], retry: [REQUEST.failed, REQUEST.approved] }[choice];
	const { changes } = db.prepare("UPDATE episode_requests SET status = ?, changed = ?, series = 0, ids = '[]' WHERE id = ? AND status = ?").run(to, Date.now(), -request, from);
	await soon();
	return changes ? { ok: true, message: { approve: 'Approved.', decline: 'Declined.', retry: 'Trying again.' }[choice] } : { ok: false, message: 'That didn’t work. It may have changed in the meantime.' };
}

// ---- Getting them.

/** Something that waiting won't change. */
class Never extends Error {}

/** Adds a show with nothing in it monitored, the way Seerr would, and tells its number. */
async function addShow(tmdb: number): Promise<number> {
	const about = await titleDetails('tv', tmdb);
	const tvdb = about.externalIds?.tvdbId;
	if (!tvdb) throw new Never('TVDB doesn’t know this show.');
	const [found, profiles, folders, usual] = await Promise.all([
		read<(Work & { seasons?: { seasonNumber: number }[] })[]>('sonarr', '/series/lookup', { term: `tvdb:${tvdb}` }, 30_000), read<{ id: number }[]>('sonarr', '/qualityprofile'),
		read<{ path: string }[]>('sonarr', '/rootfolder', {}, 15_000), usualSonarr().catch(() => null)
	]);
	const show = found.find((s) => s.tvdbId === tvdb);
	if (!show) throw new Never('Sonarr can’t find this show.');
	const anime = about.keywords?.some((k) => k.id === ANIME) ?? false;
	const bare = (path = '') => path.replace(/[\\/]+$/, '');
	// Seerr may use another Sonarr than this site does, so what it says has to be there.
	const profile = profiles.find((p) => p.id === ((anime && usual?.activeAnimeProfileId) || usual?.activeProfileId)) ?? profiles[0];
	const folder = folders.find((f) => bare(f.path) === bare((anime && usual?.activeAnimeDirectory) || usual?.activeDirectory)) ?? folders[0];
	if (!profile || !folder) throw new Never('Sonarr has no quality profile or folder yet.');
	const answer = await send('sonarr', 'POST', '/series', {}, {
		...show, id: 0, folder: undefined, path: undefined, qualityProfileId: profile.id, rootFolderPath: folder.path, monitored: true, seasonFolder: true, ...(anime && { seriesType: 'anime' }),
		// "Skip" goes by the seasons. Any other choice is applied a little later, and would undo what is monitored by then.
		seasons: (show.seasons ?? []).map((s) => ({ ...s, monitored: false })), monitorNewItems: 'none', addOptions: { monitor: 'skip', searchForMissingEpisodes: false }
	}, 60_000);
	return ((await answer.json()) as { id: number }).id;
}

/** As it is now, or nothing when it was cancelled or forgotten in the meantime. */
const still = (r: Row): Row | undefined => (stopping.has(r.id) ? undefined : rows('id = ? AND status = ?', r.id, REQUEST.approved)[0]);

/** Tells Sonarr to get them. False when it doesn't know the episodes of a new show yet, or nobody wants them anymore. */
async function start(r: Row): Promise<boolean> {
	const show = await showIn(r.tmdb);
	const series = show?.id ?? (await addShow(r.tmdb));
	if (!show) db.prepare('UPDATE episode_requests SET series = ? WHERE id = ?').run(series, r.id);
	const all = await episodesIn(series);
	if (!all.length || !still(r)) return false;
	const mine = wantedIn(r).map((w) => same(w, r.season, all));
	if (mine.some((e) => !e)) {
		// A show that was just added gets its episodes a moment later.
		if (Date.now() - r.changed < 2 * 60_000) return false;
		throw new Never('Sonarr counts these episodes differently.');
	}
	const list = mine as Known[];
	const need = list.filter((e) => !e.hasFile).map((e) => e.id);
	if (need.length) await inTurn(`sonarr ${series}`, async () => {
		// Turning on a show could start more than was asked for. Without it the search works too.
		if (show && !show.monitored && !all.some((e) => e.monitored)) await send('sonarr', 'PUT', '/series/editor', {}, { seriesIds: [series], monitored: true });
		await send('sonarr', 'PUT', '/episode/monitor', {}, { episodeIds: need, monitored: true });
		await lookAgain('sonarr', need);
	});
	db.prepare('UPDATE episode_requests SET series = ?, ids = ? WHERE id = ?').run(series, JSON.stringify([...new Set(list.map((e) => e.id))]), r.id);
	return true;
}

/** When each one was last asked about, and whether it was downloading then. */
const looked = new Map<number, { at: number; busy: boolean }>();
const downloadsOf = (r: Row, queue: Queued[]) => {
	const ids = JSON.parse(r.ids) as number[];
	return queue.filter((q) => q.episode && ids.includes(q.episode.id));
};
async function follow(r: Row, queue: Queued[]): Promise<void> {
	const last = looked.get(r.id);
	const busy = downloadsOf(r, queue).length > 0;
	if (busy || (last && !last.busy && Date.now() - last.at < LOOK)) return void (busy && looked.set(r.id, { at: 0, busy }));
	const ids = JSON.parse(r.ids) as number[];
	const mine = (await episodesIn(r.series).catch((error) => {
		if (error instanceof ServiceError && error.status === 404) return [];
		throw error;
	})).filter((e) => ids.includes(e.id));
	looked.set(r.id, { at: Date.now(), busy: false });
	if (mine.length < ids.length) {
		// It was added again, and has other numbers now. Without the show, clearEpisodes decides.
		if (await showIn(r.tmdb)) db.prepare("UPDATE episode_requests SET ids = '[]', changed = ? WHERE id = ?").run(Date.now(), r.id);
		return;
	}
	if (mine.every((e) => e.hasFile)) set(r.id, REQUEST.completed);
}

let working: Promise<void> | null = null;
/** Takes each approved one a step further. */
async function work(): Promise<void> {
	if (!episodesReady()) return;
	// Two people can ask for episodes of the same show, which is added once.
	for (const old of rows('status = ?', REQUEST.approved).reverse()) {
		// The ones before it can have taken a while.
		const r = still(old);
		if (!r) continue;
		try {
			if (r.ids === '[]') await start(r);
			else {
				const queue = await queues.sonarr.get();
				if (!queue.error) await follow(r, queue.value!);
			}
		} catch (error) {
			if (!(error instanceof Never) && (r.ids !== '[]' || Date.now() - r.changed < PATIENCE)) continue;
			console.error('Requested episodes could not be fetched:', error instanceof Error ? error.message : error);
			set(r.id, REQUEST.failed);
		}
	}
}
const advance = () => (working ??= work().finally(() => (working = null)));

let timer: ReturnType<typeof setTimeout> | undefined;
/** After a change. Nobody waits long for it, and a new show is asked about again until it has its episodes. */
async function soon(tries = 0): Promise<void> {
	clearTimeout(timer);
	const done = (working ?? Promise.resolve()).then(advance);
	await Promise.race([done, new Promise((go) => setTimeout(go, 4000).unref())]);
	await reread();
	if (tries < 8 && rows("status = ? AND ids = '[]'", REQUEST.approved).length) timer = setTimeout(() => void soon(tries + 1), 5000 + tries * 2000).unref();
}

// ---- As the other requests.

/** Sonarr leaves the time out when it can't say, such as for a paused download. */
function endOf(timeleft?: string | null): string | undefined {
	const end = new Date(Date.now() + minutes(timeleft ?? '') * 60_000);
	return Number.isNaN(end.getTime()) ? undefined : end.toISOString();
}

/** How the downloads of one request go. Something odd in Sonarr's queue costs only that, and never the request or the others. */
function comingIn(r: Row, queue: Queued[]) {
	try {
		return [...new Map(downloadsOf(r, queue).map((q) => [q.downloadId ?? q.id, q])).values()].map((q) => ({
			size: q.size ?? 0, sizeLeft: q.sizeleft ?? 0, estimatedCompletionTime: endOf(q.timeleft),
			status: q.trackedDownloadStatus && q.trackedDownloadStatus !== 'ok' ? q.trackedDownloadStatus : (q.status ?? '')
		}));
	} catch (error) {
		console.error('The download of an episode could not be read:', error instanceof Error ? error.message : error);
		return [];
	}
}

withRequests(async () => {
	void advance();
	const all = rows('1 = 1').filter((r, i) => i < 100 || isOpen({ status: r.status } as Request));
	if (!all.length) return [];
	const queue = all.some((r) => r.status === REQUEST.approved) ? ((await queues.sonarr.get()).value ?? []) : [];
	const people = new Map((db.prepare('SELECT id, email FROM users').all() as { id: string; email: string }[]).map((u) => [u.id, u]));
	const accounts = new Map<string, number>();
	for (const id of new Set(all.map((r) => r.user_id))) accounts.set(id, (people.has(id) && (await accountFor(people.get(id)!).catch(() => null))?.id) || 0);
	return all.map((r): Request => {
		return {
			id: -r.id, status: r.status, type: 'tv', createdAt: new Date(r.made).toISOString(), updatedAt: new Date(r.changed).toISOString(),
			seasons: [{ seasonNumber: r.season, status: r.status }], episodes: wantedIn(r).map((w) => w.number), whole: !!r.whole, requestedBy: { id: accounts.get(r.user_id)!, displayName: r.who },
			media: {
				tmdbId: r.tmdb, status: 0,
				downloadStatus: r.status === REQUEST.approved ? comingIn(r, queue) : []
			}
		};
	});
});
