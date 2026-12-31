import { randomUUID } from 'node:crypto';
import { error } from '@sveltejs/kit';
import type { Change, Cleanup, Managed, ManagedEpisode, Part, Past, Release, Rename, SessionUser, Step } from '#lib/types.ts';
import { ago, gigabytes, plural } from '../text.js';
import { activityOf, changeDownload, fixProblem, importNow, type Done } from './activity.js';
import { lookAgain, queues, read, send, works, type Arr, type Episode, type Work } from './arr.js';
import { connection, serverName } from './connections.js';
import { isDownloader } from './downloaders.js';
import { ServiceError } from './http.js';
import { entryOf, leaving, letGo, letStay, protect } from './prunerrxt.js';
import { getItem, sectionsFor } from './media.js';
import { tmdbId } from './seerr.js';
import { lastWatched } from './history.js';
import { readAgain } from './library.js';
import { told } from './told.js';

/**
 * Everything a library manager can do to one movie or show in Radarr or Sonarr.
 * The title always comes from the address of its page, or its number there, and is looked up again for every action.
 */

interface Season { seasonNumber: number; monitored: boolean; statistics?: { episodeFileCount?: number; episodeCount?: number; totalEpisodeCount?: number; sizeOnDisk?: number } }
interface Copy { id: number; seasonNumber?: number; size?: number; quality?: { quality?: { name?: string } } }
interface Full extends Work {
	monitored: boolean;
	qualityProfileId: number;
	sizeOnDisk?: number;
	hasFile?: boolean;
	movieFile?: Copy;
	seasons?: Season[];
}
interface FullEpisode extends Episode { monitored: boolean; hasFile: boolean; episodeFileId: number; airDateUtc?: string; episodeFile?: Copy }
interface Found {
	guid: string;
	indexerId: number;
	title: string;
	indexer?: string;
	size?: number;
	ageHours?: number;
	protocol?: string;
	seeders?: number;
	quality?: { quality?: { name?: string; resolution?: number } };
	qualityWeight?: number;
	languages?: { name?: string }[];
	rejected?: boolean;
	rejections?: (string | { reason?: string })[];
	downloadAllowed?: boolean;
}
/** Someone who manages titles: which kinds, and whose downloads they also have in Activity. */
export interface Manager extends SessionUser { kinds: ('movie' | 'tv')[]; queue: Arr[] }
/** Throws unless it is one of theirs. */
const refuse = (user: Manager, movie: boolean) => void (user.kinds.includes(movie ? 'movie' : 'tv') || error(403, `You can’t manage ${movie ? 'movies' : 'shows'}.`));

interface Target { arr: Arr; app: 'Radarr' | 'Sonarr'; work: Full }

const APPS = { radarr: 'Radarr', sonarr: 'Sonarr' } as const;
const qualityOf = (c?: Copy) => c?.quality?.quality?.name ?? '';
const seasonName = (n: number) => (n ? `Season ${n}` : 'Specials');

async function find(key: string, user: Manager): Promise<Target> {
	const known = key.match(/^(radarr|sonarr)-(\d{1,9})$/);
	if (known) {
		const arr = known[1] as Arr;
		refuse(user, arr === 'radarr');
		if (!connection(arr)) throw new ServiceError(`${APPS[arr]} isn’t connected. Add it in Settings > Connections.`);
		const work = await told(read<Full>(arr, `/${arr === 'radarr' ? 'movie' : 'series'}/${known[2]}`)).catch((error) => {
			throw error instanceof ServiceError && error.status === 404 ? new ServiceError(`This title isn’t in ${APPS[arr]} anymore.`) : error;
		});
		return { arr, app: APPS[arr], work };
	}
	const outside = key.match(/^(movie|tv)-(\d{1,9})$/);
	const item = outside ? undefined : getItem(key, (await sectionsFor(user)).sections);
	if (!outside && !item) throw new ServiceError('That title isn’t in the library anymore.');
	const movie = outside ? outside[1] === 'movie' : item!.type === 'movie';
	refuse(user, movie);
	const arr = movie ? 'radarr' : 'sonarr';
	const app = APPS[arr];
	if (!connection(arr)) throw new ServiceError(`${app} isn’t connected. Add it in Settings > Connections.`);
	const tmdb = outside ? Number(outside[2]) : tmdbId(item!.guids);
	const tvdb = item?.guids.match(/tvdb:\/\/(\d+)/)?.[1];
	let work: Full | undefined;
	if (movie) work = tmdb ? (await told(read<Full[]>(arr, '/movie', { tmdbId: String(tmdb) }))).find((w) => w.tmdbId === tmdb) : undefined;
	else {
		if (tvdb) work = (await told(read<Full[]>(arr, '/series', { tvdbId: tvdb }))).find((w) => w.tvdbId === Number(tvdb));
		if (!work && tmdb) work = ((await told(works(arr))) as Full[]).find((w) => w.tmdbId === tmdb);
	}
	if (!work) throw new ServiceError(`This title isn’t in ${app}, so there is nothing to manage. It came into the library another way.`);
	return { arr, app, work };
}

