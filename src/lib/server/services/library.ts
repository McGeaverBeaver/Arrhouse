import { error } from '@sveltejs/kit';
import { MONITORS, MOST_SEARCHES, OPTIONS, type Added, type Bulk, type BulkChoices, type Option, type Folders, type LibraryItem, type LibraryView, type NewTitle, type NewTitles, type Picked, type SessionUser } from '#lib/types.ts';
import { startTask, type Part } from '../tasks.js';
import { gigabytes, normalise, plural } from '../text.js';
import { distance } from '../typos.js';
import { aimsFrom, type SeasonAim } from './aims.js';
import { numberOf, read, send, type Arr } from './arr.js';
import { connection, serverName } from './connections.js';
import { forgetAsked } from './gone.js';
import { ServiceError } from './http.js';
import { entriesOf, forgetCleanup, letGo, protectAll, stayAll } from './prunerrxt.js';
import { readTags } from './tags.js';
import { told } from './told.js';
import { fromTmdb, nearTitles, seerrReady, titleDetails, usualRadarr } from './seerr.js';

/**
 * Every movie in Radarr and every show in Sonarr, for the Library. hooks.server.ts lets only library managers through.
 * The whole list is kept here in a short form, so searching and filtering thousands of titles doesn't ask anybody.
 */

export type Kind = 'movie' | 'tv';
export const ARR: Record<Kind, Arr> = { movie: 'radarr', tv: 'sonarr' };
export const APP: Record<Kind, 'Radarr' | 'Sonarr'> = { movie: 'Radarr', tv: 'Sonarr' };

interface Picture { coverType: string; url?: string; remoteUrl?: string }
interface Raw {
	id: number;
	title: string;
	sortTitle?: string;
	year?: number;
	tmdbId?: number;
	tvdbId?: number;
	monitored: boolean;
	qualityProfileId: number;
	genres?: string[];
	added?: string;
	sizeOnDisk?: number;
	images?: Picture[];
	/** Movies. */
	hasFile?: boolean;
	isAvailable?: boolean;
	inCinemas?: string;
	digitalRelease?: string;
	physicalRelease?: string;
	movieFile?: { quality?: { quality?: { name?: string } } };
	/** Shows. An episode only counts here when it is monitored and has aired. */
	statistics?: { episodeFileCount?: number; episodeCount?: number; sizeOnDisk?: number };
	seasons?: { seasonNumber: number; monitored?: boolean; statistics?: { episodeFileCount?: number; episodeCount?: number; totalEpisodeCount?: number; nextAiring?: string } }[];
	firstAired?: string;
	overview?: string;
	/** Only in what a lookup finds. */
	remotePoster?: string;
	folder?: string;
	titleSlug?: string;
}
export interface Kept {
	id: number; title: string; sort: string; words: string; year: number; /** At TMDB for a movie, at TheTVDB for a show. */ ids: number; tmdb: number; monitored: boolean; profile: number; genres: string[]; added: number; /** The day it came out first, or ''. */ out: string;
	size: number; have: number; want: number; missing: boolean; copy: string; stand: string; picture: string; summary: string; seasons: SeasonAim[];
}

function shorten(kind: Kind, r: Raw): Kept {
	const movie = kind === 'movie';
	const have = movie ? Number(r.hasFile ?? false) : (r.statistics?.episodeFileCount ?? 0);
	const want = movie ? 1 : (r.statistics?.episodeCount ?? 0);
	const size = r.sizeOnDisk ?? r.statistics?.sizeOnDisk ?? 0;
	const missing = movie ? !have && r.isAvailable !== false : have < want;
	const quality = r.movieFile?.quality?.quality?.name ?? '';
	const state = movie ? (have ? quality : missing ? 'Missing' : 'Not out yet') : missing ? `${have} of ${plural(want, 'episode')}` : have ? plural(have, 'episode') : 'No episodes here';
	return {
		id: r.id, title: r.title, sort: r.sortTitle || r.title.toLowerCase(), words: normalise(r.title), year: r.year ?? 0, ids: (movie ? r.tmdbId : r.tvdbId) ?? 0, tmdb: r.tmdbId ?? 0,
		monitored: r.monitored, profile: r.qualityProfileId, genres: r.genres ?? [], added: Date.parse(r.added ?? '') || 0, out: [r.inCinemas, r.digitalRelease, r.physicalRelease, r.firstAired].flatMap((d) => d?.slice(0, 10) || []).sort()[0] ?? '', size, have, want, missing,
		stand: state, summary: r.overview ?? '',
		seasons: (r.seasons ?? []).map(({ seasonNumber: n, monitored, statistics: s }) => ({ n, monitored: monitored ?? false, have: s?.episodeFileCount ?? 0, want: s?.episodeCount ?? 0, total: s?.totalEpisodeCount ?? 0, next: s?.nextAiring ? new Date(s.nextAiring).toLocaleDateString('en-CA') : '' })),
		copy: [state, size ? gigabytes(size) : ''].filter(Boolean).join(' · '),
		// Changes when the service gets another poster, so an old one isn't kept.
		picture: r.images?.find((i) => i.coverType === 'poster')?.url?.replace(/^.*\?/, '') ?? ''
	};
}

