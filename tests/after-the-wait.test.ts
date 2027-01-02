import { existsSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App, shows, Visitor, visible } from './app.ts';
import { control, KEYS, PEOPLE, plays, seerrState, startStandIns, world } from './stand-ins.ts';

/** Leaving out what somebody watched, while Plex or Tautulli is slow or away. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let friend: Visitor;
let boss: Visitor;
const usual = plays.history;
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
const as = async (person: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
const titles = (html: string) => [...visible(html).matchAll(/href="\/title\/([\w-]+)" aria-haspopup/g)].map((m) => m[1]);
const [COMEDY, ROMANCE, HORROR, CRIME] = [35, 10749, 27, 80];
const now = new Date().getFullYear();
interface Made { id: number; mediaType: 'movie' | 'tv'; genreIds: number[]; popularity: number; date: string; runs?: boolean; by?: number; voteAverage: number; voteCount: number; originalLanguage: string }
const made = (id: number, mediaType: 'movie' | 'tv', genreIds: number[], age: number, more: Partial<Made> = {}) => {
	const date = `${now - age}-01-02`;
	return { id, mediaType, title: `Title ${id}`, name: `Title ${id}`, releaseDate: date, firstAirDate: date, date, genreIds, popularity: 1000 - id, overview: '', posterPath: '/x.jpg', adult: false, voteAverage: 7, voteCount: 300, originalLanguage: 'en', ...more, ...(more.date ? { releaseDate: more.date, firstAirDate: more.date } : {}) };
};
let all: ReturnType<typeof made>[] = [];
/** The way TMDB looks: a comma is for all of them, and a bar for any. */
const find = (kind: 'movie' | 'tv', q: URLSearchParams) => {
	const fits = (name: string, has: (string | number)[]) => {
		const wanted = q.get(name) ?? '';
		if (!wanted) return true;
		return wanted.includes(',') ? wanted.split(',').every((w) => has.map(String).includes(w)) : wanted.split('|').some((w) => has.map(String).includes(w));
	};
	const [from, to] = [q.get('firstAirDateGte') ?? q.get('primaryReleaseDateGte') ?? '', q.get('firstAirDateLte') ?? q.get('primaryReleaseDateLte') ?? '9'];
	return all.filter((t) => t.mediaType === kind && fits('genre', t.genreIds) && fits('status', [(t as Partial<Made>).runs ? 0 : 3]) && fits(kind === 'tv' ? 'network' : 'studio', [(t as Partial<Made>).by ?? 0]) && t.date >= from && t.date <= to && t.voteAverage >= Number(q.get('voteAverageGte') ?? 0))
		.sort((a, b) => (q.get('sortBy')?.includes('date') ? b.date.localeCompare(a.date) : b.popularity - a.popularity));
};
/** What Seerr found is kept for an hour. */
const fresh = async () => { await app.stop(); await app.start({ LOCAL_LOGIN: 'true' }); };
const asked = (kind = 'movies') => world.browsed.filter((b) => b.startsWith(`/discover/${kind}?`)).map((b) => new URL(b, 'http://x').searchParams);

beforeAll(async () => {
	s = await startStandIns();
	seerrState.requests = [];
	world.find = find;
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const [id, url] of Object.entries({ plex: s.plex, seerr: s.seerr, tautulli: s.tautulli })) await v.post('/manage?/save', { id, url, key: KEYS[id as 'plex'] });
	friend = await as(PEOPLE.friend);
	boss = await as(PEOPLE.admin);
}, 60_000);
beforeEach(() => void (world.browsed = []));
afterAll(async () => {
	Object.assign(world, { find: null, credits: {}, browsed: [] });
	plays.history = usual;
	await app?.stop();
	s?.close();
});