const episodesIn = async (series: number, season: number) =>
	(await told(read<FullEpisode[]>('sonarr', '/episode', { seriesId: String(series), seasonNumber: String(season), includeEpisodeFile: 'true' }, 15_000)))
		.filter((e) => e.seasonNumber === season)
		.sort((a, b) => a.episodeNumber - b.episodeNumber);

/** The season or episode that is meant, as long as it belongs to this show. */
async function partOf({ arr, work }: Target, part: Part): Promise<{ name: string; season?: Season; episode?: FullEpisode }> {
	if (part.season === undefined) return { name: work.title };
	const season = arr === 'sonarr' ? work.seasons?.find((s) => s.seasonNumber === part.season) : undefined;
	if (!season) throw new ServiceError('That season isn’t there anymore. Close this and open it again.');
	const name = `${work.title}, ${seasonName(season.seasonNumber).toLowerCase()}`;
	if (part.episode === undefined) return { name, season };
	const episode = (await episodesIn(work.id, season.seasonNumber)).find((e) => e.id === part.episode);
	if (!episode) throw new ServiceError('That episode isn’t there anymore. Close this and open it again.');
	return { name: `${name}, episode ${episode.episodeNumber}`, season, episode };
}

// ---- What the panel shows.

export async function managed(key: string, user: Manager): Promise<Managed> {
	const { arr, app, work } = await find(key, user);
	const { sections } = await sectionsFor(user);
	const [profiles, going] = await Promise.all([told(read<{ id: number; name: string }[]>(arr, '/qualityprofile')), activityOf(arr, work.id, sections)]);
	const seasons = (work.seasons ?? [])
		.map((s) => ({
			number: s.seasonNumber, name: seasonName(s.seasonNumber), monitored: s.monitored,
			have: s.statistics?.episodeFileCount ?? 0, total: s.statistics?.totalEpisodeCount ?? 0, bytes: s.statistics?.sizeOnDisk ?? 0
		}))
		// The newest season is the one that is most often looked for. Specials come last.
		.sort((a, b) => (b.number || -1) - (a.number || -1));
	const bytes = arr === 'radarr' ? (work.movieFile?.size ?? work.sizeOnDisk ?? 0) : seasons.reduce((n, s) => n + s.bytes, 0);
	const files = arr === 'radarr' ? Number(work.hasFile ?? false) : seasons.reduce((n, s) => n + s.have, 0);
	const size = bytes ? gigabytes(bytes) : '';
	const total = seasons.reduce((n, s) => n + (s.number ? s.total : 0), 0);
	const have = seasons.reduce((n, s) => n + (s.number ? s.have : 0), 0);

	return {
		id: work.id, kind: arr === 'radarr' ? 'movie' : 'show', app, title: work.title, year: work.year ?? null, monitored: work.monitored,
		profile: work.qualityProfileId, profiles: profiles.map(({ id, name }) => ({ id, name })), files, size,
		copy: arr === 'radarr' ? (files ? [qualityOf(work.movieFile), size].filter(Boolean).join(' · ') : 'No file yet') : [`${have} of ${plural(total, 'episode')}`, size].filter(Boolean).join(' · '),
		...going,
		seasons: seasons.map(({ bytes, ...s }) => ({ ...s, size: bytes ? gigabytes(bytes) : '' }))
	};
}

/** Comes by itself, so a slow answer doesn't hold up the panel. */
export async function watchedOf(key: string, user: Manager): Promise<string> {
	// Who watched what is for admins only.
	if (user.role !== 'admin') return '';
	return lastWatched(getItem(key, (await sectionsFor(user)).sections));
}

