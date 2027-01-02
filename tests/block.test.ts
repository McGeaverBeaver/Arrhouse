import { createECDH, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
// @ts-expect-error It comes with web-push and has no types.
import ece from 'http_ece';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, resetShelf, resetWork, seerrState, shelf, startStandIns, work, type Persona } from './stand-ins.ts';

/** Whoever decides about requests ends one of somebody else, and blocks titles. */
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
let friend: Visitor;
let boss: Visitor;
const as = async (p: Persona) => {
	control.person = p;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
beforeAll(async () => {
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	await owner.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'seerr', 'sonarr', 'radarr', 'sabnzbd'] as const) await owner.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	[friend, boss] = [await as(PEOPLE.friend), await as(PEOPLE.admin)];
}, 60_000);
afterAll(async () => {
	resetSeerr();
	await app?.stop();
	s?.close();
});
beforeEach(() => (resetSeerr(), resetShelf(), resetWork(), (seerrState.limited = []), (seerrState.jammed = false), void (control.down.sonarr = control.down.radarr = control.down.seerr = false)));

type Made = (typeof seerrState.requests)[number];
/** A request the way Seerr has it, on a title that isn't there otherwise. */
function asked(type: 'movie' | 'tv', tmdbId: number, by: number, status: number, seasons: number[] = [], more: object = {}): Made {
	let media = seerrState.media.find((m) => m.tmdbId === tmdbId && m.mediaType === type);
	if (!media) seerrState.media.push((media = { id: seerrState.media.length + 1, tmdbId, mediaType: type, status: status === 1 ? 2 : 3, seasons: [], downloadStatus: [] }));
	Object.assign(media, more);
	for (const seasonNumber of seasons) if (!media.seasons.some((x) => x.seasonNumber === seasonNumber)) media.seasons.push({ seasonNumber, status: 3 });
	const at = new Date(Date.now() - 3_600_000).toISOString();
	const r = { id: seerrState.next++, status, type, is4k: false, createdAt: at, updatedAt: at, media, seasons: seasons.map((seasonNumber) => ({ seasonNumber, status })), requestedBy: seerrState.users.find((u) => u.id === by)! };
	seerrState.requests.push(r);
	return r;
}
const reload = () => owner.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
const left = () => seerrState.requests.map((r) => [r.id, r.status]);
const film = () => void (Object.assign(shelf.movie, { tmdbId: 501, hasFile: false, movieFile: undefined }), (work.rows.radarr[0].movieId = 31));
const names = () => seerrState.blocked.map((b) => `${b.mediaType}-${b.tmdbId}`);
const list = async (v = boss) => wordsOf((await v.go('/requests?show=blocked')).html);

it('lets nobody else do it', async () => {
	film();
	const r = asked('movie', 501, 3, 2);
	await reload();
	for (const action of ['end', 'allow']) expect((await friend.post(`/requests?/${action}`, { title: 'movie-501', block: 'on' })).status).toBe(403);
	const words = wordsOf((await friend.go('/requests?show=blocked')).html);
	expect(words).not.toContain('Blocked');
	expect(wordsOf((await friend.go('/requests')).html)).not.toContain('Cancel request');
	for (const title of ['', 'movie-', 'tv-1e9', 'movie-501/../x']) expect((await boss.post('/requests?/end', { title, block: 'on' })).status).toBe(400);
	expect([left(), names()]).toEqual([[[r.id, 2]], []]);
});

it('cancels it for everyone who asked, and stops the download', async () => {
	film();
	asked('movie', 501, 3, 2);
	await reload();
	expect(wordsOf((await boss.go('/requests')).html)).toContain('Cancel request');
	expect((await boss.post('/requests?/end', { title: 'movie-501' })).html).toContain('Request cancelled.');
	expect(work.rows.radarr.map((x) => x.id)).toEqual([2, 3]);
	expect([left(), names()]).toEqual([[], []]);
	expect(wordsOf((await boss.go('/manage/changes')).html)).toContain('Cancelled the request for The Harp Maker by Sam');
	// Anybody may ask for it again.
	expect((await friend.post('/title/movie-501?/request', { title: 'movie-501' })).status).toBe(200);
});

