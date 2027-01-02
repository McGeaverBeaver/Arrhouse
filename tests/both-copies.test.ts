import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, resetWork, startStandIns, work, type Persona } from './stand-ins.ts';

/** What is about to leave the library, for whoever manages those titles, and nobody else. */
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
let crew: Visitor;
let friend: Visitor;
let role = '';
const CREW: Persona = { sub: 'u-crew', name: 'Kim', email: 'kim@example.com', groups: ['crew'] };
const as = async (person: Persona) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
const give = (rights: string[]) => owner.post('/manage/people/roles?/save', { id: role, name: 'Media manager', rights: '1', right: rights });
/** The titles of the row, from what the page was sent. */
const row = (html: string) => [...(html.match(/[{,]leaving:\[(.*?)\],matched/s)?.[1] ?? '').matchAll(/title:"([^"]+)".*?when:"([^"]+)"/g)].map((m) => `${m[1]}: ${m[2]}`);
const settled = async () => {
	// PrunerrXT was asked less than five minutes ago, and connecting it again forgets that.
	await owner.post('/manage?/save', { id: 'prunerrxt', url: s.prunerrxt, key: KEYS.prunerrxt });
};

beforeAll(async () => {
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-admin': 'arrhouse-admins', 'groups-viewer': 'arrhouse-users' });
	for (const id of ['plex', 'seerr', 'sonarr', 'radarr', 'prunerrxt'] as const) await local.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	for (let i = 0; i < 100 && !(await local.go('/')).html.includes('The Long Tide'); i++) await new Promise((r) => setTimeout(r, 100));
	owner = local;
	await owner.post('/manage/people/roles?/save', { id: '', name: 'Media manager', rights: '1', right: ['movies'] });
	role = (await owner.go('/manage/people/roles')).html.match(/name="id" value="([^"]+)"[^]*?Media manager|id:"([^"]+)",name:"Media manager"/)?.slice(1).find(Boolean) ?? '';
	await owner.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', 'groups-admin': 'arrhouse-admins', 'groups-viewer': 'arrhouse-users', [`groups-${role}`]: 'crew' });
	[crew, friend] = [await as(CREW), await as(PEOPLE.friend)];
	await owner.post('/manage/people', { id: 'u-crew', account: 'dana@example.com' });
}, 60_000);
afterAll(async () => {
	await app?.stop();
	s?.close();
});
beforeEach(async () => {
	control.down.prunerrxt = false;
	resetWork();
	resetSeerr();
	// A show that PrunerrXT knows by another number than Plex does.
	work.library.find((k) => k.id === '81')!.status = 'queued';
	work.leaving.push({ ...work.leaving[0], id: '81', mediaItemId: '81', title: 'Kitchen Rivals (2023)', type: 'tv', daysRemaining: 0 });
	await settled();
});

const put = (id: string, days: number, entry: object) => {
	work.library.push({ ...work.library[0], id, status: 'queued', ...entry } as never);
	work.leaving.unshift({ ...work.leaving[0], id, mediaItemId: id, title: 'x', daysRemaining: days });
};

it.skipIf(!CHROME)('doesn’t say that a title is always kept while its other copy still leaves', { timeout: 60_000 }, async () => {
	put('90', 3, {});
	put('91', 6, { plexId: '88101' });
	await settled();
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
		await context.addCookies([...crew.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.goto(`${app.url}/title/101`);
		await page.getByRole('button', { name: 'Leaves in 3 days' }).click();
		const sheet = page.getByRole('dialog');
		await sheet.getByRole('checkbox', { name: /Always keep it/ }).click();
		await expect.poll(() => work.kept.length).toBeGreaterThan(0);
		await new Promise((r) => setTimeout(r, 1000));
		// Either both are kept, or it says that the other one goes.
		const leaves = work.leaving.some((g) => ['90', '91'].includes(g.mediaItemId));
		expect(leaves && !(await sheet.innerText()).includes('Leaves in 6 days') && !(await sheet.innerText()).includes('other copy')).toBe(false);
	} finally { await browser.close(); }
});
it('doesn’t hold up the server with a long list of titles that aren’t here', { timeout: 60_000 }, async () => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	const one = db.prepare("SELECT * FROM items WHERE key = '103'").get() as Record<string, string | number>;
	const names = Object.keys(one);
	const add = db.prepare(`INSERT INTO items (${names.join()}) VALUES (${names.map(() => '?').join()})`);
	db.exec('BEGIN');
	for (let i = 0; i < 10_000; i++) add.run(...names.map((n) => (n === 'key' ? `5${100_000 + i}` : n === 'guids' ? `tmdb://${600_000 + i}` : one[n])));
	db.exec('COMMIT');
	db.close();
	for (let i = 0; i < 1000; i++) put(`${20_000 + i}`, 5, { plexId: 'x', tmdbId: 9_000_000 + i });
	await settled();
	await crew.go('/');
	const begun = Date.now();
	await crew.go('/');
	expect(Date.now() - begun).toBeLessThan(1000);
});
it('shows the soonest twenty on Home, and still says it on the page of every title', async () => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	const one = db.prepare("SELECT * FROM items WHERE key = '103'").get() as Record<string, string | number>;
	const names = Object.keys(one);
	const add = db.prepare(`INSERT INTO items (${names.join()}) VALUES (${names.map(() => '?').join()})`);
	for (let i = 0; i < 30; i++) {
		add.run(...names.map((n) => (n === 'key' ? `7${1000 + i}` : n === 'guids' ? `tmdb://${700_000 + i}` : n === 'title' ? `Soon ${i}` : one[n])));
		put(`${30_000 + i}`, i + 1, { plexId: 'x', tmdbId: 700_000 + i });
	}
	db.close();
	await settled();
	const titles = row((await crew.go('/')).html);
	expect(titles).toHaveLength(20);
	expect(titles[0]).toBe('Soon 0: Leaves in 1 day');
	expect((await crew.go('/title/71029')).html).toContain('Leaves in 30 days');
});
it('keeps every copy of a title', async () => {
	put('90', 3, {});
	put('91', 6, { plexId: '88101' });
	const both = () => work.leaving.filter((g) => ['90', '91'].includes(g.mediaItemId)).map((g) => g.mediaItemId);
	const send = (body: object) => crew.go('/manage/title/101', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	const state = async () => JSON.parse((await crew.go('/manage/title/101?get=cleanup')).html).cleanup.state;
	await settled();
	expect((await send({ do: 'stay', copy: '90' })).status).toBe(200);
	expect(both()).toEqual([]);
	expect((await send({ do: 'leave', days: 3, copy: '90' })).status).toBe(200);
	expect(both()).toEqual(['90']);
	expect((await send({ do: 'protect', on: true, copy: '90' })).status).toBe(200);
	expect(await state()).toBe('protected');
	expect(work.library.filter((k) => k.tmdbId === 9101).every((k) => k.isProtected)).toBe(true);
	expect((await send({ do: 'protect', on: false, copy: '90' })).status).toBe(200);
	expect(await state()).toBe('free');
});
