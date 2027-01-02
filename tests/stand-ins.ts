import { createHash, createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/** Pretend Plex, plex.tv, Sonarr, Radarr and authentik, close enough to run the whole app against. */

/** One dot. A browser ignores what comes after it in a file. */
/** The logo of a channel, a bar with nothing around it. */
const LOGO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAMAAACEE47CAAAABlBMVEVMaXHdAAAfDQd+AAAAAXRSTlMAQObYZgAAAAlwSFlzAAALEwAACxMBAJqcGAAAABFJREFUCNdjYIADRjBAZkABAAD8AA0ls7CGAAAAAElFTkSuQmCC', 'base64');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

export const KEYS = { plex: 'plex-secret-token', sonarr: 'sonarr-secret-key', radarr: 'radarr-secret-key', oidc: 'oidc-secret', seerr: 'seerr-secret-key', sabnzbd: 'sab-secret-key', nzbget: 'boss:nzb:sécret', prunerrxt: 'prune-secret-key', opendvr: 'odvr_secret-token', tautulli: 'tautulli-secret-key' };

export interface Persona { sub: string; name: string; email: string; groups: string[] }
export const PEOPLE = {
	friend: { sub: 'u-friend', name: 'Dana Friend', email: 'Dana@Example.com', groups: ['arrhouse-users'] },
	family: { sub: 'u-family', name: 'Sam Family', email: 'sam@example.com', groups: ['arrhouse-family'] },
	admin: { sub: 'u-admin', name: 'Alex Admin', email: 'alex@example.com', groups: ['arrhouse-admins', 'arrhouse-family'] },
	stranger: { sub: 'u-stranger', name: 'Pat Stranger', email: 'pat@example.com', groups: ['Other'] },
	newcomer: { sub: 'u-new', name: 'Nell New', email: 'new.person@Example.com', groups: ['arrhouse-users'] }
} satisfies Record<string, Persona>;

const now = () => Math.floor(Date.now() / 1000);
const movie = (key: string, title: string, art: string, age: number, extra: object = {}) => ({
	ratingKey: key, type: 'movie', title, year: 2026, summary: `${title} is a movie made up for testing.`, thumb: `/library/metadata/${key}/thumb/${art}`,
	art: `/library/metadata/${key}/art/${art}-wide`, addedAt: now() - age * 3600, duration: 6_840_000, Genre: [{ tag: 'Drama' }], Guid: [{ id: `imdb://tt9${key}` }, { id: `tmdb://9${key}` }], ...extra
});
const show = (key: string, title: string, art: string, extra: object = {}) => ({
	ratingKey: key, type: 'show', title, year: 2024, summary: `${title} is a show made up for testing.`, thumb: `/library/metadata/${key}/thumb/${art}`,
	art: `/library/metadata/${key}/art/${art}-wide`, addedAt: now() - 90 * 86400, childCount: 2, Genre: [{ tag: 'Mystery' }], Guid: [{ id: `imdb://tt9${key}` }, { id: `tvdb://8${key}` }, { id: `tmdb://9${key}` }], ...extra
});

export const LIBRARY: Record<string, { type: 'movie' | 'show'; title: string; items: ReturnType<typeof movie | typeof show>[] }> = {
	'1': {
		type: 'movie', title: 'Movies',
		items: [
			movie('101', 'The Long Tide', 'longtide', 1), movie('102', 'Saltwater Road', 'saltroad', 2), movie('103', 'The Last Orchard', 'orchard', 3),
			movie('104', 'Midnight Bakery', 'bakery', 4), movie('105', 'Harvest Moon', 'harvest', 5), movie('106', 'North of Nowhere', 'north', 6),
			movie('107', 'Paper Moons', 'papermoon', 7), movie('108', 'Amélie & the Harbour', 'harbour', 8), movie('109', 'Low Orbit', 'orbit', 9)
		]
	},
	'2': {
		type: 'show', title: 'Shows',
		items: [
			show('201', 'Kitchen Rivals', 'kitchen'), show('202', 'Little Foxes', 'foxes'), show('203', 'Signal Station', 'signal'),
			show('204', 'Maple Street', 'maple'), show('205', 'Copper Canyon', 'copper'), show('206', 'The Night Ferry', 'ferry')
		]
	},
	'3': { type: 'movie', title: 'Private', items: [movie('301', 'Private Home Video', 'winter', 0.5)] }
};

export const control = {
	person: PEOPLE.friend as Persona,
	/** What Sonarr says is coming, instead of its usual week. */
	calendar: null as object[] | null, films: null as object[] | null, /** Doesn't say what is coming, and doesn't fail either. */ calendarHangs: '' as '' | 'sonarr' | 'radarr',
	/** What authentik does with whoever is at the browser: signed in there, not signed in, or not allowed to open this site. */
	atAuthentik: 'in' as 'in' | 'out' | 'denied',
	/** How long authentik takes for each answer, in milliseconds. */
	oidcDelay: 0,
	/** People authentik has switched off. */
	disabled: new Set<string>(),
	down: { plex: false, prefs: false, oidc: false, sonarr: false, radarr: false, tv: false, seerr: false, sabnzbd: false, nzbget: false, prunerrxt: false, opendvr: false, tautulli: false },
	/** The port Sonarr says SABnzbd is on, and Radarr NZBGet. */
	downloadClient: 0,
	nzbgetClient: 0,
	offlineAccess: true,
	plexPass: true,
	/** What Plex says about itself, the way 1.43 does. */
	account: { username: 'private-owner', mappingState: 'mapped', mappingError: '', signInState: 'ok', publicAddress: '203.0.113.99', publicPort: 32499 } as Record<string, unknown>,
	remoteAccess: true as unknown,
	/** The upload speed that was filled in, in kbps. */
	upload: 0 as unknown,
	/** Seerr doesn't let anyone change what people may do. */
	locked: false,
	/** What Plex was last asked to shrink. */
	lastImage: '',
	counts: { refresh: 0, image: 0, shares: 0, asked: 0 },
	/** Lets the browser checks use real pictures. */
	picture: null as null | ((name: string) => Buffer | null)
};

// A 1x1 JPEG is enough for the automatic tests.
const DOT = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');

type Handler = (req: IncomingMessage, res: ServerResponse, url: URL, body: string) => void;
async function serve(handler: Handler) {
	const server = createServer((req, res) => {
		let body = '';
		req.on('data', (d) => (body += d)).on('end', () => handler(req, res, new URL(req.url!, 'http://x'), body));
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}
const json = (res: ServerResponse, value: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));

const plex: Handler = (req, res, url) => {
	if (control.down.plex) return void res.writeHead(500).end();
	// Its web app is for anyone, and a key has no business there.
	if (url.pathname.startsWith('/web/')) {
		if (req.headers['x-plex-token'] || (url.search && !/^\?test=[\d-]+$/.test(url.search))) return void res.writeHead(400).end();
		const picture = { '/web/static/icon-1a@2x.png': 14_000, '/web/static/mid-1a.png': 80_000, '/web/static/big-1a.png': 450_000 }[url.pathname];
		if (picture) return void res.writeHead(200, { 'content-type': 'image/png', 'content-length': picture }).end(Buffer.concat([PNG, Buffer.alloc(picture - PNG.length)]));
		const size = { '/web/js/vendor-1a.js': 400_000, '/web/js/main-1a.js': 3_000_000, '/web/main-1a.css': 5000 }[url.pathname];
		if (size) return void res.writeHead(200, { 'content-length': size }).end(Buffer.alloc(size, 'a="static/icon-1a@2x.png",b="static/mid-1a.png",d="static/big-1a.png",c="static/../gone.png";'));
		return void res.writeHead(200).end('<link rel="stylesheet" href="/web/main-1a.css"><script src="/web/js/main-1a.js"></script><script src="/web/js/vendor-1a.js"></script><script src="/web/../gone.js"></script>');
	}
	if (url.pathname === '/identity') return void json(res, { MediaContainer: { machineIdentifier: 'machine1' } });
	if (req.headers['x-plex-token'] !== KEYS.plex) return void res.writeHead(401).end();
	if (url.pathname === '/myplex/account') return void json(res, { MyPlex: control.account });
	if (url.pathname === '/:/prefs' && control.down.prefs) return void res.writeHead(500).end();
	if (url.pathname === '/:/prefs') return void json(res, { MediaContainer: { Setting: [{ id: 'PublishServerOnPlexOnlineKey', type: 'bool', value: control.remoteAccess }, { id: 'WanTotalMaxUploadRate', type: 'int', value: control.upload }] } });
	const list = (all: unknown[]) => {
		const start = Number(url.searchParams.get('X-Plex-Container-Start') ?? 0);
		const size = Number(url.searchParams.get('X-Plex-Container-Size') ?? all.length);
		json(res, { MediaContainer: { totalSize: all.length, Metadata: all.slice(start, start + size) } });
	};
	if (url.pathname === '/library/sections')
		return void json(res, { MediaContainer: { Directory: [...Object.entries(LIBRARY).map(([key, s]) => ({ key, type: s.type, title: s.title })), { key: '9', type: 'artist', title: 'Music' }] } });
	if (url.pathname === '/status/sessions') return void json(res, { MediaContainer: { size: work.streams.length, ...(work.streams.length ? { Metadata: work.streams } : {}) } });
	if (url.pathname === '/status/sessions/terminate') {
		if (!control.plexPass) return void res.writeHead(403).end();
		const id = url.searchParams.get('sessionId');
		if (!work.streams.some((s) => s.Session.id === id)) return void res.writeHead(404).end();
		work.streams = work.streams.filter((s) => s.Session.id !== id);
		work.stopped.push(`${id}: ${url.searchParams.get('reason')}`);
		return void res.writeHead(200).end();
	}
	if (url.pathname === '/library/metadata/2021')
		return void json(res, { MediaContainer: { Metadata: [{ Media: [{ id: 7, videoResolution: '480' }, { id: 8, videoResolution: '1080', Part: [{ Stream: [{ id: 81, streamType: 1, codec: 'hevc' }, { id: 82, streamType: 2, codec: 'ac3', channels: 6 }, { id: 83, streamType: 2, codec: 'truehd', channels: 8 }] }] }] }] } });
	const section = url.pathname.match(/^\/library\/sections\/(\w+)\/all$/);
	if (section) {
		const s = LIBRARY[section[1]];
		if (url.searchParams.get('type') === '4')
			return void list(s.items.flatMap((i, n) => Array.from({ length: (n % 3) + 1 }, (_, e) => ({ ratingKey: `${i.ratingKey}e${e}`, type: 'episode', title: `Episode ${e}`, grandparentRatingKey: i.ratingKey, parentIndex: 2, index: 4 + e, addedAt: now() - n * 3600 }))));
		return void list(s.items);
	}
	if (url.pathname === '/photo/:/transcode') {
		control.counts.image++;
		control.lastImage = url.searchParams.get('url') ?? '';
		const name = (url.searchParams.get('url') ?? '').split('/').pop()!;
		return void res.writeHead(200, { 'content-type': 'image/jpeg' }).end(control.picture?.(name) ?? DOT);
	}
	const meta = url.pathname.match(/^\/library\/metadata\/(\w+)(\/children|\/allLeaves)?$/);
	const item = Object.values(LIBRARY).flatMap((s) => s.items).find((i) => i.ratingKey === meta?.[1]);
	if (!meta || !item) return void res.writeHead(404).end();
	if (meta[2] === '/allLeaves')
		return void json(res, { MediaContainer: { Metadata: [[1, 8], [2, 2]].flatMap(([season, count]) => Array.from({ length: count }, (_, e) => ({ ratingKey: `${item.ratingKey}s${season}e${e + 1}`, type: 'episode', title: `Episode ${e + 1}`, parentIndex: season, index: e + 1 }))) } });
	if (meta[2])
		return void json(res, { MediaContainer: { Metadata: [{ type: 'all', title: 'All episodes' }, ...[1, 2].map((n) => ({ ratingKey: `${item.ratingKey}s${n}`, type: 'season', title: `Season ${n}`, index: n, leafCount: n === 1 ? 8 : 1 }))] } });
	json(res, { MediaContainer: { Metadata: [{ ...item, Role: [{ tag: 'Mara Ellison', role: 'Captain' }, { tag: 'Tom Adeyemi', role: 'Cook', thumb: 'https://people.example.com/tom.jpg' }, { tag: 'Priya Nair' }] }] } });
};

/** What signing in with Plex finds. The addresses are filled in by each test. */
/** Whoever is signed in on Plex's page. Each of them has a token of their own. */
export interface PlexPersona { id: number; name: string; email: string }
export const plexSignIn = { person: null as PlexPersona | null, removed: new Set<number>(), pins: 100, agreed: new Map<number, PlexPersona | null>() };
export const PLEX_OWNER: PlexPersona = { id: 1, name: 'Plex Owner', email: 'owner@example.com' };
export const plexAccount = { agreed: true, servers: [] as { name: string; id: string; owned: boolean; urls: string[]; more?: { uri: string; local: boolean; relay: boolean }[] }[], asked: 0 };
/** Invites that plex.tv got, and what it says instead of taking one. */
export const invites = { sent: [] as { who: string; ids: number[]; to: string }[], fail: '' };
const tv: Handler = (req, res, url, body) => {
	if (control.down.tv) return void res.writeHead(500).end();
	// Plex's own page. A real browser needs something to show.
	if (url.pathname.startsWith('/auth')) return void res.writeHead(200, { 'content-type': 'text/html' }).end('Plex');
	if (url.pathname.startsWith('/api/v2/') && !req.headers['x-plex-client-identifier']) return void res.writeHead(400).end();
	if (plexSignIn.person !== null || plexSignIn.agreed.size) {
		if (url.pathname === '/api/v2/pins' && req.method === 'POST') {
			plexSignIn.agreed.set(++plexSignIn.pins, plexSignIn.person);
			return void json(res, { id: plexSignIn.pins, code: `code-${plexSignIn.pins}` }, 201);
		}
		const pin = plexSignIn.agreed.get(Number(url.pathname.match(/^\/api\/v2\/pins\/(\d+)$/)?.[1]));
		if (pin !== undefined) return void json(res, { authToken: pin && `person-${pin.id}|${pin.name}|${pin.email}` });
	}
	if (url.pathname === '/api/v2/user') {
		const token = String(req.headers['x-plex-token']);
		const [, id, name, email] = token.match(/^person-(\d+)\|(.*)\|(.*)$/) ?? (token === KEYS.plex ? ['', String(PLEX_OWNER.id), PLEX_OWNER.name, PLEX_OWNER.email] : []);
		if (!id) return void res.writeHead(401).end();
		return void json(res, { id: Number(id), uuid: `u${id}`, username: name, title: name, email, confirmed: true });
	}
	if (url.pathname === '/api/v2/pins' && req.method === 'POST') return void json(res, { id: 77, code: 'pin-code' }, 201);
	if (url.pathname === '/api/v2/pins/77') return void json(res, { id: 77, authToken: plexAccount.agreed ? KEYS.plex : null });
	if (url.pathname === '/api/v2/resources') {
		if (req.headers['x-plex-token'] !== KEYS.plex) return void res.writeHead(401).end();
		plexAccount.asked++;
		const servers = plexAccount.servers.map((s) => ({
			name: s.name, provides: 'server', owned: s.owned, clientIdentifier: s.id,
			connections: [
				...s.urls.map((u) => ({ protocol: 'http', address: new URL(u).hostname, port: Number(new URL(u).port), uri: u, local: true, relay: false })),
				...(s.more ?? []).filter((m) => !m.relay || url.searchParams.get('includeRelay') === '1')
			]
		}));
		return void json(res, [{ name: 'A phone', provides: 'client,player', owned: true, clientIdentifier: 'phone' }, ...servers]);
	}
	if (url.pathname === '/api/v2/geoip') {
		if (req.headers['x-plex-token'] !== KEYS.plex) return void res.writeHead(401).end();
		if (url.searchParams.get('ip_address') !== '203.0.113.9') throw new Error('Only addresses outside the house may be looked up.');
		return void res.writeHead(200, { 'content-type': 'application/xml' }).end('<?xml version="1.0" encoding="UTF-8"?>\n<location code="FR" continent_code="EU" country="France" city="Besan&#231;on" time_zone="Europe/Paris" postal_code="25000" subdivisions="Doubs" coordinates="47.24, 6.02"/>');
	}
	if (url.pathname === '/api/servers/machine1' && req.headers['x-plex-token'] === KEYS.plex)
		return void res.writeHead(200, { 'content-type': 'application/xml' }).end(`<?xml version="1.0"?><MediaContainer size="1"><Server name="House" machineIdentifier="machine1">${[...Object.entries(LIBRARY).map(([key, s]) => [key, s.title, s.type]), ['9', 'Tom &amp; music', 'artist']].map(([key, title, type]) => `<Section id="7${key}" key="${key}" type="${type}" title="${title}"/>`).join('')}</Server></MediaContainer>`);
	if (url.pathname === '/api/servers/machine1/shared_servers' && req.method === 'POST' && req.headers['x-plex-token'] === KEYS.plex) {
		if (invites.fail === 'silent') return void req.socket.destroy();
		if (invites.fail) return void res.writeHead(400, { 'content-type': 'application/xml' }).end(invites.fail);
		const said = JSON.parse(body);
		invites.sent.push({ who: said.shared_server.invited_email, ids: said.shared_server.library_section_ids, to: said.server_id });
		return void res.writeHead(201, { 'content-type': 'application/xml' }).end('<MediaContainer/>');
	}
	control.counts.shares++;
	if (url.pathname !== '/api/servers/machine1/shared_servers' || req.headers['x-plex-token'] !== KEYS.plex) return void res.writeHead(401).end();
	const sections = (shared: string[]) => Object.entries(LIBRARY).map(([key, s]) => `<Section id="7${key}" key="${key}" title="${s.title}" type="${s.type}" shared="${shared.includes(key) ? 1 : 0}"/>`).join('');
	const shares = [
		`<SharedServer id="1" username="dana" email="dana@example.com" userID="5">${sections(['1', '2'])}</SharedServer>`,
		`<SharedServer id="2" username="sam&amp;co" email="sam.plex@example.com" userID="6">${sections(['2'])}</SharedServer>`
	].filter((_, i) => !plexSignIn.removed.has(5 + i));
	res.writeHead(200, { 'content-type': 'application/xml' }).end(`<?xml version="1.0"?><MediaContainer machineIdentifier="machine1">${shares.join('')}</MediaContainer>`);
};

const inDays = (d: number) => {
	const at = new Date();
	return new Date(at.getFullYear(), at.getMonth(), at.getDate() + d, 21).toISOString();
};
// ---- What is being downloaded, watched and cleaned up.

const GB = 1e9;
const series = { id: 11, title: 'Tin Whistle', year: 2023, tvdbId: 777, tmdbId: 777 };
const kitchen = { id: 12, title: 'Kitchen Rivals', year: 2024, tvdbId: 8201, tmdbId: 9201, status: 'ended',
	// The third was never wanted, so Sonarr says little about it. The fourth is only announced.
	seasons: [{ seasonNumber: 0, statistics: { totalEpisodeCount: 2 } }, { seasonNumber: 1, statistics: { episodeFileCount: 3, totalEpisodeCount: 3 } }, { seasonNumber: 2, statistics: { previousAiring: '2024-06-01T00:00:00Z', totalEpisodeCount: 2 } },
		{ seasonNumber: 3, statistics: { episodeFileCount: 0, totalEpisodeCount: 8 } }, { seasonNumber: 4, statistics: { nextAiring: '2099-01-01T00:00:00Z', totalEpisodeCount: 1 } }]
};
const EPISODES = [[31, 11, 1, 1], [32, 11, 1, 2], [41, 12, 2, 5], [42, 12, 2, 6]].map(([id, seriesId, seasonNumber, episodeNumber]) => ({ id, seriesId, seasonNumber, episodeNumber, title: `Part ${episodeNumber}` }));
const film = (id: number, title: string, tmdbId: number) => ({ movieId: id, movie: { id, title, year: 2025, tmdbId } });
interface Row { id: number; downloadId?: string; [name: string]: unknown }
const rows = (): Record<'sonarr' | 'radarr', Row[]> => ({
	radarr: [
		{ id: 1, ...film(21, 'The Harp Maker', 501), size: 8.4 * GB, sizeleft: 3.3 * GB, timeleft: '00:12:00', status: 'downloading', trackedDownloadStatus: 'ok', trackedDownloadState: 'downloading', downloadId: 'SABnzbd_nzo_harp' },
		{ id: 2, ...film(22, 'Harlan’s Crossing', 504), size: 6.2 * GB, sizeleft: 6.2 * GB, status: 'queued', trackedDownloadStatus: 'ok', trackedDownloadState: 'downloading', downloadId: 'SABnzbd_nzo_harlan' },
		{ id: 3, ...film(23, 'Hard Water', 503), size: 5 * GB, sizeleft: 0, status: 'failed', trackedDownloadStatus: 'warning', trackedDownloadState: 'failedPending', downloadId: 'SABnzbd_nzo_hard', errorMessage: 'Unpacking failed, archive is damaged' }
	],
	sonarr: [
		{ id: 5, seriesId: 11, series, episode: EPISODES[0], size: 2 * GB, sizeleft: 0, status: 'completed', trackedDownloadStatus: 'warning', trackedDownloadState: 'importPending', downloadId: 'SABnzbd_nzo_tin', statusMessages: [{ title: 'tin.pt1.mkv', messages: ['Unable to parse file'] }] },
		{ id: 6, seriesId: 11, series, episode: EPISODES[1], size: 2 * GB, sizeleft: 0, status: 'completed', trackedDownloadStatus: 'warning', trackedDownloadState: 'importPending', downloadId: 'SABnzbd_nzo_tin' },
		{ id: 7, seriesId: 12, series: kitchen, episode: EPISODES[2], size: 1.9 * GB, sizeleft: 1.9 * GB, status: 'queued', trackedDownloadStatus: 'ok', trackedDownloadState: 'downloading', downloadId: 'SABnzbd_nzo_kitchen' },
		{ id: 8, seriesId: 12, series: kitchen, episode: EPISODES[3], size: 2 * GB, sizeleft: 1 * GB, timeleft: '1.02:00:00', status: 'downloading', trackedDownloadStatus: 'ok', trackedDownloadState: 'downloading', downloadId: 'TORRENT' }
	]
});
const slot = (name: string, mb: number, mbleft: number, status: string, timeleft: string) => ({ nzo_id: `SABnzbd_nzo_${name}`, filename: `${name}.2025.1080p-GRP`, status, mb: mb.toFixed(2), mbleft: mbleft.toFixed(2), percentage: String(Math.trunc((1 - mbleft / mb) * 100)), timeleft });
const fresh = () => ({
	/** What a lookup by name finds, and which names were looked up. */
	others: [] as { title: string; tvdbId?: number; tmdbId?: number }[],
	looked: [] as string[],
	/** How the import goes, when somebody asks. Null when the number isn't known anymore. */
	how: { status: 'completed' } as { status: string; message?: unknown; exception?: unknown } | null,
	checked: 0,
	refuses: false,
	/** Says yes to taking a download away, and keeps it. */
	sticks: false,
	rows: rows(), free: 212 * GB, blocked: [] as number[], commands: [] as { name: string; [k: string]: unknown }[], paused: false, kept: [] as string[], stopped: [] as string[],
	/** What Sonarr makes of the two files in the stuck download. */
	parsed: false,
	slots: [slot('harp', 8011, 3147, 'Downloading', '0:12:00'), slot('harlan', 5913, 5913, 'Queued', '0:31:00'), slot('kitchen', 1812, 1812, 'Queued', '1:02:00:00'), slot('manual', 700, 700, 'Queued', '1:02:10:00')],
	streams: [
		{
			sessionKey: '1', ratingKey: '101', type: 'movie', title: 'The Long Tide', duration: 6840000, viewOffset: 4380000, User: { id: '1', title: 'Dana' },
			Player: { title: 'Living room TV', product: 'Plex for LG', platform: 'webOS', state: 'playing', local: true, address: '192.168.1.50', remotePublicAddress: '198.51.100.4' }, Session: { id: 'a', bandwidth: 24100, location: 'lan' },
			Media: [{ id: '1', selected: true, videoResolution: '4k', Part: [{ selected: true, Stream: [{ id: '11', streamType: 1, codec: 'hevc', colorTrc: 'smpte2084' }, { id: '12', streamType: 2, codec: 'eac3', channels: 6, selected: true }] }] }]
		},
		{
			sessionKey: '2', ratingKey: '2021', grandparentRatingKey: '202', type: 'episode', title: 'The Den', grandparentTitle: 'Little Foxes', parentIndex: 1, index: 3, duration: '1500000', viewOffset: '330000', User: { id: '2', title: 'Sam' },
			Player: { title: 'iPhone', product: 'Plex for iOS', platform: 'iOS', state: 'paused', local: false, address: '192.168.1.1', remotePublicAddress: '::ffff:203.0.113.9' }, Session: { id: 'b', bandwidth: '4200', location: 'wan' },
			Media: [{ id: '8', videoResolution: '720p', Part: [{ Stream: [{ id: '81', streamType: 1, codec: 'h264', decision: 'transcode' }, { id: '83', streamType: 2, codec: 'aac', channels: 2, selected: '1' }, { id: '84', streamType: 3, codec: 'pgs', language: 'English', selected: '1' }] }] }],
			TranscodeSession: { videoDecision: 'transcode', audioDecision: 'transcode', subtitleDecision: 'burn', throttled: false, complete: false, speed: 0.7, sourceVideoCodec: 'hevc', sourceAudioCodec: 'truehd', videoCodec: 'h264', audioCodec: 'aac', audioChannels: 2, transcodeHwEncoding: 'qsv' }
		}
	],
	/** What PrunerrXT knows of the library. */
	/** PrunerrXT has its list, but doesn't say more about the titles on it. */
	silent: false,
	library: [
		{ id: '80', type: 'movie', title: 'The Long Tide', plexId: '101', tmdbId: 9101, status: 'active', isProtected: false, protectedByCollection: null as null | { title: string } },
		// Written differently there, so its name alone doesn't find it.
		{ id: '81', type: 'tv', title: 'Kitchen Rivals (2023)', plexId: 'x', tvdbId: 8201, status: 'active', isProtected: false, protectedByCollection: null },
		{ id: '82', type: 'movie', title: 'The Long Tide Returns', plexId: '999', tmdbId: 4, status: 'active', isProtected: false, protectedByCollection: null }
	],
	leaving: [
		{ id: '71', mediaItemId: '71', kind: 'media', title: 'Low Orbit', type: 'movie', size: 11 * GB, daysRemaining: 9, deletionAction: 'unmonitor_and_delete', held: false },
		{ id: '70', mediaItemId: '70', kind: 'media', title: 'North of Nowhere', type: 'movie', size: 22 * GB, daysRemaining: 5, deletionAction: 'unmonitor_and_delete', held: false },
		{ id: 'ep-9', mediaItemId: '72', kind: 'episode', title: 'Copper Canyon', type: 'tv', size: 1 * GB, daysRemaining: 12, deletionAction: 'delete_files_only', held: false, seasonNumber: 1, episodeNumber: 2 },
		{ id: '73', mediaItemId: '73', kind: 'media', title: 'Only Unmonitored', type: 'movie', size: 1, daysRemaining: 1, deletionAction: 'unmonitor_only', held: false }
	]
});
export const work = fresh();
export const resetWork = () => Object.assign(work, fresh());

/** One movie and one show with everything that managing a title changes. */
const freshShelf = () => ({
	/** Every change that was asked for, in order. */
	asked: [] as string[],
	refuse: '',
	movie: { id: 31, title: 'The Long Tide', year: 2024, tmdbId: 9101, monitored: true, qualityProfileId: 4, hasFile: true, sizeOnDisk: 8.4 * GB, path: '/data/movies/tide', minimumAvailability: 'released', tags: [] as number[], movieFile: { id: 310, size: 8.4 * GB, quality: { quality: { name: 'Bluray-1080p' } } } as object | undefined },
	show: { id: 12, title: 'Kitchen Rivals', year: 2023, tvdbId: 8201, tmdbId: 9201, monitored: true, qualityProfileId: 4, path: '/data/tv/kitchen', monitorNewItems: 'all', seriesType: 'standard', seasonFolder: true, tags: [1], seasons: [{ seasonNumber: 0, monitored: false }, { seasonNumber: 1, monitored: true }, { seasonNumber: 2, monitored: true }] },
	files: [1, 2, 3].map((n) => ({ id: 500 + n, seasonNumber: 1, size: 2 * GB, quality: { quality: { name: 'WEBDL-1080p' } } })),
	episodes: [
		...[1, 2, 3].map((n) => ({ id: 100 + n, seriesId: 12, seasonNumber: 1, episodeNumber: n, title: ['The First Course', 'Salt and Smoke', 'Knives Out Back'][n - 1], monitored: true, episodeFileId: 500 + n, airDateUtc: '2024-01-01T00:00:00Z' })),
		...[1, 2].map((n) => ({ id: 200 + n, seriesId: 12, seasonNumber: 2, episodeNumber: n, title: ['A New Kitchen', 'The Guest Chef'][n - 1], monitored: true, episodeFileId: 0, airDateUtc: n === 1 ? '2024-06-01T00:00:00Z' : '2099-01-01T00:00:00Z' })),
		{ id: 1, seriesId: 12, seasonNumber: 0, episodeNumber: 1, title: 'Behind the Scenes', monitored: false, episodeFileId: 0, airDateUtc: '2024-01-01T00:00:00Z' }
	],
	gone: [] as string[],
	/** Files in its folder that it doesn't know. */
	strays: [] as object[],
	history: [
		{ id: 900, eventType: 'grabbed', downloadId: 'old', date: '2024-01-01T00:00:00Z' },
		{ id: 901, eventType: 'downloadFolderImported', downloadId: 'old', date: '2024-01-02T00:00:00Z', data: { fileId: '309' } },
		{ id: 902, eventType: 'grabbed', downloadId: 'new', date: '2024-02-01T00:00:00Z' },
		{ id: 903, eventType: 'downloadFolderImported', downloadId: 'new', date: '2024-02-02T00:00:00Z', data: { fileId: '310' } }
	] as { id: number; eventType: string; downloadId: string; date: string; episodeId?: number; data?: object }[],
	/** The same for the show: a download with two episodes in it. */
	showHistory: [101, 102].flatMap((episodeId, i) => [
		{ id: 910 + i, episodeId, eventType: 'grabbed', downloadId: 'pack', date: '2024-02-01T00:00:00Z' },
		{ id: 920 + i, episodeId, eventType: 'downloadFolderImported', downloadId: 'pack', date: '2024-02-02T00:00:00Z' }
	])
});
export let shelf = freshShelf();
export const resetShelf = () => void (shelf = freshShelf());
const PROFILES = [{ id: 4, name: 'HD 1080p' }, { id: 6, name: 'Ultra HD 4K' }];
const RELEASES = [
	{ guid: 'http://indexer.example/1?apikey=secret-indexer-key', indexerId: 3, indexer: 'Harbour Index', title: 'Big.Copy.2160p.WEB', size: 22 * GB, quality: { quality: { name: 'WEBDL-2160p' } }, ageHours: 20, protocol: 'usenet', languages: [{ name: 'English' }], rejected: true, rejections: ['WEBDL-2160p is not wanted in profile'], downloadAllowed: true },
	{ guid: 'good-copy', indexerId: 5, indexer: 'Tide Tracker', title: 'Good.Copy.1080p.BluRay', size: 9 * GB, quality: { quality: { name: 'Bluray-1080p' } }, ageHours: 24 * 40, protocol: 'torrent', seeders: 41, languages: [{ name: 'English' }], rejected: false, rejections: [], downloadAllowed: true },
	{ guid: 'not-allowed', indexerId: 5, title: 'Something.Else', downloadAllowed: false }
];
function titleWork(id: 'sonarr' | 'radarr', req: IncomingMessage, res: ServerResponse, url: URL, body: string, path: string): boolean {
	const s = shelf;
	const q = url.searchParams;
	const show = () => ({
		...s.show, seasons: s.show.seasons.map((x) => {
			const files = s.files.filter((f) => f.seasonNumber === x.seasonNumber);
			return { ...x, statistics: { episodeFileCount: files.length, totalEpisodeCount: [...s.episodes, ...EPISODES.filter((e) => e.seriesId === 12)].filter((e) => e.seasonNumber === x.seasonNumber).length, episodeCount: s.episodes.filter((e) => e.seasonNumber === x.seasonNumber && (e.episodeFileId || (e.monitored && Date.parse(e.airDateUtc) < Date.now()))).length, sizeOnDisk: files.length * 2 * GB } };
		})
	});
	const name = id === 'radarr' ? 'movie' : 'series';
	const own = id === 'radarr' ? s.movie : s.show;
	const one = path === `/${name}/${own.id}`;
	if (req.method !== 'GET' && path !== '/command') {
		if (s.refuse) return (json(res, { message: s.refuse, description: 'x'.repeat(900) }, 409), true);
		s.asked.push(`${id} ${req.method} ${path}${url.search} ${body}`);
	}
	if (path === '/qualityprofile') json(res, PROFILES);
	else if (path === '/tag') json(res, req.method === 'GET' ? [{ id: 1, label: 'family' }, { id: 2, label: 'keep' }] : { id: 3, ...JSON.parse(body) });
	else if (path === '/language') json(res, [{ id: -1, name: 'Any' }, { id: 1, name: 'English' }, { id: 2, name: 'French' }]);
	else if (path === '/qualitydefinition') json(res, [{ quality: { id: 0, name: 'Unknown' } }, { quality: { id: 3, name: 'WEBDL-1080p' } }, { quality: { id: 7, name: 'Bluray-1080p' } }]);
	else if (path === '/seasonpass' || path === '/episodefile/editor' || path === '/moviefile/editor') json(res, {}, 202);
	else if (path === '/rename') json(res, s.files.filter((f) => !q.get('seasonNumber') || f.seasonNumber === Number(q.get('seasonNumber'))).map((f) => ({ episodeFileId: f.id, existingPath: `old-${f.id}.mkv`, newPath: `new-${f.id}.mkv` })));
	else if (path === '/manualimport' && q.get('folder')) (s.asked.push(`${id} looked ${decodeURIComponent(url.search)}`), json(res, s.strays));
	else if (path === '/movie' && q.get('tmdbId')) json(res, !s.gone.includes(id) && Number(q.get('tmdbId')) === s.movie.tmdbId ? [s.movie] : []);
	else if (path === '/series' && q.get('tvdbId')) json(res, !s.gone.includes(id) && Number(q.get('tvdbId')) === s.show.tvdbId ? [show()] : []);
	else if (one && req.method === 'GET') json(res, id === 'radarr' ? s.movie : show());
	else if (/^\/(movie|series)\/\d{4,}$/.test(path)) json(res, { message: 'NotFound' }, 404);
	else if (one && req.method === 'PUT') json(res, (s.show = JSON.parse(body)), 202);
	else if (one && req.method === 'DELETE') json(res, (s.gone.push(id), {}));
	else if (path === `/${name}/editor`) {
		const { movieIds, seriesIds, ...set } = JSON.parse(body);
		if (String(movieIds ?? seriesIds) !== String(own.id)) throw new Error('The wrong title would be changed.');
		json(res, Object.assign(own, set), 202);
	} else if (path === '/moviefile/310') json(res, Object.assign(s.movie, { hasFile: false, movieFile: undefined, sizeOnDisk: 0 }));
	else if (path === '/history/movie') json(res, s.history);
	else if (path === '/history/series') json(res, s.showHistory);
	else if (path.startsWith('/history/failed/')) json(res, {});
	else if (/^\/episodefile\/\d+$/.test(path)) json(res, (s.files = s.files.filter((f) => !path.endsWith(`/${f.id}`))));
	else if (path === '/episodefile') json(res, s.files);
	else if (path === '/episodefile/bulk') json(res, (s.files = s.files.filter((f) => !JSON.parse(body).episodeFileIds.includes(f.id))));
	else if (path === '/episode' && q.get('seriesId') === '12') {
		// The real one leaves out the season it is not asked for, and only adds the file on request.
		json(res, [...s.episodes, ...EPISODES.filter((e) => e.seriesId === 12).map((e) => ({ ...e, monitored: true, episodeFileId: 0, airDateUtc: '' }))].filter((e) => !q.get('seasonNumber') || e.seasonNumber === Number(q.get('seasonNumber'))).map((e) => {
			const file = s.files.find((f) => f.id === e.episodeFileId);
			return { ...e, hasFile: file !== undefined, ...(q.get('includeEpisodeFile') && file ? { episodeFile: file } : {}) };
		}));
	} else if (path === '/episode/monitor') {
		const { episodeIds, monitored } = JSON.parse(body);
		json(res, s.episodes.filter((e) => episodeIds.includes(e.id)).map((e) => Object.assign(e, { monitored })), 202);
	} else if (path === '/release' && req.method === 'GET') {
		s.asked.push(`${id} looked ${url.search}`);
		setTimeout(() => json(res, RELEASES), 150);
	} else if (path === '/release') json(res, {});
	else return false;
	return true;
}

/** The part of Sonarr and Radarr that Activity uses. */
function arrWork(id: 'sonarr' | 'radarr', req: IncomingMessage, res: ServerResponse, url: URL, body: string): boolean {
	const path = url.pathname.replace('/api/v3', '');
	const row = path.match(/^\/queue\/(\d+)$/);
	if (row && req.method === 'DELETE') {
		const hit = work.rows[id].find((r) => r.id === Number(row[1]));
		if (!hit) return (res.writeHead(404).end(), true);
		if (work.sticks) return (json(res, {}), true);
		if (url.searchParams.get('blocklist') === 'true') work.blocked.push(hit.id);
		work.rows[id] = work.rows[id].filter((r) => r.downloadId !== hit.downloadId);
		if (url.searchParams.get('removeFromClient') === 'true') work.slots = work.slots.filter((s) => s.nzo_id !== hit.downloadId);
	} else if (path === '/queue') json(res, { totalRecords: work.rows[id].length, records: work.rows[id] });
	else if (path === '/rootfolder') json(res, [{ path: id === 'sonarr' ? '/data/tv' : '/data/movies', freeSpace: work.free }]);
	else if (path === '/diskspace') json(res, [{ path: '/', freeSpace: 1 * GB, totalSpace: 20 * GB }, { path: '/data', freeSpace: work.free, totalSpace: 40_000 * GB }]);
	else if (path === '/command' && work.refuses) res.writeHead(500).end();
	else if (path === '/command') json(res, { id: work.commands.push(JSON.parse(body)), status: 'queued' }, 201);
	else if (path.startsWith('/command/')) (work.checked++, work.how ? json(res, work.how) : res.writeHead(404).end());
	else if (titleWork(id, req, res, url, body, path)) return true;
	else if (path === '/series/lookup' || path === '/movie/lookup') (work.looked.push(url.searchParams.get('term')!), json(res, work.others));
	else if (path === '/series/11') json(res, { ...series, alternateTitles: [{ title: 'Blikken Fluit' }] });
	else if (path === '/series') json(res, [series, kitchen]);
	else if (path === '/movie') json(res, [{ id: 22, title: 'Harlan’s Crossing', year: 2025 }, { id: 21, title: 'The Harp Maker', year: 2025 }]);
	else if (path === '/episode') json(res, EPISODES.filter((e) => e.seriesId === Number(url.searchParams.get('seriesId'))));
	else if (path === '/manualimport')
		json(res, [1, 2].map((n) => ({ path: `/downloads/tin/tin.pt${n}.mkv`, relativePath: `tin.pt${n}.mkv`, folderName: 'tin', size: n * GB, quality: { quality: { id: 3 } }, languages: [{ id: 1 }], ...(work.parsed ? { series, episodes: [EPISODES[n - 1]] } : {}) })));
	else return false;
	if (!res.writableEnded) json(res, {}, 200);
	return true;
}

const sabnzbd: Handler = (_, res, url) => {
	if (control.down.sabnzbd) return void res.writeHead(500).end();
	const q = url.searchParams;
	if (q.get('mode') === 'version') return void json(res, { version: '4.5.5' });
	if (q.get('apikey') !== KEYS.sabnzbd) return void json(res, { status: false, error: 'API Key Incorrect' });
	const [mode, name, value] = [q.get('mode'), q.get('name'), q.get('value')];
	const at = work.slots.findIndex((s) => s.nzo_id === value);
	if (mode === 'pause' || mode === 'resume') work.paused = mode === 'pause';
	else if (mode === 'switch') {
		const to = work.slots.findIndex((s) => s.nzo_id === q.get('value2'));
		work.slots.splice(to, 0, ...work.slots.splice(at, 1));
		return void json(res, { result: { position: to, priority: 0 } });
	} else if (mode === 'queue' && !name) return void json(res, { queue: { version: '4.5', paused: work.paused, kbpersec: '37109.38', slots: work.slots } });
	else if (at < 0) return void json(res, { status: false, nzo_ids: [] });
	else if (name === 'delete') work.slots.splice(at, 1);
	else work.slots[at].status = name === 'pause' ? 'Paused' : 'Queued';
	json(res, { status: true });
};
/** NZBGet the way 26.3 answers. What Sonarr and Radarr call a download is in its parameters. */
interface Group { NZBID: number; NZBName: string; Status: string; MaxPriority: number; FileSizeLo: number; FileSizeHi: number; RemainingSizeLo: number; RemainingSizeHi: number; PausedSizeLo: number; PausedSizeHi: number; Parameters: { Name: string; Value: string }[] }
const group = (id: number, name: string, size: number, left: number, Status: string, drone = '', aside = 0, MaxPriority = 0): Group => {
	const halves = (n: number) => [n % 2 ** 32, Math.floor(n / 2 ** 32)].map(Math.trunc);
	const [[FileSizeLo, FileSizeHi], [RemainingSizeLo, RemainingSizeHi], [PausedSizeLo, PausedSizeHi]] = [size + aside, left + aside, aside].map(halves);
	return { NZBID: id, NZBName: name, Status, MaxPriority, FileSizeLo, FileSizeHi, RemainingSizeLo, RemainingSizeHi, PausedSizeLo, PausedSizeHi, Parameters: [...(drone ? [{ Name: 'drone', Value: drone }] : []), { Name: '*Unpack:', Value: 'yes' }] };
};
export const nzb = { paused: false, /** Asks for no login. */ open: false, groups: [] as Group[] };
export const resetNzb = () => void Object.assign(nzb, { paused: false, open: false, groups: [
	group(1, 'unpacking.2025', 3 * GB, 0, 'UNPACKING'),
	group(2, 'harp.2025', 8.4 * GB, 3.3 * GB, 'DOWNLOADING', 'SABnzbd_nzo_harp', 0.5 * GB),
	group(3, 'manual.2025', 1 * GB, 1 * GB, 'QUEUED'),
	group(4, 'kitchen.2025', 1.9 * GB, 1.9 * GB, 'QUEUED', 'SABnzbd_nzo_kitchen'),
	group(5, 'harlan.2025', 6.2 * GB, 6.2 * GB, 'QUEUED', 'SABnzbd_nzo_harlan', 0, 50)
] });
const nzbget: Handler = (req, res, url, body) => {
	if (control.down.nzbget) return void res.writeHead(500).end();
	res.setHeader('server', 'nzbget-26.3');
	if (!nzb.open && req.headers.authorization !== `Basic ${Buffer.from(KEYS.nzbget).toString('base64')}`) return void res.writeHead(401, { 'www-authenticate': 'Basic realm="NZBGet"' }).end();
	const { method, params = [] } = url.pathname === '/jsonrpc' ? (JSON.parse(body) as { method: string; params?: unknown[] }) : { method: url.pathname.split('/')[2] };
	const say = (result: unknown) => void json(res, { version: '1.1', result });
	if (method === 'version') return say('26.3');
	if (method === 'listgroups') return say(nzb.groups);
	if (method === 'status') return say({ DownloadPaused: nzb.paused, DownloadRate: 5e6, DownloadRateLo: 5e6, DownloadRateHi: 0 });
	if (method === 'pausedownload' || method === 'resumedownload') return (nzb.paused = method === 'pausedownload'), say(true);
	if (method !== 'editqueue') return void json(res, { version: '1.1', error: { name: 'JSONRPCError', code: 1, message: 'Invalid procedure' } });
	const [command, param, [id]] = params as [string, string, [number]];
	const at = nzb.groups.findIndex((g) => g.NZBID === id);
	if (at < 0) return say(false);
	if (command === 'GroupPause') nzb.groups[at].Status = 'PAUSED';
	else if (command === 'GroupResume') nzb.groups[at].Status = 'QUEUED';
	else if (command === 'GroupFinalDelete') nzb.groups.splice(at, 1);
	else if (command === 'GroupSetPriority') nzb.groups[at].MaxPriority = Number(param);
	else if (command === 'GroupMoveOffset') nzb.groups.splice(at + Number(param), 0, ...nzb.groups.splice(at, 1));
	else return say(false);
	say(true);
};
const prunerrxt: Handler = (req, res, url, body) => {
	if (control.down.prunerrxt) return void res.writeHead(500).end();
	if (req.headers['x-api-key'] !== KEYS.prunerrxt) return void json(res, { success: false, error: 'Invalid API key.' }, 401);
	const q = url.searchParams;
	if (url.pathname === '/api/library' && q.get('status') !== 'queued')
		return void json(res, { success: true, data: { items: work.library.filter((k) => (q.get('type') === 'show' ? 'tv' : q.get('type')) === k.type && k.title.toLowerCase().includes((q.get('search') ?? '').toLowerCase())) } });
	if (url.pathname === '/api/library' && work.silent) return void res.writeHead(500).end();
	const one = url.pathname.match(/^\/api\/(library|queue)\/(\d+)(?:\/(protect|mark-deletion))?$/);
	const mine = work.library.find((k) => k.id === one?.[2]);
	if (one && mine) {
		const no = (error: string) => void json(res, { success: false, error }, 409);
		const what = `${req.method} ${one[3] ?? one[1]}`;
		if (what === 'POST protect') Object.assign(mine, { isProtected: true, status: 'protected' });
		else if (what === 'DELETE protect') {
			if (!mine.isProtected) return no('Item is not protected');
			Object.assign(mine, { isProtected: false, status: 'active' });
		} else if (what === 'POST mark-deletion') {
			if (mine.isProtected) return no('Cannot mark a protected item for deletion');
			const days = (JSON.parse(body) as { gracePeriodDays: number }).gracePeriodDays;
			mine.status = 'queued';
			work.leaving.push({ ...work.leaving[0], id: mine.id, mediaItemId: mine.id, kind: 'media', title: mine.title, daysRemaining: days, held: false });
		} else if (what === 'DELETE queue') mine.status = 'active';
		else return void json(res, { success: false }, 404);
		if (what !== 'POST mark-deletion') work.leaving = work.leaving.filter((l) => l.id !== mine.id);
		work.kept.push(`${req.method} ${url.pathname}${body && ` ${body}`}`);
		return void json(res, { success: true });
	}
	if (url.pathname === '/api/library')
		return void json(res, { success: true, data: { items: [{ id: '70', type: 'movie', plexId: '106', lastWatched: new Date(Date.now() - 425 * 864e5).toISOString() }, { id: '71', type: 'movie', tmdbId: 9109, lastWatched: null }, ...work.library.filter((k) => k.status === 'queued')].slice(0, Number(q.get('limit') ?? 50)) } });
	const id = url.pathname.match(/^\/api\/(?:queue|library)\/([\w-]+)(\/protect)?$/);
	if (!id) return void json(res, { success: true, data: work.leaving, total: work.leaving.length, summary: { totalItems: work.leaving.length } });
	if ((req.method === 'POST') !== Boolean(id[2])) return void json(res, { success: false }, 404);
	work.kept.push(`${req.method} ${url.pathname}`);
	work.leaving = work.leaving.filter((l) => l.id !== id[1]);
	json(res, { success: true });
};

// ---- Recordings.

const evening = (daysAgo: number, hour = 20) => {
	// The app runs on New York time, whatever this computer is on.
	const there = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
	const ahead = Math.round((Date.now() - +there) / 60_000) * 60_000;
	return (+new Date(there.getFullYear(), there.getMonth(), there.getDate() - daysAgo, hour) + ahead) / 1000;
};
const tape = (id: string, title: string, art: string, airing: number, minutes: number, extra: object = {}) => ({ id, title, channelName: 'Harbour TV', imageUrl: `http://img.example.com/t/p/w1280/${art}.jpg`, airing, airingEnd: airing + minutes * 60, durationSec: minutes * 60, status: 'ready', ...extra });
export const home = {
	asked: [] as string[],
	recordings: [
		tape('r1', 'Signal Station', 'signal-wide', evening(0, 20), 60, { status: 'recording', durationSec: 0 }),
		tape('r2', 'Maple Street', 'maple-wide', evening(1), 30), tape('r3', 'North of Nowhere', 'north-wide', evening(1, 21), 105),
		tape('r4', 'Lantern Row', 'lantern-wide', evening(3), 60), tape('r5', 'Copper Canyon', 'copper-wide', evening(4), 60), tape('r6', 'Copper Canyon', 'copper-wide', evening(5), 60),
		tape('r7', 'Broken Tape', 'x', evening(2), 60, { status: 'failed' }), tape('r8', 'No Picture', 'x', evening(12), 60, { imageUrl: '' })
	],
	/** What is waiting to be recorded. A series brings back whatever is taken from it. */
	upcoming: [
		{ id: 'u1', ruleId: 'p1', channel: '9.1', channelName: 'City TV', title: 'Harbour News', status: 'scheduled', airing: evening(-1, 18), airingEnd: evening(-1, 19), end: evening(-1, 19) + 180 },
		{ id: 'u2', channel: '5.1', channelName: 'Harbour TV', title: 'Lantern Row', status: 'conflict', airing: evening(-2, 21), airingEnd: evening(-2, 22), end: evening(-2, 22) },
		{ id: 'u3', channel: '5.1', channelName: 'Harbour TV', title: 'The Big Game', status: 'recording', airing: now() - 1800, airingEnd: now() + 3600, end: now() + 3600 },
		{ id: 'u4', channel: '5.1', channelName: 'Harbour TV', title: 'Nearly Over', status: 'recording', airing: now() - 1800, airingEnd: now() + 20, end: now() + 20 }
	] as { id: string; ruleId?: string; channel: string; channelName: string; title: string; status: string; airing: number; airingEnd: number; end: number }[],
	passes: [{ id: 'p1', title: 'Harbour News', newOnly: true }] as { id: string; title: string; newOnly: boolean; seriesId?: string }[],
	/** The only address OpenDVR takes its token from, when one is set. */
	dvrOnly: '',
	/** A tuner for what is asked to be recorded. */
	dvrTuner: true,
	/** How long OpenDVR takes to answer, and what else its guide has. */
	dvrWait: 0,
	guide: [] as object[],
	dvrAsked: [] as string[],
};
const opendvr: Handler = (req, res, url, body) => {
	home.dvrAsked.push(`${req.method} ${url.pathname}`);
	if (home.dvrWait) return void setTimeout(() => answerDvr(req, res, url, body), home.dvrWait);
	return answerDvr(req, res, url, body);
};
const answerDvr: Handler = (req, res, url, body) => {
	if (control.down.opendvr) return void res.writeHead(500).end();
	const token = req.headers.authorization ?? '';
	const no = (status: number, error: string, code?: string) => json(res, { error, code }, status);
	if (url.search.includes('odvr_') || token === 'Bearer nope') throw new Error('A token belongs in the header, and only a real one.');
	if (!token.startsWith('Bearer odvr_')) return void no(401, 'sign in required', 'unauthenticated');
	if (token !== `Bearer ${KEYS.opendvr}`) return void no(401, 'invalid API token', 'invalid_token');
	if (home.dvrOnly) return void no(403, `requests from ${home.dvrOnly} are not allowed to use the API token`, 'source_not_allowed');
	const sent = body ? (JSON.parse(body) as { channel: string; airing: number; title: string; seriesId?: string; newOnly: boolean }) : null;
	if (sent && req.headers['content-type'] !== 'application/json') return void no(400, 'expected JSON');
	if (req.method !== 'GET') home.asked.push([req.method, url.pathname, body].filter(Boolean).join(' '));
	const guide = [
		{ channel: '9.1', channelName: 'City TV', program: { title: 'Signal Station', episodeTitle: 'Low Tide', episodeNumber: 'S02E04', seriesId: 'S77', start: evening(-1, 20), end: evening(-1, 21), new: true, synopsis: 'The lighthouse goes dark.' } },
		{ channel: '5.1', channelName: 'Harbour TV', program: { title: 'Evening Talk', start: evening(-1, 17), end: evening(-1, 18), synopsis: 'With the cast of Signal Station.' } },
		{ channel: '7.1', channelName: 'Locked TV', program: { title: 'Signal Station', start: evening(-1, 22), end: evening(-1, 23), synopsis: 'On a copy-protected channel.' } },
		...home.guide as { channel: string; channelName: string; program: { title: string; episodeTitle?: string; synopsis?: string; seriesId?: string; start: number; end: number } }[]
	];
	const [, kind, id] = url.pathname.match(/^\/api\/dvr\/(recordings|rules)(?:\/([^/]+))?$/) ?? [];
	switch (`${req.method} ${kind ? kind + (id ? '/id' : '') : url.pathname}`) {
		case 'GET /api/me': return void json(res, { enabled: true, admin: true, user: { sub: 'api-token', name: 'API token' } });
		case 'GET /api/channels': return void json(res, [{ guideNumber: '5.1', guideName: 'Harbour TV' }, { guideNumber: '7.1', guideName: 'Locked TV', drm: true }, { guideNumber: '9.1', guideName: 'City TV' }]);
		case 'GET /api/guide/search': {
			const words = url.searchParams.get('q')!.toLowerCase().split(/\s+/);
			const found = guide.filter(({ program: p }) => !p?.title || words.every((w) => `${p.title} ${p.episodeTitle ?? ''} ${p.synopsis ?? ''}`.toLowerCase().includes(w)));
			return void json(res, found.length ? found : null);
		}
		case 'GET recordings': return void json(res, url.searchParams.get('status') === 'upcoming' ? home.upcoming : url.searchParams.get('status') === 'library' ? home.recordings : [...home.upcoming, ...home.recordings]);
		case 'GET recordings/id': {
			const r = [...home.upcoming, ...home.recordings].find((r) => r.id === id);
			return void (r ? json(res, r) : no(404, 'no such recording'));
		}
		case 'POST recordings': {
			const g = guide.find((x) => x.channel === sent!.channel && x.program.start === sent!.airing);
			if (!g) return void no(400, `no programme on ${sent!.channel} at that time`);
			const p = g.program;
			const r = { id: `new${home.upcoming.length}`, channel: g.channel, channelName: g.channelName, title: p.title, status: home.dvrTuner ? 'scheduled' : 'conflict', airing: p.start, airingEnd: p.end, end: p.end + 180 };
			home.upcoming.push(r);
			return void json(res, r);
		}
		case 'DELETE recordings/id':
			if (!home.upcoming.some((r) => r.id === id)) throw new Error('This would have deleted a finished recording.');
			home.upcoming = home.upcoming.filter((r) => r.id !== id);
			return void res.writeHead(204).end();
		case 'GET rules': return void json(res, home.passes);
		case 'POST rules': home.passes.push({ id: 'p2', title: sent!.title, seriesId: sent!.seriesId, newOnly: sent!.newOnly }); return void json(res, home.passes.at(-1));
		case 'DELETE rules/id':
			home.passes = home.passes.filter((p) => p.id !== id);
			home.upcoming = home.upcoming.filter((r) => r.ruleId !== id);
			return void res.writeHead(204).end();
	}
	res.writeHead(404, { 'content-type': 'text/plain' }).end('404 page not found');
};

// ---- What was watched.

export const plays = {
	server: 'machine1', old: false,
	history: [
		{ user_id: 501, media_type: 'episode', title: 'Low Tide', full_title: 'Maple Street - Low Tide', grandparent_title: 'Maple Street', parent_media_index: 2, media_index: 4, rating_key: 900, grandparent_rating_key: '201', days: 1, percent_complete: 40 },
		{ user_id: 501, media_type: 'track', title: 'A song', full_title: 'A song', rating_key: 901, days: 2, percent_complete: 100 },
		{ user_id: 501, media_type: 'movie', title: 'The Lighthouse Keeper', full_title: 'The Lighthouse Keeper', rating_key: '101', days: 3, percent_complete: 97 }
	],
	movies: [] as object[], shows: [] as object[],
	/** For Analytics: what else Tautulli says, by the name of the question, and everything that was asked. */
	more: {} as Record<string, unknown>, asked: [] as string[], first: 0, archived: 0
};
const tautulli: Handler = (req, res, url) => {
	const answer = (data: unknown, message: string | null = null, status = 200) => json(res, { response: { result: status === 200 ? 'success' : 'error', message, data } }, status);
	if (control.down.tautulli) return void res.writeHead(500).end();
	if (url.pathname === '/status') return void json(res, { result: 'success', message: 'Ok' });
	if (url.search.includes(KEYS.tautulli) || url.pathname !== '/api/v2') throw new Error('The key belongs in the header.');
	if (plays.old) return void answer({}, 'Parameter apikey is required', 401);
	if (req.headers['x-api-key'] !== KEYS.tautulli) return void answer({}, 'Invalid apikey', 401);
	const q = url.searchParams;
	plays.asked.push(q.get('stat_id') ?? q.get('cmd')!);
	plays.archived += Number(q.get('include_archived') ?? 0);
	const more = plays.more[`${q.get('stat_id') ?? q.get('cmd')} ${q.get('time_range')}`];
	if (more) return void answer(more);
	if (q.get('order_dir') === 'asc') return void answer({ data: [{ date: plays.first || now(), media_type: 'movie', title: 'First' }] });
	switch (q.get('cmd')) {
		case 'get_server_info': return void answer({ pms_identifier: plays.server, pms_name: 'House' });
		case 'get_home_stats': return void answer([{ stat_id: q.get('stat_id'), rows: q.get('stat_id') === 'popular_tv' ? plays.shows : plays.movies }]);
		case 'get_history': {
			const found = plays.history.filter((p) => ['user_id', 'rating_key', 'grandparent_rating_key'].every((f) => !q.get(f) || q.get(f)!.split(',').includes(String((p as Record<string, unknown>)[f]))));
			return void answer({ recordsFiltered: found.length, data: found.slice(0, Number(q.get('length'))).map(({ days, ...p }) => ({ ...p, date: now() - days * 86_400 - 60, ip_address: '203.0.113.9', friendly_name: 'Somebody Else' })) });
		}
	}
	throw new Error(`The app has no business with ${q.get('cmd')}.`);
};

// ---- Apps with an icon. The big ones are PNG headers with a width, which is all that is looked at.

export const png = (width: number) => {
	const b = Buffer.alloc(40);
	b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
	b.writeUInt32BE(width, 16);
	return b;
};
export const site = { asked: [] as string[], down: false };
const apps: Handler = (req, res, url) => {
	site.asked.push(url.pathname);
	if (site.down) return void res.writeHead(500).end();
	const html = (head: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><head>${head}</head>`);
	const picture = (name: string, width: number) => res.writeHead(200, { 'content-type': 'image/png' }).end(control.picture?.(name) ?? png(width));
	switch (url.pathname) {
		case '/photos/': return void html('<link rel="icon" sizes="32x32" href="small.png"><link rel="manifest" href="/photos/app.webmanifest"><link href="touch.png?v=1&amp;x=2" rel="apple-touch-icon"><link rel="icon" href="http://192.168.1.1/router.png">');
		case '/photos/touch.png': return void picture('icon-photos', 180);
		case '/moved/': return void res.writeHead(302, { location: '/moved/home' }).end();
		case '/moved/home': return void html('<link rel=manifest href=app.webmanifest>');
		case '/moved/app.webmanifest': return void json(res, { name: 'Immich', icons: [{ src: 'mask.png', sizes: '512x512', purpose: 'maskable' }, { src: 'big.png', sizes: '192x192' }] });
		case '/moved/big.png': return void picture('icon-cloud', 192);
		case '/tiny/': return void html('<link rel="icon" href="/photos/small.png">');
		case '/photos/small.png': return void picture('icon-tiny', 32);
		// Everything else is behind a sign-in page on another name, which has an icon of its own.
		default: return void res.writeHead(302, { location: `http://localhost:${req.headers.host!.split(':')[1]}/photos/` }).end();
	}
};

const sonarr: Handler = (req, res, url, body) => {
	if (control.down.sonarr) return void res.writeHead(500).end();
	if (url.pathname === '/ping') return void json(res, { status: 'OK' });
	if (req.headers['x-api-key'] !== KEYS.sonarr) return void res.writeHead(401).end();
	if (url.pathname === '/api/v3/system/status') return void json(res, { appName: 'Sonarr', version: '4.0' });
	if (url.pathname === '/api/v3/downloadclient') return void json(res, control.downloadClient ? [{ implementation: 'Sabnzbd', enable: true, fields: [{ name: 'host', value: 'localhost' }, { name: 'port', value: control.downloadClient }, { name: 'useSsl', value: false }, { name: 'urlBase', value: '' }, { name: 'apiKey', value: '********' }] }] : []);
	if (arrWork('sonarr', req, res, url, body)) return;
	if (control.calendarHangs === 'sonarr') return;
	if (control.calendar) return void json(res, control.calendar);
	const ep = (d: number, title: string, tvdbId: number, extra: object = {}) => ({ title: 'The Long Way Round', seasonNumber: 2, episodeNumber: 4, airDateUtc: inDays(d), overview: `What happens in this episode of ${title}.`, series: { title, tvdbId, network: 'Harbour TV' }, ...extra });
	json(res, [ep(0, 'Maple Street', 8204), ep(0, 'Maple Street', 8204, { episodeNumber: 5 }), ep(3, 'Kitchen Rivals', 8201, { finaleType: 'season' }), ep(4, 'Hidden Show', 1), ep(5, 'Little Foxes', 8202, { episodeNumber: 1, seasonNumber: 3 })]);
};
const radarr: Handler = (req, res, url, body) => {
	if (control.down.radarr) return void res.writeHead(500).end();
	if (url.pathname === '/ping') return void json(res, { status: 'OK' });
	if (req.headers['x-api-key'] !== KEYS.radarr) return void res.writeHead(401).end();
	if (url.pathname === '/api/v3/system/status') return void json(res, { appName: 'Radarr', version: '5.0' });
	if (url.pathname === '/api/v3/downloadclient') return void json(res, control.nzbgetClient ? [{ implementation: 'Nzbget', enable: true, fields: [{ name: 'host', value: 'localhost' }, { name: 'port', value: control.nzbgetClient }, { name: 'useSsl', value: false }, { name: 'urlBase' }, { name: 'username', value: 'boss' }, { name: 'password', value: '********' }] }] : []);
	if (arrWork('radarr', req, res, url, body)) return;
	if (control.calendarHangs === 'radarr') return;
	if (control.films) return void json(res, control.films);
	json(res, [{ title: 'Deep Field', tmdbId: 503, digitalRelease: `${new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })}T00:00:00Z`, overview: 'Two astronomers find a light that answers back.', images: [{ coverType: 'poster', remoteUrl: 'https://image.tmdb.org/t/p/original/deep.jpg' }, { coverType: 'fanart', remoteUrl: 'https://image.tmdb.org/t/p/original/deep-wide.jpg' }] }, { title: 'Cinema Only', tmdbId: 6, inCinemas: inDays(2) }]);
};

// ---- Seerr. Like the real one, it acts as its owner when no person is named.

export interface SeerrUser { id: number; email: string; plexUsername: string; displayName: string; username?: string; plexId?: number | null; jellyfinUserId?: string; permissions: number; left: number }
interface Media { id: number; tmdbId: number; mediaType: string; status: number; seasons: { seasonNumber: number; status: number }[]; downloadStatus: object[]; tvdbId?: number; serviceId?: number; externalServiceId?: number }
interface Ask { id: number; status: number; type: string; is4k: boolean; createdAt: string; updatedAt: string; media: Media; seasons: { seasonNumber: number; status: number }[]; requestedBy: SeerrUser; changed?: object }
const soon = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const title = (id: number, mediaType: 'movie' | 'tv', name: string, art: string, extra: object = {}) => ({
	id, mediaType, ...(mediaType === 'movie' ? { title: name, releaseDate: '2025-03-01' } : { name, firstAirDate: '2024-02-01' }), overview: `${name} is made up for testing.`,
	posterPath: `/${art}.jpg`, backdropPath: `/${art}-wide.jpg`, adult: false, voteAverage: 7.2, voteCount: 300, ...extra
});
export const OUTSIDE = [
	title(501, 'movie', 'The Harp Maker', 'harp'), title(502, 'tv', 'Harbourmouth', 'harbour'), title(503, 'movie', 'Hard Water', 'hard'),
	title(504, 'movie', 'Harlan’s Crossing', 'harlan', { releaseDate: soon(30) }), title(9201, 'tv', 'Kitchen Rivals', 'kitchen'), title(9301, 'movie', 'Private Home Video', 'winter'),
	title(505, 'movie', 'Adult Thing', 'x', { adult: true }), title(9101, 'movie', 'The Long Tide', 'longtide'),
	title(601, 'movie', 'Glass Weather', 'harbour', { releaseDate: '2026-05-01' }), title(602, 'movie', 'Old Pier', 'north', { releaseDate: '1994-05-01' }), title(603, 'movie', 'Quiet Engines', 'orbit', { releaseDate: '2025-11-01' }),
	title(604, 'movie', 'Nobody Liked It', 'x', { voteAverage: 4 }), title(605, 'movie', 'Low Orbit', 'orbit', { releaseDate: '2026-02-01' }), title(610, 'tv', 'Ferry Lane', 'ferry', { firstAirDate: '2026-08-01' }), title(611, 'tv', 'Copper Street', 'copper', { firstAirDate: '2025-06-01' })
];
/** What TMDB suggests to people who like a title. 605 is on the server under its name only. */
export const ALIKE: Record<string, number[]> = { 'movie-9101': [602, 9102, 601, 604, 504, 605, 501, 603], 'tv-9201': [611, 9201, 610] };
/** Titles for tests about languages: those out in the world, and what the library's own were made in. */
export const world = { /** What else a search finds, when somebody types exactly this name. */ called: null as null | { name: string; results: object[] }, /** Looks the way TMDB does, for tests about that. */ find: null as null | ((kind: 'movie' | 'tv', query: URLSearchParams) => object[]), /** Somebody's work, by their number. */ credits: {} as Record<number, { name: string; cast: object[]; crew: object[] }>, /** Seerr says it changed the seasons of a request, and didn't. */ keepsSeasons: false as boolean | 'late', /** Nothing can be approved. */ noApproval: false as boolean | 'late', /** How many more are in every cast. */ extras: 0, /** Where every title is streaming. */ streams: [] as object[], /** What TMDB says of a show. The others go on. */ runs: {} as Record<number, string>, /** Where shows are on, by TMDB. */ networks: {} as Record<number, { id: number; name: string; logoPath: string | null }[]>, titles: [] as (typeof OUTSIDE)[number][], library: {} as Record<string, string>, asked: [] as string[], /** What somebody browsed for, with everything it was asked with. */ videos: [{ site: 'YouTube', type: 'Trailer', key: 'abc_123-x' }] as { site: string; type: string; key: string; name?: string }[], browsed: [] as string[] };
export const worldTitle = (id: number, mediaType: 'movie' | 'tv', originalLanguage: string) => title(id, mediaType, `Title ${id}`, 'x', { originalLanguage });
export const seerrState = { /** Whom Seerr can find on the media server, and whom it was asked to take over. */ friends: [] as { id: string; name: string; email: string }[], imports: [] as string[], /** Accounts with a limit of their own there, and how often it was told to look at the library. */ limited: [] as number[], checks: 0, /** Shows that TVDB knows. */ tvdb: {} as Record<number, number>, /** By Rotten Tomatoes, and which ones were asked for. */ scores: {} as Record<string, object>, scored: [] as string[], /** A fifth season of every show that hasn't begun. */ announced: false, jellyfin: null as null | { serverId: string }, sonarr: [] as object[], radarr: [] as object[], session: '', users: [] as SeerrUser[], media: [] as Media[], requests: [] as Ask[], /** Nobody may ask for these. Before Seerr 3 the list had another name. */ blocked: [] as { tmdbId: number; mediaType: string; title?: string; user: SeerrUser; createdAt: string }[], old: false, /** It can't block anything right now. */ jammed: false, next: 1, alike: [] as string[], searches: [] as string[] };
export function resetSeerr() {
	seerrState.users = [
		{ id: 1, email: 'owner@example.com', plexUsername: 'owner', displayName: 'Owner', permissions: 2, left: 99 },
		{ id: 2, email: 'dana@example.com', plexUsername: 'dana', displayName: 'Dana', permissions: 32, left: 2 },
		{ id: 3, email: 'sam.plex@example.com', plexUsername: 'sam&co', displayName: 'Sam', permissions: 32 | 128, left: 9 }
	];
	seerrState.media = [
		{ id: 1, tmdbId: 9201, mediaType: 'tv', status: 4, seasons: [{ seasonNumber: 1, status: 5 }, { seasonNumber: 2, status: 5 }], downloadStatus: [] },
		{ id: 2, tmdbId: 9301, mediaType: 'movie', status: 5, seasons: [], downloadStatus: [] }
	];
	Object.assign(seerrState, { requests: [], blocked: [], old: false, next: 1 });
}
resetSeerr();
const seerr: Handler = (req, res, url, body) => {
	if (control.down.seerr) return void res.writeHead(500).end();
	if (url.pathname === '/api/v1/status') return void json(res, { version: '3.0.0', commitTag: 'local' });
	if (url.pathname === '/api/v1/auth/plex') {
		if ((JSON.parse(body) as { authToken: string }).authToken !== KEYS.plex || !(seerrState.users[0].permissions & 2)) return void json(res, { message: 'Access denied.' }, 403);
		seerrState.session = 'connect.sid=abc';
		return void res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'connect.sid=abc; Path=/; HttpOnly' }).end('{}');
	}
	if (url.pathname === '/api/v1/auth/logout') return void ((seerrState.session = ''), json(res, { status: 'ok' }));
	const settings = url.pathname.match(/^\/api\/v1\/settings\/(main|sonarr|radarr|jellyfin)$/);
	if (settings) {
		const signedIn = seerrState.session !== '' && req.headers.cookie === seerrState.session;
		if (!signedIn && req.headers['x-api-key'] !== KEYS.seerr) return void json(res, { message: 'No.' }, 403);
		return void json(res, settings[1] === 'main' ? { apiKey: KEYS.seerr } : (seerrState[settings[1] as 'sonarr' | 'radarr' | 'jellyfin'] ?? {}));
	}
	if (url.pathname.startsWith('/t/p/w300/')) return void res.writeHead(200, { 'content-type': 'image/png' }).end(LOGO);
	if (url.pathname.startsWith('/t/p/')) return void res.writeHead(200, { 'content-type': 'image/jpeg' }).end(control.picture?.(url.pathname.split('/').pop()!.replace('.jpg', '')) ?? DOT);
	const s = seerrState;
	const named = req.headers['x-api-user'];
	const me = req.headers['x-api-key'] === KEYS.seerr ? s.users.find((u) => u.id === (named ? Number(named) : 1)) : undefined;
	const no = (status: number, message: string) => json(res, { message }, status);
	if (!me) return void no(403, 'You do not have permission to access this endpoint');
	const boss = (me.permissions & 2) !== 0;
	const path = url.pathname.replace('/api/v1', '');
	const info = (t: { id: number; mediaType: string }) => s.media.find((m) => m.tmdbId === t.id && m.mediaType === t.mediaType);
	const withInfo = (t: (typeof OUTSIDE)[number]) => ({ ...t, mediaInfo: info(t) && { ...info(t), requests: s.requests.filter((r) => r.media === info(t)).map(({ media: _, ...r }) => r) } });
	if (path === '/auth/me') return void json(res, me);
	if (path === '/user') return void json(res, { results: s.users });
	if (path === '/settings/jellyfin/users') return void json(res, s.friends.map((f) => ({ id: f.id, username: f.name })));
	const from = path.match(/^\/user\/import-from-(plex|jellyfin)$/)?.[1];
	if (from) {
		const ids = (JSON.parse(body) as Record<string, string[]>)[from === 'plex' ? 'plexIds' : 'jellyfinUserIds'];
		s.imports.push(ids.join());
		const made = s.friends.filter((f) => ids.includes(f.id.replaceAll('-', ''))).map((f) => ({ id: 20 + s.users.length, email: f.email, displayName: f.name, permissions: 32, left: 5, ...(from === 'plex' ? { plexId: Number(f.id), plexUsername: f.name } : { jellyfinUserId: f.id, jellyfinUsername: f.name }) }));
		s.users.push(...(made as never[]));
		return void json(res, from === 'plex' ? { createdUsers: made, refreshedUsers: 2 } : made, 201);
	}
	if (path === '/search/company') {
		s.searches.push(`company:${url.searchParams.get('query')}`);
		const q = url.searchParams.get('query')!.toLowerCase();
		return void json(res, { results: [{ id: 420, name: 'Tidewater Films', logo_path: '/tidewater.png' }, { id: 421, name: 'Tidewater Without A Logo', logo_path: null }, { id: 422, name: 'Harp & Sons', logo_path: '/harp.png' }].filter((c) => c.name.toLowerCase().includes(q)) });
	}
	if (path === '/search') {
		// The real one refuses these too.
		if (/[+!'()*]/.test(url.search)) return void no(400, 'Parameter must be url encoded');
		s.searches.push(url.searchParams.get('query')!);
		const q = url.searchParams.get('query')!.toLowerCase();
		return void json(res, { results: [...OUTSIDE.filter((t) => ((t as { title?: string }).title ?? (t as { name?: string }).name)!.toLowerCase().includes(q)).map(withInfo), { id: 7, mediaType: 'person', name: 'Harry Person' },
			...['Ruth Hallam', 'Ruth Harper', 'Ruthless Nobody'].flatMap((name, i) => (name.toLowerCase().includes(q) ? [{ id: 71 + i * 10, mediaType: 'person', name, adult: false, profilePath: i === 2 ? null : '/ruth.jpg', knownFor: [withInfo(OUTSIDE[0]), withInfo(OUTSIDE[2])] }] : [])),
			...(world.called?.name.toLowerCase() === q ? world.called.results : []),
			// TMDB finds these by another name, and doesn't say by which.
			...(/jade|stone/.test(q) ? [[91, '翡翠玉'], [92, '石頭']] : []).map(([id, name]) => ({ id, mediaType: 'person', name, adult: false, profilePath: '/ruth.jpg', knownFor: [withInfo(OUTSIDE[0])] }))] });
	}
	if (/^\/(discover|movie|tv)\//.test(path)) world.asked.push(path);
	const spoken = path.match(/^\/discover\/(movies|tv)\/language\/(\w+)$/);
	const paged = (list: typeof world.titles) => json(res, { results: list.slice((Number(url.searchParams.get('page')) - 1) * 20).slice(0, 20).map(withInfo) });
	if (spoken) return void paged(world.titles.filter((t) => t.mediaType === (spoken[1] === 'tv' ? 'tv' : 'movie') && (t as { originalLanguage?: string }).originalLanguage === spoken[2]));
	if (path === '/discover/trending' && world.titles.length) return void paged(world.titles);
	if (path === '/discover/trending') return void json(res, { results: [OUTSIDE[1], OUTSIDE[0], OUTSIDE[7], OUTSIDE[2]].map(withInfo) });
	const known = (id: number) => withInfo(OUTSIDE.find((t) => t.id === id)!);
	const [, number, all] = path.match(/^\/person\/(\d+)(\/combined_credits)?$/) ?? [];
	const somebody = world.credits[Number(number)];
	if (somebody) return void json(res, all ? { cast: somebody.cast, crew: somebody.crew } : { id: Number(number), name: somebody.name, adult: false });
	if (path === '/person/71') return void json(res, { id: 71, name: 'Ruth Hallam', birthday: '1984-05-04', deathday: null, knownForDepartment: 'Acting', biography: 'She began on stage.\n\nThen came the sea.', profilePath: '/ruth.jpg', adult: false });
	if (path === '/person/71/combined_credits') return void json(res, {
		cast: [{ ...known(602), character: '' }, { ...known(9201), character: 'Self', episodeCount: 1 }, { ...known(9101), character: 'Ada' }, { ...known(9301), character: 'A secret part' }, { ...known(501), character: 'Ivy', voteCount: 900 }, { ...known(505), character: 'x' }, { ...known(605), character: 'Pilot' }, { ...known(610), character: 'Herself', episodeCount: 40, voteCount: 9000 }, { ...known(503), character: 'Diver' }],
		crew: [{ ...known(602), job: 'Director' }, { ...known(9101), job: 'Producer' }, { ...known(602), job: 'Writer' }]
	});
	if (path === '/person/91') return void json(res, { id: 91, name: '翡翠玉', alsoKnownAs: ['翡翠', 'Yu Feicui', 'Jade Lantern', 'Fei Jade', 'Little Jade'], birthday: '1954-04-07', knownForDepartment: 'Acting', biography: 'Jade Lantern (born Yu Feicui) is an actor.', profilePath: '/ruth.jpg', adult: false });
	if (path === '/person/91/combined_credits') return void json(res, { cast: [{ ...known(501), character: 'Ivy' }], crew: [] });
	if (path === '/person/92') return void json(res, { id: 92, name: '石頭', alsoKnownAs: ['Shi Tou'], adult: false });
	if (path === '/person/79') return void json(res, { id: 79, name: 'Not For Here', adult: true });
	if (path === '/person/79/combined_credits') return void json(res, { cast: [], crew: [] });
	if (path === '/discover/movies/studio/420') return void json(res, { studio: { id: 420, name: 'Tidewater Films', headquarters: 'Porto, Portugal', logoPath: '/tidewater.png' }, results: url.searchParams.get('page') === '1' ? [9301, 503, 9101, 501].map(known) : [] });
	if (path === '/discover/tv/network/49') return void json(res, { network: { id: 49, name: 'Harbour TV', logoPath: null }, results: url.searchParams.get('page') === '1' ? [502, 9201].map(known) : [] });
	const by = path.match(/^\/(movie|tv)\/(\d+)\/recommendations$/);
	if (by) {
		s.alike.push(`${by[1]}-${by[2]}`);
		const like = (t: object) => Number((t as { originalLanguage?: string }).originalLanguage === world.library[`/${by[1]}/${by[2]}`]);
		if (world.titles.length) return void json(res, { results: world.titles.filter((_, i) => i % 4 === Number(by[2]) % 4).sort((a, b) => like(b) - like(a)).map(withInfo) });
		return void json(res, { results: (ALIKE[`${by[1]}-${by[2]}`] ?? []).flatMap((id) => OUTSIDE.find((t) => t.id === id) ?? []).map(withInfo) });
	}
	if (/^\/(genres|watchproviders|languages|settings\/public|search\/keyword|discover\/(movies|tv|genreslider\/\w+))/.test(path)) world.browsed.push(path + decodeURIComponent(url.search));
	if (path === '/genres/movie') return void json(res, [{ id: 28, name: 'Action' }, { id: 18, name: 'Drama' }, { id: 10770, name: 'TV Movie' }]);
	if (path === '/genres/tv') return void json(res, [{ id: 10759, name: 'Action & Adventure' }]);
	if (path === '/discover/genreslider/movie') return void json(res, [{ id: 28, name: 'Action', backdrops: ['/one.jpg', '/two.jpg'] }, { id: 18, name: 'Drama', backdrops: ['/one.jpg', '/two.jpg'] }]);
	if (path === '/discover/genreslider/tv') return void json(res, [{ id: 10759, name: 'Action & Adventure', backdrops: ['/three.jpg'] }]);
	if (path === '/settings/public') return void json(res, { streamingRegion: 'CA', discoverRegion: 'US' });
	if (path === '/watchproviders/regions') return void json(res, [{ iso_3166_1: 'US', english_name: 'United States of America' }, { iso_3166_1: 'CA', english_name: 'Canada' }]);
	if (/^\/watchproviders\/(movies|tv)$/.test(path)) return void json(res, [{ id: 9, name: 'Second Stream', logoPath: '/second.jpg', displayPriority: 5 }, { id: 8, name: 'First Stream', logoPath: '/first.jpg', displayPriority: 1 }]);
	if (path === '/languages') return void json(res, [{ iso_639_1: 'fr', english_name: 'French', name: '' }, { iso_639_1: 'xx', english_name: 'No Language', name: '' }, { iso_639_1: 'en', english_name: 'English', name: '' }]);
	if (path === '/search/keyword') return void json(res, { results: [{ id: 77, name: 'lighthouse' }] });
	if ((path === '/discover/movies' || path === '/discover/tv') && world.find) {
		const some = world.find(path.endsWith('tv') ? 'tv' : 'movie', url.searchParams);
		return void json(res, { totalResults: some.length, results: some.slice((Number(url.searchParams.get('page')) - 1) * 20).slice(0, 20).map((t) => withInfo(t as (typeof OUTSIDE)[number])) });
	}
	if ((path === '/discover/movies' || path === '/discover/tv') && world.titles.length) {
		const some = world.titles.filter((t) => t.mediaType === (path.endsWith('tv') ? 'tv' : 'movie'));
		return void json(res, { totalResults: some.length, results: some.slice((Number(url.searchParams.get('page')) - 1) * 20).slice(0, 20).map(withInfo) });
	}
	if (path === '/discover/movies' || path === '/discover/tv') return void json(res, { results: url.searchParams.get('page') === '1' ? OUTSIDE.filter((t) => t.mediaType === (path.endsWith('tv') ? 'tv' : 'movie') && t.id !== 602).map(withInfo) : [] });
	const scores = path.match(/^\/(movie|tv)\/(\d+)\/ratings$/);
	if (scores) {
		s.scored.push(`${scores[1]}-${scores[2]}`);
		const found = s.scores[`${scores[1]}-${scores[2]}`];
		if (found && 'broken' in found) return void no(500, 'Unable to retrieve series ratings.');
		return void (found ? json(res, found) : no(404, 'Rotten Tomatoes ratings not found.'));
	}
	const part = path.match(/^\/tv\/(\d+)\/season\/(\d+)$/);
	// The last one isn't out yet.
	if (part) return void json(res, { episodes: Array.from({ length: 8 }, (_, i) => ({ episodeNumber: i + 1, name: `Part ${i + 1}`, airDate: i === 7 ? '2099-01-01' : `2024-0${Number(part[2])}-0${i + 1}` })) });
	const one = path.match(/^\/(movie|tv)\/(\d+)$/);
	if (one) {
		const status = one[1] === 'tv' ? { status: world.runs[Number(one[2])] ?? 'Returning Series', ...(world.networks[Number(one[2])] ? { networks: world.networks[Number(one[2])] } : {}) } : {};
		const t = OUTSIDE.find((x) => x.mediaType === one[1] && x.id === Number(one[2]));
		const made = world.library[path];
		// Two of the library are gone from TMDB, the others that a test doesn't name have no language.
		const gone = ['/movie/9106', '/tv/9202'].includes(path);
		if (made || (world.titles.length && !t && !gone)) return void json(res, { ...title(Number(one[2]), one[1] as 'movie', 'In the library', 'x'), ...status, ...(seerrState.tvdb[Number(one[2])] ? { externalIds: { tvdbId: seerrState.tvdb[Number(one[2])] } } : {}), originalLanguage: made, relatedVideos: world.videos, ...(one[1] === 'tv' && !made ? { seasons: [1, 2, 3, 4].map((n) => ({ seasonNumber: n, name: `Season ${n}`, episodeCount: 8, airDate: '2024-01-01' })) } : {}) });
		if (!t) return void no(500, 'Unable to retrieve');
		return void json(res, {
			...withInfo(t), ...status, watchProviders: world.streams, runtime: 104, genres: [{ id: 18, name: 'Drama' }, { id: 35, name: 'Comedy' }], credits: { cast: [{ id: 71, name: 'Ruth Hallam', character: 'Ada', profilePath: '/ruth.jpg' }, { id: 72, name: 'Mara Ellison', character: 'Captain', profilePath: '/mara.jpg' }, { id: 73, name: 'Priya Nair', profilePath: null }, ...Array.from({ length: world.extras }, (_, i) => ({ id: 800 + i, name: `Extra ${i + 1}`, profilePath: null }))], crew: [{ id: 74, name: 'Hanne Beck', job: 'Producer', profilePath: '/hanne.jpg' }, { id: 74, name: 'Hanne Beck', job: 'Director', profilePath: '/hanne.jpg' }, { id: 75, name: 'Oskar Varga', job: 'Editor' }, { id: 76, name: 'Wren Ito', job: 'Producer' }] },
			productionCompanies: [{ id: 420, name: 'Tidewater Films', logoPath: '/tidewater.png' }], ...(t.mediaType === 'tv' ? { createdBy: [{ id: 77, name: 'Joon Santos', profile_path: '/joon.jpg' }], networks: [{ id: 49, name: 'Harbour TV', logoPath: null }] } : {}), ...(t.mediaType === 'tv' ? { externalIds: { imdbId: `tt${t.id}`, ...(s.tvdb[t.id] ? { tvdbId: s.tvdb[t.id] } : {}) } } : { imdbId: `tt${t.id}` }), relatedVideos: world.videos,
			...(t.mediaType === 'tv' ? { numberOfSeasons: s.announced ? 5 : 4, seasons: [0, 1, 2, 3, 4, ...(s.announced ? [5] : [])].map((n) => ({ seasonNumber: n, name: `Season ${n}`, episodeCount: 8, airDate: n === 5 ? '2099-01-01' : '2024-01-01' })) } : {})
		});
	}
	if (path === '/request' && req.method === 'GET') {
		const f = url.searchParams.get('filter');
		const from = Number(url.searchParams.get('skip') ?? 0);
		return void json(res, { results: s.requests.slice(from).filter((r) => (boss || r.requestedBy.id === me.id) && (f !== 'unavailable' || (r.status < 3 && r.media.status !== 5))) });
	}
	if (path === '/request' && req.method === 'POST') {
		const b = JSON.parse(body) as { mediaType: string; mediaId: number; seasons?: number[] };
		const kind = b.mediaType === 'movie' ? 0 : 1;
		if (!(me.permissions & (2 | 32 | [262_144, 524_288][kind]))) return void no(403, 'You do not have permission to make requests.');
		if (info({ id: b.mediaId, mediaType: b.mediaType })?.status === 6) return void no(403, 'This media is blocklisted.');
		if (me.left < 1) return void no(403, 'Movie Quota exceeded.');
		if (b.mediaType === 'movie' && s.requests.some((r) => r.type === 'movie' && r.media.tmdbId === b.mediaId && r.status < 3)) return void no(409, 'Request for this media already exists.');
		me.left--;
		let media = s.media.find((m) => m.tmdbId === b.mediaId && m.mediaType === b.mediaType);
		if (!media) s.media.push((media = { id: s.media.length + 1, tmdbId: b.mediaId, mediaType: b.mediaType, status: 2, seasons: [], downloadStatus: [] }));
		const status = me.permissions & (2 | 16 | 128 | [256, 512][kind]) ? 2 : 1;
		const at = new Date().toISOString();
		const r = { id: s.next++, status, type: b.mediaType, is4k: false, createdAt: at, updatedAt: at, media, seasons: (b.seasons ?? []).map((n) => ({ seasonNumber: n, status })), requestedBy: me };
		s.requests.push(r);
		return void json(res, r, 201);
	}
	const may = path.match(/^\/user\/(\d+)\/settings\/permissions$/);
	if (may) {
		const who = s.users.find((u) => u.id === Number(may[1]));
		if (!boss || !who) return void no(boss ? 404 : 403, 'No.');
		if (req.method === 'POST') {
			if (control.locked || who.id === 1) return void no(403, 'You do not have permission to modify this user');
			who.permissions = (JSON.parse(body) as { permissions: number }).permissions;
		}
		return void json(res, { permissions: who.permissions });
	}
	const quota = path.match(/^\/user\/(\d+)\/quota$/);
	if (quota) return void json(res, { movie: {}, tv: { limit: s.limited.includes(Number(quota[1])) ? 3 : 0, restricted: false } });
	const list = path.match(/^\/(blocklist|blacklist)(?:\/(\d+))?$/);
	if (list && list[1] === (s.old ? 'blacklist' : 'blocklist')) {
		if (!boss) return void no(403, 'You do not have permission to access this endpoint');
		if (req.method === 'POST') {
			const b = JSON.parse(body) as { tmdbId: number; mediaType: string; title?: string; user: number };
			if (s.jammed) return void no(500, 'Something went wrong');
			if (s.blocked.some((x) => x.tmdbId === b.tmdbId && x.mediaType === b.mediaType)) return void no(412, 'Item already blocklisted');
			s.blocked.push({ ...b, user: s.users.find((u) => u.id === b.user)!, createdAt: new Date().toISOString() });
			const m = s.media.find((x) => x.tmdbId === b.tmdbId && x.mediaType === b.mediaType);
			if (m) m.status = 6;
			else s.media.push({ id: 900 + s.media.length, tmdbId: b.tmdbId, mediaType: b.mediaType, status: 6, seasons: [], downloadStatus: [] });
			return void res.writeHead(201).end();
		}
		if (req.method === 'DELETE') {
			const one = s.blocked.find((x) => x.tmdbId === Number(list[2]) && x.mediaType === url.searchParams.get('mediaType'));
			if (!one) return void no(404, 'Not found');
			s.blocked = s.blocked.filter((x) => x !== one);
			// The real one forgets the title with every request for it.
			const m = s.media.find((x) => x.tmdbId === one.tmdbId && x.mediaType === one.mediaType);
			[s.media, s.requests] = [s.media.filter((x) => x !== m), s.requests.filter((r) => r.media !== m)];
			return void res.writeHead(204).end();
		}
		return void json(res, { results: [...s.blocked].reverse() });
	}
	if (path === '/settings/jobs/availability-sync/run') return void (s.checks++, json(res, {}));
	const media = path.match(/^\/media\/(\d+)(\/unknown)?$/);
	if (media) {
		if (!boss) return void no(403, 'You do not have permission to access this endpoint');
		const m = s.media.find((x) => x.id === Number(media[1]));
		if (media[2] && m) m.status = 1;
		// Before Seerr 3.1 this also takes it off the block list.
		else [s.media, s.requests, s.blocked] = [s.media.filter((x) => x !== m), s.requests.filter((r) => r.media !== m), s.blocked.filter((x) => x.tmdbId !== m?.tmdbId || x.mediaType !== m.mediaType)];
		return void (media[2] ? json(res, m) : res.writeHead(204).end());
	}
	const service = path.match(/^\/service\/(radarr|sonarr)(?:\/(\d))?$/);
	if (service) {
		const servers = [{ id: 0, name: '4K', is4k: true, isDefault: true, activeProfileId: 9 }, { id: 1, name: 'Main', is4k: false, isDefault: true, activeProfileId: 4 }];
		return void json(res, service[2] ? { server: servers[Number(service[2])], profiles: service[2] === '1' ? PROFILES : [{ id: 9, name: 'Only 4K' }] } : servers);
	}
	const act = path.match(/^\/request\/(\d+)(?:\/(approve|decline|retry))?$/);
	const r = s.requests.find((x) => x.id === Number(act?.[1]));
	if (!act || !r) return void no(404, 'Request not found.');
	if (req.method === 'DELETE') {
		if (!boss && (r.requestedBy.id !== me.id || r.status !== 1)) return void no(401, 'You do not have permission to delete this request.');
		s.requests = s.requests.filter((x) => x !== r);
		// The real one frees the title and its seasons, unless they are there or somebody else asked for them.
		const on = s.requests.filter((x) => x.media === r.media && x.status !== 3 && x.status !== 5);
		if (!on.length && r.media.status < 4) r.media.status = 1;
		for (const x of r.media.seasons) if (x.status < 4 && r.seasons.some((q) => q.seasonNumber === x.seasonNumber) && !on.some((o) => o.seasons.some((q) => q.seasonNumber === x.seasonNumber))) x.status = 1;
		return void res.writeHead(204).end();
	}
	if (!boss) return void no(403, 'You do not have permission to access this endpoint');
	if (req.method === 'GET') return void json(res, r);
	if (req.method === 'PUT') {
		if (r.status !== 1) return void no(409, 'Only pending requests can be modified.');
		const sent = JSON.parse(body) as { seasons?: number[] };
		r.changed = sent;
		if (r.type === 'tv') {
			if (!sent.seasons?.length) return void no(400, 'Missing seasons. If you want to cancel a series request, use the DELETE method.');
			// The real one leaves out what somebody else asked for, and answers 202 when nothing is left.
			const taken = s.requests.filter((x) => x !== r && x.media === r.media && x.status !== 3 && x.status !== 5).flatMap((x) => x.seasons.map((q) => q.seasonNumber));
			const keep = sent.seasons.filter((n) => !taken.includes(n));
			if (!keep.length || world.keepsSeasons === true) return void json(res, { message: 'No seasons available to request' }, 202);
			r.seasons = keep.map((seasonNumber) => ({ seasonNumber, status: 1 }));
			if (world.keepsSeasons) return void no(500, 'Something went wrong');
		}
		return void json(res, r);
	}
	if (act[2] !== 'retry' && r.status !== 1) return void no(409, 'Only pending requests can be approved or declined.');
	if (act[2] === 'approve' && world.noApproval === true) return void no(500, 'Something went wrong');
	r.status = act[2] === 'decline' ? 3 : 2;
	if (act[2] === 'approve' && world.noApproval) return void no(500, 'Something went wrong');
	json(res, r);
};

function oidc() {
	const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
	const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
	const codes = new Map<string, { person: Persona; nonce: string; challenge: string }>();
	const access = new Map<string, Persona>();
	const refresh = new Map<string, string>();
	const base = (req: IncomingMessage) => `http://${req.headers.host}`;
	const others = new Map<string, Persona>();
	const live = (sub: string) => others.get(sub) ?? (Object.values(PEOPLE).find((p) => p.sub === sub) as Persona);
	const issue = (req: IncomingMessage, person: Persona, nonce?: string) => {
		const at = randomUUID();
		access.set(at, person);
		const body = `${b64({ alg: 'RS256', kid: 'k' })}.${b64({ iss: `${base(req)}/application/o/home/`, aud: 'home', sub: person.sub, iat: now(), exp: now() + 300, ...(nonce ? { nonce } : {}) })}`;
		const out: Record<string, unknown> = { access_token: at, token_type: 'Bearer', expires_in: 300, id_token: `${body}.${createSign('RSA-SHA256').update(body).sign(privateKey, 'base64url')}` };
		if (control.offlineAccess) {
			const rt = randomUUID();
			refresh.set(rt, person.sub);
			out.refresh_token = rt;
		}
		return out;
	};
	const handler: Handler = async (req, res, url, body) => {
		if (control.oidcDelay) await new Promise((done) => setTimeout(done, control.oidcDelay));
		if (control.down.oidc) return void res.writeHead(502).end();
		const b = base(req);
		if (url.pathname === '/application/o/home/.well-known/openid-configuration')
			return void json(res, {
				issuer: `${b}/application/o/home/`, authorization_endpoint: `${b}/authorize`, token_endpoint: `${b}/token`, userinfo_endpoint: `${b}/userinfo`, jwks_uri: `${b}/jwks`,
				response_types_supported: ['code'], id_token_signing_alg_values_supported: ['RS256'], code_challenge_methods_supported: ['S256']
			});
		if (url.pathname === '/jwks') return void json(res, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k', alg: 'RS256', use: 'sig' }] });
		if (url.pathname === '/authorize') {
			const q = url.searchParams;
			control.counts.asked++;
			// As authentik does it: the quiet question gets an answer, and someone without access stays there.
			if (control.atAuthentik === 'out' && q.get('prompt') === 'none') return void res.writeHead(302, { location: `${q.get('redirect_uri')}?error=login_required&state=${q.get('state')}` }).end();
			if (control.atAuthentik !== 'in' && q.get('prompt') !== 'login') return void res.writeHead(200, { 'content-type': 'text/html' }).end(control.atAuthentik === 'out' ? '<h1>authentik: sign in</h1>' : '<h1>authentik: permission denied</h1>');
			const code = randomUUID();
			others.set(control.person.sub, control.person);
			codes.set(code, { person: control.person, nonce: q.get('nonce')!, challenge: q.get('code_challenge')! });
			return void res.writeHead(302, { location: `${q.get('redirect_uri')}?code=${code}&state=${q.get('state')}` }).end();
		}
		if (url.pathname === '/token') {
			const form = new URLSearchParams(body);
			if (form.get('client_secret') !== KEYS.oidc) return void json(res, { error: 'invalid_client' }, 401);
			if (form.get('grant_type') === 'refresh_token') {
				control.counts.refresh++;
				const old = form.get('refresh_token')!;
				const sub = refresh.get(old);
				refresh.delete(old);
				if (!sub || control.disabled.has(sub)) return void json(res, { error: 'invalid_grant' }, 400);
				return void json(res, issue(req, live(sub)));
			}
			const code = codes.get(form.get('code')!);
			codes.delete(form.get('code')!);
			if (!code || createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== code.challenge) return void json(res, { error: 'invalid_grant' }, 400);
			return void json(res, issue(req, code.person, code.nonce));
		}
		if (url.pathname === '/userinfo') {
			const p = access.get((req.headers.authorization ?? '').replace('Bearer ', ''));
			return void (p ? json(res, { ...live(p.sub), email_verified: false }) : res.writeHead(401).end());
		}
		res.writeHead(404).end();
	};
	return handler;
}

export async function startStandIns() {
	const all = await Promise.all([serve(plex), serve(tv), serve(sonarr), serve(radarr), serve(oidc()), serve(seerr), serve(sabnzbd), serve(nzbget), serve(prunerrxt), serve(opendvr), serve(tautulli), serve(apps)]);
	const [p, t, s, r, o, q, d, n, c, v, w, i] = all;
	return { plex: p.url, tv: t.url, sonarr: s.url, radarr: r.url, oidc: o.url, seerr: q.url, sabnzbd: d.url, nzbget: n.url, prunerrxt: c.url, opendvr: v.url, tautulli: w.url, apps: i.url, close: () => all.forEach((x) => x.close()) };
}