// ---- The list, read again in the background.

const FRESH = 60_000;
interface Shelf { at: number; list: Map<number, Kept>; profiles: { id: number; name: string }[]; from: string }
const shelves: Record<Kind, { kept: Shelf | null; running: Promise<Shelf> | null; again: boolean }> = { movie: { kept: null, running: null, again: false }, tv: { kept: null, running: null, again: false } };

function load(kind: Kind): Promise<Shelf> {
	const mine = shelves[kind];
	return (mine.running ??= (async () => {
		const arr = ARR[kind];
		const from = connection(arr)?.url ?? '';
		const [all, profiles] = await Promise.all([
			told(read<Raw[]>(arr, kind === 'movie' ? '/movie' : '/series', {}, 60_000)),
			told(read<{ id: number; name: string }[]>(arr, '/qualityprofile'))
		]);
		const list = new Map(all.map((r) => [r.id, shorten(kind, r)]));
		const now = { at: Date.now(), list, profiles: profiles.map(({ id, name }) => ({ id, name })), from };
		// Something was changed while this was read, so it may show how it was before. What is kept knows better.
		if (mine.again && mine.kept?.from === from) return mine.kept;
		return (mine.kept = now);
	})().finally(() => {
		mine.running = null;
		if (mine.again) {
			mine.again = false;
			void load(kind).catch(() => {});
		}
	}));
}

/** What is known, right away. Only the very first time does someone wait for it. */
async function shelf(kind: Kind): Promise<Shelf> {
	const c = connection(ARR[kind]);
	if (!c) throw new ServiceError(`${APP[kind]} isn’t connected.`);
	const { kept } = shelves[kind];
	if (!kept || kept.from !== c.url) return load(kind);
	if (Date.now() - kept.at > FRESH) {
		// The page looks again by itself, and then shows what is new.
		void load(kind).catch(() => {});
	}
	return kept;
}
/** After a change. A reading that has already begun may be from before it, so another one follows. */
export function readAgain(kind: Kind) {
	if (shelves[kind].running) shelves[kind].again = true;
	else if (shelves[kind].kept) void load(kind).catch(() => {});
}

/** After a start, so the first one to open the Library doesn't wait for a long list. */
export const prepareLibrary = async () => void (await Promise.allSettled((['movie', 'tv'] as const).filter((k) => connection(ARR[k])).map(load)));

export const refuseKind = (may: readonly Kind[], kind: Kind) => void (may.includes(kind) || error(403, `You can’t manage ${kind === 'movie' ? 'movies' : 'shows'}.`));
export const libraryOn = () => ({ movie: connection('radarr') !== null, tv: connection('sonarr') !== null });

/** For its poster. Only what is really on the list has one. */
export const keptTitle = async (kind: Kind, id: number) => (await shelf(kind)).list.get(id);

/** What there are files for. */
export const filled = async (kind: Kind) => [...(await shelf(kind)).list.values()].filter((t) => t.have > 0 && t.size > 0);
/** What there are files for, and a poster. */
export const pictured = async (kind: Kind) => [...(await shelf(kind)).list.values()].filter((t) => t.have > 0 && t.picture);

// What is known goes on counting while Radarr or Sonarr is away.
for (const kind of ['movie', 'tv'] as const) aimsFrom(kind, { now: () => shelves[kind].kept, again: () => void (shelves[kind].running ?? load(kind).catch(() => {})) });

// ---- Searching, filtering and sorting.

export const SHOW = { missing: 'Missing', monitored: 'Monitored', off: 'Not monitored' } as const;
export const SORT = { title: 'By title', added: 'Added last', year: 'Newest', size: 'Biggest files first', small: 'Smallest files first' } as const;
const PAGE = 60;

