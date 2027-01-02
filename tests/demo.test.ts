import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, get } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { shows, Visitor } from './app.ts';

vi.setConfig({ testTimeout: 30_000 });

const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
let child: ChildProcess;
let url = '';
const config = mkdtempSync(join(tmpdir(), 'demo-config-'));
const run = (env: Record<string, string>) => spawn('node', ['start.js'], { env: { PATH: process.env.PATH, NODE_ENV: 'production', HOST: '127.0.0.1', CONFIG_DIR: config, ...env } });
const port = () => new Promise<number>((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; s.close(() => done(port)); }); });

beforeAll(async () => {
	const at = await port();
	url = `http://127.0.0.1:${at}`;
	// The address as someone may type it, with a slash and without the s.
	child = run({ ORIGIN: 'http://arrhouse.app/', PORT: String(at), DEMO_MOST: '8' });
	let log = '';
	for (const s of [child.stdout!, child.stderr!]) s.on('data', (d) => (log += d));
	for (let i = 0; i < 250 && !(await fetch(`${url}/health`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
	expect(log).toContain('The demo is ready.');
}, 40_000);
afterAll(() => void child.kill('SIGTERM'));

/** Someone who opened the page, and pressed a button on it. */
async function come() {
	const v = new Visitor(url);
	expect((await v.go('/')).url).toBe('/');
	expect([...v.cookies.keys()]).toEqual(['demo']);
	expect((await v.go('/auth/login?with=plex&next=%2F')).url).toBe('/');
	return v;
}
const leave = (v: Visitor) => v.post('/demo/again', {});

it('starts at the sign-in page, where either button leads in without an account', async () => {
	const v = new Visitor(url);
	const { html, status } = await v.go('/');
	expect(status).toBe(200);
	for (const words of ['Welcome to the Arrhouse demo', 'All your arrs. One front door.', 'both sign-ins are only a simulation', 'Continue with Plex', 'Use my Arrhouse account']) expect(html).toContain(words);
	const posters = [...new Set(html.match(/\/wall\/[\w-]+/g))];
	expect(posters.length).toBeGreaterThan(20);
	expect((await fetch(url + posters[0])).headers.get('content-type')).toBe('image/webp');
	// A page further in comes after it.
	expect((await v.go('/apps')).url).toBe('/auth/choose?next=%2Fapps');
	for (const way of ['plex', 'authentik']) {
		const one = new Visitor(url);
		await one.go('/');
		const inside = await one.go(`/auth/login?with=${way}&next=%2Fapps`);
		expect(inside.url).toBe('/apps');
		expect(one.hops.every((h) => h.startsWith(url))).toBe(true);
		// Starting over begins at the door again.
		expect((await one.post('/demo/again', {})).url).toBe('/');
	}
	await leave(v);
});

it('keeps its places for who comes in, and the shared house as it is', async () => {
	const copies = () => readdirSync(join(tmpdir(), `arrhouse-demo-${new URL(url).port}`)).filter((f) => f.endsWith('.sock')).length;
	const before = copies();
	const path = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
	if (path) {
		const browser = await chromium.launch({ executablePath: path, args: ['--no-sandbox', '--no-proxy-server'] });
		try {
			const page = await browser.newPage();
			await page.goto(url);
			await page.waitForLoadState('networkidle');
			await page.reload();
			await page.waitForLoadState('networkidle');
			expect(await page.locator('.posters').count()).toBe(1);
		} finally {
			await browser.close();
		}
		expect(copies()).toBe(before);
	}
	const v = new Visitor(url);
	await v.go('/');
	for (const a of ['/arrhouse.svg', '/arrhouse-tab.svg', '/logo', '/background', '/app-icon/192.png', '/manifest.webmanifest', '/favicon.ico', '/offline', '/streams', '/requests']) await v.go(a);
	expect(copies()).toBe(before);
	// Other ways to write an address don't get to sign the shared house in or out. Fetch would tidy them up.
	const raw = (path: string) => new Promise<{ status: number; to: string }>((done) => get({ host: '127.0.0.1', port: new URL(url).port, path, headers: { cookie: [...v.cookies].map(([k, c]) => `${k}=${c}`).join('; ') } }, (r) => (r.resume(), done({ status: r.statusCode!, to: r.headers.location ?? '' }))));
	// Signed in there, these would lead to the first page.
	for (const path of ['/img/../auth/login', '/wall/%2e%2e/auth/login', '/_app/..\\auth/login', '/img/../%61uth/login']) expect((await raw(path)).to, path).toContain('/auth/choose');
	for (const path of ['http://elsewhere.example.com/', '/%ff']) expect((await raw(path)).status, path).toBe(400);
	expect(copies()).toBe(before);
	expect((await v.go('/auth/login?%77ith=plex&next=%2Fapps')).url).toBe('/apps');
	await leave(v);
	// Someone whose cookie is gone, in a tab from yesterday.
	const late = new Visitor(url);
	expect((await late.go('/auth/login?with=plex&next=%2Fapps')).url).toBe('/apps');
	await leave(late);
});

it('tells search engines and shared links what it is, on the front page and nowhere else', async () => {
	const bot = new Visitor(url);
	const { html, status, headers } = await bot.go('/?utm_source=somewhere');
	expect(status).toBe(200);
	expect(bot.hops).toEqual([]);
	expect(headers.get('x-robots-tag')).toBeNull();
	const tag = (find: RegExp) => [...html.matchAll(find)].map((m) => m[1]);
	expect(tag(/<title>([^<]*)<\/title>/g)).toEqual(['Arrhouse: Plex, Seerr, Sonarr and Radarr on one page']);
	expect(tag(/<link rel="canonical" href="([^"]*)"/g)).toEqual(['https://arrhouse.app/']);
	expect(tag(/<meta name="description" content="([^"]*)"/g)[0].length).toBeLessThan(160);
	expect(JSON.parse(tag(/<script type="application\/ld\+json">(.*?)<\/script>/g)[0])['@graph']).toHaveLength(2);
	for (const words of ['home lab', 'media server', 'Jellyfin', 'Requests go to Seerr', 'from Sonarr and Radarr']) expect(html).toContain(words);
	// Every picture is there, in the size it is said to have.
	const share = new URL(tag(/<meta property="og:image" content="([^"]*)"/g)[0]).pathname;
	const pictures = new Set([share, ...tag(/(?:src|srcset)="(\/front\/[^"]*)"/g)]);
	expect(pictures.size).toBe(7);
	for (const p of pictures) {
		const r = await fetch(url + p);
		expect(r.status, p).toBe(200);
		const { width, height } = await sharp(Buffer.from(await r.arrayBuffer())).metadata();
		expect([[1200, 630], [1200, 750], [1040, 780]], p).toContainEqual([width, height]);
	}
	expect((await fetch(url + '/', { method: 'HEAD' })).status).toBe(200);
	const robots = await (await fetch(url + '/robots.txt')).text();
	expect(robots).toContain('Sitemap: https://arrhouse.app/sitemap.xml');
	expect(robots).toMatch(/^Disallow: \/$/m);
	const map = await fetch(url + '/sitemap.xml');
	expect(map.headers.get('content-type')).toContain('xml');
	expect(await map.text()).toContain('<loc>https://arrhouse.app/</loc>');
	const v = await come();
	for (const path of ['/', '/apps', '/auth/choose?fresh']) expect((await v.go(path)).headers.get('x-robots-tag'), path).toBe('noindex');
	await leave(v);
	expect((await bot.go('/apps')).headers.get('x-robots-tag')).toBe('noindex');
});

it('has an icon for search results, where they look for one', async () => {
	const icons = [...(await (await fetch(url + '/')).text()).matchAll(/<link rel="(?:apple-touch-)?icon"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
	expect(icons).toContain('/front/icon.png');
	expect(icons.some((i) => i.startsWith('/app-icon/apple.png'))).toBe(true);
	for (const path of [...icons, '/favicon.ico']) {
		const r = await fetch(url + path, { redirect: 'manual' });
		expect(r.status, path).toBe(200);
		expect(r.headers.get('content-type'), path).toMatch(/^image\//);
		expect(r.headers.get('x-robots-tag'), path).toBeNull();
		expect(await mayCrawl(path), path).toBe(true);
	}
	const png = Buffer.from(await (await fetch(url + '/front/icon.png')).arrayBuffer());
	expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([192, 192]);
});

/** The way Google reads robots.txt: the longest rule that fits decides, and Allow wins a tie. */
async function mayCrawl(path: string): Promise<boolean> {
	const rules = [...(await (await fetch(url + '/robots.txt')).text()).matchAll(/^(Allow|Disallow): (.+)$/gm)].map(([, kind, rule]) => ({ allow: kind === 'Allow', rule }));
	const fits = rules.filter(({ rule }) => (rule.endsWith('$') ? path === rule.slice(0, -1) : path.startsWith(rule)));
	const best = fits.sort((a, b) => b.rule.length - a.rule.length || Number(b.allow) - Number(a.allow))[0];
	return best?.allow ?? true;
}

it.skipIf(!CHROME)('works as the front page in a browser, without errors', async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	try {
		const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
		const wrong: string[] = [];
		page.on('pageerror', (e) => wrong.push(e.message));
		page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()));
		const asked = new Set<string>(['/', '/?utm_source=x', '/sitemap.xml', '/front/share.jpg']);
		const note = (r: { url(): string }) => void (r.url().startsWith(url) && asked.add(r.url().slice(url.length)));
		page.on('request', note);
		await page.goto(url);
		await page.waitForLoadState('networkidle');
		page.off('request', note);
		expect(new URL(page.url()).pathname).toBe('/');
		// Search engines may read all of it, or they wouldn't see the page as people do.
		expect(asked.size).toBeGreaterThan(20);
		for (const path of asked) expect(await mayCrawl(path), path).toBe(true);
		for (const path of ['/auth/login?with=plex&next=%2F', '/apps', '/manage', '/demo/admin']) expect(await mayCrawl(path), path).toBe(false);
		await page.getByRole('link', { name: 'What is Arrhouse?' }).click();
		await page.getByRole('heading', { name: 'One home page for your Plex or Jellyfin server' }).waitFor();
		await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
		await page.getByRole('link', { name: 'Continue with Plex' }).click();
		await page.getByRole('button', { name: 'Show me around' }).first().waitFor();
		expect(wrong).toEqual([]);
	} finally {
		await browser.close();
	}
}, 40_000);

it('has a house full of made-up things, for the admin', async () => {
	const v = await come();
	const { html, status } = await v.go('/');
	expect(status).toBe(200);
	for (const words of ['The Long Tide', 'Your requests', 'Calendar', 'Popular here', 'Demo']) expect(html).toContain(words);
	expect(html).toMatch(/href="https:\/\/ca\.unraid\.net\/apps\/arrhouse-1qxsz3m0rir9o6"[^>]*>Get it on Unraid</);
	expect(html).toMatch(/href="https:\/\/github\.com\/McGeaverBeaver\/Arrhouse#install"[^>]*>Other ways to install</);
	// One episode of today is there already.
	expect(html).toMatch(/title:"The Night Ferry",time:[^{}]*play:"https/);
	expect((await v.go('/activity')).html).toContain('Tin Whistle');
	expect((await v.go('/manage/people')).html).toContain('Nina Park');
	expect((await v.go('/search?q=glas+mountan')).html).toContain('Glass Mountain');
	await leave(v);
});

it('starts Home with the order chosen for the demo', async () => {
	const v = await come();
	const { html } = await v.go('/settings/home');
	await leave(v);
	// The family's own calendar is an app in the menu.
	const from = html.indexOf('>Your requests<');
	const at = ['Your requests', 'Calendar', 'New episodes', 'New movies', 'For you', 'Popular right now', 'Popular here', 'Recorded from TV'].map((name) => html.indexOf(`>${name}<`, from));
	expect(at.every((n, i) => n > (at[i - 1] ?? 0)), at.join()).toBe(true);
});

it('uses its own domain in every example', async () => {
	const v = await come();
	for (const path of ['/', '/apps', '/settings', '/manage', '/manage/apps', '/manage/people', '/manage/sign-in', '/manage/backup', '/auth/login']) {
		const { html, status } = await v.go(path);
		expect(status, path).toBe(200);
		expect(html, path).not.toContain('example.com');
	}
	expect((await v.go('/manage/people')).html).toContain('nina@arrhouse.app');
	expect((await v.go('/manage/sign-in')).html).toContain('https://auth.arrhouse.app/');
	// Looking up a name is a way out too.
	await v.post('/manage?/save', { id: 'sonarr', url: 'http://sonarr:8989', key: 'demo' });
	expect((await v.post('/manage?/numbers', {})).html).toContain('Sonarr stays at http://sonarr:8989');
	await leave(v);
});

it('keeps what one visitor does away from the others', async () => {
	const [a, b] = [await come(), await come()];
	expect((await a.post('/manage/appearance?/save', { name: 'Mine now', accent: '#ff9900' })).html).toContain('Mine now');
	expect((await a.go('/')).html).toContain('<title>Mine now');
	expect((await b.go('/')).html).toContain('<title>Arrhouse');
	expect((await new Visitor(url).go('/')).html).toContain('<title>Arrhouse');
	expect((await leave(a)).url).toBe('/');
	expect((await a.go('/')).html).toContain('<title>Arrhouse');
});

it('cancels what was asked for a moment ago, a movie and a season', async () => {
	const v = await come();
	const ids = (html: string) => [...html.matchAll(/name="id" value="(\d+)"/g)].map((m) => m[1]);
	const page = (await v.go('/browse/popular?kind=movie')).html;
	const movie = page.match(/request:"(movie-\d+)"/)![1];
	const show = (await v.go('/browse/popular?kind=tv')).html.match(/seasons:"(tv-\d+)"/)![1];
	for (const [at, fields] of [[movie, { title: movie }], [show, { title: show, season: '1' }]] as const) {
		expect((await v.post(`/title/${at}?/request`, fields)).status).toBe(200);
		const { html } = await v.go(`/title/${at}`);
		expect(shows(html, 'Cancel request')).toBe(true);
		expect((await v.post(`/title/${at}?/cancel`, { id: ids(html)[0] })).status).toBe(200);
		expect(shows((await v.go(`/title/${at}`)).html, 'Cancel request')).toBe(false);
	}
	await leave(v);
});

it('signs out to a sign-in page where both buttons lead back in', async () => {
	const v = await come();
	for (const way of ['plex', 'authentik']) {
		expect((await v.post('/auth/logout', {})).url).toBe('/auth/choose?why=out');
		expect((await v.go('/')).url).toContain('/auth/choose');
		const back = await v.go(`/auth/login?with=${way}&next=%2Fsettings&fresh`);
		expect(back.url).toBe('/settings');
		expect(back.html).toContain('Alex Morgan');
		expect(v.hops.every((h) => h.startsWith(url))).toBe(true);
	}
	// The page asks quietly whether someone is signed in elsewhere. Nobody is.
	await v.post('/auth/logout', {});
	expect((await v.go('/auth/login?with=authentik&quiet')).url).toBe('/auth/checked?no');
});

/** The welcome and the walk past the pages, in a real browser. It goes along with another test, because one address only gets a few copies. */
async function tour(v: Visitor) {
	const path = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
	if (!path) return;
	const browser = await chromium.launch({ executablePath: path, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
		await context.addCookies([...v.cookies].map(([name, value]) => ({ name, value, url })));
		const page = await context.newPage();
		page.setDefaultTimeout(20_000);
		const wrong: string[] = [];
		page.on('pageerror', (e) => wrong.push(String(e)));
		const at = (title: string) => page.locator('.tour').getByRole('heading', { name: title }).waitFor();
		await page.goto(url);
		await page.getByRole('heading', { name: 'Stop sending people five different links.' }).waitFor();
		await page.locator('dialog[open]').getByRole('button', { name: 'Show me around' }).click();
		await at('What’s new comes first');
		// With the keys alone, over pages that change.
		for (const [title, where] of [['One search for everything', '/'], ['Your other apps', '/apps'], ['Your side of it', '/activity'], ['Make it yours', '/settings'], ['Now look around', '/']]) {
			await page.locator('.tour .hole').waitFor();
			await page.waitForFunction(() => document.activeElement?.closest('.tour'));
			await page.keyboard.press('ArrowRight');
			await at(title);
			await page.waitForURL(url + where);
		}
		await page.waitForFunction(() => document.activeElement?.closest('.tour'));
		await page.keyboard.press('ArrowLeft');
		await at('Make it yours');
		await page.keyboard.press('Escape');
		await page.locator('.tour').waitFor({ state: 'detached' });
		// Once on each device, and again when asked for.
		await page.goto(url);
		await page.waitForLoadState('networkidle');
		expect(await page.locator('dialog[open]').count()).toBe(0);
		await page.getByRole('button', { name: 'Demo', exact: true }).click();
		await page.locator('dialog[open]').getByRole('button', { name: 'Show me around' }).click();
		await at('What’s new comes first');
		expect(wrong).toEqual([]);
	} finally {
		await browser.close();
	}
}

it('shows what a friend sees, and goes back to the admin', async () => {
	const v = await come();
	await tour(v);
	expect((await v.post('/demo/person', {})).html).not.toContain('href="/activity"');
	expect((await v.go('/settings')).html).toContain('Dana Reed');
	expect((await v.go('/manage/people')).status).toBe(403);
	expect((await v.post('/demo/admin', {})).html).toContain('href="/activity"');
	// Only the page itself can press these.
	expect((await fetch(`${url}/demo/again`, { method: 'POST', headers: { origin: 'https://elsewhere.example.com' } })).status).toBe(404);
	expect((await fetch(`${url}/manage/appearance?/save`, { method: 'POST', headers: { origin: 'https://elsewhere.example.com', 'content-type': 'application/x-www-form-urlencoded', cookie: `demo=${v.cookies.get('demo')}` }, body: 'name=x' })).status).toBe(403);
});

it('reaches nothing outside, whatever address someone enters', async () => {
	let asked = 0;
	const outside = createServer((_, res) => void (asked++, res.end('{}')));
	await new Promise<void>((done) => outside.listen(0, '127.0.0.1', done));
	const at = `http://127.0.0.1:${(outside.address() as AddressInfo).port}`;
	const v = await come();
	expect((await v.post('/manage?/test', { id: 'sonarr', url: at, key: 'x' })).html).toMatch(/can’t be reached|Check the address|didn’t answer|refused|find/i);
	await v.post('/manage?/save', { id: 'radarr', url: at, key: 'x' });
	await v.post('/manage/apps?/save', { id: '0', name: 'Outside', url: at, who: 'everyone', description: '', group: 'House' });
	const plan = { every: 'day', step: '1', time: '04:00', from: '2026-01-01', date: '1', days: '1', keep: '3', password: 'a long password', again: 'a long password' };
	expect((await v.post('/manage/backup?/plan', { ...plan, to: 'webdav', webdavUrl: `${at}/files`, user: 'x', davPassword: 'y' })).html).toContain('first backup is made');
	// The page about versions looks like the real one. No newer version is ever found, because nobody is asked.
	const { html } = await v.go('/manage/version');
	for (const words of ['Look for updates', 'Check now', 'No newer version was found. Last checked ']) expect(html).toContain(words);
	expect((await v.post('/manage/version?/check', {})).html).toContain('This is the newest version.');
	expect((await v.post('/manage/version?/turn', {})).html).not.toContain('Check now');
	expect((await v.post('/manage/version?/turn', { on: 'on' })).html).toContain('Check now');
	outside.close();
	expect(asked).toBe(0);
});

it('takes no files, sends no real data for the streaming test, and lets a backup be downloaded', async () => {
	const v = await come();
	const body = new FormData();
	body.append('name', 'x');
	body.append('logo', new File(['<svg/>'], 'logo.svg'));
	const answer = await fetch(`${url}/manage/appearance?/save`, { method: 'POST', body, headers: { origin: url, accept: 'application/json', 'x-sveltekit-action': 'true', cookie: `demo=${v.cookies.get('demo')}` } });
	const { type, data } = (await answer.json()) as { type: string; data: string };
	expect([type, data]).toEqual(['failure', expect.stringContaining('The demo doesn’t take files')]);
	// A name can be written in ways that a search for it misses.
	for (const name of ["filename*=utf-8''x.png", "FileName*=utf-8''x.png", 'filename=x.png', 'filename = "x.png"']) for (const field of ['logo', 'background', 'icon', 'file']) {
		const sent = `--b\r\nContent-Disposition: form-data; name="${field}"; ${name}\r\nContent-Type: image/png\r\n\r\nxyz\r\n--b--\r\n`;
		const no = await fetch(`${url}/manage/appearance?/save`, { method: 'POST', body: sent, headers: { origin: url, accept: 'text/html', 'content-type': 'multipart/form-data; boundary=b', cookie: `demo=${v.cookies.get('demo')}` } });
		expect([name, no.status]).toEqual([name, 400]);
		expect(await no.text()).toContain('The demo doesn’t take files');
	}
	expect((await fetch(`${url}/`, { method: 'POST', body: 'x'.repeat(3_100_000), headers: { origin: url } })).status).toBe(413);
	const file = await v.post('/manage/backup/file', { password: 'a long password', again: 'a long password' });
	expect(file.headers.get('content-disposition')).toContain('.arrhouse');
	const post = (path: string, body: object = {}) => v.go(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	const { ticket } = JSON.parse((await post('/test/start')).html) as { ticket: string };
	for (const part of ['burst', 'steady']) {
		const answer = await fetch(`${url}/test/data?part=${part}&ticket=${ticket}`, { headers: { cookie: `demo=${v.cookies.get('demo')}` } });
		expect([answer.status, (await answer.arrayBuffer()).byteLength]).toEqual([403, 0]);
	}
	expect((await v.go('/settings/test')).status).toBe(200);
	expect((await post('/test/done', { ticket, outcome: { level: 3, speed: 64, slowest: 48, idle: 18, busy: 41 } })).status).toBe(200);
});

it('answers when there is no more room, without changing anything', async () => {
	for (let i = 0; i < 8; i++) {
		const v = new Visitor(url);
		await v.go('/');
		await v.go('/auth/login?with=plex&next=%2F');
	}
	const late = new Visitor(url);
	expect((await late.go('/')).html).toContain('Welcome to the Arrhouse demo');
	const inside = await late.go('/auth/login?with=plex&next=%2F');
	expect([inside.status, inside.url]).toEqual([200, '/']);
	expect(inside.html).toContain('The Long Tide');
	expect((await late.go('/requests')).html).toContain('Moon Janitor');
	// Pressing a button in many ways leaves the shared house open for the next one.
	for (let i = 0; i < 3; i++) for (const path of ['/auth/login?with=authentik&fresh', '/auth/login?%77ith=authentik&fresh', '/auth/choose']) await late.go(path);
	expect((await late.go('/requests')).html).toContain('Moon Janitor');
	const no = await fetch(`${url}/manage/appearance?/save`, { method: 'POST', headers: { origin: url, cookie: [...late.cookies].map(([k, c]) => `${k}=${c}`).join('; '), 'x-sveltekit-action': 'true', 'content-type': 'application/x-www-form-urlencoded' }, body: 'name=x&accent=%23ff9900' });
	expect(await no.text()).toContain('Many people are trying the demo');
	expect((await new Visitor(url).go('/')).html).toContain('<title>Arrhouse');
});

it('leaves the config folder alone, and doesn’t start next to a real site', async () => {
	expect(readdirSync(config)).toEqual([]);
	const real = mkdtempSync(join(tmpdir(), 'demo-real-'));
	writeFileSync(join(real, 'home.db'), 'precious');
	const other = run({ ORIGIN: 'https://arrhouse.app', PORT: String(await port()), CONFIG_DIR: real });
	let said = '';
	other.stderr!.on('data', (d) => (said += d));
	expect(await new Promise((done) => other.once('exit', done))).toBe(1);
	expect(said).toContain('holds a real site');
	expect([readdirSync(real), readFileSync(join(real, 'home.db'), 'utf8')]).toEqual([['home.db'], 'precious']);
});

it('is only the demo at that one address', async () => {
	const at = await port();
	const own = mkdtempSync(join(tmpdir(), 'demo-not-'));
	const site = run({ ORIGIN: 'https://arrhouse.app.example.com', PORT: String(at), CONFIG_DIR: own });
	for (let i = 0; i < 80 && !(await fetch(`http://127.0.0.1:${at}/health`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
	expect((await fetch(`http://127.0.0.1:${at}/`, { redirect: 'manual' })).headers.get('location')).toBe('/auth/local');
	expect((await (await fetch(`http://127.0.0.1:${at}/auth/local`)).text())).not.toContain('This is a demo');
	expect(existsSync(join(own, 'home.db'))).toBe(true);
	site.kill('SIGKILL');
});
