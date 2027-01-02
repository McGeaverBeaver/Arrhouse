import { createECDH, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
// @ts-expect-error It comes with web-push and has no types.
import ece from 'http_ece';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, seerrState, startStandIns, type Persona } from './stand-ins.ts';

/** Of a long show only the first seasons are approved by themselves, and whoever waits can remind the admins. Harbourmouth has four seasons. */
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const DAY = 86_400_000;
const AUTO_TV = 128 | 512;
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
const sql = (text: string) => {
	const db = new DatabaseSync(join(app.config, 'home.db'));
	db.exec(text);
	db.close();
};
const said = (at: { html: string }) => at.html.match(/\bmessage:"([^"]*)"/)?.[1] ?? '';
const reload = () => owner.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
const everyone = (more: Record<string, string> = {}) => owner.post('/manage/people', { id: 'everyone', apps: 'on', movies: 'seerr', shows: 'seerr', ...more });
const ask = (...seasons: number[]) => {
	const form = new FormData();
	form.set('title', 'tv-502');
	for (const n of seasons) form.append('season', String(n));
	return friend.go('/title/tv-502?/request', { method: 'POST', body: form, headers: { origin: app.url } });
};
const dana = () => seerrState.users[1];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PW = 'a long password here';
const backup = async (v: Visitor) => { const b = new FormData(); b.set('password', PW); b.set('again', PW); const r = await fetch(`${v.base}/manage/backup/file`, { method: 'POST', body: b, redirect: 'manual', headers: { origin: v.base, cookie: [...v.cookies].map(([k, x]) => `${k}=${x}`).join('; ') } }); return Buffer.from(await r.arrayBuffer()); };
const restore = async (bytes: Buffer) => { const f = () => new File([new Uint8Array(bytes)], 'x.arrhouse'); const c = await owner.post('/manage/backup?/check', { file: f(), password: PW }); const inputs = Object.fromEntries([...c.html.matchAll(/<input[^>]*type="hidden"[^>]*name="([^"]+)"[^>]*value="([^"]*)"/g)].map((m) => [m[1], m[2]])); const d = await owner.post('/manage/backup?/restore', { ...inputs, file: f(), password: PW }); await sleep(1500); return [c.status, d.status]; };
const signIn = async () => { owner = new Visitor(app.url); await owner.post('/auth/local', { code: app.code() }); [friend, boss] = [await as(PEOPLE.friend), await as(PEOPLE.admin)]; await reload(); };
/** Nothing was asked for, and the limits stay. */
const clear = async () => {
	Object.assign(seerrState, { requests: [], media: seerrState.media.filter((m) => m.tmdbId !== 502) });
	sql('DELETE FROM approvals');
	await reload();
};
const made = () => seerrState.requests.map((r) => [r.seasons.map((x) => x.seasonNumber).join(), r.status === 1 ? 'waits' : 'approved']);

beforeAll(async () => {
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	await owner.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'seerr'] as const) await owner.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	[friend, boss] = [await as(PEOPLE.friend), await as(PEOPLE.admin)];
}, 60_000);
afterAll(async () => {
	resetSeerr();
	await app?.stop();
	s?.close();
});
beforeEach(async () => {
	resetSeerr();
	Object.assign(dana(), { permissions: 32 | 128, left: 99 });
	sql("DELETE FROM approvals; DELETE FROM reminders; DELETE FROM seerr_before; DELETE FROM settings WHERE name = 'rules'; UPDATE users SET rules = ''");
	await reload();
});

it('approves the first two seasons by itself, without anything being set', async () => {
	expect(said(await ask())).toBe('Seasons 1 and 2 are approved. Seasons 3 and 4 wait for approval.');
	expect(made()).toEqual([['1,2', 'approved'], ['3,4', 'waits']]);
	// Seerr itself, and a watchlist through it, can't get around it. Movies stay as they were.
	expect([dana().permissions & AUTO_TV, dana().permissions & 256]).toEqual([0, 256]);
	const page = wordsOf((await friend.go('/title/tv-502')).html);
	expect(page).toMatch(/Approved\. Looking for episodes Requested by you \(seasons 1 and 2\).*Waiting for approval Requested by you \(seasons 3 and 4\)/s);
	expect(wordsOf((await boss.go('/requests')).html)).toContain('Seasons 3 and 4 · Asked for by Dana');
});

