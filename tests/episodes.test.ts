import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, seerrState, startStandIns, type Persona } from './stand-ins.ts';

/** Requests for single episodes: who may, what they count, what Sonarr is told, and how they end. */
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
let friend: Visitor;
let family: Visitor;
let arr: Server;
let arrUrl = '';

interface Ep { id: number; seriesId: number; seasonNumber: number; episodeNumber: number; monitored: boolean; hasFile: boolean; airDate: string }
interface Show { id: number; title: string; tvdbId: number; monitored: boolean; seasons: { seasonNumber: number; monitored: boolean }[] }
/** A Sonarr with nothing in it, which knows one show by its number at TVDB. */
const fresh = () => ({ shows: [] as Show[], episodes: [] as Ep[], queue: [] as { id: number; seriesId: number; episode: Ep; size: number; sizeleft: number; downloadId: string; trackedDownloadState: string; trackedDownloadStatus: string }[], told: [] as { what: string; body: Record<string, unknown> }[], next: 40, down: false });
let sonarr = fresh();
const stat = (x: Show) => ({ ...x, seasons: x.seasons.map((q) => { const e = sonarr.episodes.filter((e) => e.seriesId === x.id && e.seasonNumber === q.seasonNumber); return { ...q, statistics: { episodeFileCount: e.filter((e) => e.hasFile).length, episodeCount: e.filter((e) => e.hasFile || (e.monitored && e.airDate < '2050')).length, totalEpisodeCount: e.length, ...(e.some((e) => e.monitored && e.airDate > '2050') ? { nextAiring: '2099-01-01T12:00:00Z' } : {}) } }; }) });
const episodesFor = (seriesId: number) => [1, 2, 3, 4].flatMap((season) => [1, 2, 3, 4, 5, 6, 7, 8].map((n): Ep => ({ id: seriesId * 1000 + season * 100 + n, seriesId, seasonNumber: season, episodeNumber: n, monitored: false, hasFile: false, airDate: n === 8 ? '2099-01-01' : `2024-0${season}-0${n}` })));
const SHOW = 502;
const TVDB = 7502;
const startArr = async () => {
	arr = createServer(async (req, res) => {
		const url = new URL(req.url!, 'http://x');
		const path = url.pathname.replace('/api/v3', '');
		let raw = '';
		for await (const part of req) raw += part;
		const body = raw ? JSON.parse(raw) : {};
		const say = (value: unknown, status = 200) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
		if (sonarr.down) return say({}, 503);
		if (req.method !== 'GET') sonarr.told.push({ what: `${req.method} ${path}`, body });
		const one = path.match(/^\/series\/(\d+)$/);
		if (path === '/system/status') return say({ appName: 'Sonarr', version: '4.0', startTime: '2025-01-01T00:00:00Z' });
		if (path === '/qualityprofile') return say([{ id: 4, name: 'HD' }]);
		if (path === '/rootfolder') return say([{ path: '/data/tv', freeSpace: 1e12 }]);
		if (path === '/series/lookup') return say([{ title: 'Harbourmouth', tvdbId: TVDB, seasons: [1, 2, 3, 4].map((seasonNumber) => ({ seasonNumber, monitored: true })) }]);
		if (path === '/series' && req.method === 'POST') {
			const made = { ...body, id: ++sonarr.next } as Show;
			sonarr.shows.push(made);
			sonarr.episodes.push(...episodesFor(made.id));
			return say(made, 201);
		}
		if (path === '/series') return say(sonarr.shows.map(stat).filter((x) => !url.searchParams.has('tvdbId') || x.tvdbId === Number(url.searchParams.get('tvdbId'))));
		if (one) {
			const show = sonarr.shows.find((x) => x.id === Number(one[1]));
			if (!show) return say({ message: 'NotFound' }, 404);
			if (req.method === 'PUT') {
				Object.assign(show, body);
				for (const x of show.seasons) for (const e of sonarr.episodes) if (e.seriesId === show.id && e.seasonNumber === x.seasonNumber) e.monitored = x.monitored;
			}
			return say(show);
		}
		if (path === '/episode') return say(sonarr.episodes.filter((e) => e.seriesId === Number(url.searchParams.get('seriesId'))));
		if (path === '/episode/monitor') return sonarr.episodes.filter((e) => body.episodeIds.includes(e.id)).forEach((e) => (e.monitored = body.monitored)), say([], 202);
		if (path === '/queue') return say({ totalRecords: sonarr.queue.length, records: sonarr.queue });
		if (path.startsWith('/queue/')) return (sonarr.queue = sonarr.queue.filter((q) => !path.endsWith(`/${q.id}`))), say({});
		if (path === '/command') return say({ id: 1 }, 201);
		say([]);
	});
	await new Promise<void>((go) => arr.listen(0, '127.0.0.1', go));
	arrUrl = `http://127.0.0.1:${(arr.address() as AddressInfo).port}`;
};
const as = async (p: Persona) => {
	control.person = p;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
/** What the site answered to a button. */
const said = (at: { html: string }) => at.html.match(/\bmessage:"([^"]*)"/)?.[1] ?? '';
beforeAll(async () => {
	s = await startStandIns();
	await startArr();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	await owner.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	seerrState.tvdb = { [SHOW]: TVDB };
	for (const id of ['plex', 'seerr'] as const) await owner.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	await owner.post('/manage?/save', { id: 'sonarr', url: arrUrl, key: 'key' });
	friend = await as(PEOPLE.friend);
	family = await as(PEOPLE.family);
}, 60_000);
afterAll(async () => {
	await app?.stop();
	s?.close();
	arr?.close();
});
const rules = (shows: string, seasonMax = '') => owner.post('/manage/people', { id: 'u-friend', rules: 'own', apps: 'on', movies: 'seerr', shows, movieMax: '', seasonMax, days: '7' });
beforeEach(async () => {
	resetSeerr();
	seerrState.users[2].email = PEOPLE.family.email;
	sonarr = fresh();
	// Whatever is left of the last test.
	sql('DELETE FROM episode_requests');
	sql('DELETE FROM approvals');
	sql('DELETE FROM seerr_before');
	await owner.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	await rules('seerr');
});

