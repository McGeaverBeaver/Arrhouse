import { existsSync } from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { arrShelf, movie, show } from './arr-shelf.ts';
import { KEYS, PEOPLE, resetWork, startStandIns, work } from './stand-ins.ts';

/** "Change them" in the Library: every option for several titles, in one step. */
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
let services: Awaited<ReturnType<typeof startStandIns>>;
let [movies, shows]: Awaited<ReturnType<typeof arrShelf>>[] = [];
let app: App;
let owner: Visitor;
const NAMES = { movie: ['', 'The Long Tide', 'Harbour Lights', 'The Long Tide Returns', 'Unheard Of'], tv: ['', 'Kitchen Rivals', 'Little Foxes'] };
const change = (kind: 'movie' | 'tv', ids: number[], set: unknown) =>
	owner.go('/library/change', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, ids, titles: ids.map((id) => NAMES[kind][id]), do: 'set', set }) });
/** What was said when it was done. */
async function done(kind: 'movie' | 'tv', ids: number[], set: object): Promise<string> {
	const { html } = await change(kind, ids, set);
	expect(html).toMatch(/^\{"task":\d+\}$/);
	const { task } = JSON.parse(html) as { task: number };
	const now = async () => (JSON.parse((await owner.go('/tasks')).html) as { tasks: { id: number; state: string; note: string }[] }).tasks.find((t) => t.id === task)!;
	await expect.poll(async () => (await now()).state, { timeout: 8000 }).toMatch(/done|failed/);
	return (await now()).note;
}

