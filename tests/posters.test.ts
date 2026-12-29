import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { arrShelf, movie, show } from './arr-shelf.ts';
import { control, KEYS, PEOPLE, startStandIns, type Persona } from './stand-ins.ts';

/** Posters from the library behind the sign-in page: who sees which, and what stays unsaid. */
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const see = it.skipIf(!CHROME);
let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let browser: Browser | undefined;
let [owner, friend, second]: Visitor[] = [];
let movies: Awaited<ReturnType<typeof arrShelf>>;
let shows: Awaited<ReturnType<typeof arrShelf>>;
/** Every poster that Radarr or Sonarr was asked for. */
const fetched: string[] = [];
let picture: Buffer;

const SECOND: Persona = { sub: 'u-second', name: 'Robin Second', email: 'robin@example.com', groups: ['arrhouse-admins'] };
const as = async (person: Persona) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/');
	return v;
};
const stranger = () => new Visitor(app.url);
const signIn = async () => (await stranger().go('/auth/choose?why=out')).html;
const wallOf = (html: string) => [...new Set(html.match(/\/wall\/[\w-]+/g) ?? [])];
const save = (fields: Record<string, string>) => owner.post('/manage/appearance?/save', { name: 'Casa', accent: '#ff8b66', backdrop: '', ...fields });
const copies = () => (existsSync(join(app.config, 'posters')) ? readdirSync(join(app.config, 'posters')).filter((f) => f.endsWith('.webp')) : []);
const tried = async (v: Visitor) => JSON.parse((await v.go('/manage/appearance/posters')).html).wall as string[] | null;

