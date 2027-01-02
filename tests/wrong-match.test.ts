import { Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, LIBRARY, OUTSIDE, PEOPLE, seerrState, startStandIns, world, type Persona } from './stand-ins.ts';

/** Titles that Plex took for another one, and when it may say that something isn't shared with someone. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
let friend: Visitor;
const emit = Server.prototype.emit;
const GB = 1e9;
let lists = 0;
let away = false;
/** Like the real thing, Radarr and Plex see the disk under different paths. */
const inRadarr = (tmdbId: number, name: string, size = GB) => ({ id: tmdbId, title: name, tmdbId, imdbId: `tt${tmdbId}`, status: 'released', hasFile: true, movieFile: { path: `/movies/${name}/${name}.mkv`, size } });
const LIST = [inRadarr(501, 'The Harp Maker (2026)'), inRadarr(503, 'Hard Water (2025)'), inRadarr(601, 'Glass Weather (2026)', 3 * GB), inRadarr(9101, 'The Long Tide (2026)')];
const inPlex = (ratingKey: string, title: string, tmdb: number, file: string, size = GB, more: string[] = []) => ({
	...LIBRARY['1'].items[0], ratingKey, title, Guid: [{ id: `imdb://tt${tmdb}` }, { id: `tmdb://${tmdb}` }], Media: [file, ...more].map((f) => ({ Part: [{ file: f, size }] }))
});
const as = async (p: Persona) => {
	control.person = p;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
const added = [LIBRARY['1'].items.length, LIBRARY['3'].items.length];

beforeAll(async () => {
	s = await startStandIns();
	const port = new URL(s.radarr).port;
	Server.prototype.emit = function (this: Server, name: string, ...rest: unknown[]) {
		const [req, res] = rest as [IncomingMessage, ServerResponse];
		if (name === 'request' && req.headers.host?.endsWith(`:${port}`) && /^\/api\/v3\/movie$/.test(req.url!)) {
			lists++;
			if (away) return void res.writeHead(503).end() as never;
			res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(LIST));
			return true as never;
		}
		return emit.call(this, name, ...rest) as never;
	} as typeof emit;
	LIBRARY['1'].items.push(
		inPlex('120', 'The Harp Maker', 7001, 'D:\\Films\\The Harp Maker (2026)\\The Harp Maker (2026).mkv'),
		// The same name of a file, but another file.
		inPlex('121', 'Glass Weather', 7003, '/data/Glass Weather (2026)/Glass Weather (2026).mkv', 2 * GB),
		// Two movies that Plex took for one. Its own number is right for one of them.
		inPlex('122', 'The Long Tide', 9101, '/data/The Long Tide (2026)/The Long Tide (2026).mkv', GB, ['/data/The Harp Maker (2026)/The Harp Maker (2026).mkv'])
	);
	// Somebody put Winter Harbour there by hand, so Radarr doesn't have it. Plex took the file of Hard Water for a second copy of it.
	LIBRARY['1'].items.push(inPlex('123', 'Winter Harbour', 602, '/data/Winter Harbour (2020)/Winter Harbour (2020).mkv', GB, ['/data/Hard Water (2025)/Hard Water (2025).mkv']));
	LIBRARY['3'].items.push(inPlex('320', 'Hard Water', 7002, '/private/Hard Water (2025)/Hard Water (2025).mkv'));
	for (const [i, tmdbId] of [501, 503, 601, 603].entries()) seerrState.media.push({ id: 80 + i, tmdbId, mediaType: 'movie', status: 5, seasons: [], downloadStatus: [] });
	world.titles = OUTSIDE.filter((t) => t.mediaType === 'movie' && !t.adult) as never;
	app = await new App({ PLEX_TV_URL: s.tv }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	await owner.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['radarr', 'seerr', 'plex'] as const) await owner.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	friend = await as(PEOPLE.friend);
}, 60_000);
afterAll(async () => {
	Server.prototype.emit = emit;
	LIBRARY['1'].items.length = added[0];
	LIBRARY['3'].items.length = added[1];
	Object.assign(world, { titles: [], library: {}, asked: [], browsed: [], runs: {} });
	await app?.stop();
	s?.close();
});
const page = async (v: Visitor, id: number) => wordsOf((await v.go(`/title/movie-${id}`)).html);

it('knows a movie by its file when Plex took it for another one', async () => {
	await expect.poll(() => page(owner, 501), { timeout: 10_000 }).toContain('Play');
	for (const v of [owner, friend]) expect(await page(v, 501)).not.toMatch(/Not shared|Downloaded/);
	expect(lists).toBe(1);
});

it('says that it isn’t shared only to whom it isn’t', async () => {
	// It is in the private library, and under the wrong number there.
	expect(await page(friend, 503)).toContain('Not shared with you');
	expect(await page(owner, 503)).toContain('Play');
	expect(await page(friend, 9301)).toContain('Not shared with you');
	expect((await friend.go('/search?q=hard+water')).html).not.toContain('/title/320');
});

it('doesn’t call it shared or not when it isn’t in Plex, or when only the name is the same', async () => {
	for (const v of [owner, friend]) for (const id of [601, 603]) expect(await page(v, id), String(id)).toContain('Downloaded, but not in Plex yet');
});

it('leaves a title alone that holds several movies, when its own number is one of them', async () => {
	const { html } = await owner.go('/title/movie-9101');
	expect(wordsOf(html)).toContain('The Long Tide');
	expect(wordsOf((await owner.go('/title/122')).html)).toContain('The Long Tide');
});

it('doesn’t take a movie away that Radarr doesn’t know, because of another file in it', async () => {
	expect(await page(owner, 602)).toContain('Play');
	expect(wordsOf((await owner.go('/title/movie-503')).html)).not.toContain('Winter Harbour');
});

it('still knows it after a restart while Radarr is away, until Plex says something else', async () => {
	away = true;
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	await expect.poll(async () => (await owner.go('/title/120')).status).toBe(200);
	const before = lists;
	await owner.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
	await expect.poll(() => page(owner, 501), { timeout: 10_000 }).toContain('Play');
	expect(before).toBeGreaterThan(1);
	// Somebody matched it to another movie in Plex since then.
	LIBRARY['1'].items.find((i) => i.ratingKey === '120')!.Guid = [{ id: 'tmdb://7009' }];
	await owner.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
	await expect.poll(() => page(owner, 501), { timeout: 10_000 }).toContain('Downloaded, but not in Plex yet');
});
