import { inTurn } from '../turns.js';
import { randomUUID } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { MONITORS, MOST_EPISODES, OPTIONS, type Change, type Choices, type Cleanup, type Managed, type ManagedEpisode, type ManagedFile, type Monitors, type Named, type Option, type Part, type Past, type Release, type Rename, type SessionUser, type Sharing, type Step, type Strays } from '#lib/types.ts';
import { kindsOf, queueOf } from '#lib/rights.ts';
import { ago, gigabytes, plural } from '../text.js';
import { activityOf, changeDownload, fixProblem, importNow, type Done } from './activity.js';
import { addFiles, lookAgain, numberOf, queues, read, send, waits, works, type Arr, type Episode, type File, type Work } from './arr.js';
import { connection, serverName } from './connections.js';
import { isDownloader } from './downloaders.js';
import { briefly, forgetAsked } from './gone.js';
import { ServiceError } from './http.js';
import { entryOf, leaving, letGo, letStay, protect } from './prunerrxt.js';
import { findByGuid, getItem, sectionsFor } from './media.js';
import { tmdbId } from './seerr.js';
import { lastWatched } from './history.js';
import { readAgain } from './library.js';
import { told } from './told.js';
import { startTask, startWithFirst, type Part as TaskPart } from '../tasks.js';

/**
 * Everything a library manager can do to one movie or show in Radarr or Sonarr.
 * The title always comes from the address of its page, or its number there, and is looked up again for every action.
 */

interface Season { seasonNumber: number; monitored: boolean; statistics?: { episodeFileCount?: number; episodeCount?: number; totalEpisodeCount?: number; sizeOnDisk?: number } }
interface Copy {
	id: number; seasonNumber?: number; size?: number; quality?: { quality?: { id?: number; name?: string }; revision?: object };
	relativePath?: string; languages?: Named[]; mediaInfo?: { audioCodec?: string; audioChannels?: number; videoCodec?: string; videoDynamicRangeType?: string; subtitles?: string } | null;
}
interface Full extends Work {
	monitored: boolean;
	qualityProfileId: number;
	sizeOnDisk?: number;
	hasFile?: boolean;
	movieFile?: Copy;
	seasons?: Season[];
	path?: string;
	overview?: string;
	tags?: number[];
	monitorNewItems?: string;
	seriesType?: string;
	seasonFolder?: boolean;
	minimumAvailability?: string;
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
export const managerOf = ({ user, rights }: App.Locals): Manager => ({ ...user!, kinds: kindsOf(rights), queue: queueOf(user!.role === 'admin', rights) });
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
	if (!work) throw new ServiceError(`This title isn’t in ${app}, so there is nothing to manage.${item ? ' It came into the library another way.' : ''}`);
	return { arr, app, work };
}