export async function episodes(key: string, season: number, user: Manager): Promise<ManagedEpisode[]> {
	const target = await find(key, user);
	await partOf(target, { season });
	return (await episodesIn(target.work.id, season)).map((e) => ({
		id: e.id, number: e.episodeNumber, title: e.title ?? '', monitored: e.monitored, hasFile: e.hasFile,
		note: e.hasFile ? [qualityOf(e.episodeFile), e.episodeFile?.size ? gigabytes(e.episodeFile.size) : ''].filter(Boolean).join(' · ') || 'In the library'
			: !e.airDateUtc || Date.parse(e.airDateUtc) > Date.now() ? 'Not out yet' : 'Missing'
	}));
}

/** What renaming would do, before anything is renamed. */
export async function renames(key: string, user: Manager): Promise<Rename[]> {
	const { arr, work } = await find(key, user);
	const list = await told(read<{ existingPath?: string; newPath?: string }[]>(arr, '/rename', { [arr === 'radarr' ? 'movieId' : 'seriesId']: String(work.id) }, 30_000));
	return list.map((r) => ({ from: r.existingPath ?? '', to: r.newPath ?? '' }));
}

const EVENTS: Record<string, string> = {
	grabbed: 'Download started', downloadFolderImported: 'Added to the library', movieFolderImported: 'Found on the disk', seriesFolderImported: 'Found on the disk', downloadFailed: 'Download failed',
	movieFileDeleted: 'File deleted', episodeFileDeleted: 'File deleted', movieFileRenamed: 'File renamed', episodeFileRenamed: 'File renamed', downloadIgnored: 'Download skipped'
};
/** What happened to a title so far, the latest first. */
export async function past(key: string, user: Manager): Promise<Past[]> {
	const { arr, work } = await find(key, user);
	const list = await told(read<(Event & { sourceTitle?: string; quality?: Copy['quality']; episode?: Episode })[]>(arr, arr === 'radarr' ? '/history/movie' : '/history/series', arr === 'radarr' ? { movieId: String(work.id) } : { seriesId: String(work.id), includeEpisode: 'true' }, 30_000));
	return list.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 100).map((e) => ({
		what: [EVENTS[e.eventType] ?? 'Something else', e.episode && `S${e.episode.seasonNumber} E${e.episode.episodeNumber}`, e.quality?.quality?.name].filter(Boolean).join(' · '),
		when: ago(Date.parse(e.date)), name: e.sourceTitle ?? ''
	}));
}

// ---- Picking a download by hand. What was found is kept here, so only something from the list can be downloaded.

const KEEP = 25 * 60_000;
const lists = new Map<string, { until: number; key: string; name: string; found: Found[] }>();

const age = (hours = 0) => (hours < 48 ? plural(Math.max(1, Math.round(hours)), 'hour') : hours < 24 * 730 ? plural(Math.round(hours / 24), 'day') : plural(Math.round(hours / 8760), 'year'));

export async function releases(key: string, part: Part, user: Manager): Promise<{ list: string; name: string; total: number; releases: Release[] }> {
	const target = await find(key, user);
	const { arr, work } = target;
	const { name, episode, season } = await partOf(target, part);
	if (arr === 'sonarr' && !season) throw new ServiceError('Pick a season or an episode first.');
	const query: Record<string, string> = arr === 'radarr' ? { movieId: String(work.id) } : episode ? { episodeId: String(episode.id) } : { seriesId: String(work.id), seasonNumber: String(season!.seasonNumber) };
	// It asks every indexer while we wait. Cloudflare gives up after 100 seconds.
	const found = (await told(read<Found[]>(arr, '/release', query, 90_000))).filter((r) => r.downloadAllowed !== false);
	const now = Date.now();
	for (const [id, l] of lists) if (l.until < now) lists.delete(id);
	const list = randomUUID();
	lists.set(list, { until: now + KEEP, key, name, found });
	const all = found.map((r, n) => ({
		n, name: r.title, quality: r.quality?.quality?.name ?? 'Unknown', rank: r.qualityWeight ?? r.quality?.quality?.resolution ?? 0,
		hours: r.ageHours ?? 0, age: age(r.ageHours), bytes: r.size ?? 0, size: r.size ? gigabytes(r.size) : '', indexer: r.indexer ?? '',
		language: (r.languages ?? []).map((l) => l.name).filter((l) => l && l !== 'Unknown').join(', '), seeders: r.protocol === 'torrent' ? (r.seeders ?? 0) : null,
		against: r.rejected ? (r.rejections ?? []).map((x) => (typeof x === 'string' ? x : (x.reason ?? ''))).filter(Boolean).join('. ') || 'It doesn’t fit the quality settings' : ''
	}));
	// What the service would take itself comes first.
	return { list, name, total: all.length, releases: [...all.filter((r) => !r.against), ...all.filter((r) => r.against)].slice(0, 500) };
}