it('can’t be passed by asking in parts, or by cancelling', async () => {
	expect(said(await ask(3))).toBe('Requested and approved.');
	// At the same moment, so neither knows about the other.
	await Promise.all([ask(1), ask(2)]);
	expect(made().map(([, how]) => how).sort()).toEqual(['approved', 'approved', 'waits']);
	const first = seerrState.requests.find((r) => r.status === 2)!;
	seerrState.requests = seerrState.requests.filter((r) => r !== first);
	await reload();
	expect(said(await ask(4))).toContain('more than can be approved automatically');
	// After the days are over there is room again.
	sql(`UPDATE approvals SET at = at - ${31 * DAY}`);
	seerrState.requests = seerrState.requests.filter((r) => r.seasons[0].seasonNumber !== 4);
	await reload();
	expect(said(await ask(4))).toBe('Requested and approved.');
});

it('takes another number, or none, and the smaller of two limits', async () => {
	await everyone({ showMax: '1' });
	await ask(1, 2);
	expect(made()).toEqual([['1', 'approved'], ['2', 'waits']]);
	expect(said(await ask(3))).toContain('more than can be approved');
	await clear();
	await everyone({ showMax: '3', seasonMax: '2' });
	await ask();
	expect(made()).toEqual([['1,2', 'approved'], ['3,4', 'waits']]);
	await clear();
	await everyone({ showMax: '' });
	expect(dana().permissions).toBe(32 | 128);
	await ask();
	expect(made()).toEqual([['1,2,3,4', 'approved']]);
});

it('leaves it to an admin when it has to, and lets admins be', async () => {
	// Seerr never approved anything by itself here, so nothing changes.
	dana().permissions = 32;
	await reload();
	expect(said(await ask(1))).toContain('waiting for approval');
	expect(dana().permissions).toBe(32);
	await clear();
	await everyone({ shows: 'ask' });
	await ask();
	expect(made()).toEqual([['1,2,3,4', 'waits']]);
	await clear();
	// Whoever manages requests in Seerr is approved there.
	dana().permissions = 32 | 16;
	await everyone();
	await ask();
	expect(made()).toEqual([['1,2,3,4', 'approved']]);
});

it('approves what an admin asks for, also when Seerr wouldn’t', async () => {
	seerrState.users[0].permissions = 2;
	seerrState.users.push({ ...dana(), id: 9, email: PEOPLE.admin.email, plexUsername: 'alex', displayName: 'Alex', permissions: 32 });
	await reload();
	expect(said(await boss.post('/title/tv-502?/request', { title: 'tv-502' }))).toBe('Requested and approved.');
	expect(made()).toEqual([['1,2,3,4', 'approved']]);
});

it('goes by what an admin changes in Seerr later', async () => {
	await ask(1);
	expect(dana().permissions & (32 | AUTO_TV | 256)).toBe(32 | 256);
	// Movies need approval from now on, and everything else stays.
	dana().permissions = 32;
	await reload();
	await ask(2);
	expect(dana().permissions).toBe(32);
	expect(made()).toEqual([['1', 'approved'], ['2', 'approved']]);
	await everyone({ showMax: '' });
	expect([dana().permissions & 128, dana().permissions & 512, dana().permissions & 256]).toEqual([0, 512, 0]);
});

it('says and keeps the limit in the settings', async () => {
	const page = (await owner.go('/manage/people')).html;
	expect(wordsOf(page)).toContain('At most 2 seasons of one show approved automatically in 30 days');
	expect((await everyone({ showMax: 'x' })).status).toBe(400);
	await everyone({ shows: 'auto', showMax: '4', movieMax: '3', days: '14' });
	expect(wordsOf((await owner.go('/manage/people')).html)).toContain('At most 3 movies, 4 seasons of one show approved automatically in 14 days');
});