const fileOf = (c?: Copy): ManagedFile | null => {
	if (!c) return null;
	const m = c.mediaInfo;
	return {
		id: c.id, name: c.relativePath?.split(/[\\/]/).at(-1) ?? '', quality: c.quality?.quality?.id ?? 0, qualityName: qualityOf(c),
		languages: (c.languages ?? []).map(({ id, name }) => ({ id, name })),
		about: [(c.languages ?? []).map((l) => l.name).join(', '), [m?.audioCodec, m?.audioChannels && m.audioChannels.toFixed(1)].filter(Boolean).join(' '), [m?.videoCodec, m?.videoDynamicRangeType].filter(Boolean).join(' '), c.size && gigabytes(c.size)].filter(Boolean).join(' · ')
	};
};
const everyEpisode = (series: number) => told(read<FullEpisode[]>('sonarr', '/episode', { seriesId: String(series) }, 15_000));
const isOut = (e: FullEpisode) => Boolean(e.airDateUtc) && Date.parse(e.airDateUtc!) <= Date.now();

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
	const [profiles, going, tags] = await Promise.all([
		told(read<{ id: number; name: string }[]>(arr, '/qualityprofile')), activityOf(arr, work.id, sections),
		work.tags?.length ? told(read<{ id: number; label: string }[]>(arr, '/tag')) : []
	]);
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

	const options: Partial<Record<Option, string | boolean | undefined>> = arr === 'radarr' ? { from: work.minimumAvailability } : { newSeasons: work.monitorNewItems, type: work.seriesType, seasonFolders: work.seasonFolder };
	return {
		id: work.id, kind: arr === 'radarr' ? 'movie' : 'show', app, title: work.title, year: work.year ?? null, monitored: work.monitored,
		profile: work.qualityProfileId, profiles: profiles.map(({ id, name }) => ({ id, name })), files, size,
		copy: arr === 'radarr' ? (files ? [qualityOf(work.movieFile), size].filter(Boolean).join(' · ') : 'No file yet') : [`${have} of ${plural(total, 'episode')}`, size].filter(Boolean).join(' · '),
		...going,
		missing: arr === 'radarr' ? Number(!files) : (work.seasons ?? []).reduce((n, { statistics: s }) => n + Math.max(0, (s?.episodeCount ?? 0) - (s?.episodeFileCount ?? 0)), 0),
		file: fileOf(arr === 'radarr' && files ? work.movieFile : undefined), folder: work.path ?? '', tags: work.tags ?? [], tagNames: tags.filter((t) => work.tags!.includes(t.id)).map((t) => t.label),
		// An older version may not know one of these, and then it isn't shown.
		options: Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])),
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
	const [list, queue] = await Promise.all([episodesIn(target.work.id, season), queues.sonarr.get()]);
	const mine = (queue.value ?? []).filter((q) => q.seriesId === target.work.id && q.episode && q.size);
	const waiting = new Set(mine.filter((q) => q.sizeleft && waits(q.status)).map((q) => q.episode!.id));
	const coming = new Map(mine.filter((q) => !waiting.has(q.episode!.id)).map((q) => [q.episode!.id, Math.round(100 - (100 * (q.sizeleft ?? 0)) / q.size!)]));
	return list.map((e) => ({
		id: e.id, number: e.episodeNumber, title: e.title ?? '', monitored: e.monitored, hasFile: e.hasFile, airs: e.airDateUtc ?? '', percent: coming.get(e.id) ?? null, file: e.hasFile ? fileOf(e.episodeFile) : null,
		note: e.hasFile ? [qualityOf(e.episodeFile), e.episodeFile?.size ? gigabytes(e.episodeFile.size) : ''].filter(Boolean).join(' · ') || 'In the library'
			: waiting.has(e.id) ? 'Waiting to download' : isOut(e) ? 'Missing' : 'Not out yet'
	}));
}

const newNames = ({ arr, work }: Target, season?: number) =>
	told(read<{ existingPath?: string; newPath?: string; episodeFileId?: number }[]>(arr, '/rename', { [arr === 'radarr' ? 'movieId' : 'seriesId']: String(work.id), ...(season !== undefined && { seasonNumber: String(season) }) }, 30_000));
/** What renaming would do, before anything is renamed. */
export async function renames(key: string, { season }: Part, user: Manager): Promise<Rename[]> {
	const target = await find(key, user);
	await partOf(target, { season });
	return (await newNames(target, season)).map((r) => ({ from: r.existingPath ?? '', to: r.newPath ?? '' }));
}