it('ends several requests for one show, also where a limit would keep somebody from it', async () => {
	seerrState.media[0].seasons = [];
	asked('tv', 9201, 2, 2, [1, 2], { tvdbId: 8201 });
	asked('tv', 9201, 3, 2, [2]);
	asked('tv', 9201, 3, 1, [3]);
	seerrState.limited = [2, 3];
	await reload();
	expect((await boss.post('/requests?/end', { title: 'tv-9201' })).status).toBe(200);
	// Files stay, and what only waited is declined.
	expect(shelf.files).toHaveLength(3);
	expect(work.rows.sonarr.map((x) => x.id)).toEqual([5, 6]);
	expect(left()).toEqual([[3, 3]]);
});

it('keeps the request, and blocks nothing, when the download can’t be stopped', async () => {
	film();
	const r = asked('movie', 501, 3, 2);
	await reload();
	control.down.radarr = true;
	expect((await boss.post('/requests?/end', { title: 'movie-501', block: 'on' })).status).toBe(400);
	control.down.radarr = false;
	shelf.movie.hasFile = true;
	expect((await boss.post('/requests?/end', { title: 'movie-501', block: 'on' })).html).toContain('already been downloaded');
	expect([left(), names()]).toEqual([[[r.id, 2]], []]);
});

it('declines and blocks, and allows it again', async () => {
	const r = asked('movie', 501, 2, 1);
	await reload();
	await friend.go('/search?q=harp');
	expect((await boss.post('/requests?/end', { title: 'movie-501', block: 'on' })).html).toContain('The Harp Maker is blocked.');
	expect([left(), names()]).toEqual([[[r.id, 3]], ['movie-501']]);
	expect(wordsOf((await friend.go('/search?q=harp')).html)).not.toContain('Request The Harp Maker');
	expect((await friend.post('/title/movie-501?/request', { title: 'movie-501' })).html).toContain('This one can’t be requested.');
	expect(await list()).toContain('The Harp Maker');
	expect((await boss.post('/requests?/end', { title: 'movie-501', block: 'on' })).status).toBe(200);
	expect(names()).toEqual(['movie-501']);

	// The form stays on the list, so the next one can be allowed right away.
	expect((await boss.go('/requests?show=blocked')).html).toContain('action="?/allow&amp;show=blocked"');
	expect((await boss.post('/requests?/allow&show=blocked', { title: 'movie-501' })).html).toContain('It can be requested again.');
	expect(names()).toEqual([]);
	expect(await list()).toContain('Nothing is blocked.');
	expect((await friend.post('/title/movie-501?/request', { title: 'movie-501' })).status).toBe(200);
	// A page that is behind.
	expect((await boss.post('/requests?/allow', { title: 'movie-501' })).status).toBe(200);
	control.down.seerr = true;
	expect((await boss.post('/requests?/allow', { title: 'movie-501' })).status).toBe(400);
});

it('leaves it to somebody else when that would give them room back', async () => {
	// Blocking and allowing it again makes Seerr forget the old requests.
	seerrState.users.push({ id: 4, email: PEOPLE.admin.email, plexUsername: 'alex', displayName: 'Alex', permissions: 32, left: 9 });
	const r = asked('tv', 9201, 4, 5, [1]);
	seerrState.limited = [4];
	await reload();
	expect((await boss.post('/requests?/end', { title: 'tv-9201', block: 'on' })).html).toContain('somebody else has to block it');
	expect([left(), names()]).toEqual([[[r.id, 5]], []]);
	seerrState.limited = [];
	await reload();
	expect((await boss.post('/requests?/end', { title: 'tv-9201', block: 'on' })).status).toBe(200);
});

it('says that the request is gone when only the blocking fails', async () => {
	film();
	asked('movie', 501, 3, 1);
	await reload();
	seerrState.jammed = true;
	const no = await boss.post('/requests?/end', { title: 'movie-501', block: 'on' });
	expect(no.status).toBe(400);
	expect(no.html).toContain('The request is gone, but The Harp Maker isn’t blocked.');
	expect([left().map(([, status]) => status), names()]).toEqual([[3], []]);
});