function sql(text: string) {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try {
		return db.prepare(text).all();
	} finally {
		db.close();
	}
}
interface Stored { id: number; user_id: string; season: number; episodes: string; status: number; ids: string }
const stored = () => sql('SELECT * FROM episode_requests ORDER BY id') as unknown as Stored[];
const ask = (who: Visitor, ...episodes: string[]) => who.post(`/title/tv-${SHOW}?/request`, { title: `tv-${SHOW}`, episode: episodes });
const list = async (who: Visitor, season: number) => JSON.parse((await who.go(`/title/tv-${SHOW}/seasons?season=${season}`)).html) as { number: number; title: string; text: string; canRequest: boolean }[];
const wanted = () => sonarr.episodes.filter((e) => e.monitored).map((e) => `${e.seasonNumber}-${e.episodeNumber}`);
const told = (what: string) => sonarr.told.filter((t) => t.what === what);
const downloading = (season: number, numbers: number[], state = 'downloading') => {
	for (const n of numbers) sonarr.queue.push({ id: sonarr.queue.length + 1, seriesId: sonarr.next, episode: sonarr.episodes.find((e) => e.seasonNumber === season && e.episodeNumber === n)!, size: 100, sizeleft: 50, downloadId: `d${season}-${numbers.join()}`, trackedDownloadState: state, trackedDownloadStatus: 'ok' });
};

it('gets only the episode that was asked for, once it is approved', async () => {
	const all = await list(friend, 2);
	expect(all.map((e) => e.canRequest)).toEqual([true, true, true, true, true, true, true, false]);
	expect(all[7].text).toContain('Comes out');
	expect(said(await ask(friend, '2-3'))).toContain('waiting for approval');
	expect(sonarr.told).toEqual([]);
	// Nobody has to ask twice, and the one that isn't out can't be asked for.
	expect(said(await ask(family, '2-3'))).toContain('nothing left to request');
	expect(said(await ask(family, '2-8'))).toContain('nothing left to request');
	expect((await list(family, 2))[2]).toMatchObject({ text: 'Waiting for approval', canRequest: false });

	const page = wordsOf((await owner.go('/requests')).html);
	expect(page).toContain('Season 2, episode 3');
	expect((await friend.post('/requests?/decide', { id: String(-stored()[0].id), choice: 'approve' })).status).toBe(403);
	expect(said(await owner.post('/requests?/decide', { id: String(-stored()[0].id), choice: 'approve' }))).toContain('Approved.');
	expect(wanted()).toEqual(['2-3']);
	expect(told('POST /series')[0].body).toMatchObject({ monitored: true, monitorNewItems: 'none', rootFolderPath: '/data/tv', addOptions: { monitor: 'skip', searchForMissingEpisodes: false } });
	expect(told('POST /command')[0].body).toMatchObject({ name: 'EpisodeSearch', episodeIds: [41_203] });
	expect(wordsOf((await friend.go('/requests?show=mine')).html)).toContain('Looking for the episode');
	// Seerr hears nothing of it.
	expect(seerrState.requests.some((r) => r.media.tmdbId === SHOW)).toBe(false);
});

