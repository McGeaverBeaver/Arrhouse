import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, plexAccount, PLEX_OWNER, plexSignIn, seerrState, startStandIns } from './stand-ins.ts';

let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let me: Visitor;
const port = (url: string) => new URL(url).port;

/** Nothing is set but the address, as someone new would start it. */
const asNew = () => ({ PLEX_TV_URL: services.tv, PLEX_APP_URL: services.tv, LOOK_SEERR: port(services.seerr), LOOK_SONARR: port(services.sonarr), LOOK_RADARR: port(services.radarr), LOOK_TAUTULLI: port(services.tautulli), LOOK_SABNZBD: '9', LOOK_NZBGET: '9' });

beforeAll(async () => {
	services = await startStandIns();
	const arr = (url: string, apiKey: string) => ({ hostname: '127.0.0.1', port: Number(port(url)), apiKey, useSsl: false, baseUrl: '', is4k: false, isDefault: true });
	seerrState.sonarr = [arr(services.sonarr, KEYS.sonarr)];
	seerrState.radarr = [arr(services.radarr, KEYS.radarr)];
	plexAccount.servers = [{ name: 'House', id: 'machine1', owned: true, urls: [services.plex] }];
	control.downloadClient = Number(port(services.sabnzbd));
	control.nzbgetClient = Number(port(services.nzbget));
});
afterAll(() => services.close());
beforeEach(async () => {
	app = new App(asNew());
	await app.start();
	me = new Visitor(app.url);
}, 30_000);
afterEach(() => app.stop());

const begin = async () => expect((await me.post('/auth/local', { code: app.code() })).url).toBe('/setup');
const connectPlex = async () => {
	await me.go('/auth/plex');
	return me.go('/auth/plex/back');
};
const settings = () => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { readOnly: true, timeout: 5000 });
	// The list of who shares the Plex server is read again by itself.
	const all = db.prepare("SELECT name, value FROM settings WHERE name != 'plex_shares' ORDER BY name").all();
	db.close();
	return all;
};
/** Every address and action of the setup leads away for people who are signed in, and does nothing. */
const gone = async (...people: Visitor[]) => {
	const before = settings();
	for (const v of people) {
		for (const at of ['/setup', '/setup?step=people', '/setup?step=restore', '/setup?step=apps', '/setup?plex=connected', '/%73etup', '/setup/']) expect((await v.go(at)).url, at).toBe('/');
		for (const action of ['connect', 'theirs', 'media', 'openid', 'server', 'check', 'forget', 'restore']) expect((await v.post(`/setup?/${action}`, { id: 'plex', url: services.plex, key: 'other', to: 'jellyfin' })).url, action).toBe('/');
	}
	const nobody = new Visitor(app.url);
	expect((await nobody.go('/setup')).url).not.toContain('/setup?');
	expect(nobody.hops[0]).toContain('/auth/login');
	expect((await nobody.post('/setup?/media', { to: 'jellyfin' })).status).toBe(401);
	expect(settings()).toEqual(before);
};
const found = async () => (await me.go('/setup')).html;

it('belongs to whoever can read the log, not to whoever finds the site', async () => {
	const other = new Visitor(app.url);
	for (const path of ['/', '/setup', '/manage', '/setup?step=people']) expect((await other.go(path)).url).toBe('/auth/local');
	expect((await other.go('/auth/local')).html).not.toContain(app.code());
	for (const action of ['connect', 'theirs', 'media', 'openid', 'server']) expect((await other.post(`/setup?/${action}`, { id: 'plex', url: services.plex, key: KEYS.plex })).status).toBe(401);
	expect((await other.post('/auth/local', { code: 'AAAA-AAAA-AAAA-AAAA' })).status).toBe(400);
	expect((await other.go('/auth/login')).url).not.toBe('/');
});