const EVENTS: Record<string, string> = {
	grabbed: 'Download started', downloadFolderImported: 'Added to the library', movieFolderImported: 'Found on the disk', seriesFolderImported: 'Found on the disk', downloadFailed: 'Download failed',
	movieFileDeleted: 'File deleted', episodeFileDeleted: 'File deleted', movieFileRenamed: 'File renamed', episodeFileRenamed: 'File renamed', downloadIgnored: 'Download skipped'
};
/** What happened to a title so far, or to a part of it, the latest first. */
export async function past(key: string, part: Part, user: Manager): Promise<Past[]> {
	const target = await find(key, user);
	const { arr, work } = target;
	await partOf(target, part);
	const list = await told(read<(Event & { sourceTitle?: string; quality?: Copy['quality']; episode?: Episode })[]>(arr, arr === 'radarr' ? '/history/movie' : '/history/series', arr === 'radarr' ? { movieId: String(work.id) } : { seriesId: String(work.id), includeEpisode: 'true', ...(part.season !== undefined && { seasonNumber: String(part.season) }) }, 30_000));
	return list.filter((e) => part.episode === undefined || e.episodeId === part.episode).sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 100).map((e) => ({
		what: [e.data?.reason === 'Upgrade' ? 'Replaced by a better copy' : (EVENTS[e.eventType] ?? 'Something else'), e.episode && `S${e.episode.seasonNumber} E${e.episode.episodeNumber}`, e.quality?.quality?.name].filter(Boolean).join(' · '),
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

/** The other episodes of a show that are in the same files as these. They lose their file too. */
async function sharers({ arr, work }: Target, ids: number[]): Promise<Sharing[]> {
	if (arr === 'radarr' || !ids.length) return [];
	const all = await everyEpisode(work.id);
	const files = new Set(all.filter((e) => e.hasFile && ids.includes(e.id)).map((e) => e.episodeFileId));
	return all.filter((e) => e.hasFile && files.has(e.episodeFileId) && !ids.includes(e.id)).map((e) => ({ id: e.id, name: `${seasonName(e.seasonNumber).toLowerCase()}, episode ${e.episodeNumber}` }));
}
/** Nothing goes that wasn't named before. */
async function agreed(target: Target, ids: number[], also: number[] = []): Promise<Sharing[]> {
	const others = await sharers(target, ids);
	const unseen = others.filter((e) => !also.includes(e.id));
	if (unseen.length) throw new ServiceError(`The same file also holds ${unseen.map((e) => e.name).join(' and ')}. Close this and open it again.`);
	return others;
}

/** A season of which all files were deleted can be asked for again. */
const emptied = (work: Full, seasons: number[]) => briefly((async () => {
	for (const season of new Set(seasons)) if (season) await forgetAsked('tv', work, { files: true, season });
})());

/** So many are deleted while somebody waits for the answer. More than that is a task. */
const AT_ONCE = 5;
/** Deletes files of a show. `then` runs once all of them are gone. */
async function deleteAll(target: Target, files: number[], of: string, user: Manager, then: () => Promise<unknown>): Promise<Done> {
	const { arr, app, work } = target;
	const some = (n: number) => `${plural(n, 'file')} of ${of}`;
	const drop = (ids: number[]) => told(send(arr, 'DELETE', '/episodefile/bulk', {}, { episodeFileIds: ids }, 60_000));
	if (files.length <= AT_ONCE) {
		await drop(files);
		await then();
		return { message: `${some(files.length)} ${files.length === 1 ? 'was' : 'were'} deleted.`, log: `Deleted ${some(files.length)}` };
	}
	const parts: TaskPart[] = [];
	for (let i = 0; i < files.length; i += AT_ONCE) {
		const ids = files.slice(i, i + AT_ONCE);
		parts.push({ size: ids.length, run: async (sent) => {
			sent(ids.length);
			await drop(ids);
			if (i + AT_ONCE >= files.length) await then();
		} });
	}
	startTask(user, {
		kind: 'tv', name: `Delete ${some(files.length)}`, about: about(target), total: files.length, parts, end: () => `${some(files.length)} were deleted.`, log: (done) => `Deleted ${some(done)}`,
		after: () => (queues[arr].forget(), readAgain('tv'))
	});
	return { message: `${app} is deleting ${some(files.length)}.`, log: '' };
}

async function deleteFiles(target: Target, part: Part & { also?: number[] }, user: Manager): Promise<Done> {
	const { arr, work, app } = target;
	const { name, season, episode } = await partOf(target, part);
	if (arr === 'radarr') {
		if (!work.movieFile) throw new ServiceError('There is no file to delete.');
		await told(send(arr, 'DELETE', `/moviefile/${work.movieFile.id}`, {}, undefined, 60_000));
		await briefly(forgetAsked('movie', work, { files: true }));
		return { message: `The file of ${name} was deleted. It’s still in ${app}.`, log: `Deleted the file of ${name}` };
	}
	if (!season) throw new ServiceError('Pick a season or an episode first.');
	const files = await told(read<Copy[]>(arr, '/episodefile', { seriesId: String(work.id) }, 15_000));
	if (episode) await agreed(target, [episode.id], part.also);
	const ids = files.filter((f) => (episode ? f.id === episode.episodeFileId : f.seasonNumber === season.seasonNumber)).map((f) => f.id);
	if (!ids.length) throw new ServiceError('There is no file to delete.');
	return deleteAll(target, ids, name, user, async () => episode || emptied(work, [season.seasonNumber]));
}

interface Event { id: number; eventType: string; downloadId?: string; date: string; episodeId?: number; data?: Record<string, string | undefined> }

/** The file that is there now was a bad one: it goes, that same copy is never used again, and another is looked for. */
async function fix(target: Target, part: Part & { also?: number[] }): Promise<Done> {
	const { arr, app, work } = target;
	const { name, episode } = await partOf(target, part);
	if (arr === 'sonarr' && !episode) throw new ServiceError('Pick an episode first.');
	const file = arr === 'radarr' ? work.movieFile?.id : episode!.hasFile ? episode!.episodeFileId : 0;
	if (!file) throw new ServiceError('There is no file to replace. Search for one instead.');
	// One file can hold two episodes, and then both need a new one.
	const ids = arr === 'radarr' ? [work.id] : [episode!.id, ...(await agreed(target, [episode!.id], part.also)).map((e) => e.id)];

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
		await inTurn(`sonarr ${work.id}`, async () => {
			const full = await told(read<Full>(arr, `/series/${work.id}`));
			const seasons = (full.seasons ?? []).map((s) => (s.seasonNumber === season.seasonNumber ? { ...s, monitored: on } : s));
			await told(send(arr, 'PUT', `/series/${work.id}`, {}, { ...full, seasons }));
		});
	} else await told(send(arr, 'PUT', arr === 'radarr' ? '/movie/editor' : '/series/editor', {}, { [arr === 'radarr' ? 'movieIds' : 'seriesIds']: [work.id], monitored: on }));
	return { message: on ? `${name} is monitored.` : `${name} isn’t monitored anymore.`, log: `${on ? 'Started' : 'Stopped'} monitoring ${name}` };
}

const about = ({ arr, work }: Target) => `${arr}-${work.id}`;
/** A search goes on in Sonarr for as long as the indexers take. This shows how far it is, and lets it be stopped. */
const follow = (target: Target, name: string, user: Manager, commands: object[]) =>
	startWithFirst(user, {
		kind: target.arr === 'radarr' ? 'movie' : 'tv', name: `Search for ${name}`, about: about(target), total: commands.length, quiet: commands.length === 1,
		end: () => `${target.app} looked for ${name}. What it found shows up as a download.`,
		parts: commands.map((c) => ({ size: 1, run: async (sent) => (sent(1), numberOf(await told(send(target.arr, 'POST', '/command', {}, c)))) }))
	});

async function search(target: Target, part: Part, user: Manager): Promise<Done> {
	const { arr, app, work } = target;
	const { name, season, episode } = await partOf(target, part);
	if (episode) await told(lookAgain(arr, [episode.id]));
	else if (arr === 'radarr') await told(lookAgain(arr, [work.id]));
	else {
		// Sonarr would accept it and then quietly do nothing.
		const some = season ? await episodesIn(work.id, season.seasonNumber) : await told(read<FullEpisode[]>(arr, '/episode', { seriesId: String(work.id) }, 15_000));
		if (!some.some((e) => e.monitored)) throw new ServiceError(`Nothing in this ${season ? 'season' : 'show'} is monitored, so a search would skip it. Turn on Monitored for ${season ? 'it' : 'a season'} first, or pick a download yourself.`);
		// Sonarr searches a show season by season too. Without a monitored season it looks for the single episodes.
		const all = season ? [season] : (work.seasons ?? []).filter((s) => s.monitored).sort((a, b) => a.seasonNumber - b.seasonNumber);
		await follow(target, name, user, all.length ? all.map((s) => ({ name: 'SeasonSearch', seriesId: work.id, seasonNumber: s.seasonNumber })) : [{ name: 'SeriesSearch', seriesId: work.id }]);
	}
	return { message: `${app} is looking for ${name}. If it finds a good copy, it downloads by itself.`, log: `Searched for ${name}` };
}

// ---- Manage mode: what is set for a title, and several episodes at once.

/** What Sonarr and Radarr have to choose from. Without its disks, a folder still shows. */
export async function choices(key: string, user: Manager): Promise<Choices> {
	const { arr } = await find(key, user);
	const list = <T>(path: string) => told(read<T[]>(arr, path, {}, 15_000));
	const [folders, tags, qualities, languages] = await Promise.all([list<{ path: string; freeSpace?: number }>('/rootfolder'), list<{ id: number; label: string }>('/tag'), list<{ quality: Named }>('/qualitydefinition'), list<Named>('/language')]);
	return {
		folders: folders.map((f) => ({ path: f.path, free: f.freeSpace ? `${gigabytes(f.freeSpace)} free` : '' })),
		tags: tags.map((t) => ({ id: t.id, name: t.label })).sort((a, b) => a.name.localeCompare(b.name)),
		// The best first. Below one are "Any" and "Original", which no file can be.
		qualities: qualities.map(({ quality: q }) => ({ id: q.id, name: q.name })).filter((q) => q.id > 0).reverse(),
		languages: languages.filter((l) => l.id > 0).map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
	};
}

const edit = ({ arr, work }: Target, set: object) =>
	told(send(arr, 'PUT', arr === 'radarr' ? '/movie/editor' : '/series/editor', {}, { [arr === 'radarr' ? 'movieIds' : 'seriesIds']: [work.id], ...set }));
function showOnly({ arr }: Target) {
	if (arr !== 'sonarr') throw new ServiceError('That is only for shows.');
}

async function option(target: Target, name: Option, value: string): Promise<Done> {
	const { arr, work } = target;
	if ((name === 'from') !== (arr === 'radarr')) throw new ServiceError('That can’t be set for this title.');
	const field = { from: 'minimumAvailability', newSeasons: 'monitorNewItems', type: 'seriesType', seasonFolders: 'seasonFolder' }[name];
	await edit(target, { [field]: name === 'seasonFolders' ? value === 'true' : value });
	const what = { from: 'Look for it from', newSeasons: 'New seasons', type: 'Type', seasonFolders: 'Season folders' }[name];
	const now = (OPTIONS[name] as Record<string, string>)[value];
	return { message: `${what}: ${now}.`, log: `Changed "${what}" of ${work.title} to ${now}` };
}

async function monitors(target: Target, how: Monitors): Promise<Done> {
	showOnly(target);
	const { work } = target;
	// Sonarr skips a show that isn't monitored itself, whatever its episodes say.
	await told(send('sonarr', 'POST', '/seasonpass', {}, { series: [{ id: work.id, monitored: how !== 'none' }], monitoringOptions: { monitor: how } }, 30_000));
	return { message: `Monitored: ${MONITORS[how].toLowerCase()}.`, log: `Changed what is monitored of ${work.title} to ${MONITORS[how].toLowerCase()}` };
}

async function missing(target: Target, user: Manager): Promise<Done> {
	const { arr, app, work } = target;
	if (arr === 'radarr') return search(target, {}, user);
	if (!work.monitored) throw new ServiceError('This show isn’t monitored, so a search would skip it. Turn on Monitored first.');
	const n = (await everyEpisode(work.id)).filter((e) => e.monitored && !e.hasFile && isOut(e)).length;
	if (!n) throw new ServiceError('Nothing that is monitored is missing.');
	await follow(target, `${plural(n, 'missing episode')} of ${work.title}`, user, [{ name: 'MissingEpisodeSearch', seriesId: work.id }]);
	return { message: `${app} is looking for ${plural(n, 'missing episode')}.`, log: `Searched for ${plural(n, 'missing episode')} of ${work.title}` };
}

async function moveTo(target: Target, to: string, move: boolean): Promise<Done> {
	const { arr, app, work } = target;
	// Only to a folder that the service itself keeps titles in.
	if (!(await told(read<{ path: string }[]>(arr, '/rootfolder'))).some((f) => f.path === to)) throw new ServiceError('That folder isn’t there anymore. Close this and open it again.');
	await edit(target, { rootFolderPath: to, moveFiles: move });
	return move
		? { message: `${app} is moving ${work.title} to ${to}. That can take a while.`, log: `Moved ${work.title} to ${to}` }
		: { message: `${app} now looks for ${work.title} in ${to}.`, log: `Changed the folder of ${work.title} to ${to}, without moving its files` };
}

/** Letters that are not a plain one with an accent. */
const LETTERS: Record<string, string> = { ł: 'l', ø: 'o', đ: 'd', ð: 'd', ı: 'i', ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th' };

async function tagged(target: Target, ids: number[], add: string): Promise<Done> {
	const { arr, work } = target;
	const known = await told(read<{ id: number; label: string }[]>(arr, '/tag'));
	if (!ids.every((id) => known.some((t) => t.id === id))) throw new ServiceError('One of these tags isn’t there anymore. Close this and open it again.');
	const label = add.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[łøđðıßæœþ]/g, (c) => LETTERS[c]!).trim().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '').slice(0, 40);
	if (add.trim() && !label) throw new ServiceError('Use letters and numbers for a new tag.');
	const same = known.find((t) => t.label === label);
	const made = label ? (same ?? ((await (await told(send(arr, 'POST', '/tag', {}, { label }))).json()) as { id: number; label: string })) : null;
	const all = [...new Set([...ids, ...(made ? [made.id] : [])])];
	await edit(target, { tags: all, applyTags: 'replace' });
	const names = all.map((id) => known.find((t) => t.id === id)?.label ?? label).join(', ');
	return { message: names ? `Tags: ${names}.` : 'It has no tags anymore.', log: `Changed the tags of ${work.title} to ${names || 'none'}` };
}

/** Only says what the file is. The file itself stays as it is. */
async function describeFile(target: Target, c: Extract<Change, { do: 'details' }>): Promise<Done> {
	const { arr, work } = target;
	const movie = arr === 'radarr';
	const file = movie ? (work.movieFile?.id === c.file ? work.movieFile : undefined) : (await told(read<Copy[]>(arr, '/episodefile', { seriesId: String(work.id) }, 15_000))).find((f) => f.id === c.file);
	if (!file) throw new ServiceError('That file isn’t there anymore.');
	const [qualities, languages] = await Promise.all([told(read<{ quality: Named }[]>(arr, '/qualitydefinition')), told(read<Named[]>(arr, '/language'))]);
	const quality = qualities.find((q) => q.quality.id === c.quality)?.quality;
	const spoken = languages.filter((l) => l.id > 0 && c.languages.includes(l.id));
	if (!quality || spoken.length !== c.languages.length || !spoken.length) throw new ServiceError('Choose a quality and at least one language.');
	await told(send(arr, 'PUT', movie ? '/moviefile/editor' : '/episodefile/editor', {}, {
		[movie ? 'movieFileIds' : 'episodeFileIds']: [file.id], languages: spoken, quality: { quality, revision: file.quality?.revision ?? { version: 1, real: 0, isRepack: false } }
	}));
	const now = `${quality.name}, ${spoken.map((l) => l.name).join(' and ')}`;
	return { message: `Saved: ${now}.`, log: `Changed a file of ${work.title} to ${now}` };
}

async function many(target: Target, { episodes: ids, what, also }: Extract<Change, { do: 'many' }>, user: Manager): Promise<Done> {
	showOnly(target);
	const { arr, app, work } = target;
	const every = await everyEpisode(work.id);
	const some = every.filter((e) => ids.includes(e.id));
	if (!some.length || some.length !== ids.length) throw new ServiceError('Some of these episodes aren’t there anymore. Reload the page and try again.');
	const name = `${plural(some.length, 'episode')} of ${work.title}`;
	if (what === 'search') {
		if (some.length > MOST_EPISODES) throw new ServiceError(`Choose ${MOST_EPISODES} episodes at most, or search for the season.`);
		if (ids.length === 1) await told(lookAgain(arr, ids));
		else await follow(target, name, user, ids.map((id) => ({ name: 'EpisodeSearch', episodeIds: [id] })));
		return { message: `${app} is looking for ${name}.`, log: `Searched for ${name}` };
	}
	if (what === 'files') {
		const files = [...new Set(some.filter((e) => e.hasFile).map((e) => e.episodeFileId))];
		if (!files.length) throw new ServiceError('There is no file to delete.');
		await agreed(target, ids, also);
		// Somebody who deletes one episode of a season wants the others.
		return deleteAll(target, files, work.title, user, () => emptied(work, some.map((e) => e.seasonNumber).filter((n) => every.every((e) => e.seasonNumber !== n || ids.includes(e.id)))));
	}
	await told(send(arr, 'PUT', '/episode/monitor', {}, { episodeIds: ids, monitored: what === 'on' }));
	return { message: what === 'on' ? `${name} ${some.length === 1 ? 'is' : 'are'} monitored.` : `${name} ${some.length === 1 ? 'isn’t' : 'aren’t'} monitored anymore.`, log: `${what === 'on' ? 'Started' : 'Stopped'} monitoring ${name}` };
}

// ---- Files that are in the folder of a title already, without the service knowing them.

const found = new Map<string, { until: number; key: string; files: File[] }>();

export async function strays(key: string, user: Manager): Promise<Strays> {
	const { arr, work } = await find(key, user);
	if (!work.path) throw new ServiceError('It has no folder yet.');
	const [files, all] = await Promise.all([
		// It reads every file it doesn't know, which takes a while for a whole show.
		told(read<File[]>(arr, '/manualimport', { folder: work.path, filterExistingFiles: 'true' }, 90_000)),
		arr === 'sonarr' ? everyEpisode(work.id) : []
	]);
	const now = Date.now();
	for (const [id, l] of found) if (l.until < now) found.delete(id);
	const list = randomUUID();
	found.set(list, { until: now + KEEP, key, files });
	return {
		list,
		files: files.slice(0, 300).map((f, n) => ({
			n, name: f.relativePath ?? f.path.split(/[\\/]/).at(-1)!, note: [qualityOf({ id: 0, quality: f.quality as Copy['quality'] }), f.size ? gigabytes(f.size) : ''].filter(Boolean).join(' · '),
			episodes: f.series?.id === work.id ? (f.episodes ?? []).map((e) => e.id) : []
		})),
		episodes: all.map((e) => ({ id: e.id, season: e.seasonNumber, number: e.episodeNumber, title: e.title ?? '', hasFile: e.hasFile })).sort((a, b) => a.season - b.season || a.number - b.number)
	};
}

async function addStrays(target: Target, key: string, c: Extract<Change, { do: 'add' }>): Promise<Done> {
	const { arr, app, work } = target;
	const list = found.get(c.list);
	const files = c.files.map((f) => list?.files[f.n]);
	if (!list || list.key !== key || list.until < Date.now() || !files.every((f) => f !== undefined)) throw new ServiceError('This list is too old. Open it again.');
	if (arr === 'radarr') {
		if (files.length !== 1) throw new ServiceError('A movie has one file. Choose one.');
	} else {
		const ids = c.files.flatMap((f) => f.episodes);
		const known = new Set((await everyEpisode(work.id)).map((e) => e.id));
		if (!c.files.every((f) => f.episodes.length) || !ids.every((id) => known.has(id))) throw new ServiceError('Choose the episode for each file.');
		if (new Set(ids).size !== ids.length) throw new ServiceError('Two files are for the same episode. Choose one of them.');
	}
	await told(addFiles(arr, '', files.map((file, i) => ({ file, work: work.id, episodes: c.files[i].episodes }))));
	found.delete(c.list);
	return { message: `${app} is adding ${plural(files.length, 'file')} to ${work.title}.`, log: `Added ${plural(files.length, 'file')} from the disk to ${work.title}` };
}

/** Where a title has its own page. One that isn't in the library gets a page of its own, for managing it. */
export async function placeOf(key: string, user: Manager): Promise<{ at: string } | { title: string; year: number | null; summary: string; kind: 'movie' | 'tv'; id: number }> {
	const { arr, work } = await find(key, user);
	const { sections } = await sectionsFor(user);
	const type = arr === 'radarr' ? 'movie' : 'show';
	const item = (work.tmdbId ? findByGuid(type, `tmdb://${work.tmdbId}`, sections) : null) ?? (work.tvdbId ? findByGuid(type, `tvdb://${work.tvdbId}`, sections) : null);
	return item ? { at: item.key } : { title: work.title, year: work.year ?? null, summary: work.overview ?? '', kind: arr === 'radarr' ? 'movie' : 'tv', id: work.id };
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

async function tidy(target: Target, what: 'rename' | 'rescan', season?: number): Promise<Done> {
	const { arr, app, work } = target;
	if (season !== undefined) {
		const { name } = await partOf(target, { season });
		const files = (await newNames(target, season)).map((r) => r.episodeFileId).filter((id) => id !== undefined);
		if (!files.length) throw new ServiceError('Every file already has the right name.');
		await told(send(arr, 'POST', '/command', {}, { name: 'RenameFiles', seriesId: work.id, files }));
		return { message: `${app} is renaming the files of ${name}.`, log: `Renamed the files of ${name}` };
	}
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
			case 'search': return await search(target, c, user);
			case 'fix': return await fix(target, c);
			case 'rename': return await tidy(target, 'rename', c.season);
			case 'rescan': return await tidy(target, 'rescan');
			case 'missing': return await missing(target, user);
			case 'monitors': return await monitors(target, c.how);
			case 'option': return await option(target, c.name, c.value);
			case 'folder': return await moveTo(target, c.to, c.move);
			case 'tags': return await tagged(target, c.tags, c.add);
			case 'details': return await describeFile(target, c);
			case 'many': return await many(target, c, user);
			case 'add': return await addStrays(target, key, c);
			case 'download': return await download(target, c.id, c.what, user);
			case 'files': return await deleteFiles(target, c, user);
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
				await briefly(forgetAsked(arr === 'radarr' ? 'movie' : 'tv', work, { files: c.files }));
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