beforeAll(async () => {
	picture = await sharp({ create: { width: 334, height: 500, channels: 3, background: '#c04040' } }).jpeg().toBuffer();
	services = await startStandIns();
	movies = await arrShelf('movie', KEYS.radarr, [
		...Array.from({ length: 90 }, (_, i) => movie(700 + i, `Secret Reel ${i}`)), movie(2, 'Harbour Lights', { hasFile: false }), movie(3, 'Broken Frame'), movie(4, 'No Picture', { images: [] })
	], []);
	shows = await arrShelf('tv', KEYS.sonarr, [...Array.from({ length: 5 }, (_, i) => show(800 + i, `Secret Show ${i}`, 3, 3)), show(20, 'Not Here Yet', 0, 3)], []);
	movies.picture = (id) => (fetched.push(`movie-${id}`), id === 3 ? Buffer.from('no picture') : picture);
	shows.picture = (id) => (fetched.push(`tv-${id}`), picture);
	app = await new App({ PLEX_TV_URL: services.tv, OWNER: PEOPLE.admin.email }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await local.post('/manage?/save', { id: 'plex', url: services.plex, key: KEYS.plex });
	[owner, friend, second] = [await as(PEOPLE.admin), await as(PEOPLE.friend), await as(SECOND)];
	expect((await owner.post('/manage/sign-in?/ways', { way: 'server', on: '1' })).html).toContain('People can sign in with Plex now.');
	if (CHROME) browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
}, 60_000);
afterAll(async () => {
	await browser?.close();
	await app.stop();
	services.close();
	movies.close();
	shows.close();
});
const connect = (id: 'radarr' | 'sonarr', url: string) => owner.post('/manage?/save', { id, url, key: KEYS[id] });

it('is offered with Radarr or Sonarr, and needs enough posters', async () => {
	expect((await owner.go('/manage/appearance')).html).not.toContain('name="posters"');
	expect(await tried(owner)).toBeNull();
	expect((await connect('sonarr', shows.url)).html).toContain('Saved. Connected');
	expect((await owner.go('/manage/appearance')).html).toContain('name="posters"');
	expect(await tried(owner)).toBeNull();
	await save({ posters: 'on' });
	expect(wallOf(await signIn())).toEqual([]);
	await save({});
	expect((await connect('radarr', movies.url)).html).toContain('Saved. Connected');
	expect(copies()).toEqual([]);
	fetched.length = 0;
});

it('shows them to nobody else before it is saved', async () => {
	const wall = (await tried(owner))!;
	expect(wall).toHaveLength(64);
	expect(new Set(wall).size).toBe(64);
	expect((await owner.go(wall[0])).headers.get('content-type')).toBe('image/webp');
	for (const v of [stranger(), friend, second]) expect((await v.go(wall[0])).status).toBe(404);
	for (const v of [friend, second]) expect((await v.go('/manage/appearance/posters')).status).toBe(403);
	expect((await stranger().go('/manage/appearance/posters')).url).not.toContain('posters?');
	expect(wallOf(await signIn())).toEqual([]);
});

it('shows random ones to everyone after that, and says nothing about them', async () => {
	await save({ posters: 'on' });
	await expect.poll(() => copies().length, { timeout: 20_000 }).toBe(95);
	expect(fetched).not.toContain('movie-2');
	expect(fetched).not.toContain('movie-4');
	expect(fetched).not.toContain('tv-20');
	expect(new Set(fetched).size).toBe(fetched.length);
	const before = fetched.length;
	const reads = movies.reads + shows.reads;

	const html = await signIn();
	const wall = wallOf(html);
	expect(wall).toHaveLength(64);
	// Without what is random or belongs to the build, which could hold any of this by chance.
	const said = html.replace(/\/wall\/[\w-]+|\/_app\/[\w./-]+|nonce="[^"]*"|\b\d{13}\b/g, '');
	expect(said.length).toBeGreaterThan(1000);
	expect(said).not.toMatch(/Secret|movie-|tv-|\b(7\d\d|80\d)\.webp|\b107\d\d\b|\b208\d\d\b/);
	const one = await stranger().go(wall[5]);
	expect([one.status, one.headers.get('content-type'), one.headers.get('cache-control')]).toEqual([200, 'image/webp', 'private, max-age=3600']);
	for (const wrong of ['0', '700', 'movie-700', copies()[0], '..%2fhome.db', 'x'.repeat(22)]) expect((await stranger().go(`/wall/${wrong}`)).status).toBe(404);
	expect((await stranger().go('/img/library/movie/700')).status).toBe(401);
	// Asking again and again gives the same ones, until some seconds later.
	expect(wallOf(await signIn())).toEqual(wall);
	await new Promise((r) => setTimeout(r, 10_100));
	const next = wallOf(await signIn());
	expect(next.filter((a) => wall.includes(a))).toEqual([]);
	expect((await stranger().go(wall[5])).status).toBe(200);
	for (let i = 0; i < 20; i++) await signIn();
	expect(fetched.length).toBe(before);
	expect(movies.reads + shows.reads).toBe(reads);
	// Nobody who is signed in gets them on other pages.
	expect(wallOf((await friend.go('/')).html)).toEqual([]);
}, 40_000);

see('moves in columns that fill the screen, and stands still for who wants that', async () => {
	for (const [width, height, shown] of [[1440, 810, 64], [390, 844, 40], [900, 1600, 64], [2560, 1080, 64]]) {
		const context = await browser!.newContext({ viewport: { width, height } });
		const page = await context.newPage();
		const asked = new Set<string>();
		page.on('request', (r) => r.url().includes('/wall/') && asked.add(r.url()));
		await page.goto(`${app.url}/auth/choose?why=out`);
		await page.waitForLoadState('networkidle');
		expect(asked.size).toBe(shown);
		const gaps = await page.evaluate(() => {
			for (const e of document.querySelectorAll<HTMLElement>('.shade, main')) e.style.display = 'none';
			let open = 0;
			for (const at of [0, 11_000, 27_990, 37_990]) {
				for (const a of document.getAnimations()) (a.pause(), (a.currentTime = at));
				// On a computer the left is dark, behind the words.
				for (let x = innerWidth >= 900 ? innerWidth * 0.22 : 0; x < innerWidth - 1; x += innerWidth / 40)
					for (let y = 0; y < innerHeight - 1; y += innerHeight / 40) if (!document.elementFromPoint(x, y)?.closest('.column')) open++;
			}
			return open;
		});
		expect(gaps, `${width}x${height}`).toBe(0);
		await context.close();
	}
	for (const [reducedMotion, moving] of [['no-preference', 8], ['reduce', 0]] as const) {
		const context = await browser!.newContext({ viewport: { width: 1440, height: 810 }, reducedMotion });
		const page = await context.newPage();
		await page.goto(`${app.url}/auth/choose?why=out`);
		// Every one at its own speed.
		expect(await page.evaluate(() => new Set([...document.querySelectorAll('.column')].flatMap((c) => c.getAnimations().map((a) => a.effect!.getTiming().duration))).size)).toBe(moving);
		await context.close();
	}
}, 40_000);

see('shows them in the preview when the switch is turned, and goes back to the background', async () => {
	await save({});
	expect(copies()).toEqual([]);
	const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } });
	await context.addCookies([...owner.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
	const page = await context.newPage();
	await page.goto(`${app.url}/manage/appearance`);
	const frame = page.frameLocator('iframe[title$="phone"]');
	await frame.locator('.wall:not(.posters)').waitFor({ state: 'attached' });
	const choice = page.getByRole('checkbox', { name: 'Library posters on the sign-in page' });
	await choice.check();
	await frame.locator('.posters').waitFor({ state: 'attached' });
	await choice.uncheck();
	await frame.locator('.wall:not(.posters)').waitFor({ state: 'attached' });
	await choice.check();
	await page.getByRole('button', { name: 'Save' }).click();
	await page.getByText('Saved.').waitFor();
	expect(wallOf(await signIn())).toHaveLength(64);
	await context.close();
}, 40_000);

it('keeps what it has while an app is away, and is gone at once when it is turned off', async () => {
	await expect.poll(() => copies().length, { timeout: 20_000 }).toBe(95);
	await app.stop();
	movies.close();
	const half = join(app.config, 'posters', 'movie-abc.webp.new');
	writeFileSync(half, 'half');
	await app.start();
	expect(existsSync(half)).toBe(false);
	const wall = wallOf(await signIn());
	expect(wall).toHaveLength(64);
	await new Promise((r) => setTimeout(r, 1500));
	expect(copies()).toHaveLength(95);
	expect((await stranger().go(wall[0])).status).toBe(200);
	await save({});
	expect((await stranger().go(wall[0])).status).toBe(404);
	expect((await owner.go(wall[0])).status).toBe(404);
	expect(wallOf(await signIn())).toEqual([]);
	expect(copies()).toEqual([]);
}, 40_000);
