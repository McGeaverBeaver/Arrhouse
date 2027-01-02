import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, seerrState, startStandIns, world, worldTitle } from './stand-ins.ts';

/** Everything somebody was in or worked on, from the button on their page and from a search. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let friend: Visitor;
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
const TALK = 10767;
const made = (id: number, title: string, more: object = {}, kind: 'movie' | 'tv' = 'movie') => ({ ...worldTitle(id, kind, 'en'), title, name: title, releaseDate: '2020-05-05', firstAirDate: '2020-05-05', voteCount: 9000 - id, ...more });
const as = async (person: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
/** The person's titles as they arrive, with what they did. */
const own = (html: string) => {
	const part = html.slice(html.indexOf('exact:{who:{'));
	return [...part.slice(0, part.indexOf('namesakes:')).matchAll(/\{key:"([^"]+)".*?meta:"([^"]*)"/g)].map((m) => `${m[1]} ${m[2].split(' · ').at(-1)}`);
};
const rolesAt = (html: string, key: string) => html.match(new RegExp(`"?${key}"?:\\{[^{}]*roles:\\[([^\\]]*)\\]`))?.[1].replaceAll('"', '') ?? '';

beforeAll(async () => {
	s = await startStandIns();
	seerrState.requests = [];
	world.credits = {
		801: {
			name: 'Nora Vale',
			cast: [
				made(11, 'Harbour Lights', { character: 'Ida' }), made(12, 'Paper Owl', { character: 'Owl (voice)' }), made(9101, 'The Long Tide', { character: 'Ada' }),
				made(21, 'Evening Chat', { character: 'Self', episodeCount: 40 }, 'tv'), made(22, 'Late Words', { character: 'Guest', genreIds: [TALK], episodeCount: 2 }, 'tv'),
				made(9201, 'Kitchen Rivals', { character: 'Self', episodeCount: 1 }, 'tv'), made(23, 'Small Hours', { character: 'A nurse', episodeCount: 1, voteCount: 99999 }, 'tv'), made(9301, 'Private Home Video', { character: 'x' })
			],
			crew: [
				made(11, 'Harbour Lights', { job: 'Executive Producer' }), made(13, 'Wooden Dragon', { job: 'Producer' }), made(13, 'Wooden Dragon', { job: 'Writer' }), made(14, 'Falling Stairs', { job: 'Stunt Coordinator' }),
				made(15, 'Blue Bread', { job: 'Key Grip' }), made(16, 'Never Hers', { job: 'Thanks' })
			]
		}
	};
	world.called = { name: 'nora vale', results: [{ id: 801, mediaType: 'person', name: 'Nora Vale', adult: false, profilePath: '/ruth.jpg', popularity: 9, knownFor: [worldTitle(501, 'movie', 'en')] }, made(99, 'The Nora Vale Story', { popularity: 1 })] };
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'seerr'] as const) await v.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	for (let i = 0; i < 100 && !(await v.go('/')).html.includes('The Long Tide'); i++) await new Promise((r) => setTimeout(r, 100));
	friend = await as(PEOPLE.friend);
}, 60_000);
afterAll(async () => {
	Object.assign(world, { credits: {}, called: null });
	await app?.stop();
	s?.close();
});

it('has every title once, with the job when they weren’t in it', async () => {
	expect((await friend.go('/person/801')).html).toContain('href="/search?q=Nora+Vale&amp;person=801"');
	const { html } = await friend.go('/search?q=Nora+Vale&person=801');
	// What is here comes first, and one evening in a show last. Talk shows only when they are here, and nobody hears of what isn't shared.
	expect(own(html)).toEqual(['101 with Nora Vale', '201 with Nora Vale', 'movie-11 with Nora Vale', 'movie-12 with Nora Vale', 'movie-13 Producer and writer', 'movie-14 Stunt Coordinator', 'movie-15 Key Grip', 'tv-23 with Nora Vale']);
	expect(html).not.toMatch(/Evening Chat|Late Words|Never Hers|Private Home Video|The Nora Vale Story/);
	expect(['movie-11', 'movie-12', 'movie-13', 'movie-14', 'movie-15'].map((k) => rolesAt(html, k))).toEqual(['Actor,Producer', 'Voice', 'Producer,Writer', 'Stunts', 'Other']);
});
it('has the same in a search, and then what only has the name in it', async () => {
	const { html } = await friend.go('/search?q=nora+vale');
	expect(own(html)).toContain('movie-14 Stunt Coordinator');
	expect(html).toContain('The Nora Vale Story');
	// Any other number is no person.
	for (const odd of ['x', '-1', '0']) expect((await friend.go(`/search?q=nora+vale&person=${odd}`)).html).toContain('The Nora Vale Story');
});
it.skipIf(!CHROME)('filters by what they did, and keeps to the person with every other filter', { timeout: 60_000 }, async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
		await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		const names = async () => (await page.locator('main h3').allInnerTexts()).sort();
		await page.goto(`${app.url}/person/801`);
		await page.getByRole('link', { name: 'See all movies and shows' }).click();
		await page.getByText('8 titles').waitFor();
		await page.locator('form.bar').getByText('Any role').click();
		expect(await page.locator('input[name=role]').evaluateAll((l) => l.map((i) => (i as HTMLInputElement).value))).toEqual(['Actor', 'Voice', 'Producer', 'Writer', 'Stunts', 'Other']);
		await page.locator('form.bar label').filter({ hasText: 'Producer' }).click();
		await page.getByText('2 titles').waitFor();
		expect(await names()).toEqual(['Harbour Lights', 'Wooden Dragon']);
		expect(await page.locator('main li').filter({ hasText: 'Wooden Dragon' }).innerText()).toContain('2020 · Producer and writer');
		// Another tab and back again.
		await page.keyboard.press('Escape');
		await page.getByRole('navigation', { name: 'Movies or shows' }).getByText('Movies').click();
		await expect.poll(() => page.url()).toContain('kind=movie');
		expect(page.url()).toMatch(/person=801.*role=Producer/);
		await page.getByRole('link', { name: 'Clear' }).click();
		await page.getByText('6 titles').waitFor();
		expect(page.url()).toContain('person=801');
	} finally {
		await browser.close();
	}
});
it('leads from a studio to all of its movies', async () => {
	const { html } = await friend.go('/studio/420');
	expect(html).toContain('href="/browse/popular?kind=movie&amp;studio=420-Tidewater+Films"');
	expect(wordsOf(html)).toContain('See all movies');
	expect(wordsOf((await friend.go('/browse/popular?kind=movie&studio=420-Tidewater+Films')).html)).toContain('Movies by Tidewater Films');
	expect((await friend.go('/studio/tv-49')).html).toContain('href="/browse/popular?kind=tv&amp;channel=49-Harbour+TV"');
});
