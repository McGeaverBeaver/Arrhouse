import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { TaskLine } from '../src/lib/types.js';
import { App, shows as has, Visitor } from './app.ts';
import { arrShelf, movie, show } from './arr-shelf.ts';
import { control, KEYS, PEOPLE, startStandIns, type Persona } from './stand-ins.ts';

/** Long jobs run on the server: they go on without a browser, can be stopped, and never begin again by themselves. */
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let [owner, helper, friend]: Visitor[] = [];
let movies: Awaited<ReturnType<typeof arrShelf>>;
let shows: Awaited<ReturnType<typeof arrShelf>>;
const SETTINGS = { LOCAL_LOGIN: 'true', TEST_PACE: '0.02' };

const as = async (person: Persona) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/');
	return v;
};
const give = (id: string, on: boolean) => owner.post('/manage/people', { id, giving: '1', givingLibrary: '1', ...(on && { library: 'on' }) });
const title = (kind: 'movie' | 'tv', id: number) => `${kind === 'movie' ? 'Reel' : 'Serial'} ${id}`;
const post = (v: Visitor, at: string, body: object) => v.go(at, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const start = async (v: Visitor, kind: 'movie' | 'tv', ids: number[], what: object) => {
	const r = await post(v, '/library/change', { kind, ids, titles: ids.map((id) => title(kind, id)), ...what });
	expect(r.status, r.html).toBe(200);
	return (JSON.parse(r.html) as { task: number }).task;
};
const tasks = async (v = owner) => (JSON.parse((await v.go('/tasks')).html) as { tasks: TaskLine[] }).tasks;
const one = async (id: number, v = owner) => (await tasks(v)).find((t) => t.id === id);
const until = (id: number, state: TaskLine['state']) => expect.poll(async () => (await one(id))?.state, { timeout: 8000, interval: 20 }).toBe(state);
const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
const removed = () => movies.asked.filter((a) => a.what === 'DELETE /movie/editor').flatMap((a) => a.body.movieIds as number[]);
const log = async () => (await owner.go('/manage/changes')).html;

beforeAll(async () => {
	services = await startStandIns();
	movies = await arrShelf('movie', KEYS.radarr, range(1, 600).map((id) => movie(id, title('movie', id))), []);
	shows = await arrShelf('tv', KEYS.sonarr, range(1, 40).map((id) => show(id, title('tv', id), 4, 6)), []);
	app = await new App({ PLEX_TV_URL: services.tv, OWNER: PEOPLE.admin.email }).start(SETTINGS);
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const [id, url] of Object.entries({ plex: services.plex, radarr: movies.url, sonarr: shows.url })) await local.post('/manage?/save', { id, url, key: KEYS[id as 'plex'] });
	[owner, helper, friend] = [await as(PEOPLE.admin), await as(PEOPLE.family), await as(PEOPLE.friend)];
	await give(PEOPLE.family.sub, true);
}, 60_000);
afterAll(async () => {
	await app?.stop();
	for (const s of [services, movies, shows]) s?.close();
});
beforeEach(() => {
	for (const s of [movies, shows]) {
		s.asked.length = 0;
		Object.assign(s, { slow: 0, refuse: '', lasting: false });
	}
});

it('goes on without a browser, in small parts, and writes down once what was done', async () => {
	movies.slow = 30;
	const id = await start(owner, 'movie', range(1, 55), { do: 'remove', files: true });
	// Nobody looks at it in the meantime.
	await expect.poll(() => removed().length, { timeout: 8000 }).toBe(55);
	expect(Math.max(...movies.asked.map((a) => (a.body.movieIds as number[]).length))).toBe(10);
	await until(id, 'done');
	expect(await one(id)).toMatchObject({ name: 'Delete 55 movies and their files', done: 55, total: 55, note: expect.stringContaining('55 movies and their files were deleted.') });
	const said = await log();
	expect(said.match(/Deleted 55 movies: Reel 1, Reel 2, Reel 3 and 52 more, with their files/g)?.length).toBeGreaterThan(0);
	expect(said).not.toContain('Deleted 10 movies');
	expect(JSON.parse((await owner.go('/library/ids')).html).ids.length).toBe(545);
});

it('stops between two parts, says how far it got, and does nothing after that', async () => {
	movies.slow = 150;
	const id = await start(owner, 'movie', range(101, 100), { do: 'remove', files: false });
	await expect.poll(async () => (await one(id))!.done, { interval: 20 }).toBeGreaterThanOrEqual(20);
	await post(owner, '/tasks', { do: 'stop', id });
	await until(id, 'stopped');
	const { done, note } = (await one(id))!;
	expect(done).toBeLessThan(100);
	expect(note).toBe(`Stopped after ${done} of 100.`);
	expect(removed()).toHaveLength(done);
	await new Promise((r) => setTimeout(r, 400));
	expect(removed()).toHaveLength(done);
	expect(await log()).toContain(`Took ${done} movies: Reel 101, Reel 102, Reel 103 and ${done - 3} more out of Radarr`);
	await post(owner, '/tasks', { do: 'clear', id });
	expect(await one(id)).toBeUndefined();
});