/** Any of the qualities, genres and years, but all of the kinds of filters together. Empty means that it doesn't matter. */
export interface Filters { kind: Kind; q: string; show: (keyof typeof SHOW)[]; quality: number[]; genre: string[]; year: number[]; sort: keyof typeof SORT; page: number }
/** `may` is what someone manages. Another kind is refused, and without one in the address it's the first of theirs that is there. */
export function readFilters(url: URL, may: readonly Kind[]): Filters {
	const on = libraryOn();
	const get = (name: string) => (url.searchParams.get(name) ?? '').trim().slice(0, 100);
	const several = (name: string) => [...new Set(url.searchParams.getAll(name).map((v) => v.trim().slice(0, 100)))].filter(Boolean).slice(0, 200);
	const numbers = (name: string) => several(name).filter((v) => /^\d{1,9}$/.test(v)).map(Number);
	const one = <T extends object>(all: T, name: string, usual: keyof T) => (Object.hasOwn(all, get(name)) ? (get(name) as keyof T) : usual);
	const said = (['movie', 'tv'] as const).find((k) => k === get('kind'));
	const kind = said ?? may.find((k) => on[k]) ?? may[0];
	refuseKind(may, kind);
	return { kind, q: get('q'), show: several('show').filter((v): v is keyof typeof SHOW => Object.hasOwn(SHOW, v)), quality: numbers('quality'), genre: several('genre'), year: numbers('year'), sort: one(SORT, 'sort', 'title'), page: Math.max(1, numbers('page')[0] ?? 1) };
}

const byTitle = (a: Kept, b: Kept) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : a.year - b.year);
const SORTS: Record<Filters['sort'], (a: Kept, b: Kept) => number> = {
	title: byTitle, added: (a, b) => b.added - a.added || byTitle(a, b), year: (a, b) => b.year - a.year || byTitle(a, b), size: (a, b) => b.size - a.size || byTitle(a, b),
	// Without a file there is nothing small about it, so those come last here too.
	small: (a, b) => (a.size || Infinity) - (b.size || Infinity) || byTitle(a, b)
};

function matching(all: Iterable<Kept>, f: Filters): { list: Kept[]; guessed: boolean } {
	const has = <T>(list: T[], ...values: T[]) => !list.length || values.some((v) => list.includes(v));
	// Missing goes together with monitored or not monitored. Those two can't both be true, so there either will do.
	const watched = f.show.filter((s) => s !== 'missing');
	const fits = [...all].filter((t) =>
		(!f.show.includes('missing') || t.missing) && has(watched, t.monitored ? 'monitored' : 'off') && has(f.quality, t.profile) && has(f.genre, ...t.genres) && has(f.year, t.year));
	const query = normalise(f.q);
	if (!query) return { list: fits.sort(SORTS[f.sort]), guessed: false };
	const words = query.split(' ');
	// Every word at the start of a word of the title. Only without that are typing mistakes looked for.
	const right = fits.filter((t) => words.every((w) => ` ${t.words}`.includes(` ${w}`)));
	const first = (t: Kept) => Number(!t.words.startsWith(query));
	if (right.length) return { list: right.sort((a, b) => (f.sort === 'title' ? first(a) - first(b) : 0) || SORTS[f.sort](a, b)), guessed: false };
	const near = fits.map((t) => ({ t, far: distance(query, t.words) })).filter((x) => x.far !== Infinity).sort((a, b) => a.far - b.far || SORTS[f.sort](a.t, b.t));
	return { list: near.map((x) => x.t), guessed: near.length > 0 };
}

const item = (kind: Kind, t: Kept, profiles: Shelf['profiles'], view: LibraryView): LibraryItem => ({
	id: t.id, at: `${ARR[kind]}-${t.id}`, title: t.title, year: t.year ? String(t.year) : '', copy: t.copy, stand: t.stand, missing: t.missing, monitored: t.monitored, size: t.size,
	quality: profiles.find((p) => p.id === t.profile)?.name ?? '', genres: t.genres.slice(0, 3), summary: view === 'overview' ? t.summary : '',
	poster: t.picture ? `/img/library/${kind}/${t.id}?${new URLSearchParams({ v: t.picture })}` : ''
});

export async function look(f: Filters, view: LibraryView) {
	const { list: all, profiles } = await shelf(f.kind);
	const { list, guessed } = matching(all.values(), f);
	const pages = Math.max(1, Math.ceil(list.length / PAGE));
	const page = Math.min(f.page, pages);
	const kept = [...all.values()];
	return {
		total: all.size, found: list.length, guessed, page, pages, profiles,
		size: gigabytesOf(list), items: list.slice((page - 1) * PAGE, page * PAGE).map((t) => item(f.kind, t, profiles, view)),
		genres: [...new Set(kept.flatMap((t) => t.genres))].sort((a, b) => a.localeCompare(b)),
		years: [...new Set(kept.map((t) => t.year).filter(Boolean))].sort((a, b) => b - a)
	};
}
function gigabytesOf(list: Kept[]): string {
	const bytes = list.reduce((n, t) => n + t.size, 0);
	return bytes ? gigabytes(bytes) : '';
}
/** All of them with their sizes, also the ones on other pages, for "Select all". */
export const idsOf = async (f: Filters) => matching((await shelf(f.kind)).list.values(), f).list.map((t): [number, Picked] => [t.id, { title: t.title, size: t.size }]);

