import { existsSync } from 'node:fs';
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

// What a manager reads in the popup of The Long Tide, and after a press on "Always keep it".
const popup = async (press: boolean) => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
		await context.addCookies([...crew.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.goto(`${app.url}/title/101`);
		await page.getByRole('button', { name: /^Leaves in|^Leaving|cleanup/i }).first().click();
		const sheet = page.getByRole('dialog');
		const keep = sheet.getByRole('checkbox', { name: /Always keep it/ });
		await keep.waitFor();
		if (press) { await keep.click(); await new Promise((r) => setTimeout(r, 1500)); }
		return { text: (await sheet.innerText()).replace(/\s+/g, ' '), disabled: await keep.isDisabled(), on: await keep.isChecked() };
	} finally { await browser.close(); }
};
const cleanup = async () => JSON.parse((await crew.go('/manage/title/101?get=cleanup')).html).cleanup;
const left = () => work.library.filter((k) => k.tmdbId === 9101 && !k.isProtected).map((k) => k.id);

it.each([['a collection', { protectedByCollection: { title: 'Keepers' } }], ['a person', { protectedByCollection: null }]])('doesn’t say "never" while one copy is protected by %s and another can still go', async (_, by) => {
	work.library.shift();
	const one = { type: 'movie', title: 'The Long Tide', plexId: '101', tmdbId: 9101 };
	work.library.push({ ...one, id: '90', status: 'protected', isProtected: true, ...by } as never, { ...one, id: '91', plexId: '88101', status: 'active', isProtected: false, protectedByCollection: null } as never);
	await settled();
	const c = await cleanup();
	expect({ left: left(), says: /never/i.test(c.note), fixed: c.fixed }).toEqual({ left: ['91'], says: false, fixed: false });
});
it.skipIf(!CHROME)('keeps a copy that has another name in PrunerrXT', { timeout: 60_000 }, async () => {
	work.library.shift();
	const one = { type: 'movie', tmdbId: 9101, isProtected: false, protectedByCollection: null };
	work.library.push({ ...one, title: 'The Long Tide', plexId: '101', id: '90', status: 'active' } as never);
	put('91', 3, { ...one, title: 'Die lange Flut', plexId: '88101' });
	await settled();
	expect((await crew.go('/title/101')).html).toContain('Leaves in 3 days');
	const after = await popup(true);
	expect({ left: left(), says: /never removes it/.test(after.text) }).toEqual({ left: [], says: true });
});
it('keeps every copy from Activity too, also one with another name', async () => {
	put('90', 3, {});
	put('91', 6, { title: 'Die lange Flut', plexId: '88101' });
	await settled();
	expect((await owner.post('/activity?/keep', { id: '90' })).status).toBe(200);
	expect(work.leaving.some((g) => ['90', '91'].includes(g.mediaItemId))).toBe(false);
});
it('says it’s safe only once a copy with another name is protected too', async () => {
	work.library.push({ ...work.library[0], id: '91', title: 'Die lange Flut', plexId: '88101', status: 'protected', isProtected: true } as never);
	await settled();
	expect(await cleanup()).toMatchObject({ state: 'free', note: 'One copy is protected. PrunerrXT may remove another one.' });
	const send = (body: object) => crew.go('/manage/title/101', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	expect((await send({ do: 'leave', days: 7 })).html).toContain('One copy of it is protected');
	expect((await send({ do: 'protect', on: true })).status).toBe(200);
	expect(left()).toEqual([]);
	expect(await cleanup()).toMatchObject({ state: 'protected', fixed: false });
});
it('keeps every copy from Activity when the list says nothing more about its titles', async () => {
	put('90', 3, {});
	put('91', 6, { title: 'Die lange Flut', plexId: '88101' });
	work.silent = true;
	await settled();
	expect((await owner.post('/activity?/keep', { id: '90' })).status).toBe(200);
	expect(work.leaving.some((g) => ['90', '91'].includes(g.mediaItemId))).toBe(false);
});