it('can be declined', async () => {
	await ask(friend, '1-1', '1-2');
	expect(said(await owner.post('/requests?/decide', { id: String(-stored()[0].id), choice: 'decline' }))).toContain('Declined.');
	expect(sonarr.told).toEqual([]);
	expect((await list(friend, 1))[0].canRequest).toBe(true);
});

it('counts one season for the first episode of it, and nothing for the others', async () => {
	await rules('auto', '1');
	expect(said(await ask(friend, '2-1'))).toContain('Requested and approved.');
	expect(said(await ask(friend, '2-2', '2-3'))).toContain('Requested and approved.');
	// The limit is reached, for another season as for its episodes.
	expect(said(await ask(friend, '3-1'))).toContain('waiting for approval');
	expect(said(await friend.post(`/title/tv-${SHOW}?/request`, { title: `tv-${SHOW}`, season: '4' }))).toContain('waiting for approval');
	expect(wanted()).toEqual(['2-1', '2-2', '2-3']);
	// Cancelling gives no room back.
	for (const r of stored().filter((r) => r.season === 2)) expect(said(await friend.post('/requests?/cancel', { id: String(-r.id) }))).toContain('Request cancelled.');
	expect(wanted()).toEqual([]);
	expect(said(await ask(friend, '1-1'))).toContain('waiting for approval');
	expect(said(await ask(friend, '2-4'))).toContain('waiting for approval');
});

it('counts its season for the limit of one show, also when Seerr approves everything', async () => {
	seerrState.users[1].permissions = 32 | 128;
	await owner.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	expect(said(await ask(friend, '4-1', '2-1', '1-1'))).toBe('Requested. Some of it is waiting for approval.');
	expect(stored().map((r) => [r.season, r.status])).toEqual([[1, 2], [2, 2], [4, 1]]);
	expect(said(await ask(friend, '2-2'))).toContain('Requested and approved.');
	// The whole of a third season doesn't get through either.
	expect(said(await friend.post(`/title/tv-${SHOW}?/request`, { title: `tv-${SHOW}`, season: '3' }))).toContain('more than can be approved automatically');
});

it('can’t be asked for two seasons at the same moment to get past the limit', async () => {
	await rules('auto', '1');
	await Promise.all(['1-1', '2-1', '3-1', '4-1'].map((e) => ask(friend, e)));
	expect(stored().filter((r) => r.status === 2)).toHaveLength(1);
	expect(stored().filter((r) => r.status === 1)).toHaveLength(3);
});

it('has an admin look when Seerr has a limit for somebody', async () => {
	seerrState.users[1].permissions = 32 | 128;
	seerrState.limited = [2];
	await owner.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	expect(said(await ask(friend, '1-1'))).toContain('waiting for approval');
	seerrState.limited = [];
	expect(said(await ask(friend, '1-2'))).toContain('Requested and approved.');
});

it('is only for those who may ask for shows', async () => {
	await rules('no');
	expect((await friend.go(`/title/tv-${SHOW}/seasons?season=1`)).status).toBe(404);
	expect((await ask(friend, '1-1')).status).toBe(400);
	expect((await fetch(`${app.url}/title/tv-${SHOW}/seasons?season=1`, { redirect: 'manual' })).ok).toBe(false);
	expect(stored()).toEqual([]);
	expect((await ask(family, '1-1', 'x')).status).toBe(400);
	expect((await ask(family, '77-1')).status).toBe(400);
});

it('ends the downloads of what is cancelled, and of nothing else', async () => {
	await rules('auto');
	await ask(friend, '1-1', '1-2');
	const own = String(-stored()[0].id);
	// Only whoever asked can.
	expect((await family.post('/requests?/cancel', { id: own })).status).toBe(400);
	downloading(1, [1]);
	downloading(1, [2, 3]);
	expect(said(await friend.post('/requests?/cancel', { id: own }))).toContain('Request cancelled.');
	expect(wanted()).toEqual([]);
	expect(sonarr.queue.map((q) => q.episode.episodeNumber)).toEqual([2, 3]);
	expect(stored()).toEqual([]);

	await ask(friend, '1-4');
	downloading(1, [4], 'importing');
	expect(said(await friend.post('/requests?/cancel', { id: String(-stored()[0].id) }))).toContain('already been downloaded');
	expect(wanted()).toEqual(['1-4']);
	expect(stored()).toHaveLength(1);
	// Without Sonarr it can't be stopped, so it stays too.
	sonarr.down = true;
	expect((await friend.post('/requests?/cancel', { id: String(-stored()[0].id) })).status).toBe(400);
	expect(stored()).toHaveLength(1);
});