it('does one after the other in Radarr, but doesn’t let Sonarr wait for that', async () => {
	movies.slow = 120;
	const first = await start(owner, 'movie', range(201, 40), { do: 'remove', files: false });
	const second = await start(owner, 'movie', range(301, 5), { do: 'set', set: { monitored: false } });
	const third = await start(owner, 'movie', range(301, 5), { do: 'set', set: { monitored: true } });
	const other = await start(owner, 'tv', [1, 2], { do: 'set', set: { monitored: false } });
	expect(await one(second)).toMatchObject({ state: 'waiting', note: 'Waits for the one before it' });
	await until(other, 'done');
	expect((await one(first))!.state).toBe('running');
	// One that hasn't begun is gone at once.
	await post(owner, '/tasks', { do: 'stop', id: third });
	expect(await one(third)).toMatchObject({ state: 'stopped', note: 'Stopped before it began.' });
	await until(second, 'done');
	expect(movies.asked.map((a) => a.what)).toEqual([...Array(4).fill('DELETE /movie/editor'), 'PUT /movie/editor']);
});

it('looks for a few at a time, and waits until Radarr has done them', async () => {
	movies.lasting = true;
	const id = await start(owner, 'movie', range(311, 12), { do: 'search' });
	await expect.poll(() => movies.commands).toBe(1);
	await new Promise((r) => setTimeout(r, 300));
	expect(movies.asked.map((a) => a.body.movieIds)).toEqual([range(311, 5)]);
	movies.over.add(1);
	await expect.poll(() => movies.commands).toBe(2);
	expect((await one(id))!.done).toBe(5);
	// The second one still waits in Radarr, so it's taken back.
	await post(owner, '/tasks', { do: 'stop', id });
	await until(id, 'stopped');
	expect(movies.cancelled).toEqual([2]);
	expect((await one(id))!.note).toBe('Stopped after 5 of 12.');
	const next = await start(owner, 'movie', range(311, 12), { do: 'search' });
	await expect.poll(() => movies.commands).toBe(3);
	movies.started.add(3);
	await post(owner, '/tasks', { do: 'stop', id: next });
	await until(next, 'stopped');
	expect((await one(next))!.note).toBe('Stopped after 5 of 12. Radarr finishes what it’s on.');
});

it('ends when whoever began it may not do that anymore', async () => {
	movies.slow = 150;
	const id = await start(helper, 'movie', range(331, 60), { do: 'remove', files: true });
	// The ones who have the Library see it there, without Activity. Whose it is, is for admins.
	expect((await one(id, helper))!.who).toBe('');
	expect((await one(id))!.who).toBe(PEOPLE.family.name);
	expect((await helper.go('/activity')).status).toBe(403);
	expect((await helper.go('/library')).html).toContain('Delete 60 movies and their files');
	expect((await friend.go('/tasks')).status).toBe(403);
	expect((await post(friend, '/tasks', { do: 'stop', id })).status).toBe(403);
	await expect.poll(async () => (await one(id))!.done, { interval: 20 }).toBeGreaterThanOrEqual(10);
	await give(PEOPLE.family.sub, false);
	await until(id, 'failed');
	const { done, note } = (await one(id))!;
	expect(note).toBe(`${done} of 60 done. ${PEOPLE.family.name} may not do this anymore.`);
	expect(done).toBeLessThan(60);
	expect(removed()).toHaveLength(done);
	await give(PEOPLE.family.sub, true);
});

it('goes on after signing out, because that takes no right away', async () => {
	movies.slow = 80;
	const v = await as(PEOPLE.family);
	const id = await start(v, 'movie', range(401, 40), { do: 'set', set: { monitored: false } });
	await helper.post('/auth/logout', {});
	await v.post('/auth/logout', {});
	await until(id, 'done');
	helper = await as(PEOPLE.family);
});

it('leaves alone what is gone by then, or what has another name now', async () => {
	movies.slow = 200;
	const first = await start(owner, 'movie', range(441, 2), { do: 'set', set: { monitored: false } });
	const id = await start(owner, 'movie', range(443, 4), { do: 'remove', files: true });
	movies.titles = movies.titles.filter((t) => t.id !== 443);
	movies.titles.find((t) => t.id === 444)!.title = 'Something Else';
	await until(first, 'done');
	// Radarr's list is read again after each task.
	await until(id, 'done');
	// Each one is looked at again right before, so it doesn't matter how old the list is.
	expect(removed()).toEqual([445, 446]);
	expect((await one(id))!.note).toMatch(/^2 movies and their files were deleted\..* 2 others weren’t there anymore\.$/);
});