// ---- Changing several at once.

const names = (list: string[]) => (list.length < 4 ? list.join(', ') : `${list.slice(0, 3).join(', ')} and ${list.length - 3} more`);

/** How many go in one part. Between two parts it can be stopped. Each title is searched for at every indexer, so those go a few at a time. */
const PART: Record<Bulk['do'], number> = { set: 100, rename: 20, rescan: 20, search: 5, remove: 10 };

/** What is set for a title alone, and what Radarr and Sonarr call it. */
export const FIELDS: Record<Option, string> = { from: 'minimumAvailability', newSeasons: 'monitorNewItems', type: 'seriesType', seasonFolders: 'seasonFolder' };
export const NAMES: Record<Option, string> = { from: 'Look for it from', newSeasons: 'New seasons', type: 'Type', seasonFolders: 'Season folders' };

/** For the page that changes several titles. */
export async function bulkChoices(kind: Kind): Promise<BulkChoices> {
	const [folders, tags] = await Promise.all([told(read<{ path: string }[]>(ARR[kind], '/rootfolder', {}, 15_000)), told(read<{ id: number; label: string }[]>(ARR[kind], '/tag', {}, 15_000))]);
	return { folders: folders.map((f) => f.path), tags: tags.map((t) => ({ id: t.id, name: t.label })).sort((a, b) => a.name.localeCompare(b.name)), cleanup: connection('prunerrxt') !== null };
}

