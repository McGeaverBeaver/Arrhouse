import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, OUTSIDE, PEOPLE, resetSeerr, startStandIns, world } from './stand-ins.ts';

/** What isn't out yet, and where a title is streaming. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let v: Visitor;
/** The app runs in this zone. */
const timeZone = 'America/New_York';
const inDays = (n: number) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone });
const short = (n: number) => new Date(`${inDays(n)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(inDays(n).slice(0, 4) === inDays(0).slice(0, 4) ? {} : { year: 'numeric' }) });
const t = (id: number, mediaType: 'movie' | 'tv', name: string, days: number) => ({ ...OUTSIDE[mediaType === 'movie' ? 0 : 1], id, ...(mediaType === 'movie' ? { title: name, releaseDate: inDays(days) } : { name, firstAirDate: inDays(days) }) }) as (typeof OUTSIDE)[number];
beforeAll(async () => {
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	await owner.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'seerr'] as const) await owner.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	control.person = PEOPLE.friend;
}, 60_000);
beforeEach(async () => {
	resetSeerr();
	// The best known comes first from Seerr. One that is out already slipped in.
	Object.assign(world, { browsed: [], streams: [], titles: [t(701, 'movie', 'Late One', 60), t(702, 'movie', 'Soon One', 3), t(703, 'movie', 'Out Already', -4), t(801, 'tv', 'New Show', 12)] });
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
}, 30_000);
afterAll(async () => {
	Object.assign(world, { titles: [], browsed: [], streams: [] });
	await app?.stop();
	s?.close();
});

it('shows what comes out next by date, with the date under it', async () => {
	const { html } = await v.go('/');
	for (const id of ['Upcoming movies', 'Upcoming TV shows']) expect(wordsOf(html)).toContain(id);
	const asked = world.browsed.filter((a) => a.includes(`primaryReleaseDateGte=${inDays(1)}`) || a.includes(`firstAirDateGte=${inDays(1)}`));
	expect(new Set(asked.map((a) => a.split('?')[0]))).toEqual(new Set(['/discover/movies', '/discover/tv']));
	expect(html).toContain(`note:"${short(3)}"`);
	expect(html).toContain(`note:"${short(12)}"`);
	expect(html.lastIndexOf('title:"Soon One"')).toBeLessThan(html.lastIndexOf('title:"Late One"'));
	// The whole list has them too.
	const page = (await v.go(`/browse/popular?kind=movie&from=${inDays(1)}`)).html;
	expect(wordsOf(page)).toContain(short(60));
	expect(wordsOf(page)).toContain('Upcoming movies');
	expect(wordsOf((await v.go(`/browse/popular?kind=movie&from=${inDays(1)}&genre=18`)).html)).not.toContain('Upcoming movies');
	// Everybody after that gets it from memory.
	world.browsed.length = 0;
	await v.go('/');
	expect(world.browsed.filter((a) => a.includes(inDays(1)))).toEqual([]);
});

it('asks for nothing when somebody turned the rows off', async () => {
	await v.post('/settings/home?/order', { order: '-soonMovies,-soonShows,popular', for: 'me' });
	world.browsed.length = 0;
	const { html } = await v.go('/');
	expect(wordsOf(html)).not.toContain('Upcoming movies');
	expect(world.browsed.filter((a) => a.includes(inDays(1)))).toEqual([]);
	await v.post('/settings/home?/order', { for: 'reset' });
});

it('says where it is streaming, in the country of Seerr', async () => {
	const service = (id: number, name: string, displayPriority: number, logoPath: string | null = `/s${id}.jpg`) => ({ id, name, displayPriority, logoPath });
	world.titles = [];
	world.streams = [
		{ iso_3166_1: 'US', flatrate: [service(1, 'Only There', 1)] },
		{ iso_3166_1: 'CA', buy: [service(9, 'Shop', 1)], flatrate: [service(3, 'Kite with Ads', 2), service(4, 'Puffin', 9, null), service(2, 'Kite', 3)] }
	];
	const { html } = await v.go('/title/movie-501');
	expect(html).toContain('streams:[{name:"Kite",logo:"/img/new/service/s2.jpg"},{name:"Puffin",logo:""}]');
	world.streams = [{ iso_3166_1: 'US', flatrate: [service(1, 'Only There', 1)] }];
	expect((await v.go('/title/movie-502')).html).not.toContain('Only There');
});
