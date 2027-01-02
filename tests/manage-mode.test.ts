import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, shows, Visitor, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, resetShelf, resetWork, shelf, startStandIns, work } from './stand-ins.ts';

/** Managing a movie or a show on its own page, and the popup with what is needed most often. */
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
let friend: Visitor;
let browser: Browser;
beforeAll(async () => {
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	await owner.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'seerr', 'sonarr', 'radarr', 'sabnzbd', 'prunerrxt'] as const) await owner.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	control.person = PEOPLE.friend;
	friend = new Visitor(app.url);
	await friend.go('/auth/login?with=authentik');
	if (CHROME) browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
}, 60_000);
afterAll(async () => {
	await browser?.close();
	await app?.stop();
	s?.close();
});
beforeEach(() => (resetShelf(), resetWork()));

const see = async (path: string) => JSON.parse((await owner.go(`/manage/title/${path}`)).html);
const act = async (key: string, body: object, v = owner) => {
	const r = await v.go(`/manage/title/${key}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	return { status: r.status, message: JSON.parse(r.html).message as string };
};
/** What was sent to Sonarr and Radarr, without looking. */
const sent = () => shelf.asked.filter((a) => !a.includes(' looked ')).map((a) => a.trim());

it('knows what is set for a title', async () => {
	expect(await see('sonarr-12')).toMatchObject({ missing: 1, folder: '/data/tv/kitchen', tags: [1], tagNames: ['family'], options: { newSeasons: 'all', type: 'standard', seasonFolders: 'true' }, file: null });
	expect(await see('radarr-31')).toMatchObject({ missing: 0, folder: '/data/movies/tide', tags: [], tagNames: [], options: { from: 'released' }, file: { id: 310, qualityName: 'Bluray-1080p' } });
	const choices = await see('sonarr-12?get=choices');
	expect(choices).toMatchObject({ tags: [{ id: 1, name: 'family' }, { id: 2, name: 'keep' }], qualities: [{ id: 7, name: 'Bluray-1080p' }, { id: 3, name: 'WEBDL-1080p' }], languages: [{ id: 1, name: 'English' }, { id: 2, name: 'French' }] });
	expect(choices.folders[0].path).toBe('/data/tv');
	const going = (await see('sonarr-12?get=episodes&season=2')).episodes.filter((e: { percent: number | null }) => e.percent !== null);
	// The other one is in the queue, but only waits for its turn.
	expect(going).toHaveLength(1);
});

it('changes one setting at a time, and nothing else along with it', async () => {
	for (const [key, body] of [
		['sonarr-12', { do: 'option', name: 'newSeasons', value: 'none' }], ['sonarr-12', { do: 'option', name: 'type', value: 'anime' }], ['sonarr-12', { do: 'option', name: 'seasonFolders', value: 'false' }],
		['radarr-31', { do: 'option', name: 'from', value: 'inCinemas' }], ['sonarr-12', { do: 'monitors', how: 'future' }], ['sonarr-12', { do: 'monitors', how: 'none' }],
		['sonarr-12', { do: 'folder', to: '/data/tv', move: true }], ['radarr-31', { do: 'folder', to: '/data/movies', move: false }],
		['sonarr-12', { do: 'tags', tags: [2], add: '' }], ['radarr-31', { do: 'tags', tags: [], add: 'Movie Night!' }], ['radarr-31', { do: 'tags', tags: [1], add: 'KEEP' }], ['radarr-31', { do: 'tags', tags: [], add: 'Été à Łódź' }],
		['sonarr-12', { do: 'details', file: 502, quality: 7, languages: [2, 1] }], ['radarr-31', { do: 'details', file: 310, quality: 3, languages: [1] }]
	] as [string, object][]) expect((await act(key, body)).status, JSON.stringify(body)).toBe(200);
	const revision = '"revision":{"version":1,"real":0,"isRepack":false}';
	expect(sent()).toEqual([
		'sonarr PUT /series/editor {"seriesIds":[12],"monitorNewItems":"none"}', 'sonarr PUT /series/editor {"seriesIds":[12],"seriesType":"anime"}', 'sonarr PUT /series/editor {"seriesIds":[12],"seasonFolder":false}',
		'radarr PUT /movie/editor {"movieIds":[31],"minimumAvailability":"inCinemas"}',
		'sonarr POST /seasonpass {"series":[{"id":12,"monitored":true}],"monitoringOptions":{"monitor":"future"}}', 'sonarr POST /seasonpass {"series":[{"id":12,"monitored":false}],"monitoringOptions":{"monitor":"none"}}',
		'sonarr PUT /series/editor {"seriesIds":[12],"rootFolderPath":"/data/tv","moveFiles":true}', 'radarr PUT /movie/editor {"movieIds":[31],"rootFolderPath":"/data/movies","moveFiles":false}',
		'sonarr PUT /series/editor {"seriesIds":[12],"tags":[2],"applyTags":"replace"}', 'radarr POST /tag {"label":"movie-night"}', 'radarr PUT /movie/editor {"movieIds":[31],"tags":[3],"applyTags":"replace"}',
		'radarr PUT /movie/editor {"movieIds":[31],"tags":[1,2],"applyTags":"replace"}', 'radarr POST /tag {"label":"ete-a-lodz"}', 'radarr PUT /movie/editor {"movieIds":[31],"tags":[3],"applyTags":"replace"}',
		`sonarr PUT /episodefile/editor {"episodeFileIds":[502],"languages":[{"id":1,"name":"English"},{"id":2,"name":"French"}],"quality":{"quality":{"id":7,"name":"Bluray-1080p"},${revision}}}`,
		`radarr PUT /moviefile/editor {"movieFileIds":[310],"languages":[{"id":1,"name":"English"}],"quality":{"quality":{"id":3,"name":"WEBDL-1080p"},${revision}}}`
	]);
});

it('works on several episodes, and renames and searches by season', async () => {
	expect((await act('sonarr-12', { do: 'missing' })).message).toBe('Sonarr is looking for 1 missing episode.');
	expect((await act('sonarr-12', { do: 'many', episodes: [101, 201], what: 'search' })).status).toBe(200);
	await expect.poll(() => work.commands.length).toBe(3);
	await act('sonarr-12', { do: 'many', episodes: [101, 201], what: 'off' });
	expect((await act('sonarr-12', { do: 'many', episodes: [101, 201], what: 'files' })).message).toBe('1 file of Kitchen Rivals was deleted.');
	expect((await see('sonarr-12?get=renames&season=1')).renames).toEqual([{ from: 'old-502.mkv', to: 'new-502.mkv' }, { from: 'old-503.mkv', to: 'new-503.mkv' }]);
	await act('sonarr-12', { do: 'rename', season: 1 });
	expect((await act('sonarr-12', { do: 'rename', season: 2 })).message).toContain('already has the right name');
	expect(work.commands).toEqual([{ name: 'MissingEpisodeSearch', seriesId: 12 }, { name: 'EpisodeSearch', episodeIds: [101] }, { name: 'EpisodeSearch', episodeIds: [201] }, { name: 'RenameFiles', seriesId: 12, files: [502, 503] }]);
	expect(sent()).toEqual(['sonarr PUT /episode/monitor {"episodeIds":[101,201],"monitored":false}', 'sonarr DELETE /episodefile/bulk {"episodeFileIds":[501]}']);
	expect((await see('sonarr-12?get=past&season=1&episode=102')).past).toHaveLength(2);
});

it('deletes no file with another episode in it before that one was named', async () => {
	// Episodes 2 and 3 are one file.
	shelf.episodes.find((e) => e.id === 103)!.episodeFileId = 502;
	shelf.files = shelf.files.filter((f) => f.id !== 503);
	for (const body of [{ do: 'many', episodes: [101, 102], what: 'files' }, { do: 'files', season: 1, episode: 102 }, { do: 'fix', season: 1, episode: 102 }, { do: 'fix', season: 1, episode: 102, also: [101] }]) {
		const { status, message } = await act('sonarr-12', body);
		expect([status, message], JSON.stringify(body)).toEqual([400, 'The same file also holds season 1, episode 3. Close this and open it again.']);
	}
	expect((await act('sonarr-12', { do: 'files', season: 1, episode: 102, also: 'x' })).status).toBe(400);
	expect(sent()).toEqual([]);
	// Both were picked, or the other one was named.
	expect((await act('sonarr-12', { do: 'fix', season: 1, episode: 102, also: [103] })).status).toBe(200);
	expect(work.commands).toEqual([{ name: 'EpisodeSearch', episodeIds: [102, 103] }]);
	resetShelf();
	shelf.episodes.find((e) => e.id === 103)!.episodeFileId = 502;
	expect((await act('sonarr-12', { do: 'many', episodes: [102, 103], what: 'files' })).message).toBe('1 file of Kitchen Rivals was deleted.');
});

it('adds files that are on the disk already, only from the list it showed', async () => {
	shelf.strays = [1, 2].map((n) => ({ path: `/data/tv/kitchen/loose-${n}.mkv`, relativePath: `loose-${n}.mkv`, size: 2e9, quality: { quality: { id: 3, name: 'WEBDL-1080p' } }, languages: [{ id: 1, name: 'English' }], ...(n === 1 && { series: { id: 12 }, episodes: [{ id: 201 }] }) }));
	const { list, files, episodes } = await see('sonarr-12?get=strays');
	expect(shelf.asked).toEqual(['sonarr looked ?folder=/data/tv/kitchen&filterExistingFiles=true']);
	expect(files).toEqual([{ n: 0, name: 'loose-1.mkv', note: 'WEBDL-1080p · 2.0 GB', episodes: [201] }, { n: 1, name: 'loose-2.mkv', note: 'WEBDL-1080p · 2.0 GB', episodes: [] }]);
	expect(episodes.length).toBeGreaterThan(5);
	const add = (key: string, files: object, from = list) => act(key, { do: 'add', list: from, files });
	for (const wrong of [[], [{ n: 0, episodes: [] }], [{ n: 0, episodes: [9999] }], [{ n: 7, episodes: [201] }], [{ n: 0, episodes: [201] }, { n: 1, episodes: [201] }], [{ n: 0, episodes: [201] }, { n: 0, episodes: [202] }]]) expect((await add('sonarr-12', wrong)).status, JSON.stringify(wrong)).toBe(400);
	expect((await add('radarr-31', [{ n: 0, episodes: [] }])).status).toBe(400);
	expect((await add('sonarr-12', [{ n: 0, episodes: [201] }], 'made-up')).status).toBe(400);
	expect(work.commands).toEqual([]);
	expect((await add('sonarr-12', [{ n: 1, episodes: [202] }])).message).toBe('Sonarr is adding 1 file to Kitchen Rivals.');
	expect(work.commands).toMatchObject([{ name: 'ManualImport', files: [{ path: '/data/tv/kitchen/loose-2.mkv', seriesId: 12, episodeIds: [202] }] }]);
	// Once only.
	expect((await add('sonarr-12', [{ n: 0, episodes: [201] }])).status).toBe(400);
});

it('refuses what makes no sense, before anything is sent', async () => {
	for (const [key, body] of [
		['sonarr-12', { do: 'option', name: 'from', value: 'released' }], ['radarr-31', { do: 'option', name: 'type', value: 'anime' }], ['sonarr-12', { do: 'option', name: 'type', value: 'toString' }], ['sonarr-12', { do: 'option', name: '__proto__', value: 'x' }],
		['radarr-31', { do: 'monitors', how: 'all' }], ['sonarr-12', { do: 'monitors', how: 'pilot' }], ['sonarr-12', { do: 'folder', to: '/etc', move: true }], ['sonarr-12', { do: 'folder', to: '/data/tv' }],
		['sonarr-12', { do: 'tags', tags: [99], add: '' }], ['sonarr-12', { do: 'tags', tags: [1, 1], add: '' }], ['sonarr-12', { do: 'tags', tags: [], add: '!!!' }],
		['sonarr-12', { do: 'details', file: 999, quality: 7, languages: [1] }], ['sonarr-12', { do: 'details', file: 501, quality: 99, languages: [1] }], ['sonarr-12', { do: 'details', file: 501, quality: 7, languages: [] }], ['radarr-31', { do: 'details', file: 501, quality: 7, languages: [1] }],
		['sonarr-12', { do: 'many', episodes: [], what: 'files' }], ['sonarr-12', { do: 'many', episodes: [101, 9999], what: 'files' }], ['sonarr-12', { do: 'many', episodes: [101], what: 'remove' }], ['radarr-31', { do: 'many', episodes: [101], what: 'files' }], ['sonarr-12', { do: 'many', episodes: [202], what: 'files' }]
	] as [string, object][]) expect((await act(key, body)).status, JSON.stringify(body)).toBe(400);
	shelf.show.monitored = false;
	expect((await act('sonarr-12', { do: 'missing' })).message).toContain('Turn on Monitored first');
	expect(sent()).toEqual([]);
	expect(work.commands).toEqual([]);
});

it('has a page for what isn’t in the library yet, for managers only', async () => {
	const there = await owner.go('/title/sonarr-12?manage');
	expect(shows(there.html, 'Kitchen Rivals')).toBe(true);
	Object.assign(shelf.movie, { title: 'Not There Yet', tmdbId: 7777 });
	const page = await owner.go('/title/radarr-31?manage');
	expect(page.status).toBe(200);
	expect(shows(page.html, 'Not There Yet')).toBe(true);
	expect((await owner.go('/title/radarr-99999')).status).toBe(404);
	for (const key of ['sonarr-12', 'radarr-31']) {
		const no = await friend.go(`/title/${key}?manage`);
		expect(no.status).toBe(404);
		expect(wordsOf(no.html)).not.toMatch(/Not There Yet|Sonarr|Radarr/);
	}
	// Somebody else can write it behind the address, and gets the page as it always is.
	expect(wordsOf((await friend.go('/title/101?manage')).html)).not.toMatch(/Manage|Radarr|Done/);
});

const open = async (width: number, path: string) => {
	const context = await browser.newContext({ viewport: { width, height: 800 }, serviceWorkers: 'block', hasTouch: width < 600, isMobile: width < 600 });
	await context.addCookies([...owner.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
	const page = await context.newPage();
	page.setDefaultTimeout(10_000);
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	await page.goto(app.url + path);
	return { page, errors, popup: page.locator('dialog[open]'), [Symbol.asyncDispose]: () => context.close() };
};

it.skipIf(!CHROME).for([1440, 390])('manages a show on its page, %i wide', async (width) => {
	await using t = await open(width, '/title/201');
	const { page, popup, errors } = t;
	await page.getByRole('link', { name: 'Manage show: Kitchen Rivals' }).click();
	await page.waitForURL('**/title/201?manage');
	await page.getByRole('button', { name: /^Season 1/ }).click();
	await page.getByRole('button', { name: 'Salt and Smoke' }).click();
	await page.getByRole('button', { name: 'Quality and language' }).waitFor();
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

	// The red one is at the far right.
	const [remove, main] = [await page.getByRole('button', { name: 'Remove', exact: true }).boundingBox(), await page.getByRole('button', { name: 'Search for missing (1)' }).boundingBox()];
	expect(remove!.x).toBeGreaterThan(main!.x + main!.width);

	await page.getByRole('button', { name: 'What to monitor' }).click();
	await page.getByRole('menuitem', { name: 'Future episodes' }).click();
	await expect.poll(sent).toEqual(['sonarr POST /seasonpass {"series":[{"id":12,"monitored":true}],"monitoringOptions":{"monitor":"future"}}']);

	await page.getByRole('button', { name: 'Select', exact: true }).click();
	// The whole row reacts, not only the box.
	await page.getByText('Salt and Smoke').click();
	await page.getByText('Knives Out Back').click({ modifiers: ['Shift'] });
	await page.getByText('2 selected').waitFor();
	// On the box itself too, which then says the same.
	const boxes = page.getByRole('checkbox', { name: /^Select episode/ });
	await boxes.first().click();
	await boxes.nth(2).click({ modifiers: ['Shift'] });
	const on = await boxes.evaluateAll((all) => all.filter((b) => (b as HTMLInputElement).checked).length);
	await page.getByText(`${on} selected`).waitFor();
	expect(on).toBeGreaterThan(2);
	await page.getByRole('button', { name: 'Stop', exact: true }).click();
	await page.getByRole('button', { name: 'Select', exact: true }).click();
	await page.getByText('Salt and Smoke').click();
	await page.getByText('Knives Out Back').click();
	await page.getByText('2 selected').waitFor();
	await page.getByRole('button', { name: 'Delete files' }).click();
	expect(sent()).toHaveLength(1);
	await popup.getByRole('button', { name: 'Yes, delete them' }).click();
	await expect.poll(() => sent().at(-1)).toBe('sonarr DELETE /episodefile/bulk {"episodeFileIds":[502,503]}');
	await expect.poll(() => popup.count()).toBe(0);
	await page.getByRole('button', { name: 'Stop', exact: true }).click();

	// A refused change goes back to what it was.
	shelf.refuse = 'Not now.';
	const menu = page.getByRole('combobox', { name: 'Type', exact: true });
	await menu.selectOption('Anime');
	await page.getByText('Not now.').waitFor();
	await expect.poll(() => menu.inputValue()).toBe('standard');
	shelf.refuse = '';

	await page.getByRole('link', { name: 'Done' }).click();
	await page.waitForURL('**/title/201');
	await page.getByRole('link', { name: 'Manage show: Kitchen Rivals' }).waitFor();
	expect(errors).toEqual([]);
});

it.skipIf(!CHROME)('names the other episode of a file before it goes', async () => {
	shelf.episodes.find((e) => e.id === 103)!.episodeFileId = 502;
	shelf.files = shelf.files.filter((f) => f.id !== 503);
	await using t = await open(390, '/title/201?manage&season=1');
	const { page, popup } = t;
	const says = popup.getByText('The same file also holds season 1, episode 3. It loses its file too.');
	await page.getByRole('button', { name: 'Salt and Smoke' }).click();
	for (const name of ['Fix a bad copy', 'Delete file']) {
		await page.getByRole('button', { name, exact: true }).click();
		await says.waitFor();
		await popup.getByRole('button', { name: 'Close' }).click();
	}
	await page.getByRole('button', { name: 'Select', exact: true }).click();
	await page.getByText('Salt and Smoke').click();
	await page.getByRole('button', { name: 'Delete files' }).click();
	await says.waitFor();
	expect(sent()).toEqual([]);
	await popup.getByRole('button', { name: 'Yes, delete them' }).click();
	await expect.poll(sent).toEqual(['sonarr DELETE /episodefile/bulk {"episodeFileIds":[502]}']);
});

it.skipIf(!CHROME)('reloads once when its part can’t be loaded, and then says so', async () => {
	const dir = 'build/client/_app/immutable/chunks';
	const part = readdirSync(dir).find((f) => f.endsWith('.js') && readFileSync(`${dir}/${f}`, 'utf8').includes('What to do with the selected episodes'))!;
	await using t = await open(1440, '/title/201');
	const { page } = t;
	let loads = 0;
	page.on('request', (r) => void (r.isNavigationRequest() && loads++));
	await page.route((u) => u.pathname.endsWith(part), (r) => r.fulfill({ status: 429 }));
	await page.goto(`${app.url}/title/201?manage`);
	await page.getByText('This can’t be loaded right now.').waitFor();
	expect(loads).toBe(2);
	await page.unrouteAll();
	await page.getByRole('button', { name: 'Try again' }).click();
	await page.getByRole('heading', { name: 'Settings' }).waitFor();
});

it.skipIf(!CHROME)('manages a movie on its page, and takes it out after asking', async () => {
	await using t = await open(1440, '/title/101?manage');
	const { page, popup, errors } = t;
	await page.getByRole('button', { name: 'Change tags' }).click();
	await popup.getByText('keep', { exact: true }).click();
	await popup.getByRole('button', { name: 'Save' }).click();
	await expect.poll(sent).toEqual(['radarr PUT /movie/editor {"movieIds":[31],"tags":[2],"applyTags":"replace"}']);
	await popup.waitFor({ state: 'hidden' });
	await page.getByText('keep', { exact: true }).and(page.locator(':not(dialog *)')).waitFor();
	await page.getByRole('button', { name: 'Remove', exact: true }).click();
	const yes = popup.locator('.danger');
	expect(await yes.isDisabled()).toBe(true);
	await popup.getByText('Keep the files').click();
	await yes.click();
	await expect.poll(() => sent().at(-1)).toBe('radarr DELETE /movie/31?deleteFiles=false');
	await popup.getByRole('button', { name: 'Done' }).click();
	await page.waitForURL('**/library');
	expect(errors).toEqual([]);
});

it.skipIf(!CHROME)('keeps the popup short, and leads from there to everything', async () => {
	await using t = await open(390, '/browse/new-movies');
	const { page, popup, errors } = t;
	await page.waitForTimeout(500);
	await page.locator('.grid a').filter({ hasText: 'The Long Tide' }).first().click();
	await popup.getByRole('button', { name: /^Quick manage/ }).click();
	const quick = page.getByRole('dialog', { name: 'The Long Tide' }).last();
	await quick.getByLabel('Monitored').waitFor();
	expect((await quick.locator('.last').locator('button, a').allInnerTexts()).map((x) => x.trim())).toEqual(['Search', 'Pick a download', 'Manage movie', 'Remove']);
	await quick.getByRole('link', { name: 'Manage movie' }).click();
	await page.waitForURL(/\/title\/101\?manage/);
	await page.getByRole('heading', { name: 'Settings' }).waitFor();
	expect(await popup.count()).toBe(0);
	expect(errors).toEqual([]);
});

it.skipIf(!CHROME).for([1440, 390])('shows the seasons and files in Quick manage, and its title opens the page, %i wide', async (width) => {
	await using t = await open(width, '/library?kind=tv');
	const { page, popup, errors } = t;
	await page.waitForLoadState('networkidle');
	await page.locator('ul.grid button', { hasText: 'Kitchen Rivals' }).click();
	const season = popup.getByRole('button', { name: /^Season 1/ });
	expect(await season.innerText()).toMatch(/\d+ of \d+ episodes/);
	await season.click();
	await popup.getByText('Salt and Smoke').waitFor();
	expect(await popup.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
	// It is only to look at.
	expect(await popup.getByRole('checkbox', { name: /episode/ }).count()).toBe(0);
	expect(sent()).toEqual([]);
	await popup.getByRole('link', { name: 'Kitchen Rivals' }).click();
	await page.waitForURL(/\/title\/(201|sonarr-12)$/);

	await page.goto(app.url);
	await page.waitForLoadState('networkidle');
	await page.locator('a[href="/title/101"]').last().click();
	await popup.getByRole('button', { name: 'Quick manage' }).click();
	await popup.getByRole('heading', { name: 'File' }).waitFor();
	expect(await popup.last().innerText()).toContain('Bluray-1080p');

	// The preview on Home has it too.
	await page.goto(app.url);
	await page.waitForLoadState('networkidle');
	await page.locator('a[href="/title/104"]').first().click();
	await popup.getByRole('link', { name: 'Midnight Bakery', exact: true }).click();
	await page.waitForURL('**/title/104');
	expect(errors).toEqual([]);
});