beforeAll(async () => {
	services = await startStandIns();
	movies = await arrShelf('movie', KEYS.radarr, [movie(1, NAMES.movie[1], { tmdbId: 9101 }), movie(2, NAMES.movie[2], { tmdbId: 82 }), movie(3, NAMES.movie[3], { tmdbId: 4 }), movie(4, NAMES.movie[4])], []);
	shows = await arrShelf('tv', KEYS.sonarr, [show(1, NAMES.tv[1], 3, 4, { tvdbId: 8201 }), show(2, NAMES.tv[2], 2, 2)], []);
	app = await new App({ PLEX_TV_URL: services.tv, TMDB_IMAGE_URL: services.seerr, OWNER: PEOPLE.admin.email }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	for (const [id, url] of Object.entries({ radarr: movies.url, sonarr: shows.url, prunerrxt: services.prunerrxt })) await owner.post('/manage?/save', { id, url, key: KEYS[id as 'radarr'] });
}, 60_000);
beforeEach(() => {
	resetWork();
	movies.asked.length = shows.asked.length = 0;
});
afterAll(async () => {
	await app?.stop();
	for (const x of [services, movies, shows]) x?.close();
});

it('sets everything for shows in one step, and only what was chosen', async () => {
	expect(JSON.parse((await owner.go('/library/change?kind=tv')).html)).toEqual({ folders: ['/data/tv'], tags: [{ id: 1, name: 'family' }, { id: 2, name: 'keep' }], cleanup: true });
	const note = await done('tv', [1, 2], { monitors: 'future', profile: 6, options: { type: 'anime', seasonFolders: 'false', newSeasons: 'none' }, folder: { to: '/data/tv', move: true }, tags: { how: 'add', ids: [2], add: 'Été Nights' } });
	expect(note).toBe('2 shows were changed. Sonarr is moving their files. That can take a while.');
	expect(shows.asked).toEqual([
		{ what: 'POST /tag', body: { label: 'ete-nights' } },
		{ what: 'POST /seasonpass', body: { series: [{ id: 1, monitored: true }, { id: 2, monitored: true }], monitoringOptions: { monitor: 'future' } } },
		{ what: 'PUT /series/editor', body: { seriesIds: [1, 2], qualityProfileId: 6, seriesType: 'anime', seasonFolder: false, monitorNewItems: 'none', rootFolderPath: '/data/tv', moveFiles: true, tags: [2, 3], applyTags: 'add' } }
	]);
	expect(wordsOf((await owner.go('/manage/changes')).html)).toContain('Changed 2 shows: Kitchen Rivals, Little Foxes. Now episodes to monitor: future episodes, quality Ultra HD 4K');
	shows.asked.length = 0;
	// Off for the show counts, whatever its episodes say.
	await done('tv', [1], { monitors: 'all', monitored: false });
	expect(shows.asked.at(-1)!.body).toEqual({ seriesIds: [1], monitored: false });
	expect((await owner.go('/library?kind=tv&show=off')).html).toContain('Kitchen Rivals');
	shows.asked.length = 0;
	await done('movie', [1, 2], { options: { from: 'inCinemas' }, tags: { how: 'remove', ids: [1], add: '' } });
	expect(movies.asked).toEqual([{ what: 'PUT /movie/editor', body: { movieIds: [1, 2], minimumAvailability: 'inCinemas', tags: [1], applyTags: 'remove' } }]);
});

it('does nothing at all when one part of it is wrong', async () => {
	for (const [kind, set] of [
		['movie', undefined], ['movie', {}], ['movie', { nonsense: 1 }], ['movie', { monitored: 'yes' }], ['movie', { monitors: 'all' }], ['tv', { monitors: 'constructor' }], ['movie', { monitored: true, options: { type: 'anime' } }],
		['tv', { options: { from: 'released' } }], ['tv', { options: { type: 'toString' } }], ['tv', { options: {} }], ['movie', { profile: 99 }], ['movie', { folder: { to: '/etc', move: true } }], ['movie', { folder: { to: '/data/movie' } }],
		['movie', { tags: { how: 'add', ids: [], add: ' ' } }], ['movie', { tags: { how: 'remove', ids: [], add: 'x' } }], ['movie', { tags: { how: 'add', ids: [99], add: '' } }], ['movie', { tags: { how: 'add', ids: [], add: '!!!' } }], ['movie', { cleanup: 1 }], ['movie', { cleanup: 'now' }]
	] as const) expect((await change(kind, [1], set)).status, JSON.stringify(set)).toBe(400);
	expect([...movies.asked, ...shows.asked]).toEqual([]);
	expect(work.kept).toEqual([]);
	expect((await new Visitor(app.url).go('/library/change?kind=tv')).html).not.toContain('/data/tv');
});

it('keeps every copy that PrunerrXT has of a title', async () => {
	for (const id of ['90', '91']) work.library.push({ ...work.library[0], id, status: 'queued' } as never);
	const all = () => work.library.filter((k) => k.tmdbId === 9101);
	await done('movie', [1], { cleanup: 'protected' });
	expect(all().map((k) => k.isProtected)).toEqual([true, true, true]);
	await done('movie', [1], { cleanup: 'free' });
	expect(all().map((k) => k.status)).toEqual(['active', 'active', 'active']);
});
it('keeps a show’s copy that has no number from TheTVDB', async () => {
	const show = work.library.find((k) => k.id === '81')!;
	Object.assign(show, { tmdbId: 82010 });
	work.library.push({ ...show, id: '91', tvdbId: null, status: 'queued' } as never);
	await done('tv', [1], { cleanup: 'protected' });
	expect(work.library.filter((k) => ['81', '91'].includes(k.id)).map((k) => k.isProtected)).toEqual([true, true]);
});
it('doesn’t call a title safe when only one copy of it is protected', async () => {
	const [one] = work.library.splice(0, 1);
	work.library.push({ ...one, id: '90', status: 'protected', isProtected: true, protectedByCollection: { title: 'Keepers' } } as never, { ...one, id: '91', status: 'queued' } as never);
	expect(await done('movie', [1], { cleanup: 30 })).toBe('PrunerrXT protects one copy of it, so nothing was changed there.');
	expect(work.kept).toEqual([]);
	expect(await done('movie', [1], { cleanup: 'free' })).toBe('The Long Tide was changed. PrunerrXT protects one copy of it, and that one stays.');
	expect(work.kept).toEqual(['DELETE /api/queue/91']);
	await done('movie', [1], { cleanup: 'protected' });
	expect(work.library.filter((k) => k.tmdbId === 9101).map((k) => k.isProtected)).toEqual([true, true]);
});
it('sets the library cleanup, and says what it left as it was', async () => {
	expect(await done('movie', [1, 4], { cleanup: 30 })).toBe('2 movies were changed. PrunerrXT doesn’t know 1 yet.');
	expect(work.kept).toEqual(['POST /api/library/80/mark-deletion {"gracePeriodDays":30}']);
	await done('movie', [1, 3], { cleanup: 'free' });
	expect(work.kept.slice(1)).toEqual(['DELETE /api/queue/80']);
	await done('movie', [1], { cleanup: 'protected' });
	expect(work.kept.at(-1)).toMatch(/^POST \/api\/library\/80\/protect/);
	const before = work.kept.length;
	expect(await done('movie', [1], { cleanup: 7 })).toBe('The Long Tide was changed. It is protected and stays.');
	expect(work.kept).toHaveLength(before);
	// Nothing was asked of Radarr for that.
	expect(movies.asked).toEqual([]);
	work.library[1].isProtected = true;
	work.library[1].protectedByCollection = { title: 'Family' };
	expect(await done('tv', [1], { cleanup: 'free' })).toContain('stays');
});

it('says and records what was done when it breaks off halfway', async () => {
	/** One that refuses what it's told to. */
	const through = async (to: string, refuses: (what: string) => number) => {
		const server = http.createServer((req, res) => {
			const no = refuses(`${req.method} ${req.url}`);
			if (no) return void res.writeHead(no, { 'content-type': 'application/json' }).end('{"message":"Not now"}');
			req.pipe(http.request(new URL(req.url!, to), { method: req.method, headers: req.headers }, (from) => (res.writeHead(from.statusCode!, from.headers), void from.pipe(res))));
		});
		await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
		return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, close: () => server.close() };
	};
	const log = async () => wordsOf((await owner.go('/manage/changes')).html);
	let status = 500;
	let marks = 0;
	const cleaner = await through(services.prunerrxt, (what) => (/^POST .*mark-deletion/.test(what) && ++marks === 2 ? status : 0));
	const sonarr = await through(shows.url, (what) => (/^PUT .*series.editor/.test(what) ? 500 : 0));
	try {
		await owner.post('/manage?/save', { id: 'prunerrxt', url: cleaner.url, key: KEYS.prunerrxt });
		await owner.post('/manage?/save', { id: 'sonarr', url: sonarr.url, key: KEYS.sonarr });
		work.library.push({ ...work.library[0], id: '81', tmdbId: 82, title: NAMES.movie[2] } as (typeof work.library)[0]);
		const first = await done('movie', [1, 2], { profile: 6, cleanup: 7 });
		expect(first).toMatch(/^Partly done: quality .+ \(The Long Tide, Harbour Lights\), library cleanup: remove in 7 days \(The Long Tide\)\. /);
		expect(await log()).toContain('library cleanup: remove in 7 days (The Long Tide)');

		// One that it says no to doesn't keep the others from it.
		[status, marks] = [409, 0];
		expect(await done('movie', [2, 1], { cleanup: 14 })).toBe('2 movies were changed. PrunerrXT refused The Long Tide.');
		marks = 1;
		expect(await done('movie', [1], { cleanup: 14 })).toBe('PrunerrXT refused The Long Tide.');

		expect(await done('tv', [1, 2], { monitors: 'none', profile: 6 })).toMatch(/^Partly done: episodes to monitor: nothing \(Kitchen Rivals, Little Foxes\)\. /);
		expect(shows.asked.map((a) => a.what)).toEqual(['POST /seasonpass']);
		expect(await log()).toContain('episodes to monitor: nothing (Kitchen Rivals, Little Foxes)');
	} finally {
		cleaner.close();
		sonarr.close();
		await owner.post('/manage?/save', { id: 'prunerrxt', url: services.prunerrxt, key: KEYS.prunerrxt });
		await owner.post('/manage?/save', { id: 'sonarr', url: shows.url, key: KEYS.sonarr });
	}
});

