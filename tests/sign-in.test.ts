import { existsSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, PLEX_OWNER, plexSignIn, startStandIns } from './stand-ins.ts';

/** The sign-in page in a real browser, with both ways in: who gets in without seeing it, and what everyone else sees. */
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const see = it.skipIf(!CHROME);

let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let browser: Browser;
let owner: Visitor;

/** A device nobody has used yet. It notes when the sign-in page could be seen. */
const device = async (): Promise<{ context: BrowserContext; page: Page; seen: () => boolean }> => {
	const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
	const page = await context.newPage();
	page.setDefaultTimeout(20_000);
	let seen = false;
	await page.exposeFunction('sawIt', () => void (seen = true));
	await page.addInitScript(() => {
		if (top !== self) return;
		const look = () => {
			const stage = document.querySelector('.stage');
			if (stage && getComputedStyle(stage).visibility === 'visible') (window as unknown as { sawIt: () => void }).sawIt();
			requestAnimationFrame(look);
		};
		look();
	});
	return { context, page, seen: () => seen };
};
const plexButton = (page: Page) => page.getByRole('link', { name: 'Continue with Plex' });
const accountButton = (page: Page) => page.getByRole('link', { name: /Use (my|another) .* account/ });

beforeAll(async () => {
	if (!CHROME) return;
	services = await startStandIns();
	app = await new App({ PLEX_TV_URL: services.tv, PLEX_APP_URL: services.tv }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await local.post('/manage?/save', { id: 'plex', url: services.plex, key: KEYS.plex });
	await app.stop();
	await app.start({ OWNER: PEOPLE.admin.email });
	control.person = PEOPLE.admin;
	owner = new Visitor(app.url);
	await owner.go('/auth/login?with=authentik');
	browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
}, 60_000);
afterAll(async () => {
	await browser?.close();
	await app?.stop();
	services?.close();
});
beforeEach(() => {
	control.person = PEOPLE.friend;
	control.atAuthentik = 'in';
	control.oidcDelay = 0;
	control.down.oidc = false;
	plexSignIn.person = PLEX_OWNER;
});

see('goes straight to authentik while that is the only way in', async () => {
	control.atAuthentik = 'out';
	const { page, context } = await device();
	await page.goto(app.url + '/apps');
	await page.getByText('authentik: sign in').waitFor();
	await page.goto(app.url + '/');
	await page.getByText('authentik: sign in').waitFor();
	await context.close();
	expect((await owner.post('/manage/sign-in?/ways', { way: 'server', on: '1' })).html).toContain('People can sign in with Plex now.');
});

see('lets in whoever is signed in to authentik, without showing anything', async () => {
	const { page, context, seen } = await device();
	await page.goto(app.url + '/settings');
	await page.waitForURL(app.url + '/settings');
	await page.getByText(PEOPLE.friend.name).first().waitFor();
	expect(seen()).toBe(false);

	// Nobody who is signed in is asked about again.
	const asked = control.counts.asked;
	for (const path of ['/', '/apps', '/settings']) await page.goto(app.url + path);
	expect(control.counts.asked).toBe(asked);

	// Later on this device, there isn't even a page in between.
	await context.clearCookies({ name: 'session' });
	const pages: string[] = [];
	page.on('framenavigated', (f) => pages.push(new URL(f.url()).pathname));
	await page.goto(app.url + '/settings');
	expect(new Set(pages)).toEqual(new Set(['/settings']));
	await context.close();
});

see('offers both ways on a device it doesn’t know', async () => {
	control.atAuthentik = 'out';
	const { page, context } = await device();
	await page.goto(app.url + '/apps');
	await plexButton(page).waitFor();
	await page.getByRole('heading', { name: /^Welcome to/ }).waitFor();
	expect(page.url()).toContain('/auth/choose');
	await accountButton(page).click();
	await page.getByText('authentik: sign in').waitFor();
	await context.close();
});

see('shows the line that the admin wrote, or none', async () => {
	control.atAuthentik = 'out';
	const save = (fields: Record<string, string>) => owner.post('/manage/appearance?/save', { name: '', accent: '#ff8b66', welcome: 'on', ...fields });
	const lines: [Record<string, string>, string[]][] = [[{ line: 'on', tagline: 'Popcorn is <b>ready</b>' }, ['Popcorn is <b>ready</b>']], [{ tagline: 'Popcorn' }, []], [{ line: 'on', tagline: '' }, ['Movies, shows and all your apps in one place.']]];
	for (const [fields, shown] of lines) {
		await save(fields);
		const { page, context } = await device();
		await page.goto(app.url + '/');
		await page.getByRole('heading', { name: /^Welcome to/ }).waitFor();
		expect(await page.locator('.lead').allTextContents()).toEqual(shown);
		if (process.env.PICTURES) for (const width of [1200, 390]) {
			await page.setViewportSize({ width, height: 800 });
			await page.waitForTimeout(700);
			await page.screenshot({ path: `${process.env.PICTURES}/line-${shown.length}-${width}.png` });
		}
		await context.close();
	}
}, 20_000);

see('shows the hint that the admin wrote, or none', async () => {
	control.atAuthentik = 'out';
	const save = (fields: Record<string, string>) => owner.post('/manage/appearance?/save', { name: '', accent: '#ff8b66', ...fields });
	const usual = 'Not sure? Choose Plex, with the account you watch with.';
	const hints: [Record<string, string>, string[]][] = [
		[{}, [usual]],
		[{ hinted: 'on', hint: '  Ask  <b>Robin</b> for help ' }, ['Ask <b>Robin</b> for help']],
		[{ hint: 'Ask Robin' }, []],
		[{ hinted: 'on', hint: 'x'.repeat(200) }, ['x'.repeat(160)]],
		[{ hinted: 'on', hint: usual }, [usual]]
	];
	for (const [fields, shown] of hints) {
		await save(fields);
		const { page, context } = await device();
		await page.setViewportSize({ width: 320, height: 700 });
		await page.goto(app.url + '/');
		await plexButton(page).waitFor();
		expect(await page.locator('.hint').allTextContents()).toEqual(shown);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
		await context.close();
	}
	// The usual words aren't kept as someone's own, so they still follow the ways to sign in.
	expect((await owner.go('/manage/appearance/preview')).html).toContain(usual);
}, 30_000);

see('offers Plex to someone authentik doesn’t let in here', async () => {
	control.atAuthentik = 'denied';
	const { page, context } = await device();
	await page.goto(app.url + '/settings');
	await page.getByRole('heading', { name: 'Use Plex to come in' }).waitFor();
	expect(await accountButton(page).getAttribute('href')).toContain('&fresh');
	await plexButton(page).click();
	await page.goto(app.url + '/auth/with-plex');
	expect(page.url()).toBe(app.url + '/settings');
	// Next time on this device Plex comes first, without going to Plex by itself.
	await context.clearCookies({ name: 'session' });
	control.atAuthentik = 'out';
	await page.goto(app.url + '/');
	await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
	expect(await page.locator('.ways .pri').textContent()).toContain('Plex');
	await context.close();
});

see('offers Plex to someone whose groups don’t open this site', async () => {
	control.person = { sub: 'u-none', name: 'Nobody', email: 'none@example.com', groups: [] };
	const { page, context } = await device();
	await page.goto(app.url + '/');
	await page.getByRole('heading', { name: 'Use Plex to come in' }).waitFor();
	await context.close();
	const v = new Visitor(app.url);
	expect((await v.go('/auth/login?with=authentik')).html).toContain('Use Plex to come in');
	expect((await v.go('/settings')).url).toContain('/auth/choose');
});

see('goes to authentik by itself where it was used before, but only once in a row', async () => {
	const { page, context } = await device();
	await page.goto(app.url + '/settings');
	await page.waitForURL(app.url + '/settings');
	await context.clearCookies({ name: 'session' });
	control.atAuthentik = 'out';
	await page.goto(app.url + '/');
	await page.getByText('authentik: sign in').waitFor();
	// Someone who comes back without signing in gets the choice.
	await page.goto(app.url + '/');
	await plexButton(page).waitFor();
	expect(await page.locator('.ways .pri').textContent()).toContain('account');
	// Being refused there isn't a dead end either.
	control.atAuthentik = 'denied';
	await page.goto(app.url + '/');
	await page.getByRole('heading', { name: 'Use Plex to come in' }).waitFor();
	await context.close();
});

see('stays signed out after signing out', async () => {
	const { page, context } = await device();
	await page.goto(app.url + '/settings');
	await page.waitForURL(app.url + '/settings');
	await page.getByRole('button', { name: /Sign out/ }).first().click();
	await page.getByRole('heading', { name: 'You’re signed out' }).waitFor();
	const asked = control.counts.asked;
	await page.goto(app.url + '/');
	await plexButton(page).waitFor();
	await page.waitForTimeout(700);
	expect(page.url()).toContain('/auth/choose');
	expect(control.counts.asked).toBe(asked);
	// The account they signed out of isn't used again without a password.
	expect(await accountButton(page).getAttribute('href')).toContain('&fresh');
	await accountButton(page).click();
	await page.waitForURL(app.url + '/');
	await context.close();
});

see('shows the page with Plex when authentik is slow or down', async () => {
	control.oidcDelay = 5000;
	const { page, context } = await device();
	const from = Date.now();
	await page.goto(app.url + '/', { waitUntil: 'commit' });
	await plexButton(page).waitFor();
	expect(Date.now() - from).toBeLessThan(2600);
	control.oidcDelay = 0;
	await context.close();

	const known = await device();
	await known.page.goto(app.url + '/settings');
	await known.page.waitForURL(app.url + '/settings');
	await known.context.clearCookies({ name: 'session' });
	control.oidcDelay = 5000;
	// What authentik said within the last minute still counts, so the app has to forget it first.
	await app.stop();
	await app.start({ OWNER: PEOPLE.admin.email });
	const again = Date.now();
	await known.page.goto(app.url + '/', { waitUntil: 'commit' });
	await known.page.getByRole('heading', { name: 'Use Plex for now' }).waitFor();
	expect(Date.now() - again).toBeLessThan(2600);
	control.oidcDelay = 0;
	control.down.oidc = true;
	await accountButton(known.page).click();
	await known.page.getByRole('heading', { name: 'Use Plex for now' }).waitFor();
	await known.context.close();
}, 30_000);