/** Starts changing what was selected, and answers with the number of the task. */
export async function changeSeveral(kind: Kind, ids: number[], titles: string[], c: Bulk, user: Pick<SessionUser, 'id' | 'name'>): Promise<number> {
	if (!ids.length) throw new ServiceError('Select something first.');
	if (c.do === 'search' && ids.length > MOST_SEARCHES) throw new ServiceError(`At most ${MOST_SEARCHES} at once. Select fewer first.`);
	const { list, profiles } = await shelf(kind);
	// Nothing is done to a part of them without saying so.
	if (ids.some((id) => !list.has(id))) throw new ServiceError('Some of these titles are gone by now. Reload the page and select them again.');
	// A movie and a show can have the same number, so the name has to fit too.
	if (ids.some((id, i) => list.get(id)!.title !== titles[i])) throw new ServiceError('These titles aren’t what they were when you selected them. Reload the page and select them again.');
	const [arr, app, movie] = [ARR[kind], APP[kind], kind === 'movie'];
	const s = c.do === 'set' ? c.set : {};
	const profile = s.profile ? profiles.find((p) => p.id === s.profile) : undefined;
	if (s.profile && !profile) throw new ServiceError('That quality isn’t there anymore. Reload the page.');

	if (s.folder && !(await told(read<{ path: string }[]>(arr, '/rootfolder', {}, 15_000))).some((f) => f.path === s.folder!.to)) throw new ServiceError('That folder isn’t there anymore. Close this and open it again.');
	if (s.cleanup !== undefined && !connection('prunerrxt')) throw new ServiceError('PrunerrXT isn’t connected anymore. Reload the page.');
	// Last, because this may make a new one.
	const tags = s.tags && (await readTags(arr, s.tags.ids, s.tags.how === 'remove' ? '' : s.tags.add));
	const options = Object.entries(s.options ?? {}) as [Option, string][];
	const set: Record<string, unknown> = {
		...(s.monitored !== undefined && { monitored: s.monitored }), ...(profile && { qualityProfileId: profile.id }),
		...Object.fromEntries(options.map(([name, v]) => [FIELDS[name], name === 'seasonFolders' ? v === 'true' : v])),
		...(s.folder && { rootFolderPath: s.folder.to, moveFiles: s.folder.move }), ...(tags && { tags: tags.ids, applyTags: s.tags!.how })
	};
	/** For the record of changes, in the order it's done. */
	const joined = (some: (string | false | undefined)[]) => some.filter(Boolean).join(', ');
	const wish = { monitors: joined([s.monitors && `episodes to monitor: ${MONITORS[s.monitors].toLowerCase()}`]), set: joined([
		s.monitored !== undefined && `monitored ${s.monitored ? 'on' : 'off'}`, profile && `quality ${profile.name}`,
		...options.map(([name, v]) => `${NAMES[name].toLowerCase()}: ${(OPTIONS[name] as Record<string, string>)[v].toLowerCase()}`),
		s.folder && `folder ${s.folder.to}${s.folder.move ? '' : ', without moving the files'}`, tags && `tags ${{ add: 'added', remove: 'taken off', replace: 'now' }[s.tags!.how]}: ${tags.names.join(', ')}`
	]), cleanup: joined([s.cleanup !== undefined && `library cleanup: ${s.cleanup === 'free' ? 'usual rules' : s.cleanup === 'protected' ? 'never remove' : `remove in ${s.cleanup} days`}`]) };
	const wishes = joined(Object.values(wish));
	/** What is done in the part that is going on. */
	let steps: { wish: string; titles: string[] }[] = [];
	const step = (wish: string, titles: string[]) => void (titles.length && steps.push({ wish, titles }));
	/** What the cleanup left as it was. */
	const left = { unknown: 0, held: 0, mixed: 0, refused: [] as string[] };
	let entries: Awaited<ReturnType<typeof entriesOf>> | undefined;
	/** Whether it was changed. */
	async function clean(t: Kept): Promise<boolean> {
		const all = (entries ??= await told(entriesOf(movie)))({ tmdb: t.tmdb, tvdb: movie ? 0 : t.ids });
		if (!all.length) return (left.unknown++, false);
		if (s.cleanup === 'protected' && all.every((k) => k.isProtected)) return true;
		// What a protected collection holds can only be let go in PrunerrXT, and what somebody protected isn't put on the list from here.
		if (s.cleanup !== 'protected' && all.every((k) => k.protectedByCollection || (k.isProtected && s.cleanup !== 'free'))) return (left.held++, false);
		// It has this title more than once, and only some of it is protected.
		if (s.cleanup === 'free' ? all.some((k) => k.protectedByCollection) : s.cleanup !== 'protected' && all.some((k) => k.isProtected)) left.mixed++;
		if (typeof s.cleanup === 'number' && all.some((k) => k.isProtected)) return false;
		try {
			if (s.cleanup === 'protected') await told(protectAll(all, true, user.name));
			else if (s.cleanup !== 'free') await told(letGo(all[0], s.cleanup as number));
			else {
				if (all.some((k) => k.isProtected && !k.protectedByCollection)) await told(protectAll(all, false, user.name));
				await told(stayAll(all));
			}
			return true;
		} catch (error) {
			// It says no to this one alone, such as one that changed there in the meantime. The others can still go on.
			if (!(error instanceof ServiceError && [400, 404, 409, 422].includes(error.status))) throw error;
			left.refused.push(t.title);
			return false;
		}
	}

	const nothing = (some: string[]) => wishes === wish.cleanup && left.refused.length + (typeof s.cleanup === 'number' ? left.mixed : 0) === some.length;
	// About all of them before it, and about the ones that were still there after it.
	const words = (some: string[]): { name: string; end: string; log: (which: string) => string } => {
		const one = some.length === 1;
		const them = one ? some[0] : plural(some.length, movie ? 'movie' : 'show');
		const [were, files] = one ? ['was', 'its files'] : ['were', 'their files'];
		switch (c.do) {
			case 'set': return { name: `Change ${them}`, end: [
				!nothing(some) && `${them} ${were} changed.`, s.folder?.move && `${app} is moving ${files}. That can take a while.`,
				left.unknown && `PrunerrXT doesn’t know ${left.unknown === some.length ? (one ? 'it' : 'them') : left.unknown} yet.`, left.held && `${left.held === some.length ? (one ? 'It' : 'All') : left.held} ${left.held === 1 ? 'is' : 'are'} protected and ${left.held === 1 ? 'stays' : 'stay'}.`,
				left.mixed && `PrunerrXT protects one copy of ${left.mixed === some.length ? (one ? 'it' : 'each') : left.mixed}${s.cleanup === 'free' ? ', and that one stays' : ', so nothing was changed there'}.`,
				left.refused.length && `PrunerrXT refused ${names(left.refused)}.`
			].filter(Boolean).join(' '), log: (w) => nothing(some) ? '' : `Changed ${w}. Now ${wishes}${left.refused.length ? `. PrunerrXT refused ${names(left.refused)}` : ''}` };
			case 'search': return { name: `Search for ${them}`, end: `${app} looked for ${them}. What it found shows up as a download.`, log: (w) => `Searched for ${w}` };
			case 'rescan': return { name: `Look again at ${them}`, end: `${app} looked at ${them} again.`, log: (w) => `Looked at the disk again for ${w}` };
			case 'rename': return { name: `Rename the files of ${them}`, end: `The files of ${them} have the names that are set in ${app}.`, log: (w) => `Renamed the files of ${w}` };
			case 'remove': return c.files
				? { name: `Delete ${them} and ${files}`, end: `${them} and ${files} were deleted. ${one ? 'It leaves' : 'They leave'} this site once ${serverName()} notices.`, log: (w) => `Deleted ${w}, with their files` }
				: { name: `Take ${them} out of ${app}`, end: `${them} ${were} taken out of ${app}. ${one ? 'Its' : 'Their'} files are still there.`, log: (w) => `Took ${w} out of ${app} and kept their files` };
		}
	};
	const command = async (name: string, set: object) => numberOf(await told(send(arr, 'POST', '/command', {}, { name, ...set })));
	const nameNow = (id: number) => read<{ title?: string }>(arr, `/${movie ? 'movie' : 'series'}/${id}`, {}, 15_000).then((t) => t.title, (error) => {
		if (error instanceof ServiceError && error.status === 404) return undefined;
		throw error;
	});
	let forgetting = Promise.resolve();
	const reached: string[] = [];
	const change = async (part: number[], sent: (count: number) => void): Promise<number | void> => {
		const now = (await shelf(kind)).list;
		// Somebody may have taken one away since this began, and its number may be another title's by now.
		const fits = part.flatMap((id) => { const t = now.get(id); return t && t.title === titles[at.get(id)!] ? [t] : []; });
		// The list can be a minute old, which is too old for what can't be undone.
		const some = c.do === 'remove' || typeof s.cleanup === 'number' ? (await Promise.all(fits.map(async (t) => ((await nameNow(t.id)) === t.title ? [t] : [])))).flat() : fits;
		if (!some.length) return;
		sent(some.length);
		steps = [];
		const number = await apply(some);
		steps = [];
		reached.push(...some.map((t) => t.title));
		return number;
	};
	const apply = async (some: Kept[]): Promise<number | void> => {
		const which = { [movie ? 'movieIds' : 'seriesIds']: some.map((t) => t.id) };
		// The list may have been read again in the meantime.
		const patch = (work: (t: Kept, now: Map<number, Kept>) => unknown) => {
			const now = shelves[kind].kept!.list;
			for (const { id } of some) if (now.has(id)) work(now.get(id)!, now);
		};
		const edit = (method: string, what: object, timeout: number) => told(send(arr, method, movie ? '/movie/editor' : '/series/editor', {}, { ...which, ...what }, timeout));
		switch (c.do) {
			case 'set': {
				// Before anything is changed, so that it stops here when PrunerrXT doesn't answer.
				if (s.cleanup !== undefined) entries ??= await told(entriesOf(movie));
				const all = some.map((t) => t.title);
				// First, because it turns the whole show on or off too, and what was chosen for that counts.
				if (s.monitors) await told(send(arr, 'POST', '/seasonpass', {}, { series: some.map((t) => ({ id: t.id, monitored: s.monitors !== 'none' })), monitoringOptions: { monitor: s.monitors } }, 90_000)), step(wish.monitors, all);
				if (Object.keys(set).length) await edit('PUT', set, 90_000), step(wish.set, all);
				const on = s.monitored ?? (s.monitors && s.monitors !== 'none');
				patch((t) => { if (on !== undefined) t.monitored = on; if (profile) t.profile = profile.id; });
				if (s.cleanup !== undefined) {
					const cleaned: string[] = [];
					try {
						for (const t of some) if (await clean(t)) cleaned.push(t.title);
					} finally {
						step(wish.cleanup, cleaned);
					}
				}
				return;
			}
			case 'search': return movie ? command('MoviesSearch', which) : command('SeriesSearch', { seriesId: some[0].id });
			case 'rescan': return command(movie ? 'RefreshMovie' : 'RefreshSeries', which);
			case 'rename': return command(movie ? 'RenameMovie' : 'RenameSeries', which);
			case 'remove':
				await edit('DELETE', { deleteFiles: c.files, [movie ? 'addImportExclusion' : 'addImportListExclusion']: false }, 90_000);
				patch((t, now) => now.delete(t.id));
				// One after the other, and nothing waits for it.
				for (const t of some) forgetting = forgetting.then(() => forgetAsked(kind, { id: t.id, tmdbId: t.tmdb, tvdbId: movie ? 0 : t.ids }, { files: c.files }));
		}
	};
	const at = new Map(ids.map((id, i) => [id, i]));
	// The cleanup goes title by title, so that can be stopped sooner.
	const size = c.do === 'search' && !movie ? 1 : s.cleanup !== undefined ? 10 : PART[c.do];
	const parts: Part[] = [];
	for (let i = 0; i < ids.length; i += size) {
		const part = ids.slice(i, i + size);
		parts.push({ size: part.length, run: (sent) => change(part, sent) });
	}
	return startTask(user, { kind, name: words(titles).name, total: ids.length, parts, queue: true,
		half: () => {
			if (!steps.length) return null;
			const what = steps.map((x) => `${x.wish} (${names(x.titles)})`).join(', ');
			return { note: what, log: `Changed a part, then it broke off: ${what}` };
		},
		end: () => {
			const gone = ids.length - reached.length;
			if (!reached.length) return `${gone === 1 ? `${titles[0]} wasn’t` : `All ${gone} weren’t`} there anymore, so nothing was done.`;
			return `${words(reached).end}${gone ? ` ${gone} ${gone === 1 ? 'other wasn’t' : 'others weren’t'} there anymore.` : ''}`;
		},
		log: () => (reached.length ? words(reached).log(`${plural(reached.length, movie ? 'movie' : 'show')}: ${names(reached)}`) : ''), after: () => { if (s.cleanup !== undefined) forgetCleanup(); readAgain(kind); } });
}