it.skipIf(!CHROME).for([1280, 390])('has every option on one page, %i wide', { timeout: 40_000 }, async (width) => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	try {
		const page = await browser.newPage({ viewport: { width, height: 800 }, serviceWorkers: 'block' });
		page.setDefaultTimeout(8000);
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		await page.context().addCookies([...owner.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		await page.goto(`${app.url}/library?kind=movie`, { waitUntil: 'networkidle' });
		await page.getByRole('button', { name: 'Select', exact: true }).click();
		await page.getByRole('button', { name: /^Select all/ }).click();
		await page.getByRole('button', { name: /^Change them/ }).click();
		const popup = page.getByRole('dialog');
		const menu = (name: string) => popup.getByRole('combobox', { name, exact: true });
		await menu('Library cleanup').waitFor();
		expect(await popup.getByRole('combobox').count()).toBe(6);
		const save = popup.locator('form button.pri');
		expect(await save.isDisabled()).toBe(true);
		await menu('Quality').selectOption('Ultra HD 4K');
		expect(await save.innerText()).toBe('Save 1 change for 4 movies');
		await menu('Tags').selectOption('Add');
		expect(await save.isDisabled()).toBe(true);
		await popup.getByText('family', { exact: true }).click();
		expect(await save.isDisabled()).toBe(false);
		// What removes them later asks first.
		await menu('Library cleanup').selectOption('Remove in 7 days');
		expect(await save.isDisabled()).toBe(true);
		await popup.getByRole('checkbox', { name: /^Yes, remove 4 movies/ }).check();
		await menu('Library cleanup').selectOption('No change');
		await save.click();
		await popup.getByText('4 movies were changed.').waitFor();
		expect(movies.asked).toEqual([{ what: 'PUT /movie/editor', body: { movieIds: expect.any(Array), qualityProfileId: 6, tags: [1], applyTags: 'add' } }]);
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
