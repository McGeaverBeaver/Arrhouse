import { Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, OUTSIDE, seerrState, startStandIns, world } from './stand-ins.ts';

/** What stands under a poster: an icon of the server for what is there, and words that say what really happens for what isn't. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
const emit = Server.prototype.emit;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
/** Radarr's list: one that is only in cinemas, one that can be had, one that is out in both. */
const LIST = [
	{ id: 1, title: 'A', tmdbId: 501, status: 'inCinemas', isAvailable: false, hasFile: false },
	{ id: 2, title: 'B', tmdbId: 503, status: 'released', isAvailable: true, hasFile: false },
	{ id: 3, title: 'C', tmdbId: 603, status: 'inCinemas', isAvailable: true, hasFile: false }
];
let lists = 0;
let icons = 0;
let keys = 0;
const connect = (id: 'plex' | 'radarr' | 'seerr') => owner.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
/** One title of the full page, as it was sent: from its link to the next one. */
const card = (html: string, id: number) => {
	const from = html.indexOf(`href="/title/movie-${id}"`);
	return html.slice(from, html.indexOf('</li>', from));
};

beforeAll(async () => {
	s = await startStandIns();
	const port = new URL(s.radarr).port;
	Server.prototype.emit = function (this: Server, name: string, ...rest: unknown[]) {
		const [req, res] = rest as [IncomingMessage, ServerResponse];
		if (name === 'request' && req.url === '/web/favicon.ico') {
			icons++;
			if (req.headers['x-plex-token'] || /token/i.test(req.url)) keys++;
			res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
			return true as never;
		}
		if (name === 'request' && req.headers.host?.endsWith(`:${port}`) && /^\/api\/v3\/movie$/.test(req.url!)) {
			lists++;
			res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(LIST));
			return true as never;
		}
		return emit.call(this, name, ...rest) as never;
	} as typeof emit;
	control.calendar = [];
	// Four that were approved, and one that somebody added in Radarr, without a request.
	const media = [501, 503, 504, 603, 601].map((tmdbId, i) => ({ id: 70 + i, tmdbId, mediaType: 'movie' as const, status: 3, seasons: [], downloadStatus: tmdbId === 603 ? [{ size: 100, sizeLeft: 60, status: 'downloading' }] : [] }));
	seerrState.media.push(...(media as never[]));
	const at = new Date().toISOString();
	seerrState.requests = media.slice(0, 4).map((m, i) => ({ id: 70 + i, status: 2, type: 'movie', is4k: false, createdAt: at, updatedAt: at, media: m, seasons: [], requestedBy: seerrState.users[1] })) as never;
	world.titles = OUTSIDE.filter((t) => t.mediaType === 'movie' && !t.adult) as never;
	app = await new App({ PLEX_TV_URL: s.tv }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	for (const id of ['plex', 'seerr', 'radarr'] as const) await connect(id);
}, 60_000);
afterAll(async () => {
	Server.prototype.emit = emit;
	Object.assign(world, { titles: [], library: {}, asked: [], browsed: [], runs: {} });
	control.calendar = null;
	await app?.stop();
	s?.close();
});

it('takes the icon from the connected server, without its key, and never sends a browser there', async () => {
	await expect.poll(async () => (await owner.go('/')).html.includes('/img/server?v=')).toBe(true);
	const { html } = await owner.go('/');
	expect(html).not.toContain('/web/favicon.ico');
	const at = html.match(/\/img\/server\?v=\w+/)![0];
	const r = await owner.go(at);
	expect(r.status).toBe(200);
	expect(r.headers.get('content-type')).toMatch(/^image\//);
	expect([icons, keys]).toEqual([1, 0]);
});

it('says what really happens, and has no buttons under the posters', async () => {
	const look = async () => (await owner.go('/browse/popular?kind=movie')).html;
	await expect.poll(async () => wordsOf(card(await look(), 501)), { timeout: 10_000 }).toContain('In cinemas');
	const html = await look();
	expect(wordsOf(card(html, 503))).toContain('Added');
	expect(wordsOf(card(html, 603))).toContain('Downloading');
	expect(wordsOf(card(html, 601))).toContain('Added');
	expect(wordsOf(card(html, 504))).toContain('Not out yet');
	for (const id of [501, 503, 602]) expect(wordsOf(card(html, id))).not.toMatch(/On its way|Choose seasons|Request/);
	expect(wordsOf((await owner.go('/title/movie-501')).html)).toContain('only in cinemas so far');
	// Looking often doesn't ask Radarr often.
	expect(lists).toBe(1);
});

it.for(['queued', 'paused', 'delay', 'downloadClientUnavailable'])('doesn’t say Downloading while Radarr’s queue says %s', async (status) => {
	const media = seerrState.media.find((m) => m.tmdbId === 603)!;
	const say = async (list: object[]) => {
		(media as { downloadStatus: object[] }).downloadStatus = list;
		await connect('seerr');
		return wordsOf(card((await owner.go('/browse/popular?kind=movie')).html, 603));
	};
	expect(await say([{ size: 100, sizeLeft: 100, status }])).toContain('Added');
	expect(wordsOf((await owner.go('/requests')).html)).toContain('Approved. Waiting to download');
	// As soon as one part of it comes in, it does.
	expect(await say([{ size: 100, sizeLeft: 100, status }, { size: 100, sizeLeft: 60, status: 'downloading' }])).toContain('Downloading');
});