it('stays blocked when it’s deleted from Sonarr', async () => {
	await reload();
	expect((await boss.post('/requests?/end', { title: 'tv-9201', block: 'on' })).status).toBe(200);
	const body = JSON.stringify({ do: 'remove', id: 12, files: true });
	expect((await owner.go('/manage/title/sonarr-12', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status).toBe(200);
	expect(names()).toEqual(['tv-9201']);
});

it('offers no more seasons of a blocked show that is partly here, also after Seerr looked at the library', async () => {
	await reload();
	const ask = () => friend.post('/title/201?/request', { title: 'tv-9201', season: '3' });
	expect((await friend.go('/title/201')).html).toContain('canRequest:true');
	expect((await boss.post('/requests?/end', { title: 'tv-9201', block: 'on' })).status).toBe(200);
	seerrState.media[0].status = 4;
	expect((await ask()).html).toContain('There’s nothing left to request here.');
	expect((await friend.post('/title/201?/request', { title: 'tv-9201', episode: '3-1' })).status).toBe(400);
	expect(left()).toEqual([]);
	await boss.post('/requests?/allow', { title: 'tv-9201' });
	expect((await ask()).status).toBe(200);
});

it('works with the name the list had before Seerr 3, and says so when it can’t be read', async () => {
	seerrState.old = true;
	await reload();
	await boss.post('/requests?/end', { title: 'movie-504', block: 'on' });
	expect(names()).toEqual(['movie-504']);
	expect(await list()).toContain('Harlan’s Crossing');
	await boss.post('/requests?/allow', { title: 'movie-504' });
	expect(names()).toEqual([]);
	await reload();
	control.down.seerr = true;
	expect(await list()).toContain('The list can’t be shown right now.');
});

it('tells whoever asked, once', async () => {
	const file = join(app.config, 'pushed.txt');
	writeFileSync(file, '');
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true', PUSH_FILE: file, NODE_OPTIONS: `--import=${join(import.meta.dirname, 'push-catcher.mjs')}` });
	const phone = createECDH('prime256v1');
	phone.generateKeys();
	const auth = randomBytes(16);
	const read = () => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => {
		const p = JSON.parse(l) as { path: string; body: string };
		return { to: p.path.split('/').at(-1), ...JSON.parse(String(ece.decrypt(Buffer.from(p.body, 'base64'), { version: 'aes128gcm', privateKey: phone, authSecret: auth.toString('base64url') }))) };
	});
	for (const [v, path] of [[friend, 'dana'], [boss, 'alex']] as const) {
		const body = JSON.stringify({ endpoint: `https://fcm.googleapis.com/fcm/send/${path}`, keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } });
		await v.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
	}
	film();
	// The numbers of the other tests were in the news before.
	seerrState.next = 100;
	asked('movie', 501, 2, 2);
	await reload();
	await expect.poll(async () => (await boss.go('/requests')).html.match(/hears:\w+/g), { timeout: 8000, interval: 200 }).toEqual(['hears:true']);
	await boss.post('/requests?/end', { title: 'movie-501', block: 'on' });
	await expect.poll(read).toEqual([{ to: 'dana', title: 'The Harp Maker', body: 'Your request was cancelled.', url: '/title/movie-501' }]);
});

it.skipIf(!CHROME).for([1440, 390])('asks first, %i wide', { timeout: 30_000 }, async (width) => {
	film();
	asked('movie', 501, 3, 2);
	asked('movie', 504, 2, 1);
	await reload();
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	try {
		const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		await page.context().addCookies([...boss.cookies].map(([name, value]) => ({ name, value, url: app.url })));
		await page.goto(`${app.url}/requests`);
		await page.waitForLoadState('networkidle');
		expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
		page.setDefaultTimeout(4000);
		const box = page.getByRole('dialog');
		await page.getByRole('button', { name: 'Cancel the request for The Harp Maker' }).click();
		expect(await box.innerText()).toContain('Asked for by Sam');
		await box.getByRole('button', { name: 'Keep it' }).click();
		expect(await box.count()).toBe(0);
		expect(left()).toHaveLength(2);
		await page.getByRole('button', { name: 'Cancel the request for The Harp Maker' }).click();
		await box.getByText('Block this title too').click();
		await box.getByRole('button', { name: 'Cancel and block' }).click();
		await expect.poll(names).toEqual(['movie-501']);
		await expect.poll(() => box.count()).toBe(0);
		// On a phone the message is over it for a moment.
		await page.getByRole('button', { name: 'More for Harlan’s Crossing' }).click({ timeout: 10_000 });
		await page.getByRole('menuitem', { name: 'Decline and block' }).click();
		await box.getByRole('button', { name: 'Decline and block' }).click();
		await expect.poll(names).toEqual(['movie-501', 'movie-504']);
		await page.getByRole('link', { name: 'Blocked' }).click();
		await page.getByRole('button', { name: 'Allow The Harp Maker again' }).click();
		await expect.poll(names).toEqual(['movie-504']);
		await expect.poll(() => page.getByRole('button', { name: 'Allow The Harp Maker again' }).count()).toBe(0);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