// ---- Adding a title.

const fromTvdb = (url = '') => {
	const path = url.match(/^https:\/\/artworks\.thetvdb\.com\/([\w./-]+\.(?:jpg|png))$/)?.[1];
	return path && !path.includes('..') ? `/img/tvdb/${path}` : '';
};
const poster = (r: Raw) => {
	const url = r.remotePoster || r.images?.find((i) => i.coverType === 'poster')?.remoteUrl;
	return fromTmdb('poster', url) || fromTvdb(url);
};
/** Where TheTVDB has the poster of a show, by its number at TMDB. Empty when there is none, and null when Seerr doesn't know the show. */
export async function coverOf(tmdb: number): Promise<string | null> {
	// That is an answer about this one show, which says nothing about the others.
	const show = await titleDetails('tv', tmdb).catch((e) => {
		if (e instanceof ServiceError && (e.status === 404 || e.status === 500)) return null;
		throw e;
	});
	if (!show) return null;
	const tvdb = show.externalIds?.tvdbId;
	if (!tvdb) return '';
	const [found] = (await lookup('tv', `tvdb:${tvdb}`)).filter((r) => r.tvdbId === tvdb);
	return found ? poster(found).replace(/^\/img\/tvdb\/|^\/img\/new\/.*/, '') : '';
}
const lookup = (kind: Kind, term: string) => told(read<Raw[]>(ARR[kind], kind === 'movie' ? '/movie/lookup' : '/series/lookup', { term }, 30_000));