it('finds the apps, connects them, and makes the first person the admin', async () => {
	await begin();
	expect((await me.go('/setup?step=people')).html).toContain('Connect your Plex server');
	const back = await connectPlex();
	expect(back.url).toBe('/setup?plex=connected');
	expect(back.html).toContain('Your other apps');
	// What is found is shown, and every key stays out of the page.
	for (const url of [services.seerr, services.sonarr, services.radarr, services.tautulli]) expect(back.html).toContain(`"${url}"`);

	const filled = await me.post('/setup?/connect', { id: 'seerr', url: services.seerr });
	expect(filled.html).toContain('Seerr is connected. Sonarr is connected. Radarr is connected.');
	// Sonarr knows where SABnzbd is, but keeps its key.
	expect(filled.html).toContain(`sabnzbd:"${services.sabnzbd}"`);
	expect(filled.html).not.toContain('********');
	// A wrong key is not kept.
	expect((await me.post('/setup?/connect', { id: 'sabnzbd', url: services.sabnzbd, key: 'nope' })).html).toContain('did not accept the key');
	expect(await found()).toContain(`sabnzbd:"${services.sabnzbd}"`);
	// Radarr also tells the username for NZBGet, so only the password is left to type.
	expect(filled.html).toContain(`nzbget:"${services.nzbget}"`);
	expect(filled.html).toContain('user:"boss"');
	expect((await me.post('/setup?/connect', { id: 'nzbget', url: services.nzbget, key: 'boss', secret: 'nope' })).html).toContain('did not accept the username and password');
	expect((await me.post('/setup?/connect', { id: 'nzbget', url: services.nzbget, key: 'boss' })).html).toContain('Enter both the username and the password.');
	expect((await me.post('/setup?/connect', { id: 'nzbget', url: services.nzbget, key: 'boss', secret: KEYS.nzbget.slice(5) })).html).toContain('Connected, version 26.3.');
	expect((await me.post('/setup?/connect', { id: 'tautulli', url: services.tautulli, key: KEYS.tautulli })).html).toContain('It follows House');
	expect((await me.post('/setup?/connect', { id: 'opendvr', url: services.opendvr, key: KEYS.opendvr })).status).toBe(400);
	for (const key of Object.values(KEYS)) expect(await found()).not.toContain(key);

	// A friend who comes by in the meantime is a viewer, and doesn't end the setup.
	plexSignIn.person = PLEX_OWNER;
	await me.post('/setup?/theirs', {});
	const friend = new Visitor(app.url);
	plexSignIn.person = { id: 5, name: 'dana', email: 'dana@example.com' };
	await friend.go('/auth/login?with=plex');
	expect((await friend.go('/auth/with-plex')).url).toBe('/');
	expect((await friend.go('/setup')).status).toBe(403);
	expect((await friend.go('/manage')).status).toBe(403);
	await app.stop();
	await app.start();

	expect((await new Visitor(app.url).go('/auth/local')).status).toBe(200);
	plexSignIn.person = PLEX_OWNER;
	await me.post('/setup?/theirs', {});
	expect(me.hops.at(-1)).toContain(`${services.tv}/auth`);
	const ready = await me.go('/auth/with-plex');
	expect(ready.url).toBe('/setup');
	expect(ready.html).toContain('Arrhouse is ready');
	expect((await me.go('/manage/people')).html).toContain('Plex Owner');

	// That page shows once. From here on nobody can open it, or start it again.
	expect((await new Visitor(app.url).go('/auth/local')).status).toBe(404);
	await gone(me, friend);
	await app.stop();
	await app.start();
	expect(app.code()).toBe('');
	await gone(me, friend);
	expect((await me.go('/manage')).status).toBe(200);
	expect((await me.go('/')).html).not.toContain('/setup');
});

it('sets up another provider, and tests it before anyone depends on it', async () => {
	await begin();
	await connectPlex();
	const fields = { issuer: `${services.oidc}/application/o/home/.well-known/openid-configuration`, clientId: 'home', secret: KEYS.oidc, adminGroups: 'wrong' };
	expect((await me.go('/setup?step=people&with=openid')).html).toContain(`${app.url}/auth/callback`);
	expect((await me.post('/setup?/openid', { ...fields, issuer: services.seerr })).html).toContain('not a sign-in provider');
	control.person = PEOPLE.admin;
	const wrong = await me.post('/setup?/openid', fields);
	expect(wrong.html).toContain('arrhouse-admins');
	expect(wrong.html).toContain('Back to the setup');
	const good = await me.post('/setup?/openid', { ...fields, secret: '', adminGroups: 'arrhouse-admins' });
	expect(good.html).toContain('Sign in and finish');
	const ready = await me.go('/auth/login?with=authentik&next=%2Fsetup');
	expect(ready.url).toBe('/setup');
	expect(ready.html).toContain('is ready');
	expect((await new Visitor(app.url).go('/auth/local')).status).toBe(404);
});