it('goes on when somebody cancels the whole season', async () => {
	await rules('auto');
	await ask(friend, '1-2');
	const show = sonarr.shows[0];
	for (const e of sonarr.episodes) if (e.seasonNumber === 1) e.monitored = true;
	show.seasons[0].monitored = true;
	const at = new Date(Date.now() - 3_600_000).toISOString();
	const media = { id: 90, tmdbId: SHOW, tvdbId: TVDB, mediaType: 'tv' as const, status: 3, seasons: [{ seasonNumber: 1, status: 3 }], downloadStatus: [], serviceId: 1, externalServiceId: show.id };
	seerrState.media.push(media);
	seerrState.requests.push({ id: 900, status: 2, type: 'tv', is4k: false, createdAt: at, updatedAt: at, media, seasons: [{ seasonNumber: 1, status: 2 }], requestedBy: seerrState.users[2] });
	await owner.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	downloading(1, [1]);
	downloading(1, [2]);
	expect(said(await family.post('/requests?/cancel', { id: '900' }))).toContain('Request cancelled.');
	expect(wanted()).toEqual(['1-2']);
	expect(sonarr.queue.map((q) => q.episode.episodeNumber)).toEqual([2]);
});

it.for<[string, object, string]>([
	['paused', { status: 'paused' }, 'Approved. Waiting to download'],
	['one without a time', { status: 'downloading' }, 'Downloading'],
	['one whose time is nothing', { status: 'downloading', timeleft: null }, 'Downloading'],
	['one with a time nobody can mean', { status: 'downloading', timeleft: '999999999.00:00:00' }, 'Downloading'],
	['something odd', { status: 7, timeleft: 7 }, 'Season 2, episode 3']
])('keeps the list when Sonarr’s queue has %s', { timeout: 20_000 }, async ([, extra, says]) => {
	await rules('auto');
	await ask(friend, '2-3');
	downloading(2, [3]);
	Object.assign(sonarr.queue[0], extra);
	await rules('seerr');
	await ask(friend, '3-1');
	const fresh = async () => {
		await owner.post('/manage?/save', { id: 'sonarr', url: arrUrl, key: 'key' });
		await owner.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
		return wordsOf((await owner.go('/requests')).html);
	};
	await expect.poll(fresh, { timeout: 8000 }).toContain(says);
	// What somebody else asks for meanwhile can still be approved.
	expect(await fresh()).toContain('Season 3, episode 1');
});

