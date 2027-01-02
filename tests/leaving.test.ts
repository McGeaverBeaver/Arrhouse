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

it('shows only what somebody manages, soonest first, and nothing to anybody else', async () => {
	expect(row((await owner.go('/')).html)).toEqual(['Kitchen Rivals: Leaves today', 'North of Nowhere: Leaves in 5 days', 'Low Orbit: Leaves in 9 days']);
	expect(row((await crew.go('/')).html)).toEqual(['North of Nowhere: Leaves in 5 days', 'Low Orbit: Leaves in 9 days']);
	await give(['shows']);
	expect(row((await crew.go('/')).html)).toEqual(['Kitchen Rivals: Leaves today']);
	expect((await crew.go('/title/106')).html).not.toMatch(/Leaves in|leaves:\{/);
	expect(wordsOf((await crew.go('/title/201')).html)).toContain('Leaves today');
	await give(['movies']);
	expect(wordsOf((await crew.go('/title/106')).html)).toContain('Leaves in 5 days');
	for (const path of ['/', '/title/106', '/title/201', '/settings/home']) expect((await friend.go(path)).html, path).not.toMatch(/Leaves |Leaving soon|leaves:\{/);
	expect((await crew.go('/settings/home')).html).toContain('Show Leaving soon');
});
it('leaves out single episodes, what is on hold, and what isn’t shared with them', async () => {
	work.leaving[1].held = true;
	Object.assign(work.library.find((k) => k.id === '82')!, { status: 'queued', plexId: '301', tmdbId: 9301 });
	work.leaving.push({ ...work.leaving[0], id: '82', mediaItemId: '82', title: 'Private Home Video', daysRemaining: 2 });
	await settled();
	expect(row((await owner.go('/')).html)).toEqual(['Kitchen Rivals: Leaves today', 'Private Home Video: Leaves in 2 days', 'Low Orbit: Leaves in 9 days']);
	const { html } = await crew.go('/');
	expect(row(html)).toEqual(['Low Orbit: Leaves in 9 days']);
	expect(html).not.toContain('Private Home Video');
});
it('doesn’t hold up Home when PrunerrXT is down', async () => {
	control.down.prunerrxt = true;
	await settled();
	const start = Date.now();
	const { status, html } = await owner.go('/');
	expect([status, Date.now() - start < 3000]).toEqual([200, true]);
	expect(html).toContain('New movies');
});
it('comes right after the requests for those who saved an order before', async () => {
	await crew.post('/settings/home?/order', { order: 'week,requests,movies' });
	expect((await crew.go('/settings/home')).html.match(/name="order" value="([^"]*)"/)![1]).toMatch(/^week,requests,leaving,movies/);
	// Turned off, it stays off.
	await crew.post('/settings/home?/order', { order: 'week,-leaving,requests' });
	expect((await crew.go('/settings/home')).html.match(/name="order" value="([^"]*)"/)![1]).toMatch(/^week,-leaving,requests/);
	expect(wordsOf((await crew.go('/')).html)).not.toContain('Leaving soon');
	await crew.post('/settings/home?/order', { for: 'reset' });
});
it.skipIf(!CHROME)('keeps a title with one press, and asks before it deletes', { timeout: 60_000 }, async () => {
	Object.assign(work.library.find((k) => k.id === '80')!, { status: 'queued' });
	work.leaving.unshift({ ...work.leaving[0], id: '80', mediaItemId: '80', title: 'The Long Tide', daysRemaining: 3 });
	await settled();
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
		await context.addCookies([...crew.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.goto(app.url);
		const part = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Leaving soon' }) });
		await part.getByText('The Long Tide').click();
		const sheet = page.getByRole('dialog');
		const list = sheet.getByRole('checkbox', { name: /Leaves in 3 days/ });
		await expect.poll(() => list.isChecked()).toBe(true);
		await sheet.getByRole('button', { name: 'Delete now' }).click();
		expect(work.kept).toEqual([]);
		await sheet.getByText(/Are you sure|files/i).first().waitFor();
		await page.keyboard.press('Escape');
		await page.goto(`${app.url}/title/101`);
		await page.getByRole('button', { name: 'Leaves in 3 days' }).click();
		await list.click();
		await expect.poll(() => work.kept).toEqual(['DELETE /api/queue/80']);
		// Pressed by mistake: it goes back with the days it had.
		const back = sheet.getByRole('checkbox', { name: /Not leaving/ });
		await expect.poll(() => back.isEnabled()).toBe(true);
		await back.click();
		await expect.poll(() => work.leaving.find((g) => g.mediaItemId === '80')?.daysRemaining).toBe(3);
		await expect.poll(() => list.isChecked()).toBe(true);
		await sheet.getByRole('checkbox', { name: /Always keep it/ }).click();
		await expect.poll(() => work.kept.at(-1)).toMatch(/^POST \/api\/library\/80\/protect/);
		await expect.poll(() => back.isDisabled()).toBe(true);
	} finally {
		await browser.close();
	}
});

it('puts the results in order: what is called exactly that, each series, and then the others', () => {
	const at = (id: number, at: number) => ({ id, name: `Series ${id}`, at, of: 3 });
	const t = (key: string, title: string, place?: ReturnType<typeof at>) => ({ key, title, place });
	const list = [t('a', 'Moon Rising'), t('b', 'Moon 2', at(1, 2)), t('c', 'Moon!'), t('d', 'Star 1', at(2, 1)), t('e', 'Moon 1', at(1, 1)), t('f', 'Star 2', at(2, 2)), t('g', 'Alone', at(3, 1))];
	const { first, series, others } = arranged(list, ' moon ');
	expect(first.map((x) => x.key)).toEqual(['c']);
	expect(series.map((x) => [x.place.name, x.titles.map((y) => y.key)])).toEqual([['Series 1', ['e', 'b']], ['Series 2', ['d', 'f']]]);
	expect(others.map((x) => x.key)).toEqual(['a', 'g']);
	// Without a series there is nothing to put in order.
	expect(arranged(list.slice(0, 1), 'moon rising')).toEqual({ first: [], series: [], others: [list[0]] });
});
