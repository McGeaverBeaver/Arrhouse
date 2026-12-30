import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, nzb, PEOPLE, resetNzb, resetWork, startStandIns, work } from './stand-ins.ts';

/** Everything SABnzbd does in Activity, with NZBGet instead. */
const CHROME = process.env.CHROME ?? '/usr/bin/google-chrome';
let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let me: Visitor;
const [key, secret] = ['boss', KEYS.nzbget.slice(5)];
const port = (url: string) => Number(new URL(url).port);

const see = async () => (await me.go('/activity')).html.replace(/<!--.*?-->/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
const row = (html: string, title: string) => html.split('<article').find((r) => r.includes(title)) ?? '';
const act = async (action: string, id: string, what: string) => (await me.post(`/activity?/${action}`, { id, do: what })).html;
const save = async (fields: Record<string, string> = {}, how = 'save') => (await me.post(`/manage?/${how}`, { id: 'nzbget', url: services.nzbget, key, secret, ...fields })).html;
const order = () => nzb.groups.map((g) => g.NZBID);

beforeAll(async () => {
	services = await startStandIns();
	resetWork();
	resetNzb();
	control.nzbgetClient = port(services.nzbget);
	app = await new App({ PLEX_TV_URL: services.tv, OWNER: 'alex@example.com' }).start({ LOCAL_LOGIN: 'true' });
	me = new Visitor(app.url);
	await me.post('/auth/local', { code: app.code() });
	await me.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, adminGroups: 'arrhouse-admins' });
	control.person = PEOPLE.admin;
	me = new Visitor(app.url);
	await me.go('/auth/login?with=authentik');
	for (const id of ['radarr', 'sonarr'] as const) await me.post('/manage?/save', { id, url: services[id], key: KEYS[id] });
}, 60_000);
afterAll(async () => {
	control.down.nzbget = control.down.sabnzbd = false;
	control.nzbgetClient = 0;
	resetWork();
	await app.stop();
	services.close();
});
beforeEach(() => {
	resetWork();
	resetNzb();
});

