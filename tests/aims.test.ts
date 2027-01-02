import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { arrShelf, movie, show } from './arr-shelf.ts';
import { control, KEYS, PEOPLE, resetSeerr, seerrState, startStandIns } from './stand-ins.ts';

/** Seerr counts every season that is marked in Sonarr and has no files as on its way. What is shown goes by Sonarr and Radarr. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let [movies, shows]: Awaited<ReturnType<typeof arrShelf>>[] = [];
let app: App;
let friend: Visitor;
type Season = [monitored: boolean, have: number, want: number, next?: string, total?: number];
const seasons = (...list: Season[]) => list.map(([monitored, have, want, next, total = 8], i) => ({ seasonNumber: i + 1, monitored, statistics: { episodeFileCount: have, episodeCount: want, totalEpisodeCount: total, ...(next ? { nextAiring: `${next}T12:00:00Z` } : {}) } }));
const off: Season = [false, 0, 0];
/** The show in Sonarr, and the seasons that Seerr counts as on their way. */
function put(monitored: boolean, list: Season[], marked: number[]) {
	shows.titles = [show(31, 'Harbourmouth', 0, 0, { tvdbId: 8502, monitored, seasons: seasons(...list) })];
	seerrState.media.push({ id: 50, tmdbId: 502, tvdbId: 8502, externalServiceId: 31, mediaType: 'tv', status: 3, seasons: [1, 2, 3, 4, 5].map((n) => ({ seasonNumber: n, status: marked.includes(n) ? 3 : 1 })), downloadStatus: [] } as never);
}
async function fresh() {
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	await expect.poll(() => shows.reads).toBeGreaterThan(0);
	await new Promise((r) => setTimeout(r, 300));
}
const page = async (slug = 'tv-502') => (await friend.go(`/title/${slug}`)).html;
/** What the data of the page says about the seasons. */
const rows = (html: string) => [...html.matchAll(/number:(\d+),name:"Season \d+"[^}]*status:\{[^}]*text:"([^"]*)"[^}]*\},canRequest:(true|false)/g)].map((m) => [Number(m[1]), m[2], m[3] === 'true']);

beforeAll(async () => {
	s = await startStandIns();
	movies = await arrShelf('movie', KEYS.radarr, [], []);
	shows = await arrShelf('tv', KEYS.sonarr, [], []);
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const [id, url] of Object.entries({ plex: s.plex, seerr: s.seerr, radarr: movies.url, sonarr: shows.url })) await v.post('/manage?/save', { id, url, key: KEYS[id as 'plex'] });
	control.person = PEOPLE.friend;
	friend = new Visitor(app.url);
	await friend.go('/auth/login?with=authentik');
}, 60_000);
beforeEach(() => {
	resetSeerr();
	seerrState.tvdb = { 502: 8502 };
	shows.asked.length = shows.reads = 0;
	shows.refuse = '';
});
afterAll(async () => {
	resetSeerr();
	seerrState.tvdb = {};
	await app?.stop();
	for (const x of [s, movies, shows]) x?.close();
});

it('says that a show isn’t there when Sonarr doesn’t look for it, and lets people request what Seerr would refuse', async () => {
	// The show is off. Season 4 is still marked without any of its episodes, and season 5 comes later.
	put(false, [off, off, off, [true, 0, 0], [true, 0, 0, '2099-05-13']], [4, 5]);
	shows.episodes = Array.from({ length: 8 }, (_, i) => ({ id: 400 + i, seasonNumber: 4, episodeNumber: i + 1, monitored: false, hasFile: false, episodeFileId: 0, airDateUtc: `2024-04-0${i + 1}T00:00:00Z`, airDate: `2024-04-0${i + 1}` }));
	await fresh();
	const html = await page();
	expect(wordsOf(html)).toContain('Not in the library');
	expect(wordsOf(html)).not.toContain('Looking for episodes');
	expect(rows(html)).toEqual([1, 2, 3, 4].map((n) => [n, 'Not in the library', true]));
	expect((await friend.go('/search?q=harb')).html).toMatch(/key:"tv-502"[^]*?state:"none"/);
	// Season 4 goes past Seerr, without the episode that isn't out yet, and the others go to Seerr.
	expect((await friend.post('/title/tv-502?/request', { title: 'tv-502', season: ['3', '4'] })).status).toBe(200);
	expect(seerrState.requests.map((r) => r.seasons.map((x) => x.seasonNumber))).toEqual([[3]]);
	const asked = wordsOf((await friend.go('/requests?show=mine')).html);
	expect(asked).toMatch(/Season 4, 7 episodes/);
	expect(rows(await page()).find(([n]) => n === 3)![2]).toBe(false);
	expect((await friend.post('/requests?/cancel', { id: '-1' })).status).toBe(200);
}, 30_000);