/** What was found for a name, for a few minutes, so another filter or another person doesn't ask TMDB or TheTVDB again. Also while it is still being looked up. */
const looked = new Map<string, { at: number; found: Promise<Raw[]> }>();
const KEEP = 5 * 60_000;
function lookedUp(kind: Kind, q: string): Promise<Raw[]> {
	const key = JSON.stringify([kind, connection(ARR[kind])?.url, q.toLowerCase().replace(/\s+/g, ' ')]);
	const kept = looked.get(key);
	if (kept && Date.now() - kept.at < KEEP) return kept.found;
	const now = { at: Date.now(), found: lookup(kind, q).then((all) => all.slice(0, 30)) };
	now.found.catch(() => looked.get(key) === now && looked.delete(key));
	looked.delete(key);
	looked.set(key, now);
	if (looked.size > 30) looked.delete(looked.keys().next().value!);
	return now.found;
}

async function findNew(kind: Kind, q: string): Promise<{ titles: NewTitle[]; meant: string[] }> {
	const [found, { list }] = await Promise.all([lookedUp(kind, q), shelf(kind)]);
	const here = new Map([...list.values()].map((t) => [t.ids, t.id]));
	const titles = found.flatMap((r) => {
		const id = kind === 'movie' ? r.tmdbId : r.tvdbId;
		return id ? [{ id, title: r.title, year: r.year ? String(r.year) : '', summary: r.overview ?? '', poster: poster(r), at: here.has(id) ? `${ARR[kind]}-${here.get(id)}` : '' }] : [];
	});
	const meant = titles.length || !seerrReady() ? [] : (await nearTitles(q).catch(() => [])).filter((t) => t.kind === kind).map((t) => t.title);
	return { titles, meant: [...new Set(meant)].slice(0, 4) };
}

/** What can be added, for what was typed. `hide` leaves out what the page with these filters shows already. */
export async function newTitles(f: Filters, hide: boolean): Promise<NewTitles> {
	const usual = { app: APP[f.kind], titles: [], meant: [], problem: '', profiles: [] };
	if (f.q.length < 2) return usual;
	try {
		const [{ titles, meant }, { profiles }, shown] = await Promise.all([findNew(f.kind, f.q), shelf(f.kind), hide ? idsOf(f) : []]);
		if (!hide) return { ...usual, profiles, meant, titles };
		const here = new Set(shown.map(([id]) => `${ARR[f.kind]}-${id}`));
		// The page has the ones from this library already, so here the new ones come first.
		return { ...usual, profiles, meant, titles: titles.filter((t) => !here.has(t.at)).sort((a, b) => Number(a.at !== '') - Number(b.at !== '')) };
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return { ...usual, problem: `${APP[f.kind]} can’t look for new titles right now. ${error.message}` };
	}
}