const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
it.skipIf(!CHROME)('works with real buttons, from the code to Home', async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	const PICTURES = process.env.PICTURES;
	try {
		for (const [width, height] of [[1440, 900], [390, 844]]) {
			// First the server's own account, and later a person signing in.
			plexSignIn.person = null;
			plexSignIn.agreed.clear();
			const page = await browser.newPage({ viewport: { width, height } });
			page.setDefaultTimeout(20_000);
			const problems: string[] = [];
			page.on('pageerror', (e) => problems.push(String(e)));
			const seen = async (name: string) => {
				await page.waitForLoadState('networkidle');
				expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
				// The side margins grow with the window. On a wide one they once left no room for the words.
				for (const wide of width > 900 ? [1920, 2560, 3840] : []) {
					await page.setViewportSize({ width: wide, height });
					expect(await page.evaluate(() => Math.min(...[...document.querySelectorAll('main > p, main > form, main > ul')].map((e) => e.getBoundingClientRect().width))), `${name} at ${wide}`).toBeGreaterThan(400);
				}
				await page.setViewportSize({ width, height });
				if (PICTURES) await page.screenshot({ path: `${PICTURES}/${name}-${width > 900 ? 'computer' : 'phone'}.png`, fullPage: true });
			};
			const press = (name: string | RegExp) => page.getByRole('button', { name }).click();
			await page.goto(app.url);
			await seen('1-code');
			await page.getByLabel('Code').fill(app.code());
			await press('Start');
			await page.getByRole('heading', { name: 'Connect your Plex server' }).waitFor();
			await seen('2-plex');
			await page.getByRole('link', { name: 'Sign in with Plex' }).click();
			await page.waitForURL(`${services.tv}/**`);
			await page.goto(`${app.url}/auth/plex/back`);
			await page.getByRole('button', { name: 'Connect Seerr, Sonarr and Radarr' }).waitFor();
			await seen('3-apps-found');
			await press('Connect Seerr, Sonarr and Radarr');
			await page.getByText('Seerr is connected. Sonarr is connected.').waitFor();
			await page.locator('li', { has: page.getByRole('heading', { name: 'Tautulli' }) }).getByLabel('API key').fill(KEYS.tautulli);
			await press('Connect Tautulli');
			await page.getByText('It follows House').waitFor();
			await seen('4-apps-connected');
			await page.getByRole('link', { name: 'Continue' }).click();
			await page.getByRole('heading', { name: 'How will people sign in?' }).waitFor();
			await seen('5-signing-in');
			await press('Set it up');
			await page.getByLabel('Issuer address').fill(services.seerr);
			await page.getByLabel('Client ID').fill('home');
			await page.getByLabel('Client secret').fill(KEYS.oidc);
			await page.getByLabel(/^Admins/).fill('arrhouse-admins');
			await press('Save and test');
			await page.getByText('not a sign-in provider').waitFor();
			await seen('6-own-accounts');
			plexSignIn.person = PLEX_OWNER;
			await press('Use Plex, and sign in');
			await page.waitForURL(`${services.tv}/**`);
			await page.goto(`${app.url}/auth/with-plex`);
			await page.getByRole('heading', { name: 'Arrhouse is ready' }).waitFor();
			await seen('7-ready');
			await page.getByRole('link', { name: 'Open Arrhouse' }).click();
			await page.waitForURL(`${app.url}/`);
			expect(problems).toEqual([]);
			await page.close();
			if (width > 900) {
				await app.stop();
				app = await new App(asNew()).start();
			}
		}
	} finally {
		await browser.close();
	}
}, 60_000);

it.skipIf(!CHROME)('keeps what is typed before the page has started', async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	try {
		// The service worker would hand out the scripts at once.
		const page = await browser.newPage({ serviceWorkers: 'block' });
		page.setDefaultTimeout(20_000);
		await page.goto(app.url);
		await page.getByLabel('Code').fill(app.code());
		await page.getByRole('button', { name: 'Start' }).click();
		await page.getByRole('button', { name: 'I use Jellyfin instead' }).click();
		await page.getByRole('button', { name: 'Connect Jellyfin' }).waitFor();
		// As on a slow phone: the page is there, and its scripts come later.
		let go = () => {};
		const later = new Promise<void>((done) => (go = done));
		await page.route('**/_app/**/*.js', async (route) => (await later, route.continue()));
		await page.reload({ waitUntil: 'commit' });
		const address = page.getByLabel('Address on your network');
		await address.pressSequentially('http://192.168.1.20:8096');
		go();
		await page.waitForFunction(() => !('typedEarly' in window));
		await page.waitForTimeout(300);
		expect(await address.inputValue()).toBe('http://192.168.1.20:8096');
	} finally {
		await browser.close();
	}
}, 40_000);
