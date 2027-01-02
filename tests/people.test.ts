import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, LIBRARY, PEOPLE, seerrState, startStandIns, world, worldTitle } from './stand-ins.ts';

/** The pages of people and studios, and who made a title. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
const as = async (person: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
/** The titles of a row, by the name it has in the data. The last one arrives after the page. */
const keys = (html: string, row: 'ready' | 'popular' | 'like') => {
	const part = row === 'like' ? html.match(/resolve\(\d+, \(\) => \[\[(.*?)\]\]/s)?.[1] : html.match(new RegExp(`[{,]${row}:\\[(.*?)\\](?=[,}])`, 's'))?.[1];
	return [...(part ?? '').matchAll(/\{key:"([^"]+)"/g)].map((m) => m[1]);
};
const film = Object.values(LIBRARY).flatMap((l) => l.items).find((i) => i.ratingKey === '102') as { studio?: string };

beforeAll(async () => {
	film.studio = 'TIDEWATER films';
	s = await startStandIns();
	seerrState.requests = [];
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await v.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
	await v.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	for (let i = 0; i < 100 && !(await v.go('/')).html.includes('The Long Tide'); i++) await new Promise((r) => setTimeout(r, 100));
}, 60_000);
afterAll(async () => {
	delete film.studio;
	await app?.stop();
	s?.close();
});

it('says who made a title, each of them once, and leads to their pages', async () => {
	const v = await as(PEOPLE.friend);
	const made = (html: string) => [...html.match(/made:\[(.*?)\](?=[,}])/s)![1].matchAll(/name:"([^"]+)",role:"([^"]*)",photo:"([^"]*)",fame:"",href:"([^"]*)"/g)].map((m) => m.slice(1).join(' | '));
	expect(made((await v.go('/title/movie-501')).html)).toEqual([
		'Hanne Beck | Director and producer | /img/new/face/hanne.jpg | /person/74', 'Wren Ito | Producer |  | /person/76', 'Tidewater Films | Studio | /img/new/logo/tidewater.png | /studio/420'
	]);
	expect(made((await v.go('/title/tv-502')).html)).toEqual([
		'Joon Santos | Creator | /img/new/face/joon.jpg | /person/77', 'Hanne Beck | Producer | /img/new/face/hanne.jpg | /person/74', 'Wren Ito | Producer |  | /person/76', 'Harbour TV | Network |  | /studio/tv-49', 'Tidewater Films | Studio | /img/new/logo/tidewater.png | /studio/420'
	]);
	const own = (await v.go('/title/201')).html;
	expect(own).toMatch(/name:"Mara Ellison",role:"Captain",photo:"[^"]*",fame:"",href:"\/person\/72"/);
	expect(own).toMatch(/name:"Tom Adeyemi",role:"Cook",photo:"[^"]*",fame:"",href:""/);
	for (const at of ['/img/new/logo/tidewater.png', '/img/new/portrait/ruth.jpg']) expect((await v.go(at)).status, at).toBe(200);
	expect((await v.go('/img/new/toString/ruth.jpg')).status).toBe(404);
});

it('shows a person with what is here, what is popular, and what is like it', async () => {
	const v = await as(PEOPLE.friend);
	const { html, status } = await v.go('/person/71');
	expect(status).toBe(200);
	for (const words of ['Ruth Hallam', 'Actor and director · Born 1984', 'She began on stage.', '/img/new/portrait/ruth.jpg', 'Popular with Ruth Hallam', 'Movie · 2026']) expect(html).toContain(words);
	// One evening as a guest comes last, and isn't what somebody is popular for.
	expect(keys(html, 'ready')).toEqual(['101', '201']);
	expect(html).toContain('note:"Ada"');
	expect(keys(html, 'popular')).toEqual(['movie-501', 'movie-503', 'movie-602']);
	expect(keys(html, 'like')).toEqual(['movie-601', 'movie-504', 'movie-603']);
	expect(html).not.toContain('Adult Thing');
});

it('never tells what is there but not shared', async () => {
	const friend = await as(PEOPLE.friend);
	const family = await as(PEOPLE.family);
	const admin = await as(PEOPLE.admin);
	await admin.post('/manage/people', { id: 'u-family', account: 'sam.plex@example.com' });
	for (const at of ['/person/71', '/studio/420']) for (const v of [friend, family]) expect((await v.go(at)).html, at).not.toMatch(/Private Home Video|A secret part|9301/);
	// Sam only has the shows, and the movie isn't offered as something to ask for either.
	const { html } = await family.go('/person/71');
	expect(keys(html, 'ready')).toEqual(['201']);
	expect(html).not.toContain('The Long Tide');
});

it('shows a studio and a network', async () => {
	const v = await as(PEOPLE.friend);
	const { html } = await v.go('/studio/420');
	expect(html).toContain('Studio · Porto, Portugal');
	// One by its number, the other because Plex names the studio.
	expect(keys(html, 'ready').sort()).toEqual(['101', '102']);
	expect(keys(html, 'popular')).toEqual(['movie-503', 'movie-501']);
	const network = (await v.go('/studio/tv-49')).html;
	expect(network).toContain('Harbour TV');
	expect(keys(network, 'ready')).toEqual(['201']);
	expect(keys(network, 'popular')).toEqual(['tv-502']);
});

it('takes a request there', async () => {
	const v = await as(PEOPLE.friend);
	expect((await v.post('/person/71?/request', { title: 'movie-501' })).status).toBe(200);
	expect(seerrState.requests.some((r) => r.media.tmdbId === 501)).toBe(true);
	expect((await v.go('/person/71')).html).toContain('Waiting for approval');
});

it('finds people and studios by name', async () => {
	const v = await as(PEOPLE.friend);
	const suggest = async (who: Visitor, q: string) => JSON.parse((await who.go(`/search/suggest?q=${encodeURIComponent(q)}&more`)).html) as { key: string; title: string; line: string; who?: string; top?: boolean; href: string }[];
	// Half a name finds everyone who fits, after the titles. Someone without a photo is hardly the one.
	const some = await suggest(v, 'ruth ha');
	expect(some.map((s) => [s.key, s.line, s.href, s.top])).toEqual([
		['person-71', 'Known for The Harp Maker and Hard Water', '/person/71', false], ['person-81', 'Known for The Harp Maker and Hard Water', '/person/81', false]
	]);
	// A whole name comes first, with their own titles.
	const all = await suggest(v, 'Ruth HALLAM');
	expect(all.every((s) => s.top)).toBe(true);
	expect(all.map((s) => `${s.title} | ${s.line}`)).toEqual([
		'Ruth Hallam | Actor and director · Born 1984', 'The Long Tide | Movie · 2026 · with Ruth Hallam', 'Kitchen Rivals | Show · 2024 · with Ruth Hallam',
		'The Harp Maker | Movie · 2025 · with Ruth Hallam', 'Hard Water | Movie · 2025 · with Ruth Hallam', 'Old Pier | Movie · 1994 · by Ruth Hallam'
	]);
	const page = (await v.go('/search?q=ruth+hallam')).html;
	expect(page).toMatch(/exact:\{who:\{name:"Ruth Hallam"/);
	expect(page).not.toMatch(/Private Home Video|A secret part/);
	const studio = await suggest(v, 'tidewater films');
	expect(studio[0]).toMatchObject({ key: 'studio-420', who: 'studio', top: true, line: 'Studio · Porto, Portugal' });
	expect(studio.slice(1).every((t) => t.line.endsWith('· by Tidewater Films'))).toBe(true);
	expect((await suggest(v, 'tidewater')).map((s) => s.key)).toEqual(['studio-420']);
	// A title by that name is meant first.
	const harp = await suggest(v, 'harp');
	expect(harp[0].key).toBe('movie-501');
	expect(harp.filter((s) => s.who).map((s) => [s.key, s.title, s.top])).toEqual([['person-81', 'Ruth Harper', false], ['studio-422', 'Harp & Sons', false]]);
	// Sam only sees the shows there too.
	expect((await suggest(await as(PEOPLE.family), 'ruth hallam')).map((s) => s.title)).not.toContain('The Long Tide');
	// Asked once for everyone, and two letters aren't enough for a studio.
	seerrState.searches = [];
	for (let i = 0; i < 3; i++) await suggest(v, 'ruth hallam');
	await suggest(v, 'ti');
	expect(seerrState.searches).toEqual(['ti']);
});

it('knows people by the name that is used here, when TMDB lists them in other letters', async () => {
	const v = await as(PEOPLE.friend);
	const suggest = async (q: string) => (JSON.parse((await v.go(`/search/suggest?q=${encodeURIComponent(q)}&more`)).html) as { title: string; who?: string; top?: boolean }[]).filter((s) => s.who).map((s) => [s.title, s.top]);
	expect(await suggest('jade lantern')).toEqual([['Jade Lantern', true]]);
	// Any of the names will do. The one that somebody typed is the one they see.
	expect(await suggest('jade')).toEqual([['Jade Lantern', false]]);
	expect(await suggest('fei jade')).toEqual([['Fei Jade', true]]);
	// Nobody is shown whose names don't fit.
	expect(await suggest('stone')).toEqual([]);
	expect(wordsOf((await v.go('/person/91')).html)).toContain('Jade Lantern');
	expect((await v.go('/search?q=jade+lantern')).html).toMatch(/exact:\{who:\{name:"Jade Lantern"/);
});

it('puts somebody well known before a title by that name which hardly anybody looks for', async () => {
	const v = await as(PEOPLE.friend);
	// An actor whom TMDB lists in other letters, and a movie from long ago that is called like them.
	const look = async (name: string, title: number, person: number) => {
		world.called = { name, results: [
			{ ...worldTitle(7001, 'movie', 'en'), title: name, popularity: title },
			...Array.from({ length: 12 }, (_, i) => ({ ...worldTitle(7100 + i, 'movie', 'en'), title: `${name}: Part ${i}`, popularity: 2 })),
			{ id: 91, mediaType: 'person', name: '翡翠玉', adult: false, profilePath: '/ruth.jpg', popularity: person, knownFor: [worldTitle(501, 'movie', 'en')] }
		] };
		const [box, page] = [JSON.parse((await v.go(`/search/suggest?q=${encodeURIComponent(name)}&more`)).html) as { key: string; who?: string; top?: boolean }[], (await v.go(`/search?q=${encodeURIComponent(name)}`)).html];
		return { box, page };
	};
	const star = await look('Yu Feicui', 0.4, 9);
	expect(star.box[0]).toMatchObject({ key: 'person-91', top: true });
	expect(star.box.some((s) => s.key === 'movie-7001')).toBe(true);
	expect(star.page).toMatch(/exact:\{who:\{name:"Yu Feicui"/);
	// When the title is the better known one, it stays first, and the person is still on top of the page.
	const film = await look('Little Jade', 40, 9);
	expect(film.box.find((s) => !s.who)?.key).toBe('movie-7001');
	expect(film.box.some((s) => s.key === 'person-91')).toBe(true);
	expect(film.page).toMatch(/namesakes:\[\{name:"Little Jade"/);
	expect(film.page).toContain('exact:null');
	// What is in the library by that name comes right after them, also when they made more than fits.
	const someone = (id: number, name: string, popularity: number) => ({ id, mediaType: 'person', name, adult: false, profilePath: '/ruth.jpg', popularity, knownFor: [worldTitle(501, 'movie', 'en')] });
	world.called = { name: 'little foxes', results: [{ ...worldTitle(9202, 'tv', 'en'), title: 'Little Foxes', name: 'Little Foxes', popularity: 0.4 }, someone(71, 'Little Foxes', 9), someone(81, 'Little Foxes Junior', 1)] };
	const both = JSON.parse((await (await as(PEOPLE.admin)).go('/search/suggest?q=little%20foxes&more')).html) as { key: string; top?: boolean }[];
	expect(both.slice(0, 2).map((s) => s.key)).toEqual(['person-71', '202']);
	expect(both.filter((s) => s.top).length).toBeLessThanOrEqual(7);
	world.called = null;
});

it('says so when there is nobody, or no answer', async () => {
	const v = await as(PEOPLE.friend);
	for (const at of ['/person/0', '/person/x', '/person/71%2F..', '/person/99999999999', '/studio/tv-', '/studio/tv-0', '/studio/../x']) expect((await v.go(at)).status, at).toBe(404);
	for (const at of ['/person/12345', '/person/79', '/studio/999']) {
		const { status, html } = await v.go(at);
		expect(status, at).toBe(502);
		expect(html).toContain('We can’t look that up right now');
		expect(html).not.toMatch(/Seerr|TMDB|Not For Here/);
	}
	for (const at of ['/person/71', '/studio/420']) expect((await fetch(app.url + at, { redirect: 'manual' })).status).toBe(303);
});