/** A backup without `seerr_before`, as 1.0.90 and older make it: nothing was held back in Seerr then. */
it('gives back what somebody had, also after a backup from before 1.0.91 was put back', { timeout: 60_000 }, async () => {
	await everyone({ showMax: '' });
	const before = await backup(owner);
	await everyone();
	expect(dana().permissions & AUTO_TV).toBe(0);
	await restore(before);
	await signIn();
	await everyone();
	// Dana never needed approval for the first two seasons.
	const first = said(await ask(1));
	await everyone({ showMax: '' });
	expect([first, dana().permissions]).toEqual(['Requested and approved.', 32 | 128]);
});
/** A new Seerr counts its accounts from one again. */
it('gives nobody what another person had in another Seerr', { timeout: 60_000 }, async () => {
	await everyone();
	const [o, d, sam] = seerrState.users;
	seerrState.users.splice(0, 9, o, { ...sam, id: 2, permissions: 32 }, { ...d, id: 3, permissions: 32 | 128 });
	await owner.post('/manage?/save', { id: 'seerr', url: s.seerr.replace('127.0.0.1', 'localhost'), key: KEYS.seerr });
	await everyone();
	await everyone({ showMax: '' });
	expect(seerrState.users.map((u) => [u.displayName, u.permissions])).toEqual([['Owner', 2], ['Sam', 32], ['Dana', 32 | 128]]);
});
it('gives it back to who managed requests in Seerr for a while', async () => {
	await everyone();
	dana().permissions |= 16;
	await reload();
	await everyone({ showMax: '' });
	dana().permissions &= ~16;
	await reload();
	await everyone({ showMax: '' });
	expect(dana().permissions).toBe(32 | 128);
});
it('knows another Seerr by when its accounts were made, and the same one after it moved', async () => {
	Object.assign(dana(), { createdAt: '2026-01-02T03:04:05.000Z' });
	await everyone();
	await ask(1);
	// The same number and the same person, who needs approval there.
	const here = { ...dana() };
	Object.assign(dana(), { permissions: 32, createdAt: '2026-09-09T09:09:09.000Z' });
	await owner.post('/manage?/save', { id: 'seerr', url: s.seerr.replace('127.0.0.1', 'localhost'), key: KEYS.seerr });
	await everyone({ showMax: '' });
	expect(dana().permissions).toBe(32);
	// Back again, with another email address.
	Object.assign(dana(), here, { plexUsername: 'dana' });
	await reload();
	await everyone();
	await everyone({ showMax: '' });
	expect(dana().permissions).toBe(32 | 128);
});
it('keeps what it knows from before this version', async () => {
	sql(`DROP TABLE seerr_before; CREATE TABLE seerr_before (account INTEGER PRIMARY KEY, permissions INTEGER NOT NULL); INSERT INTO seerr_before VALUES (2, ${32 | 128})`);
	dana().permissions = 32 | 256;
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	await reload();
	await everyone({ showMax: '' });
	expect(dana().permissions).toBe(32 | 128);
});
it('tells the parts of a show apart in the list for everyone', async () => {
	await ask();
	const list = wordsOf((await friend.go('/requests')).html);
	expect(list).toMatch(/Harbourmouth\s*Seasons 1 and 2 · Asked for by you/);
	expect(list).toMatch(/Harbourmouth\s*Seasons 3 and 4 · Asked for by you/);
});

it('reminds the admins after three days, and not again for three more', async () => {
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
	await ask();
	const waits = seerrState.requests.find((r) => r.status === 1)!;
	const since = async (days: number) => {
		waits.createdAt = new Date(Date.now() - days * DAY - 60_000).toISOString();
		await reload();
	};
	const remind = (who = friend, id = waits.id) => who.post('/requests?/remind', { id: String(id) });
	await since(2);
	expect(wordsOf((await friend.go('/requests?show=mine')).html)).not.toContain('Remind the admins');
	expect((await remind()).status).toBe(400);
	await since(4);
	expect(wordsOf((await friend.go('/requests?show=mine')).html)).toMatch(/Waiting for approval for 4 days.*Remind the admins/s);
	expect(wordsOf((await friend.go('/title/tv-502')).html)).toMatch(/Waiting for approval for 4 days Requested by you \(seasons 3 and 4\).*Remind the admins/s);
	// Not somebody else's, and not one that is approved.
	expect((await remind(boss)).status).toBe(400);
	expect((await remind(friend, seerrState.requests.find((r) => r.status === 2)!.id)).status).toBe(400);
	expect(said(await remind())).toContain('have notifications turned off');
	expect(wordsOf((await boss.go('/requests')).html)).toContain('Reminded you today');
	sql('DELETE FROM reminders');
	await boss.go('/push');
	const body = JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/alex', keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } });
	await boss.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
	// Twice at the same moment.
	const twice = await Promise.all([remind(), remind()]);
	expect(twice.map((t) => t.status).sort()).toEqual([200, 400]);
	await expect.poll(() => read().filter((m) => /reminds/.test(m.body))).toEqual([{ to: 'alex', title: 'Harbourmouth', body: 'Dana reminds you: seasons 3 and 4 have been waiting for 4 days.', url: '/requests' }]);
	const mine = wordsOf((await friend.go('/requests?show=mine')).html);
	expect(mine).toContain('Reminder sent today');
	expect(mine).not.toContain('Remind the admins');
	sql(`UPDATE reminders SET at = at - ${3 * DAY + 60_000}`);
	expect(said(await remind())).toBe('Reminder sent.');
	// Once it's decided there is nothing to remind of.
	waits.status = 2;
	sql('DELETE FROM reminders');
	expect((await remind()).status).toBe(400);
}, 40_000);