/** Only asked when someone is about to add a title, because Radarr and Sonarr go over the disks for it. */
export async function foldersOf(kind: Kind): Promise<Folders> {
	try {
		return { folders: (await choices(kind)).folders, problem: '' };
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return { folders: [], problem: error.message };
	}
}

interface Choices { profiles: { id: number; name: string }[]; folders: { path: string; free: string }[] }
async function choices(kind: Kind): Promise<Choices> {
	const [{ profiles }, roots] = await Promise.all([shelf(kind), told(read<{ path: string; freeSpace?: number }[]>(ARR[kind], '/rootfolder'))]);
	return { profiles, folders: roots.map((r) => ({ path: r.path, free: r.freeSpace ? `${gigabytes(r.freeSpace)} free` : '' })) };
}

/** Which episodes of a new show Sonarr should get. Its own words for them. */
export const EPISODES = { all: 'All episodes', future: 'Only new episodes', firstSeason: 'The first season', lastSeason: 'The latest season', none: 'None yet' } as const;

export async function add(kind: Kind, id: number, wish: { profile: number; folder: string; episodes: keyof typeof EPISODES; search: boolean }): Promise<Added> {
	const { profiles, folders } = await choices(kind);
	const profile = profiles.find((p) => p.id === wish.profile);
	if (!profile || !folders.some((f) => f.path === wish.folder)) throw new ServiceError('That didn’t work. Reload the page and try again.');
	// Asked again here, so nothing but the number comes from the page.
	const found = (await lookup(kind, `${kind === 'movie' ? 'tmdb' : 'tvdb'}:${id}`)).find((r) => (kind === 'movie' ? r.tmdbId : r.tvdbId) === id);
	if (!found) throw new ServiceError(`${APP[kind]} can’t find that title anymore.`);
	const usual = { ...found, id: 0, qualityProfileId: profile.id, rootFolderPath: wish.folder, folder: undefined, path: undefined };
	await told(send(ARR[kind], 'POST', kind === 'movie' ? '/movie' : '/series', {}, kind === 'movie'
		? { ...usual, monitored: true, minimumAvailability: 'released', addOptions: { searchForMovie: wish.search } }
		: { ...usual, monitored: wish.episodes !== 'none', seasonFolder: true, addOptions: { monitor: wish.episodes, searchForMissingEpisodes: wish.search && wish.episodes !== 'none' } }, 60_000));
	// One that had already begun doesn't have it yet.
	await shelves[kind].running?.catch(() => {});
	await load(kind).catch(() => {});
	return { message: `${found.title} was added.${wish.search ? ` ${APP[kind]} is looking for it.` : ''}`, log: `Added ${found.title} to ${APP[kind]}, in ${profile.name}` };
}

/** TMDB's numbers of every movie in Radarr, read now. */
export async function moviesThere(): Promise<Set<number>> {
	const list = await told(read<(Raw | null)[]>('radarr', '/movie', {}, 60_000));
	if (!Array.isArray(list) || list.some((m) => !m || typeof m !== 'object')) throw new ServiceError('Radarr answered in a way we did not expect.');
	return new Set(list.map((m) => m!.tmdbId ?? 0));
}

/** Adds a movie without anybody choosing, with the quality and folder that Seerr uses. Tells the quality, or nothing when it was there already. */
export async function addByItself(tmdb: number): Promise<string> {
	if ((await told(read<Raw[]>('radarr', '/movie', { tmdbId: String(tmdb) }))).some((m) => m.tmdbId === tmdb)) return '';
	const [{ profiles, folders }, usual] = await Promise.all([choices('movie'), usualRadarr()]);
	const bare = (path = '') => path.replace(/[\\/]+$/, '');
	// Seerr may use another Radarr than this site does. What it says has to be there, unless there is only one.
	const profile = profiles.find((p) => p.id === usual?.activeProfileId) ?? (profiles.length === 1 ? profiles[0] : undefined);
	const folder = folders.find((f) => bare(f.path) === bare(usual?.activeDirectory)) ?? (folders.length === 1 ? folders[0] : undefined);
	if (!profile || !folder) throw new ServiceError('Radarr doesn’t have the quality or folder that Seerr uses.');
	await add('movie', tmdb, { profile: profile.id, folder: folder.path, episodes: 'none', search: true });
	return profile.name;
}
