import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, plays, resetSeerr, seerrState, startStandIns } from './stand-ins.ts';

/** A finished request leaves the Home of the person who asked once they have watched it. */
let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
const before = plays.history;
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

beforeAll(async () => {
	services = await startStandIns();
	app = await new App({ PLEX_TV_URL: services.tv, TMDB_IMAGE_URL: services.seerr }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'seerr', 'tautulli'] as const) await local.post('/manage?/save', { id, url: services[id], key: KEYS[id] });
	await friend();
}, 60_000);
afterAll(async () => {
	plays.history = before;
	control.down.tautulli = false;
	await app.stop();
	services.close();
});
beforeEach(() => {
	resetSeerr();
	plays.history = [];
});

async function friend() {
	control.person = PEOPLE.friend;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
}
/** Asked ten hours ago by Dana, and here since an hour. */
function ask(type: 'movie' | 'tv', tmdbId: number, seasons: number[] = []) {
	const media = { id: 50, tmdbId, mediaType: type, status: 5, seasons: seasons.map((n) => ({ seasonNumber: n, status: 5 })), downloadStatus: [] };
	seerrState.requests = [{ id: seerrState.next++, status: 5, type, is4k: false, createdAt: ago(10), updatedAt: ago(1), media, seasons: seasons.map((n) => ({ seasonNumber: n, status: 5 })), requestedBy: seerrState.users[1] }] as unknown as typeof seerrState.requests;
}
const play = (more: object) => ({ user_id: 5, title: 'x', full_title: 'x', days: 0, percent_complete: 95, watched_status: 1, ...more }) as unknown as (typeof plays.history)[number];
const episode = (season: number, number: number, more: object = {}) => play({ media_type: 'episode', parent_media_index: season, media_index: number, grandparent_rating_key: '201', ...more });
/** What Home and the list of requests show after the next look, which is also what a start does. */
async function shown(row = true) {
	await app.stop();
	await app.start();
	const v = await friend();
	await expect.poll(async () => (await v.go('/')).html.includes('Your requests'), { timeout: 5000 }).toBe(row);
	// It stays that way.
	await new Promise((done) => setTimeout(done, 400));
	expect((await v.go('/')).html.includes('Your requests')).toBe(row);
	return v;
}

it('takes a movie away once it was watched to the end, by the person who asked', async () => {
	ask('movie', 9101);
	await shown();
	plays.history = [play({ media_type: 'movie', rating_key: '101', percent_complete: 60, watched_status: 0.5 })];
	await shown();
	plays.history = [play({ media_type: 'movie', rating_key: '101', user_id: 6 })];
	await shown();
	plays.history = [play({ media_type: 'movie', rating_key: '101', days: 3 })];
	await shown();
	plays.history = [play({ media_type: 'movie', rating_key: '101' })];
	const v = await shown(false);
	expect((await v.go('/requests')).html).toContain('Ready to watch');
}, 40_000);

it('takes a show away once every episode of the requested seasons was watched', async () => {
	ask('tv', 9201, [2]);
	plays.history = [episode(2, 1), episode(2, 2, { watched_status: 0.75 }), episode(1, 2)];
	await shown();
	plays.history = [episode(2, 1), episode(2, 2)];
	await shown(false);
	ask('tv', 9201, [1, 2]);
	await shown();
}, 40_000);

it('keeps to the two days when what was watched can’t be read', async () => {
	ask('movie', 9101);
	plays.history = [play({ media_type: 'movie', rating_key: '101' })];
	control.down.tautulli = true;
	await shown();
	expect(app.log.match(/Whether requests were watched/g)).toHaveLength(1);
	control.down.tautulli = false;
	await shown(false);
}, 40_000);