it('doesn’t say that files were deleted when the titles were gone already', async () => {
	movies.slow = 100;
	await start(owner, 'movie', range(421, 12), { do: 'remove', files: false });
	const id = await start(owner, 'movie', range(421, 12), { do: 'remove', files: true });
	await until(id, 'done');
	expect((await one(id))!.note).toBe('All 12 weren’t there anymore, so nothing was done.');
});

it('goes on for somebody authentik can’t be asked about, and doesn’t end their sign-in', async () => {
	control.offlineAccess = false;
	await helper.post('/auth/logout', {});
	const v = await as(PEOPLE.family);
	control.offlineAccess = true;
	movies.slow = 100;
	await start(v, 'movie', range(56, 44), { do: 'set', set: { monitored: false } });
	const id = await start(v, 'movie', range(56, 44), { do: 'set', set: { monitored: true } });
	const db = new DatabaseSync(`${app.config}/home.db`);
	db.prepare('UPDATE sessions SET checked_at = ? WHERE refresh_token IS NULL AND user_id = ?').run(Date.now() - 16 * 60_000, PEOPLE.family.sub);
	db.close();
	await until(id, 'done');
	helper = await as(PEOPLE.family);
});

it('says that more may be gone when Radarr stops answering halfway', async () => {
	await expect.poll(async () => (await owner.go('/library/ids')).status).toBe(200);
	movies.drop = true;
	const id = await start(owner, 'movie', range(251, 15), { do: 'remove', files: true });
	await until(id, 'failed');
	movies.drop = false;
	expect((await one(id))!.note).toMatch(/^0 of 15 done\. Up to 10 may be done\. /);
	expect(await log()).toContain('Delete 15 movies and their files, cut off. Up to 10 may be done.');
});

it('doesn’t use the numbers of one Radarr at another', async () => {
	const other = await arrShelf('movie', KEYS.radarr, range(1, 600).map((id) => movie(id, title('movie', id))), []);
	movies.slow = 200;
	const id = await start(owner, 'movie', range(451, 50), { do: 'remove', files: true });
	await owner.post('/manage?/save', { id: 'radarr', url: other.url, key: KEYS.radarr });
	await until(id, 'failed');
	expect((await one(id))!.note).toContain('Radarr was connected anew.');
	expect(other.asked).toEqual([]);
	await owner.post('/manage?/save', { id: 'radarr', url: movies.url, key: KEYS.radarr });
	other.close();
});

it('says why it ended when Radarr refuses', async () => {
	await expect.poll(async () => (await owner.go('/library/ids')).status).toBe(200);
	movies.refuse = 'The disk is read only';
	const id = await start(owner, 'movie', range(511, 30), { do: 'remove', files: true });
	await until(id, 'failed');
	expect(await one(id)).toMatchObject({ done: 0, note: '0 of 30 done. The disk is read only' });
});

it('does the same from the page of a show: one episode at a time, and many files in parts', async () => {
	shows.episodes = range(1, 12).map((n) => ({ id: 700 + n, seasonNumber: 1, episodeNumber: n, monitored: true, hasFile: true, episodeFileId: 900 + n, airDateUtc: '2024-01-01T00:00:00Z' }));
	const act = async (body: object) => JSON.parse((await post(owner, '/manage/title/sonarr-12', body)).html) as { message: string };
	const mine = async () => (await tasks()).find((t) => t.about === 'sonarr-12');
	shows.lasting = true;
	const before = shows.commands;
	expect((await act({ do: 'many', episodes: [701, 702, 703], what: 'search' })).message).toContain('Sonarr is looking for 3 episodes of Serial 12');
	expect(await mine()).toMatchObject({ name: 'Search for 3 episodes of Serial 12', done: 0, total: 3 });
	shows.over.add(before + 1);
	await expect.poll(async () => (await mine())!.done).toBe(1);
	await post(owner, '/tasks', { do: 'stop', id: (await mine())!.id });
	await until((await mine())!.id, 'stopped');
	expect(shows.asked.map((a) => a.body.episodeIds).filter(Boolean)).toEqual([[701], [702]]);
	await post(owner, '/tasks', { do: 'clear', id: (await mine())!.id });
	// A refusal is the answer to the press, and leaves nothing behind.
	shows.refuse = 'Sonarr is tired';
	expect((await act({ do: 'search', season: 1 })).message).toBe('Sonarr is tired');
	expect(await mine()).toBeUndefined();

	Object.assign(shows, { lasting: false, refuse: '', slow: 50 });
	shows.asked.length = 0;
	expect((await act({ do: 'files', season: 1 })).message).toBe('Sonarr is deleting 12 files of Serial 12, season 1.');
	const id = (await mine())!.id;
	await until(id, 'done');
	expect(shows.asked.map((a) => (a.body.episodeFileIds as number[]).length)).toEqual([5, 5, 2]);
	expect((await log()).match(/Deleted \d+ files of Serial 12, season 1/g)!.every((l) => l.includes('12 files'))).toBe(true);
	await post(owner, '/tasks', { do: 'clear', id });
});