it('takes the address and username from Radarr, and only asks for the password', async () => {
	expect(await see()).toContain('Connect SABnzbd or NZBGet');
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext();
		await context.addCookies([...me.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.goto(`${app.url}/manage?app=nzbget`);
		await expect.poll(() => page.getByLabel('Username').inputValue()).toBe('boss');
		expect(await page.getByLabel('Address', { exact: true }).inputValue()).toBe(services.nzbget);
		expect(await page.getByLabel('Username').getAttribute('type')).toBe('text');
		await page.getByLabel('Password').fill(secret);
		await page.getByRole('button', { name: 'Save' }).click();
		await page.getByText('Saved. Connected, version 26.3.').waitFor();
	} finally {
		await browser.close();
	}
	const { html } = await me.go('/manage?app=nzbget');
	expect(html).not.toContain(secret);
	expect(html).not.toContain('********');
});

it('says what is wrong with the login, and keeps a saved one for its own address', async () => {
	expect(await save({ secret: 'nope' }, 'test')).toContain('did not accept the username and password');
	expect(await save({ secret: '' }, 'test')).toContain('Enter both the username and the password.');
	expect(await save({ key: '', secret: '' }, 'test')).toContain('Connected, version 26.3.');
	expect(await save({ key: '', secret: '', url: services.radarr }, 'test')).toContain('It asks for a username and password.');
	expect(await save({ url: services.apps }, 'test')).toContain('It sent us to another page');
	await me.post('/manage?/remove', { id: 'nzbget' });
	expect(await save({ key: '', secret: '' }, 'test')).toContain('It asks for a username and password.');
	nzb.open = true;
	expect(await save({ key: '', secret: '' })).toContain('Saved. Connected');
	expect(await see()).toContain('5 MB per second');
	nzb.open = false;
	expect(await save()).toContain('Saved. Connected');
});

it('shows what it downloads, in the order it does', async () => {
	await save();
	const html = await see();
	expect(html).toMatch(/5 MB per second/);
	// A higher priority goes first, also when it is listed last. The files for repairs don't count.
	expect(row(html, 'Harlan’s Crossing')).toContain('About 21 minutes left · 6.2 GB');
	expect(row(html, 'The Harp Maker')).toContain('About 32 minutes left · 5.1 of 8.4 GB');
	expect(row(html, 'manual.2025')).toContain('Waiting · 1.0 GB');
	expect(row(html, 'Kitchen Rivals, season 2, episode 5')).toContain('Waiting · 1.9 GB');
	expect(html).not.toContain('unpacking.2025');
	expect(html.match(/<h3[^>]*>The Harp Maker/g)).toHaveLength(1);
	expect(html.indexOf('Harlan’s Crossing')).toBeLessThan(html.indexOf('The Harp Maker'));
	expect(html).not.toContain('Connect SABnzbd or NZBGet');
});

it('pauses, moves and removes', async () => {
	await save();
	expect(await act('all', '', 'pause')).toContain('All downloads are paused.');
	expect(nzb.paused).toBe(true);
	expect(await see()).toContain('Resume all');
	await act('all', '', 'resume');
	expect(nzb.paused).toBe(false);

	await act('download', 'nzb-2', 'pause');
	expect(nzb.groups.find((g) => g.NZBID === 2)?.Status).toBe('PAUSED');
	await act('download', 'nzb-2', 'resume');
	expect(nzb.groups.find((g) => g.NZBID === 2)?.Status).toBe('QUEUED');

	expect(await act('download', 'nzb-4', 'up')).toContain('Kitchen Rivals, season 2, episode 5 moved up.');
	expect(order()).toEqual([1, 2, 4, 3, 5]);
	// Going above one with a higher priority takes that priority too, or it would only look that way.
	await act('download', 'nzb-2', 'up');
	expect(nzb.groups.find((g) => g.NZBID === 2)?.MaxPriority).toBe(50);
	expect(order()).toEqual([1, 2, 4, 3, 5]);
	let html = await see();
	expect(html.indexOf('The Harp Maker')).toBeLessThan(html.indexOf('Harlan’s Crossing'));

	// Radarr removes what it knows, and only what nobody else knows goes to NZBGet directly.
	await act('download', 'nzb-5', 'remove');
	expect(order()).toContain(5);
	expect(work.rows.radarr.some((r) => r.downloadId === 'SABnzbd_nzo_harlan')).toBe(false);
	await act('download', 'nzb-3', 'remove');
	expect(order()).not.toContain(3);
	html = await see();
	for (const gone of ['Harlan’s Crossing', 'manual.2025']) expect(html).not.toContain(gone);
	expect(await act('download', 'nzb-99', 'pause')).toContain('isn’t on the list anymore');
});

it('keeps the rest going while it is down, and works next to SABnzbd', async () => {
	await save();
	await me.post('/manage?/save', { id: 'sabnzbd', url: services.sabnzbd, key: KEYS.sabnzbd });
	work.slots = [work.slots.find((s) => s.nzo_id.endsWith('manual'))!];
	let html = await see();
	expect(html.match(/<h3[^>]*>manual\.2025/g)).toHaveLength(2);
	await act('all', '', 'pause');
	expect([nzb.paused, work.paused]).toEqual([true, true]);
	await act('all', '', 'resume');

	control.down.nzbget = true;
	const half = await act('all', '', 'pause');
	expect(half).toContain('SABnzbd is paused, but NZBGet couldn’t be paused. It answered with an error (500).');
	expect((await me.go('/manage/changes')).html).toContain('Paused all downloads in SABnzbd');
	await act('all', '', 'resume');
	await me.post('/manage?/save', { id: 'nzbget', url: services.nzbget, key, secret });
	html = await see();
	expect(html).toContain('NZBGet can’t be read. It answered with an error (500).');
	expect(html).toContain('The Harp Maker');
	control.down.nzbget = false;
	await me.post('/manage?/remove', { id: 'sabnzbd' });
});