// ---- Changing things.

async function deleteFiles(target: Target, part: Part): Promise<Done> {
	const { arr, work, app } = target;
	const { name, season, episode } = await partOf(target, part);
	if (arr === 'radarr') {
		if (!work.movieFile) throw new ServiceError('There is no file to delete.');
		await told(send(arr, 'DELETE', `/moviefile/${work.movieFile.id}`, {}, undefined, 60_000));
		return { message: `The file of ${name} was deleted. It’s still in ${app}.`, log: `Deleted the file of ${name}` };
	}
	if (!season) throw new ServiceError('Pick a season or an episode first.');
	const files = await told(read<Copy[]>(arr, '/episodefile', { seriesId: String(work.id) }, 15_000));
	const ids = files.filter((f) => (episode ? f.id === episode.episodeFileId : f.seasonNumber === season.seasonNumber)).map((f) => f.id);
	if (!ids.length) throw new ServiceError('There is no file to delete.');
	await told(send(arr, 'DELETE', '/episodefile/bulk', {}, { episodeFileIds: ids }, 60_000));
	return { message: `${plural(ids.length, 'file')} of ${name} ${ids.length === 1 ? 'was' : 'were'} deleted.`, log: `Deleted ${plural(ids.length, 'file')} of ${name}` };
}

interface Event { id: number; eventType: string; downloadId?: string; date: string; episodeId?: number; data?: Record<string, string | undefined> }

/** The file that is there now was a bad one: it goes, that same copy is never used again, and another is looked for. */
async function fix(target: Target, part: Part): Promise<Done> {
	const { arr, app, work } = target;
	const { name, episode } = await partOf(target, part);
	if (arr === 'sonarr' && !episode) throw new ServiceError('Pick an episode first.');
	const file = arr === 'radarr' ? work.movieFile?.id : episode!.hasFile ? episode!.episodeFileId : 0;
	if (!file) throw new ServiceError('There is no file to replace. Search for one instead.');
	// One file can hold two episodes, and then both need a new one.
	const same = arr === 'sonarr' ? (await episodesIn(work.id, episode!.seasonNumber)).filter((e) => e.episodeFileId === file) : [];
	const ids = arr === 'radarr' ? [work.id] : same.map((e) => e.id);

	const past = (await told(read<Event[]>(arr, arr === 'radarr' ? '/history/movie' : '/history/series', arr === 'radarr' ? { movieId: String(work.id) } : { seriesId: String(work.id), seasonNumber: String(episode!.seasonNumber) }, 15_000)))
		.filter((e) => arr === 'radarr' || ids.includes(e.episodeId ?? 0))
		.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
	const imports = past.filter((e) => e.eventType === 'downloadFolderImported');
	const came = imports.find((e) => e.data?.fileId === String(file)) ?? imports.find((e) => !e.data?.fileId);
	const got = came?.downloadId ? past.find((e) => e.eventType === 'grabbed' && e.downloadId === came.downloadId) : undefined;
	// Checked before anything is deleted: without this, the same bad copy could simply come back.
	if (!got) throw new ServiceError(`${app} doesn’t know where this copy came from, so it can’t rule it out. Use “Pick a download” to choose a better one yourself.`);

	await told(send(arr, 'DELETE', arr === 'radarr' ? `/moviefile/${file}` : `/episodefile/${file}`, {}, undefined, 60_000));
	// They can be set to stop monitoring what was deleted, and would then skip the search.
	if (arr === 'radarr' ? work.monitored : episode!.monitored) {
		if (arr === 'radarr') await told(send(arr, 'PUT', '/movie/editor', {}, { movieIds: ids, monitored: true }));
		else await told(send(arr, 'PUT', '/episode/monitor', {}, { episodeIds: ids, monitored: true }));
	}
	await told(send(arr, 'POST', `/history/failed/${got.id}`, {}));
	await told(lookAgain(arr, ids));
	return { message: `The bad copy of ${name} is gone. ${app} is looking for another one.`, log: `Replaced a bad copy of ${name}` };
}