it.skipIf(!CHROME)('shows Stop on the page of a show right after the press', async () => {
	shows.episodes = range(1, 12).map((n) => ({ id: 700 + n, seasonNumber: 1, episodeNumber: n, monitored: true, hasFile: true, episodeFileId: 900 + n, airDateUtc: '2024-01-01T00:00:00Z' }));
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	try {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
		await context.addCookies([...owner.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.goto(`${app.url}/title/sonarr-12?manage`);
		await page.waitForLoadState('networkidle');
		shows.lasting = true;
		await page.getByRole('button', { name: /^Search/ }).first().click();
		await page.getByRole('button', { name: /^Stop: / }).click({ timeout: 4000 });
		await page.getByText(/^(Stopped after|Sonarr was already)/).waitFor({ timeout: 4000 });
	} finally {
		await browser.close();
	}
}, 30_000);

it.skipIf(!CHROME)('can be left and stopped from Activity, and seen in the Library', async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	try {
		for (const width of [1280, 390]) {
			const context = await browser.newContext({ viewport: { width, height: 800 } });
			await context.addCookies([...owner.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
			const page = await context.newPage();
			const errors: string[] = [];
			page.on('pageerror', (e) => errors.push(e.message));
			await page.goto(`${app.url}/library?kind=tv`);
			await page.waitForLoadState('networkidle');
			await page.getByRole('button', { name: 'Select', exact: true }).click();
			await page.getByRole('button', { name: /^Select all/ }).click();
			await page.getByRole('button', { name: /^Change them/ }).click();
			shows.lasting = true;
			await page.getByRole('button', { name: /^Search now/ }).click();
			await page.getByRole('button', { name: 'Search for 40 shows' }).click();
			await page.getByText('0 of 40 done').first().waitFor();
			await page.locator('dialog').getByRole('button', { name: 'Close' }).last().click();
			await page.getByRole('button', { name: 'Stop: Search for 40 shows' }).waitFor();
			await page.goto(`${app.url}/activity`);
			await page.getByRole('heading', { name: 'Tasks' }).waitFor();
			await page.getByText('0 of 40 done').waitFor();
			shows.over.add(shows.commands);
			// It moves by itself.
			await page.getByText('1 of 40 done').waitFor({ timeout: 8000 });
			expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
			await page.getByRole('button', { name: 'Stop: Search for 40 shows' }).click();
			await page.getByText('Stopped after 1 of 40.').waitFor();
			await page.getByRole('button', { name: 'Take off the list: Search for 40 shows' }).click();
			await expect.poll(() => page.getByText('Search for 40 shows').count()).toBe(0);
			expect(errors).toEqual([]);
			await context.close();
		}
	} finally {
		await browser.close();
	}
}, 60_000);

it('doesn’t begin again after a restart, and says how far it got', async () => {
	movies.slow = 200;
	const id = await start(owner, 'movie', range(541, 60), { do: 'remove', files: true });
	const waiting = await start(owner, 'movie', range(541, 5), { do: 'search' });
	await expect.poll(async () => (await one(id))!.done, { interval: 20 }).toBeGreaterThanOrEqual(10);
	// Radarr is busy with a part.
	await expect.poll(async () => removed().length - (await one(id))!.done, { interval: 20 }).toBe(10);
	await app.stop();
	const before = removed().length;
	await app.start(SETTINGS);
	const t = (await one(id))!;
	expect(t).toMatchObject({ state: 'failed', note: `Arrhouse restarted after ${t.done} of 60. Up to 10 more may be done too.` });
	expect(t.done).toBeGreaterThanOrEqual(10);
	expect(before - t.done).toBeLessThanOrEqual(10);
	expect((await one(waiting))!.note).toBe('Arrhouse restarted after 0 of 5. The rest wasn’t done.');
	await new Promise((r) => setTimeout(r, 600));
	expect(removed()).toHaveLength(before);
	expect(has(await log(), `Deleted ${t.done} movies`)).toBe(true);
	expect(await log()).toContain('with their files. Up to 10 more may be done too.');
}, 30_000);
