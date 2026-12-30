import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, seerrState, startStandIns } from './stand-ins.ts';

const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);

it.skipIf(!CHROME)('leaves the initials as they are when a photo can’t be loaded', async () => {
	const s = await startStandIns();
	const red = await sharp({ create: { width: 185, height: 278, channels: 3, background: '#c33' } }).jpeg().toBuffer();
	control.picture = () => red;
	const app = await new App({ PLEX_TV_URL: s.tv, OWNER: PEOPLE.admin.email }).start({ LOCAL_LOGIN: 'true' });
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const v = new Visitor(app.url);
		await v.post('/auth/local', { code: app.code() });
		await v.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
		const context = await browser.newContext({ serviceWorkers: 'block' });
		await context.addCookies([...v.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		const look = async (photo: 'works' | 'fails') => {
			await page.unrouteAll();
			if (photo === 'fails') await page.route('**/img/face/**', (r) => r.fulfill({ status: 502, contentType: 'text/html', body: 'no' }));
			const answer = page.waitForResponse('**/img/face/**');
			await page.goto(`${app.url}/title/101`);
			expect((await answer).status()).toBe(photo === 'works' ? 200 : 502);
			await page.waitForLoadState('networkidle');
			const face = page.locator('.face', { hasText: 'TA' });
			const seen = await face.screenshot();
			await face.locator('.photo').evaluate((e) => e.remove());
			return { seen, initials: await face.screenshot() };
		};
		const broken = await look('fails');
		expect(broken.seen.equals(broken.initials)).toBe(true);
		const fine = await look('works');
		expect(fine.seen.equals(fine.initials)).toBe(false);
	} finally {
		await browser.close();
		await app.stop();
		s.close();
	}
}, 60_000);

it('says how many seasons a show has run for, not how many the library has', async () => {
	const s = await startStandIns();
	const app = await new App({ PLEX_TV_URL: s.tv, OWNER: PEOPLE.admin.email }).start({ LOCAL_LOGIN: 'true' });
	try {
		const v = new Visitor(app.url);
		await v.post('/auth/local', { code: app.code() });
		await v.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
		// Plex has two, and nobody knows more yet.
		await expect.poll(async () => (await v.go('/title/201')).html).toContain('Mystery · 2 seasons');
		await v.post('/manage?/save', { id: 'sonarr', url: s.sonarr, key: KEYS.sonarr });
		await app.stop();
		await app.start({ LOCAL_LOGIN: 'true' });
		await v.post('/auth/local', { code: app.code() });
		await expect.poll(async () => (await v.go('/title/201')).html).toContain('Mystery · 3 seasons');
		expect((await v.go('/search?q=kitchen')).html).toContain('Mystery · 3 seasons');
		// TMDB is what the list of seasons on the page comes from, so the line above it says the same.
		seerrState.announced = true;
		await v.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
		expect((await v.go('/title/201')).html).toMatch(/meta:"[^"]*Mystery · 4 seasons"/);
		expect((await v.go('/search?q=kitchen')).html).toContain('Mystery · 4 seasons');
		expect((await v.go('/title/tv-502')).html).toContain('4 seasons');
	} finally {
		seerrState.announced = false;
		await app.stop();
		s.close();
	}
}, 60_000);