async function monitor(target: Target, part: Part, on: boolean): Promise<Done> {
	const { arr, work } = target;
	const { name, season, episode } = await partOf(target, part);
	if (episode) await told(send(arr, 'PUT', '/episode/monitor', {}, { episodeIds: [episode.id], monitored: on }));
	else if (season) {
		// A season has no action of its own. The show goes back as it came, with only this changed, and Sonarr sets its episodes.
		const full = await told(read<Full>(arr, `/series/${work.id}`));
		const seasons = (full.seasons ?? []).map((s) => (s.seasonNumber === season.seasonNumber ? { ...s, monitored: on } : s));
		await told(send(arr, 'PUT', `/series/${work.id}`, {}, { ...full, seasons }));
	} else await told(send(arr, 'PUT', arr === 'radarr' ? '/movie/editor' : '/series/editor', {}, { [arr === 'radarr' ? 'movieIds' : 'seriesIds']: [work.id], monitored: on }));
	return { message: on ? `${name} is monitored.` : `${name} isn’t monitored anymore.`, log: `${on ? 'Started' : 'Stopped'} monitoring ${name}` };
}

async function search(target: Target, part: Part): Promise<Done> {
	const { arr, app, work } = target;
	const { name, season, episode } = await partOf(target, part);
	if (episode) await told(lookAgain(arr, [episode.id]));
	else if (arr === 'radarr') await told(lookAgain(arr, [work.id]));
	else {
		// Sonarr would accept it and then quietly do nothing.
		const some = season ? await episodesIn(work.id, season.seasonNumber) : await told(read<FullEpisode[]>(arr, '/episode', { seriesId: String(work.id) }, 15_000));
		if (!some.some((e) => e.monitored)) throw new ServiceError(`Nothing in this ${season ? 'season' : 'show'} is monitored, so a search would skip it. Turn on Monitored for ${season ? 'it' : 'a season'} first, or pick a download yourself.`);
		await told(send(arr, 'POST', '/command', {}, season ? { name: 'SeasonSearch', seriesId: work.id, seasonNumber: season.seasonNumber } : { name: 'SeriesSearch', seriesId: work.id }));
	}
	return { message: `${app} is looking for ${name}. If it finds a good copy, it downloads by itself.`, log: `Searched for ${name}` };
}

// ---- PrunerrXT.

const entry = ({ arr, work }: Target, key: string) =>
	entryOf({ title: work.title, movie: arr === 'radarr', tmdb: work.tmdbId, tvdb: work.tvdbId, ...(/^\d+$/.test(key) && { key }) });

export async function cleanupOf(key: string, user: Manager): Promise<Cleanup | null> {
	if (!connection('prunerrxt')) return null;
	const known = await told(entry(await find(key, user), key));
	// It has not come across this title yet, so there is nothing to decide.
	if (!known) return null;
	if (known.isProtected) {
		const by = known.protectedByCollection?.title;
		return { state: 'protected', note: by ? `Never removed, because it’s in the protected collection ${by}. That is changed in PrunerrXT.` : 'PrunerrXT never removes this.', fixed: Boolean(by) };
	}
	if (known.status !== 'queued') return { state: 'free', note: 'PrunerrXT may remove this when one of its rules picks it.', fixed: false };
	leaving.forget();
	const mine = (await leaving.get()).value?.find((g) => g.kind !== 'episode' && g.mediaItemId === known.id);
	return { state: 'queued', note: !mine ? 'It’s on PrunerrXT’s list to be removed.' : mine.held ? 'It’s on PrunerrXT’s list, on hold.' : mine.daysRemaining < 1 ? 'PrunerrXT removes it today.' : `PrunerrXT removes it in ${plural(mine.daysRemaining, 'day')}.`, fixed: false };
}

async function clean(target: Target, key: string, c: Extract<Change, { do: 'protect' | 'leave' | 'stay' }>, who: string): Promise<Done> {
	const { title } = target.work;
	const known = await told(entry(target, key));
	if (!known) throw new ServiceError('PrunerrXT doesn’t know this title yet.');
	try {
		if (c.do === 'protect') {
			await told(protect(known, c.on, who));
			return c.on ? { message: `${title} is protected. PrunerrXT never removes it.`, log: `Protected ${title} from cleanup` } : { message: `${title} isn’t protected anymore.`, log: `Stopped protecting ${title} from cleanup` };
		}
		if (c.do === 'stay') {
			if (known.status !== 'queued') throw new ServiceError('It isn’t on the list anymore.');
			await told(letStay(known));
			return { message: `${title} is off the list.`, log: `Took ${title} off the cleanup list` };
		}
		if (known.isProtected) throw new ServiceError('It’s protected. Stop protecting it first.');
		await told(letGo(known, c.days));
		return { message: `${title} is removed in ${c.days} days, unless you change your mind.`, log: `Put ${title} on the cleanup list, to be removed in ${c.days} days` };
	} finally {
		leaving.forget();
	}
}