/** Passes everything on to a stand-in, until it hangs. */
const gate = (to: string, only: RegExp) => {
	const g = { hangs: false, slow: 0, now: 0, most: 0, no: null as null | RegExp, asked: [] as string[], url: '', close: () => void server.close() };
	const server = createServer((req, res) => {
		if (only.test(req.url!)) {
			g.asked.push(req.url!);
			g.most = Math.max(g.most, ++g.now); res.on('close', () => g.now--);
			if (g.no?.test(req.url!)) return void res.writeHead(404).end();
			if (g.hangs) return;
		}
		setTimeout(() => req.pipe(request(to + req.url!.replace(/70\d{3}(?=.allLeaves)/, '201'), { method: req.method, headers: req.headers }, (r) => (res.writeHead(r.statusCode!, r.headers), r.pipe(res))).on("error", () => res.destroy())), only.test(req.url!) ? g.slow : 0);
	});
	return new Promise<typeof g>((go) => server.listen(0, '127.0.0.1', () => ((g.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`), go(g))));
};
const connect = async (id: 'plex' | 'tautulli', url: string) => {
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	return v.post('/manage?/save', { id, url, key: KEYS[id] });
};
const took = async (work: () => Promise<unknown>) => { const t = Date.now(); await work(); return Date.now() - t; };


const addShows = (n: number) => { const d = new DatabaseSync(`${app.config}/home.db`, { timeout: 5000 }); const row = d.prepare("SELECT * FROM items WHERE key = '201'").get() as Record<string, string>; const columns = Object.keys(row); const add = d.prepare(`INSERT OR IGNORE INTO items (${columns.join()}) VALUES (${columns.map(() => '?').join()})`); for (let i = 0; i < n; i++) add.run(...columns.map((c) => ({ ...row, key: String(70_000 + i), guids: `tmdb://${5000 + i}`, title: `Title ${5000 + i}` })[c] ?? null)); d.close(); };
const ep = (user_id: number, key: string, season = 1, n = 1) => ({ user_id, days: 2, percent_complete: 99, watched_status: 1, title: 'x', full_title: 'x', rating_key: 1, media_type: 'episode', grandparent_rating_key: key, parent_media_index: season, media_index: n });
const whole = (u: number, key: string) => [...Array.from({ length: 8 }, (_, i) => ep(u, key, 1, i + 1)), ep(u, key, 2, 1), ep(u, key, 2, 2)];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

it('asks Plex about four shows at a time, also when it is slow or hangs', { timeout: 100_000 }, async () => {
	const g = await gate(s.plex, /allLeaves/); await connect('plex', g.url); await fresh(); await wait(4000); addShows(200);
	all = Array.from({ length: 1200 }, (_, i) => made(5000 + i, 'tv', [COMEDY], 1));
	plays.history = Array.from({ length: 200 }, (_, i) => ep(5, String(70_000 + i))) as never;
	g.slow = 700;
	await friend.go('/browse/popular?kind=tv&where=unseen&page=5');
	const most = g.most;
	await connect('plex', s.plex);
	// 88: once the six seconds are over, the rest is asked all at once.
	expect(most).toBeLessThanOrEqual(8);
});
it('doesn’t stop for somebody else when one show can’t be looked up', { timeout: 100_000 }, async () => {
	const g = await gate(s.plex, /allLeaves/); await connect('plex', g.url); await fresh(); await wait(4000); g.no = /70000/;
	control.person = { ...PEOPLE.family, email: 'sam.plex@example.com' };
	const sam = new Visitor(app.url);
	await sam.go('/auth/login?with=authentik');
	all = [made(5000, 'tv', [COMEDY], 1), made(5001, 'tv', [COMEDY], 1)];
	// Sam began a show that Plex doesn't have anymore, and the friend finished another one.
	plays.history = [ep(6, '70000'), ...whole(5, '70001')] as never;
	await fresh(); await wait(3000); addShows(2);
	const at = '/browse/popular?kind=tv&where=unseen&score=1-10';
	await sam.go(at);
	const list = titles((await friend.go(at)).html);
	await connect('plex', s.plex);
	expect(list).toEqual(['70000']);
});
it('fills the row on Home again once Tautulli answers', { timeout: 200_000 }, async () => {
	all = Array.from({ length: 300 }, (_, i) => made(5000 + i, 'movie', [COMEDY], 1));
	const d = () => { const d = new DatabaseSync(`${app.config}/home.db`, { timeout: 5000 }); const row = d.prepare("SELECT * FROM items WHERE key = '101'").get() as Record<string, string>; const c = Object.keys(row); for (let i = 0; i < 58; i++) d.prepare(`INSERT OR IGNORE INTO items (${c.join()}) VALUES (${c.map(() => '?').join()})`).run(...c.map((x) => ({ ...row, key: String(80_000 + i), guids: `tmdb://${5000 + i}` })[x] ?? null)); d.close(); };
	plays.history = Array.from({ length: 58 }, (_, i) => ({ user_id: 5, days: 2, percent_complete: 99, watched_status: 1, title: 'x', full_title: 'x', rating_key: String(80_000 + i), media_type: 'movie' })) as never;
	const g = await gate(s.tautulli, /get_history/); await connect('tautulli', g.url); 
	await friend.post('/browse/popular?/save', { name: 'Fresh', query: 'kind=movie&score=1-10&where=unseen' });
	const id = (await friend.go('/browse/popular')).html.match(/fav=(\d+)"[^>]*>Fresh</)![1]; await friend.post('/settings/home?/order', { order: `fav${id}.m`, for: 'me' });
	const row = async () => { const { html } = await friend.go('/'); const at = html.match(/name:"Fresh",[^}]*?cards:[^(}]*\((\d+)\)/)?.[1]; const r = html.slice(html.search(new RegExp(`resolve\\(${at}\\b`))).split('</script>')[0]; return new Set(r.match(/key:"[^"]+"/g) ?? []).size; };
	await fresh(); await wait(3000); d();
	g.hangs = true;
	await row();
	g.hangs = false;
	await wait(76_000);
	const many = await row();
	await connect('tautulli', s.tautulli);
	// 2 of 16, for up to an hour: the titles were kept while nobody knew what was watched, and 58 of those 60 were.
	expect(many).toBe(16);
});
