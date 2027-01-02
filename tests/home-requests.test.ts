import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, seerrState, startStandIns } from './stand-ins.ts';

/** Home shows what somebody asked for last. */
let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

beforeAll(async () => {
	services = await startStandIns();
	resetSeerr();
	app = await new App({ PLEX_TV_URL: services.tv, TMDB_IMAGE_URL: services.seerr }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'seerr'] as const) await local.post('/manage?/save', { id, url: services[id], key: KEYS[id] });
	await friend();
}, 60_000);
afterAll(async () => {
	await app.stop();
	services.close();
});
async function friend() {
	control.person = PEOPLE.friend;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
}
/** Asked that many days ago. */
const ask = (tmdbId: number, days: number, more: object = {}, status = 5) => seerrState.requests.push({
	id: seerrState.next++, status: 2, type: 'movie', is4k: false, createdAt: ago(days), updatedAt: ago(0), seasons: [], requestedBy: seerrState.users[1],
	media: { id: tmdbId, tmdbId, mediaType: 'movie', status, seasons: [], downloadStatus: [] }, ...more
} as unknown as (typeof seerrState.requests)[number]);

it('shows the three that were asked for last, finished or not', async () => {
	seerrState.requests = [];
	// The order in Seerr isn't the order in which they were asked for.
	ask(9101, 1);
	ask(503, 40, {}, 3);
	ask(501, 30, {}, 3);
	ask(504, 20, { status: 3 }, 1);
	await app.stop();
	await app.start();
	const v = await friend();
	const row = async () => {
		const { html } = await v.go('/');
		const part = html.slice(html.indexOf('Your requests'), html.indexOf('</section>', html.indexOf('Your requests')));
		return [...part.matchAll(/href="\/title\/([^"?]+)"/g)].map((m) => m[1]).filter((key, i, all) => all.indexOf(key) === i);
	};
	await expect.poll(async () => (await row()).length, { timeout: 5000 }).toBe(3);
	expect(await row()).toEqual(['101', 'movie-504', 'movie-501']);
	expect((await v.go('/')).html).toContain('href="/requests"');
	expect((await v.go('/requests')).html).toContain('movie-503');
}, 30_000);
