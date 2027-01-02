import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { arranged } from '../src/lib/series.ts';
import { App, Visitor, wordsOf } from './app.ts';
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
it.skipIf(!CHROME)('keeps Home working when two entries are the same title here', { timeout: 60_000 }, async () => {
	put('90', 3, {});
	put('91', 4, { plexId: '88101' });
	await settled();
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
		await context.addCookies([...crew.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		page.on('console', (m) => void (m.type() === 'error' && errors.push(m.text())));
		await page.goto(app.url);
		await new Promise((r) => setTimeout(r, 2000));
		expect(errors.join()).not.toContain('each_key_duplicate');
		expect(await page.getByRole('heading', { name: 'New movies' }).count()).toBe(1);
	} finally { await browser.close(); }
});
it('keeps the copy that leaves, and not another one', async () => {
	work.library.unshift({ ...work.library[0], id: '89', plexId: '88101' });
	put('90', 3, {});
	await settled();
	const { html } = await crew.go('/manage/title/101', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ do: 'protect', on: true }) });
	expect(html).toContain('protected');
	// Every copy is kept, the one that leaves first.
	expect(work.kept[0]).toMatch(/^POST \/api\/library\/90\/protect/);
});
it('puts the same copy back after it was taken off', async () => {
	work.library.unshift({ ...work.library[0], id: '89', plexId: '88101' });
	put('90', 3, {});
	await settled();
	const send = (body: object) => crew.go('/manage/title/101', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	const { cleanup } = JSON.parse((await crew.go('/manage/title/101?get=cleanup')).html);
	expect(cleanup).toMatchObject({ state: 'queued', copy: '90' });
	expect((await send({ do: 'stay', copy: '90' })).status).toBe(200);
	expect((await send({ do: 'leave', days: 3, copy: '90' })).status).toBe(200);
	expect(work.leaving.filter((g) => ['89', '90'].includes(g.mediaItemId)).map((g) => g.mediaItemId)).toEqual(['90']);
	// A number of another title does nothing to that title.
	expect((await send({ do: 'protect', on: true, copy: '82' })).status).toBe(200);
	expect(work.kept.join()).toMatch(/library\/90\/protect/);
	expect(work.kept.join()).not.toMatch(/library\/82\//);
});
it('lets somebody turn the switch on again', async () => {
	// What the switch sends for a title that had three days left.
	expect((await crew.go('/manage/title/101', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ do: 'leave', days: 3 }) })).status).toBe(200);
});
it('finds all of them on a long list, and reads odd numbers of days', async () => {
	for (let i = 0; i < 130; i++) put(`${1000 + i}`, 1, { plexId: 'x', tmdbId: 800000 + i });
	put('90', 2.4, {});
	work.library.unshift(...work.library.splice(-131, 130));
	work.leaving.push({ ...work.leaving[0], id: '95', mediaItemId: '95', title: 'No Days', daysRemaining: undefined as never });
	work.library.push({ ...work.library[0], id: '95', status: 'queued', plexId: '103', tmdbId: undefined } as never);
	await settled();
	const { html } = await crew.go('/');
	expect(row(html)).toContain('The Long Tide: Leaves in 2 days');
	expect(html).not.toMatch(/Leaves in (undefined|NaN|null)/);
	expect(wordsOf((await owner.go('/activity')).html)).not.toMatch(/Leaves in (undefined|NaN|null)/);
});
it('doesn’t take another title with the same number in Plex for it', async () => {
	// 103 is The Last Orchard here, with another number at TMDB.
	put('91', 1, { plexId: '103', tmdbId: 777777, title: 'Something Else' });
	await settled();
	expect(row((await crew.go('/')).html)).not.toContain('The Last Orchard: Leaves in 1 day');
});
it('finds a title that is called that, also without accents and signs', () => {
	const place = { id: 1, name: 'S', at: 1, of: 2 };
	for (const [q, title] of [['amelie', 'Amélie'], ['oceans eleven', 'Ocean’s Eleven'], ['fast and furious', 'Fast & Furious']])
		expect(arranged([{ key: 'a', title: 'A', place }, { key: 'b', title: 'B', place: { ...place, at: 2 } }, { key: 'c', title }], q).first, q).toHaveLength(1);
});