it('can be asked for again after the show was deleted here', async () => {
	await rules('auto');
	await ask(friend, '1-1');
	await ask(friend, '2-1');
	await rules('ask');
	await ask(friend, '3-1');
	const id = sonarr.shows[0].id;
	expect((await owner.go(`/manage/title/sonarr-${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ do: 'remove', id, files: true }) })).status).toBe(200);
	// What waits for approval stays.
	expect(stored().map((r) => r.season)).toEqual([3]);
});

it('tells when it is there, and when it can’t be had', async () => {
	await rules('auto');
	sonarr.down = true;
	expect((await ask(friend, '1-1')).status).toBe(400);
	sonarr.down = false;
	await ask(friend, '1-1');
	sonarr.episodes.find((e) => e.seasonNumber === 1 && e.episodeNumber === 1)!.hasFile = true;
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	await expect.poll(() => stored()[0]?.status, { timeout: 15_000 }).toBe(5);
	expect((await list(family, 1))[0]).toMatchObject({ text: 'Downloaded, but not in Plex yet', canRequest: false });
});

it('is picked in the preview, and on the page of the show', async () => {
	for (const width of [1440, 390]) {
		sql('DELETE FROM episode_requests');
		await owner.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
		const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
		try {
			const context = await browser.newContext({ viewport: { width, height: 800 }, serviceWorkers: 'block' });
			await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
			const page = await context.newPage();
			page.setDefaultTimeout(8000);
			await page.goto(`${app.url}/browse/popular?kind=tv`);
			await page.waitForTimeout(600);
			await page.locator(`a[href="/title/tv-${SHOW}"]`).first().click();
			const popup = page.locator('dialog[open]');
			const box = (name: string) => popup.getByRole('checkbox', { name, exact: true });
			const button = (name: RegExp) => popup.getByRole('button', { name });
			await button(/^Request/).click();
			await button(/^Choose seasons or episodes/).click();
			await button(/of Season 2$/).click();
			// As a whole first. Without one episode it isn't the season anymore.
			await box('3. Part 3').uncheck();
			await button(/^Request season 1 and 6 episodes/).waitFor();
			expect(await box('Season 2').isChecked()).toBe(false);
			await box('All seasons').check();
			await button(/^Request all seasons/).waitFor();
			expect(await box('3. Part 3').isChecked()).toBe(true);
			await box('All seasons').uncheck();
			expect(await button(/^Request/).isDisabled()).toBe(true);
			await box('3. Part 3').check();
			await box('5. Part 5').check();
			await button(/^Request 2 episodes/).click();
			await page.getByText('Requested. It’s waiting for approval.').waitFor();
			expect(stored().map((r) => [r.season, JSON.parse(r.episodes).map((e: { number: number }) => e.number)])).toEqual([[2, [3, 5]]]);

			await page.goto(`${app.url}/title/tv-${SHOW}`);
			await page.waitForTimeout(500);
			await page.getByRole('button', { name: /of Season 2$/ }).click();
			const list = page.getByRole('group', { name: 'Episodes of season 2' });
			await list.getByText('Waiting for approval').first().waitFor();
			expect(await list.getByRole('checkbox').count()).toBe(5);
			await list.getByRole('checkbox').first().check();
			await page.getByRole('button', { name: /^Request 1 episode/ }).click();
			await expect.poll(() => stored().length, { timeout: 5000 }).toBe(2);
			await expect.poll(() => list.count(), { timeout: 5000 }).toBe(0);
			expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
			expect(seerrState.requests.some((r) => r.media.tmdbId === SHOW)).toBe(false);
		} finally {
			await browser.close();
		}
	}
}, 60_000);

/** Sonarr has the show, and Seerr counts these seasons as on their way though nobody looks for them. */
async function put(marked: number[], monitored = false) {
	sonarr.shows = [{ id: 40, title: 'Harbourmouth', tvdbId: TVDB, monitored, seasons: [1, 2, 3, 4].map((n) => ({ seasonNumber: n, monitored: marked.includes(n) })) }];
	sonarr.episodes = episodesFor(40);
	seerrState.media.push({ id: 50, tmdbId: SHOW, tvdbId: TVDB, externalServiceId: 40, mediaType: 'tv', status: 3, seasons: [1, 2, 3, 4].map((n) => ({ seasonNumber: n, status: marked.includes(n) ? 3 : 1 })), downloadStatus: [] } as never);
	await app.stop(); await app.start({ LOCAL_LOGIN: 'true' });
	await new Promise((r) => setTimeout(r, 1500));
}
const rows = (html: string) => [...html.matchAll(/number:(\d+),name:"Season \d+"[^}]*status:\{[^}]*text:"([^"]*)"[^}]*\},canRequest:(true|false)/g)].map((m) => `${m[1]} ${m[2]} ${m[3]}`);
const see = async (who = friend) => rows((await who.go(`/title/tv-${SHOW}`)).html);
const want = (who: Visitor, ...season: string[]) => who.post(`/title/tv-${SHOW}?/request`, { title: `tv-${SHOW}`, season });
it('offers a season only once that Seerr counted as asked for, and lets the others through', { timeout: 60_000 }, async () => {
	await put([1]);
	expect(said(await want(friend, '1'))).toContain('waiting for approval');
	// It was asked for, so it can't be picked again.
	expect((await see())[0]).toBe('1 Waiting for approval false');
	// "All seasons" has everything that can be picked, also for somebody else.
	expect(said(await want(family))).not.toContain('nothing left to request');
	expect(seerrState.requests.flatMap((r) => r.seasons.map((x) => x.seasonNumber))).toEqual([2, 3, 4]);
});
it('the same when it was approved by itself', { timeout: 60_000 }, async () => {
	await put([1]);
	await rules('auto');
	expect(said(await want(friend, '1'))).toContain('approved');
	expect((await see())[0]).toBe('1 Approved. Looking for episodes false');
	expect((await want(friend, '1', '3')).status).toBe(200);
	expect(seerrState.requests.flatMap((r) => r.seasons.map((x) => x.seasonNumber))).toEqual([3]);
});
it('says what was asked for when Seerr refuses the rest', { timeout: 60_000 }, async () => {
	await put([1]);
	seerrState.users[1].permissions = 0;
	const a = said(await want(friend, '1', '3'));
	expect(stored()).toHaveLength(1);
	// Season 1 was requested, so this alone is wrong.
	expect(a).toBe('Only a part of it was requested. Your account isn’t allowed to request this.');
});