async function tidy({ arr, app, work }: Target, what: 'rename' | 'rescan'): Promise<Done> {
	const name = what === 'rename' ? 'Rename' : 'Refresh';
	await told(send(arr, 'POST', '/command', {}, arr === 'radarr' ? { name: `${name}Movie`, movieIds: [work.id] } : { name: `${name}Series`, seriesIds: [work.id] }));
	return what === 'rename'
		? { message: `${app} is renaming the files of ${work.title}.`, log: `Renamed the files of ${work.title}` }
		: { message: `${app} is looking at the disk again. That can take a minute.`, log: `Looked at the disk again for ${work.title}` };
}

async function download({ arr, work }: Target, id: string, what: Step, user: Manager): Promise<Done> {
	// Someone who isn't an admin may only touch what belongs to this title.
	if (user.role !== 'admin') {
		const { downloads, problems } = await activityOf(arr, work.id, (await sectionsFor(user)).sections);
		if (![...downloads, ...problems].some((d) => d.id === id)) throw new ServiceError('That download isn’t there anymore.');
	}
	if (what === 'import') {
		if (!user.queue.includes(arr)) throw new ServiceError('Only an admin can import it by hand.');
		return importNow(id, [arr]);
	}
	return isDownloader(id.split('-')[0]) || (what !== 'again' && what !== 'remove') ? changeDownload(id, what, user.role === 'admin' ? null : [arr]) : fixProblem(id, what, [arr]);
}

export async function change(key: string, c: Change, user: Manager): Promise<Done> {
	const target = await find(key, user);
	const { arr, app, work } = target;
	try {
		switch (c.do) {
			case 'protect': case 'leave': case 'stay': return await clean(target, key, c, user.name);
			case 'monitor': return await monitor(target, c, c.on);
			case 'search': return await search(target, c);
			case 'fix': return await fix(target, c);
			case 'rename': case 'rescan': return await tidy(target, c.do);
			case 'download': return await download(target, c.id, c.what, user);
			case 'files': return await deleteFiles(target, c);
			case 'profile': {
				const profile = (await told(read<{ id: number; name: string }[]>(arr, '/qualityprofile'))).find((p) => p.id === c.profile);
				if (!profile) throw new ServiceError('That quality isn’t there anymore. Close this and open it again.');
				await told(send(arr, 'PUT', arr === 'radarr' ? '/movie/editor' : '/series/editor', {}, { [arr === 'radarr' ? 'movieIds' : 'seriesIds']: [work.id], qualityProfileId: profile.id }));
				return { message: `The quality is now ${profile.name}. It counts from the next search.`, log: `Changed the quality of ${work.title} to ${profile.name}` };
			}
			case 'get': {
				const list = lists.get(c.list);
				const release = list?.found[c.n];
				if (!list || !release || list.key !== key || list.until < Date.now()) throw new ServiceError('This list is too old. Search again.');
				await told(send(arr, 'POST', '/release', {}, { guid: release.guid, indexerId: release.indexerId }, 60_000));
				return { message: `${list.name} is being downloaded.`, log: `Picked a download for ${list.name}: ${release.title}` };
			}
			case 'remove': {
				// The panel says which title it asked about. If that changed in between, nothing is removed.
				if (c.id !== work.id) throw new ServiceError('This title changed in the meantime. Close this and open it again.');
				await told(send(arr, 'DELETE', `/${arr === 'radarr' ? 'movie' : 'series'}/${work.id}`, { deleteFiles: String(c.files) }, undefined, 60_000));
				return c.files
					? { message: `${work.title} and its files were deleted. It leaves this site once ${serverName()} notices.`, log: `Deleted ${work.title} from ${app}, with its files` }
					: { message: `${work.title} was taken out of ${app}. Its files are still there.`, log: `Took ${work.title} out of ${app} and kept its files` };
			}
			// There is nothing else. The type checker wants to hear it.
			default: return c;
		}
	} finally {
		queues[arr].forget();
		readAgain(arr === 'radarr' ? 'movie' : 'tv');
	}
}
