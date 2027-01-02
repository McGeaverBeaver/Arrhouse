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


/** The popup of The Long Tide, which leaves in 3 days. PrunerrXT stops working before it opens or before the press, or doesn't have the title anymore. */
it.skipIf(!CHROME).each(['opens', 'press', 'gone'])('says what is wrong when PrunerrXT doesn’t help (%s)', { timeout: 60_000 }, async (when) => {
	work.library.shift();
	put('90', 3, { type: 'movie', title: 'The Long Tide', plexId: '101', tmdbId: 9101, isProtected: false, protectedByCollection: null });
	await settled();
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
		await context.addCookies([...crew.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.goto(`${app.url}/title/101`);
		if (when === 'opens') control.down.prunerrxt = true;
		if (when === 'gone') [work.library, work.leaving] = [[], []];
		await page.getByRole('button', { name: 'Leaves in 3 days' }).click();
		const sheet = page.getByRole('dialog');
		const keep = sheet.getByRole('checkbox', { name: /Always keep it/ });
		if (when === 'press') {
			await keep.waitFor();
			control.down.prunerrxt = true;
			await keep.click();
			await new Promise((r) => setTimeout(r, 2000));
			control.down.prunerrxt = false;
			// It works again, so it can be tried again.
			expect(await keep.isEnabled()).toBe(true);
			expect(await keep.isChecked()).toBe(false);
		} else {
			await new Promise((r) => setTimeout(r, 4000));
			expect(await sheet.innerText()).not.toContain('One moment');
			expect(await sheet.innerText()).toContain(when === 'gone' ? 'doesn’t know this title anymore' : 'PrunerrXT can’t be read');
			expect(await sheet.getByRole('link', { name: 'Manage movie' }).isVisible()).toBe(true);
		}
	} finally { control.down.prunerrxt = false; await browser.close(); }
});
