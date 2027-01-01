import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, resetShelf, resetWork, seerrState, shelf, startStandIns, work, type Persona } from './stand-ins.ts';

/** Two cancels at the same moment. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
let friend: Visitor;
const slow: Server[] = [];
/** Sonarr and Radarr as they are, only with the time a real one takes to answer. */
const slower = async (to: string) => {
	const server = createServer((req, res) => {
		const on = request(to + req.url, { method: req.method, headers: req.headers }, (r) => {
			res.writeHead(r.statusCode!, r.headers);
			r.pipe(res);
		});
		setTimeout(() => req.pipe(on), 60);
	});
	await new Promise<void>((go) => server.listen(0, '127.0.0.1', go));
	slow.push(server);
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};
const as = async (p: Persona) => {
	control.person = p;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
beforeAll(async () => {
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	await owner.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'seerr', 'sonarr', 'radarr', 'sabnzbd'] as const) await owner.post('/manage?/save', { id, url: id === 'sonarr' || id === 'radarr' ? await slower(s[id]) : s[id], key: KEYS[id] });
	friend = await as(PEOPLE.friend);
}, 60_000);
afterAll(async () => {
	await app?.stop();
	s?.close();
	for (const x of slow) x.close();
});
beforeEach(() => (resetSeerr(), resetShelf(), resetWork(), (seerrState.limited = []), (seerrState.checks = 0), void (control.down.sonarr = control.down.radarr = false)));

type Made = (typeof seerrState.requests)[number];
/** A request the way Seerr has it, on a title that isn't there otherwise. */
function asked(type: 'movie' | 'tv', tmdbId: number, by: number, status: number, seasons: number[] = [], more: object = {}): Made {
	let media = seerrState.media.find((m) => m.tmdbId === tmdbId && m.mediaType === type);
	if (!media) seerrState.media.push((media = { id: seerrState.media.length + 1, tmdbId, mediaType: type, status: status === 1 ? 2 : 3, seasons: [], downloadStatus: [] }));
	Object.assign(media, more);
	for (const seasonNumber of seasons) if (!media.seasons.some((x) => x.seasonNumber === seasonNumber)) media.seasons.push({ seasonNumber, status: 3 });
	const at = new Date(Date.now() - 3_600_000).toISOString();
	const r = { id: seerrState.next++, status, type, is4k: false, createdAt: at, updatedAt: at, media, seasons: seasons.map((seasonNumber) => ({ seasonNumber, status })), requestedBy: seerrState.users.find((u) => u.id === by)! };
	seerrState.requests.push(r);
	return r;
}
/** Seerr is read again. */
const reload = () => owner.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
const left = () => seerrState.requests.map((r) => r.id);
const pause = (ms: number) => new Promise((go) => setTimeout(go, ms));

it.for([0, 20, 50, 100])('doesn’t look for a movie anymore without its request, %i ms apart', async (gap) => {
	Object.assign(shelf.movie, { tmdbId: 501, hasFile: false, movieFile: undefined, monitored: true });
	work.rows.radarr[0].movieId = 31;
	const r = asked('movie', 501, 2, 2);
	await reload();
	const first = friend.post('/requests?/cancel', { id: String(r.id) });
	await pause(gap);
	await Promise.all([first, friend.post('/requests?/cancel', { id: String(r.id) })]);
	// Either it is cancelled, or it goes on. Not the movie without the request.
	expect(shelf.movie.monitored).toBe(left().includes(r.id));
});

it.for([0, 50, 100])('cancels two seasons one after the other, %i ms apart', async (gap) => {
	seerrState.media[0].seasons = [];
	work.rows.sonarr = [];
	const [two, three] = [asked('tv', 9201, 2, 2, [1], { tvdbId: 8201 }), asked('tv', 9201, 2, 2, [2])];
	await reload();
	const first = friend.post('/requests?/cancel', { id: String(two.id) });
	await pause(gap);
	await Promise.all([first, friend.post('/requests?/cancel', { id: String(three.id) })]);
	for (const [r, n] of [[two, 1], [three, 2]] as const) expect(shelf.show.seasons.find((x) => x.seasonNumber === n)!.monitored, `season ${n}`).toBe(left().includes(r.id));
});