it.skipIf(!CHROME).for([1440, 390])('asks what to watch first, %i wide', { timeout: 40_000 }, async (width) => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width, height: 800 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
		await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value, url: app.url })));
		const page = await context.newPage();
		const popup = page.locator('dialog[open]');
		const open = async (name: RegExp) => {
			await page.goto(`${app.url}/title/tv-502`, { waitUntil: 'networkidle' });
			await page.getByRole('button', { name }).click();
			return wordsOf(await popup.innerHTML());
		};
		expect(await open(/^Request Harbourmouth$/)).toMatch(/Start with seasons 1 and 2\s*Approved right away\s*Latest season\s*Season 4, 20\d\d.*Choose seasons/s);
		expect(await popup.getByRole('radio').first().isChecked()).toBe(true);
		await popup.getByText('Latest season').click();
		await popup.getByRole('button', { name: /^Request season 4/ }).click();
		await expect.poll(made).toEqual([['4', 'approved']]);
		await expect.poll(() => popup.count()).toBe(0);
		// One more goes through now, so that is what it offers.
		expect(await open(/^Request the rest/)).toMatch(/Start with season 1\s*Approved right away/);
		await popup.getByRole('button', { name: /^Request season 1/ }).click();
		await expect.poll(made).toEqual([['4', 'approved'], ['1', 'approved']]);
		expect(await open(/^Request the rest/)).toMatch(/Continue with seasons 2 and 3\s*Waits for approval/);
		await clear();
		await open(/^Request Harbourmouth$/);
		await popup.getByRole('button', { name: /^Choose seasons/ }).click();
		await popup.getByRole('checkbox', { name: 'All seasons' }).check();
		await popup.getByText('Seasons 1 and 2 are approved right away. The others wait for approval.').waitFor();
		await popup.getByRole('button', { name: /^Request all seasons/ }).click();
		await expect.poll(made).toEqual([['1,2', 'approved'], ['3,4', 'waits']]);
	} finally {
		await browser.close();
	}
});

it.skipIf(!CHROME).for([1440, 390, 320])('shows all numbers and the reminder, %i wide', { timeout: 40_000 }, async (width) => {
	await ask();
	seerrState.requests.find((r) => r.status === 1)!.createdAt = new Date(Date.now() - 5 * DAY).toISOString();
	await reload();
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const open = async (who: Visitor, path: string) => {
			const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
			await context.addCookies([...who.cookies].map(([name, value]) => ({ name, value, url: app.url })));
			const page = await context.newPage();
			await page.goto(app.url + path, { waitUntil: 'networkidle' });
			expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
			return page;
		};
		const settings = await open(owner, '/manage/people');
		await settings.getByText('Limits for everyone').click();
		for (const name of ['Movies', 'Seasons, all shows', 'Seasons, one show', 'In how many days']) await settings.getByLabel(name, { exact: true }).waitFor();
		expect(await settings.getByLabel('Seasons, one show').inputValue()).toBe('2');
		if (process.env.SHOTS) await settings.screenshot({ path: `${process.env.SHOTS}/limits-${width}.png` });
		const title = await open(friend, '/title/tv-502');
		if (process.env.SHOTS) await title.screenshot({ path: `${process.env.SHOTS}/title-${width}.png`, fullPage: true });
		await title.getByRole('button', { name: /^Remind the admins/ }).click();
		await title.getByText('Reminder sent today').waitFor();
		const list = await open(friend, '/requests?show=mine');
		await list.getByRole('button', { name: /^Cancel the request/ }).last().click();
		await list.getByText('Request cancelled.').waitFor();
		expect(new URL(list.url()).searchParams.get('show')).toBe('mine');
		if (process.env.SHOTS) await list.screenshot({ path: `${process.env.SHOTS}/mine-${width}.png` });
	} finally {
		await browser.close();
	}
});
