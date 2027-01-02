import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A Radarr or Sonarr with as many titles as needed, for the Library. It does what it is told, and keeps count. */
export interface Title {
	id: number; title: string; sortTitle: string; year: number; tmdbId?: number; tvdbId?: number; monitored: boolean; qualityProfileId: number; genres: string[]; added: string; sizeOnDisk?: number;
	images: { coverType: string; url?: string; remoteUrl?: string }[]; hasFile?: boolean; isAvailable?: boolean; movieFile?: object; statistics?: object; seasons?: object[]; path?: string;
}
export const GB = 1e9;
const PROFILES = [{ id: 4, name: 'HD 1080p' }, { id: 6, name: 'Ultra HD 4K' }];

export async function arrShelf(kind: 'movie' | 'tv', key: string, titles: Title[], fresh: object[]) {
	const [name, ids] = kind === 'movie' ? ['movie', 'movieIds'] : ['series', 'seriesIds'];
	const shelf = {
		titles, url: '', refuse: '', slow: 0, /** Does what it's told, and hangs up without an answer. */ drop: false,
		/** Commands answer with a number when this is set, and go on until they are in `over`. */
		lasting: false, /** Of every show. */ episodes: [] as { id: number; seasonNumber: number; episodeNumber: number; monitored: boolean; hasFile: boolean; episodeFileId: number; airDateUtc: string }[], commands: 0, over: new Set<number>(), cancelled: [] as number[], started: new Set<number>(),
		/** Everything that was asked to change, in order. */
		asked: [] as { what: string; body: Record<string, unknown> }[],
		tags: [{ id: 1, label: 'family' }, { id: 2, label: 'keep' }],
		picture: null as null | ((id: number) => Buffer | null),
		reads: 0,
		/** Which names were looked up, how long that takes, and how often it was asked for its folders. */
		looked: [] as string[], lookup: 0, folders: 0, homeless: false, folder: '', disks: [] as { path: string; freeSpace: number; totalSpace: number }[],
		close: () => void (server.closeAllConnections(), server.close())
	};
	const body = async (req: IncomingMessage) => {
		let all = '';
		for await (const part of req) all += part;
		return all ? JSON.parse(all) : {};
	};
	const server = createServer(async (req, res) => {
		const url = new URL(req.url!, 'http://x');
		const path = url.pathname.replace('/api/v3', '');
		const say = (value: unknown, status = 200) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
		if (req.headers['x-api-key'] !== key) return say({ error: 'Unauthorized' }, 401);
		const sent = await body(req);
		if (req.method !== 'GET') {
			if (shelf.refuse) return say({ message: shelf.refuse }, 409);
			shelf.asked.push({ what: `${req.method} ${path}${sent.name ? ` ${sent.name}` : ''}`, body: sent });
			if (shelf.slow) await new Promise((r) => setTimeout(r, shelf.slow));
		}
		const poster = path.match(/^\/mediacover\/(\d+)\/poster-(?:250|500)\.jpg$/);
		if (path === '/system/status') return say({ appName: kind === 'movie' ? 'Radarr' : 'Sonarr', version: '6.0' });
		if (poster) {
			const picture = shelf.picture?.(Number(poster[1]));
			return void (picture ? res.writeHead(200, { 'content-type': 'image/jpeg' }).end(picture) : res.writeHead(404).end());
		}
		if (path === `/${name}` && req.method === 'GET') return shelf.reads++, say(shelf.titles);
		if (path === `/${name}` && req.method === 'POST') {
			const made = { ...sent, id: Math.max(0, ...shelf.titles.map((t) => t.id)) + 1, sortTitle: String(sent.title).toLowerCase(), added: new Date().toISOString(), hasFile: false, isAvailable: true };
			shelf.titles.push(made);
			return say(made, 201);
		}
		if (path === `/${name}/editor`) {
			const { [ids]: some, ...set } = sent as Record<string, unknown> & Record<string, number[]>;
			if (req.method === 'DELETE') shelf.titles = shelf.titles.filter((t) => !some.includes(t.id));
			else for (const t of shelf.titles) if (some.includes(t.id)) Object.assign(t, set);
			if (shelf.drop) return void req.socket.destroy();
			return say(req.method === 'DELETE' ? {} : shelf.titles.filter((t) => some.includes(t.id)), 202);
		}
		const one = shelf.titles.find((t) => path === `/${name}/${t.id}`);
		if (one) return say(one);
		if (path === `/${name}/lookup`) {
			const term = url.searchParams.get('term')!.toLowerCase();
			shelf.looked.push(term);
			if (shelf.lookup) await new Promise((r) => setTimeout(r, shelf.lookup));
			const all = fresh as { title: string; tmdbId?: number; tvdbId?: number }[];
			return say(all.filter((t) => (term.includes(':') ? `tmdb:${t.tmdbId} tvdb:${t.tvdbId}`.includes(term) : t.title.toLowerCase().includes(term))));
		}
		if (path === '/qualityprofile') return say(PROFILES);
		if (path === '/rootfolder') return shelf.folders++, say(shelf.homeless ? [] : [{ path: shelf.folder || `/data/${kind}`, freeSpace: shelf.disks.at(-1)?.freeSpace ?? 4200 * GB }]);
		if (path === '/diskspace') return say(shelf.disks);
		if (path === '/queue') return say({ records: [] });
		if (path === '/tag' && req.method === 'GET') return say(shelf.tags);
		if (path === '/tag') return shelf.tags.push({ id: shelf.tags.length + 1, label: String(sent.label) }), say(shelf.tags.at(-1), 201);
		if (path === '/seasonpass') return say([], 202);
		if (path === '/rename') return say([{ existingPath: 'old name.mkv', newPath: 'New Name (2024).mkv' }]);
		if (path === `/history/${name}`) return say([{ id: 1, eventType: 'grabbed', date: '2024-02-01T00:00:00Z', sourceTitle: 'New.Name.2024.1080p' }, { id: 2, eventType: 'downloadFolderImported', date: '2024-02-02T00:00:00Z', sourceTitle: 'New.Name.2024.1080p', quality: { quality: { name: 'Bluray-1080p' } } }]);
		if (path === '/command') return say(shelf.lasting ? { id: ++shelf.commands, status: 'queued' } : {}, 201);
		const command = Number(path.match(/^\/command\/(\d+)$/)?.[1]);
		// Like the real one: only what still waits can be taken back.
		if (command && req.method === 'DELETE') return shelf.started.has(command) ? say({ message: 'Unable to cancel task' }, 409) : (shelf.cancelled.push(command), shelf.over.add(command), say({}));
		if (command) return say({ id: command, status: shelf.over.has(command) ? 'completed' : shelf.started.has(command) ? 'started' : 'queued' });
		if (path === '/calendar') return say([]);
		if (path === '/episodefile/bulk') {
			const gone = sent.episodeFileIds as number[];
			for (const e of shelf.episodes) if (gone.includes(e.episodeFileId)) Object.assign(e, { hasFile: false, episodeFileId: 0 });
			return say({});
		}
		if (path === '/episode') return say(shelf.episodes);
		if (path === '/episodefile') return say(shelf.episodes.filter((e) => e.hasFile).map((e) => ({ id: e.episodeFileId, seasonNumber: e.seasonNumber, size: GB })));
		say([], path.startsWith('/episode') ? 200 : 404);
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	shelf.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	return shelf;
}
const POSTER = (id: number) => [{ coverType: 'poster', url: `/MediaCover/${id}/poster.jpg?lastWrite=${id}` }];
export const movie = (id: number, title: string, more: Partial<Title> = {}): Title => ({
	id, title, sortTitle: title.toLowerCase().replace(/^(the|a) /, ''), year: 2024, tmdbId: 10_000 + id, monitored: true, qualityProfileId: 4, genres: ['Drama'], added: new Date(1.7e12 + id * 1000).toISOString(), images: POSTER(id),
	hasFile: true, isAvailable: true, sizeOnDisk: 8 * GB, movieFile: { quality: { quality: { name: 'Bluray-1080p' } } }, path: `/data/movie/${id}`, ...more
});
export const show = (id: number, title: string, have: number, want: number, more: Partial<Title> = {}): Title => ({
	id, title, sortTitle: title.toLowerCase(), year: 2023, tvdbId: 20_000 + id, monitored: true, qualityProfileId: 4, genres: ['Drama'], added: new Date(1.7e12 + id * 1000).toISOString(), images: POSTER(id),
	statistics: { episodeFileCount: have, episodeCount: want, totalEpisodeCount: want + 2, sizeOnDisk: have * GB }, seasons: [{ seasonNumber: 1, monitored: true, statistics: { episodeFileCount: have, totalEpisodeCount: want, sizeOnDisk: have * GB } }], path: `/data/tv/${id}`, ...more
});
