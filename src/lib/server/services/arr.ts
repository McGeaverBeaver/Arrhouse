import { noteThere } from '../dealt.js';
import { connection } from './connections.js';
import { getJson, join, request, ServiceError } from './http.js';
import { recent } from './recent.js';

/** Sonarr and Radarr share most of their API. Reading and changing what they are working on. */
export type Arr = 'sonarr' | 'radarr';
export const ARRS: Arr[] = ['sonarr', 'radarr'];
export const isArr = (v: string): v is Arr => v === 'sonarr' || v === 'radarr';

interface Image { coverType: string; remoteUrl?: string }
export interface Work { id: number; title: string; year?: number; tmdbId?: number; tvdbId?: number; images?: Image[]; originalTitle?: string; /** Sonarr leaves these out of its queue. */ alternateTitles?: { title?: string }[] | null; secondaryYear?: number }
export interface Episode { id: number; seasonNumber: number; episodeNumber: number; title?: string }
export interface Queued {
	id: number;
	title?: string;
	seriesId?: number;
	movieId?: number;
	series?: Work;
	movie?: Work;
	episode?: Episode;
	size?: number;
	sizeleft?: number;
	timeleft?: string;
	status?: string;
	trackedDownloadStatus?: string;
	trackedDownloadState?: string;
	statusMessages?: { title?: string; messages?: string[] }[];
	errorMessage?: string;
	downloadId?: string;
}
/** In the queue, but nothing comes in: it waits for its turn, was paused, or its download app can't be reached. */
export const waits = (status = '') => /^(queued|paused|delay|downloadClientUnavailable)$/i.test(status);
export interface Disk { path: string; freeSpace: number; totalSpace: number }
export interface File {
	path: string;
	folderName?: string;
	name?: string;
	relativePath?: string;
	size?: number;
	series?: Work;
	movie?: Work;
	episodes?: Episode[];
	quality?: unknown;
	languages?: unknown[];
	releaseGroup?: string;
	indexerFlags?: number;
	releaseType?: string;
}

function at(id: Arr): { url: string; headers: Record<string, string> } {
	const c = connection(id);
	if (!c) throw new ServiceError(`${id === 'sonarr' ? 'Sonarr' : 'Radarr'} is not connected.`);
	return { url: c.url, headers: { 'x-api-key': c.key } };
}
/** Never throws before it is waited for, so asking for two things at once can't leave one of them uncaught. */
export async function read<T>(id: Arr, path: string, query: Record<string, string> = {}, timeout = 5000): Promise<T> {
	const { url, headers } = at(id);
	const answer = await getJson<T>(join(url, `/api/v3${path}`, query), headers, timeout);
	if (id === 'radarr' && path === '/movie') noteThere(answer);
	return answer;
}
export async function send(id: Arr, method: string, path: string, query: Record<string, string>, body?: unknown, timeout = 15_000): Promise<Response> {
	const { url, headers } = at(id);
	return request(join(url, `/api/v3${path}`, query), { accept: 'application/json', 'content-type': 'application/json', ...headers }, timeout, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}

/** Its own small copy of a poster. The size is how high it is. */
export function posterOf(id: Arr, work: number, size: 250 | 500 = 250): Promise<Response> {
	const { url, headers } = at(id);
	return request(join(url, `/api/v3/mediacover/${work}/poster-${size}.jpg`), headers, 15_000);
}

const QUEUE = {
	sonarr: { includeSeries: 'true', includeEpisode: 'true', includeUnknownSeriesItems: 'true' },
	radarr: { includeMovie: 'true', includeUnknownMovieItems: 'true' }
};
const loadQueue = async (id: Arr) => (connection(id) ? (await read<{ records: Queued[] }>(id, '/queue', { page: '1', pageSize: '500', ...QUEUE[id] })).records : []);

/** The disks that movies and shows are kept on. The services also list their own container's disks, which say nothing. */
async function loadDisks(id: Arr): Promise<Disk[]> {
	if (!connection(id)) return [];
	const [roots, disks] = await Promise.all([read<{ path: string; freeSpace?: number }[]>(id, '/rootfolder'), read<Disk[]>(id, '/diskspace')]);
	const holds = (disk: string, path: string) => path === disk || path.startsWith(disk.replace(/[\\/]$/, '') + (disk.includes('\\') ? '\\' : '/'));
	return roots.flatMap((r) => {
		const disk = disks.filter((d) => holds(d.path, r.path)).sort((a, b) => b.path.length - a.path.length)[0];
		const freeSpace = r.freeSpace ?? disk?.freeSpace;
		return freeSpace === undefined ? [] : [{ path: r.path, freeSpace, totalSpace: disk?.totalSpace ?? 0 }];
	});
}

/** Both look at their download apps once a minute themselves, so asking more often brings nothing new. */
const QUEUE_FOR = 30;
/** Reading these looks at every disk, and may wake one up. */
const DISKS_FOR = 300;
export const queues = { sonarr: recent(() => loadQueue('sonarr'), () => QUEUE_FOR), radarr: recent(() => loadQueue('radarr'), () => QUEUE_FOR) };
export const disks = { sonarr: recent(() => loadDisks('sonarr'), () => DISKS_FOR), radarr: recent(() => loadDisks('radarr'), () => DISKS_FOR) };

/** Takes a download off the list and deletes what was downloaded. `never` also stops that same copy from being used again. */
export const drop = (id: Arr, queueId: number, never: boolean) =>
	send(id, 'DELETE', `/queue/${queueId}`, { removeFromClient: 'true', blocklist: String(never), skipRedownload: 'true' });

/** The number of the command that was just given, or nothing when it didn't say. */
export const numberOf = async (answer: Response) => ((await answer.json().catch(() => null)) as { id?: number } | null)?.id ?? 0;

/** Looks for a copy right away. */
export const lookAgain = (id: Arr, ids: number[]) =>
	send(id, 'POST', '/command', {}, id === 'sonarr' ? { name: 'EpisodeSearch', episodeIds: ids } : { name: 'MoviesSearch', movieIds: ids });

// ---- Adding a finished download by hand.

export const filesOf = (id: Arr, downloadId: string) => read<File[]>(id, '/manualimport', { downloadId, filterExistingFiles: 'false' }, 30_000);
export const works = async (id: Arr) => (await read<Work[]>(id, id === 'sonarr' ? '/series' : '/movie', {}, 20_000)).sort((a, b) => a.title.localeCompare(b.title));
export const episodesOf = async (seriesId: number) =>
	(await read<Episode[]>('sonarr', '/episode', { seriesId: String(seriesId) }, 15_000)).sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber);

export interface Pick { file: File; work: number; episodes: number[] }
/** Answers with the number of the command, which tells how the import goes. */
export const addFiles = async (id: Arr, downloadId: string, picks: Pick[]): Promise<number> => {
	const answer = await send(id, 'POST', '/command', {}, {
		name: 'ManualImport',
		importMode: 'auto',
		files: picks.map(({ file: f, work, episodes }) => ({
			path: f.path, folderName: f.folderName, quality: f.quality, languages: f.languages, releaseGroup: f.releaseGroup, indexerFlags: f.indexerFlags ?? 0, downloadId,
			...(id === 'sonarr' ? { seriesId: work, episodeIds: episodes, releaseType: f.releaseType } : { movieId: work })
		}))
	});
	return numberOf(answer);
};