it('names the season that is still to come, and offers the older ones', async () => {
	put(true, [off, off, off, off, [true, 0, 0, '', 1]], [5]);
	await fresh();
	expect(wordsOf(await page())).toContain('Season 5 isn’t out yet');
	// On a badge that stands out.
	expect(await page()).toMatch(/class="line warm pop[^"]*"/);
	expect(rows(await page()).every(([, text, can]) => text === 'Not in the library' && can)).toBe(true);
	resetSeerr();
	put(true, [off, off, off, off, [true, 0, 0, '2099-05-13']], [5]);
	await fresh();
	expect(wordsOf(await page())).toContain('Season 5 comes out May 13, 2099');
}, 30_000);

it('still says that it’s looking when Sonarr is, also while Sonarr is away', async () => {
	put(true, [[true, 0, 8], off, off, off], [1]);
	await fresh();
	expect(wordsOf(await page())).toContain('Approved. Looking for episodes');
	expect(rows(await page())[0]).toEqual([1, 'Approved', false]);
	resetSeerr();
	put(false, [[true, 0, 0], off, off, off], [1]);
	await fresh();
	expect(wordsOf(await page())).not.toContain('Looking for episodes');
	const key = shows.titles;
	shows.close();
	expect(wordsOf(await page())).not.toContain('Looking for episodes');
	shows = await arrShelf('tv', KEYS.sonarr, key, []);
}, 30_000);

it('doesn’t claim that an approved request is being looked for when it isn’t', async () => {
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage?/save', { id: 'sonarr', url: shows.url, key: KEYS.sonarr });
	put(false, [[true, 0, 0], off, off, off], [1]);
	const at = (ago: number) => new Date(Date.now() - ago).toISOString();
	const ask = (ago: number) => (seerrState.requests = [{ id: 1, status: 2, type: 'tv', is4k: false, createdAt: at(ago), updatedAt: at(ago), media: seerrState.media.at(-1)!, seasons: [{ seasonNumber: 1, status: 2 }], requestedBy: seerrState.users[1] }] as never);
	ask(86_400_000);
	await fresh();
	expect(wordsOf(await page())).toContain('Approved, but nothing is looking for it now');
	// Right after it was approved, Sonarr may not know yet.
	ask(1000);
	await fresh();
	expect(wordsOf(await page())).toContain('Approved. Looking for episodes');
}, 30_000);

it('does the same for movies with Radarr', async () => {
	const film = (monitored: boolean) => {
		movies.titles = [movie(7, 'The Harp Maker', { tmdbId: 501, hasFile: false, monitored })];
		seerrState.media.push({ id: 60, tmdbId: 501, externalServiceId: 7, mediaType: 'movie', status: 3, seasons: [], downloadStatus: [] } as never);
	};
	film(true);
	await fresh();
	expect(wordsOf(await page('movie-501'))).toContain('Approved. Looking for a copy');
	resetSeerr();
	film(false);
	await fresh();
	expect(wordsOf(await page('movie-501'))).toContain('Not in the library');
	expect((await friend.post('/title/movie-501?/request', { title: 'movie-501' })).status).toBe(200);
	expect(seerrState.requests).toHaveLength(1);
}, 30_000);
