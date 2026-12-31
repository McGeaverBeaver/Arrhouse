import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor, visible } from './app.ts';
import { chromium } from 'playwright-core';
import { arrShelf, GB, movie, show } from './arr-shelf.ts';
import { control, KEYS, LIBRARY, PEOPLE, plays, startStandIns, type Persona } from './stand-ins.ts';

/** Analytics, when nobody can tell which of two films a copy in Plex is. */
const CREW: Persona = { sub: 'u-crew', name: 'Kim Crew', email: 'kim@example.com', groups: ['crew'] };
const DAY = 86_400;
const now = Math.floor(Date.now() / 1000);
let services: Awaited<ReturnType<typeof startStandIns>>;
let [movies, shows]: Awaited<ReturnType<typeof arrShelf>>[] = [];
let app: App;
let [owner, crew, friend]: Visitor[] = [];

const db = <T>(work: (db: DatabaseSync) => T) => {
	const d = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try {
		return work(d);
	} finally {
		d.close();
	}
};
const as = async (person: Persona) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
const page = async (v: Visitor) => (await v.go('/activity/analytics')).html;
const day = (ago: number) => new Date(Date.now() - ago * DAY * 1000).toLocaleDateString('sv-SE', { timeZone: 'America/New_York' });

beforeAll(async () => {
	services = await startStandIns();
	// Matched long ago by one of Plex's old agents, so the only number is in the address.
	Object.assign(LIBRARY['1'].items.find((i) => i.ratingKey === '103')!, { Guid: undefined, guid: 'com.plexapp.agents.imdb://tt9103?lang=en', year: 2015 });
	movies = await arrShelf('movie', KEYS.radarr, [
		movie(1, 'The Long Tide', { tmdbId: 9101, sizeOnDisk: 20 * GB }), movie(2, 'Saltwater Road', { tmdbId: 9102, sizeOnDisk: 30 * GB }), movie(3, 'The Last Orchard', { tmdbId: 9103, year: 2015, sizeOnDisk: 12 * GB }),
		movie(4, 'Private Home Video', { tmdbId: 9301, sizeOnDisk: 50 * GB }), movie(6, 'The Last Orchard', { tmdbId: 9988, year: 2015, sizeOnDisk: 9 * GB }), movie(5, 'Only in Radarr', { sizeOnDisk: 90 * GB })
	], []);
	shows = await arrShelf('tv', KEYS.sonarr, [show(12, 'Kitchen Rivals', 40, 40, { tvdbId: 8201 }), show(13, 'Little Foxes', 7, 7, { tvdbId: 8202 })], []);
	movies.disks = [{ path: '/', freeSpace: 1 * GB, totalSpace: 20 * GB }, { path: '/config', freeSpace: 1 * GB, totalSpace: 21 * GB }, { path: '/data', freeSpace: 4200 * GB, totalSpace: 20_000 * GB }];
	shows.disks = [{ path: '/', freeSpace: 1 * GB, totalSpace: 20 * GB }, { path: '/data', freeSpace: 4190 * GB, totalSpace: 20_000 * GB }];
	const days = Array.from({ length: 14 }, (_, i) => day(13 - i));
	const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
	const flat = (n: number, of: string[]) => of.map(() => n);
	Object.assign(plays, {
		first: now - 900 * DAY,
		more: {
			'get_plays_by_date 14': { categories: days, series: [{ name: 'TV', data: flat(2, days) }, { name: 'Movies', data: days.map((_, i) => Number(i > 6)) }, { name: 'Music', data: flat(500, days) }, { name: 'Total', data: flat(503, days) }] },
			'get_plays_by_hourofday 30': { categories: hours, series: [{ name: 'TV', data: hours.map((_, h) => (h === 21 ? 9 : 1)) }] },
			'get_plays_by_stream_type 30': { categories: days, series: [{ name: 'Direct Play', data: flat(3, days) }, { name: 'Direct Stream', data: flat(0, days) }, { name: 'Transcode', data: flat(1, days) }] },
			'top_users 30': { rows: [{ friendly_name: 'Dana', total_plays: 9, total_duration: 7300 * 5, user: 'dana@example.com', ip_address: '203.0.113.9' }, { friendly_name: 'someone@example.com', total_plays: 2, total_duration: 1500 }] },
			'top_movies 30': { rows: [{ title: 'Private Home Video', rating_key: 301, total_plays: 8 }, { title: 'The Long Tide', rating_key: 101, total_plays: 4 }, { title: 'Gone Movie', rating_key: 999, total_plays: 3 }, { title: 'On a channel', rating_key: 998, total_plays: 3, live: 1 }] },
			'top_tv 30': [{ stat_id: 'top_tv', rows: [{ title: 'Little Foxes', rating_key: 202, grandparent_rating_key: 202, total_plays: 1 }] }],
			'most_concurrent 30': { rows: [{ title: 'Concurrent Streams', count: 5, started: String(now - 3 * DAY) }, { title: 'Concurrent Transcodes', count: 2 }] },
			'top_movies 7300': { rows: [{ title: 'The Long Tide', rating_key: 101, last_play: now - 2 * DAY }, { title: 'Saltwater Road', year: 0, rating_key: 555, last_play: now - 3 * DAY }] },
			'top_tv 7300': { rows: [{ title: 'Kitchen Rivals', rating_key: 201, grandparent_rating_key: 201, last_play: now - 300 * DAY }, { title: 'Little Foxes', rating_key: 202, last_play: now - DAY }] }
		}
	});
	app = await new App({ PLEX_TV_URL: services.tv, TMDB_IMAGE_URL: services.seerr, OWNER: PEOPLE.admin.email }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	expect((await local.go('/')).html).not.toContain('/activity/analytics');
	for (const [id, url] of Object.entries({ plex: services.plex, radarr: movies.url, sonarr: shows.url })) expect((await local.post('/manage?/save', { id, url, key: KEYS[id as 'plex'] })).html).toContain('Saved. Connected');
	owner = await as(PEOPLE.admin);
	expect((await owner.post('/manage/people/roles?/save', { id: '', name: 'Helper', rights: '1', right: ['analytics'] })).html).toContain('Added Helper.');
	const role = db((d) => (JSON.parse((d.prepare("SELECT value FROM settings WHERE name = 'roles'").get() as { value: string }).value) as { id: string; name: string }[]).find((r) => r.name === 'Helper')!.id);
	await owner.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', 'groups-admin': 'arrhouse-admins', 'groups-viewer': 'arrhouse-users', [`groups-${role}`]: 'crew' });
	[crew, friend] = [await as(CREW), await as(PEOPLE.friend)];
	await owner.post('/manage/people', { id: 'u-crew', account: 'dana@example.com' });
	await owner.go('/activity');
	for (let i = 0; i < 50 && !db((d) => d.prepare('SELECT 1 FROM items LIMIT 1').get()); i++) await new Promise((r) => setTimeout(r, 100));
	// Long enough ago to count, except this one.
	db((d) => d.prepare("UPDATE items SET year = 0, added_at = CASE WHEN key = '202' THEN added_at ELSE ? END").run(now - 400 * DAY));
}, 60_000);
afterAll(async () => {
	Object.assign(plays, { more: {}, first: 0 });
	await app.stop();
	services.close();
	movies.close();
	shows.close();
});

/** 1.0.60: Radarr has two films with the same name and year, and Plex has a copy of it without a TMDB number. */
it('shows the page when two films have the same name and year', async () => {
	expect((await owner.post('/manage?/save', { id: 'tautulli', url: services.tautulli, key: KEYS.tautulli })).status).toBe(200);
	db((d) => d.prepare("UPDATE items SET year = 2015 WHERE key = '103'").run());
	const html = await page(owner);
	const links = [...html.slice(html.indexOf('ready:true')).matchAll(/href:"(\/title\/\d+)",poster:"[^"]*",note/g)].map((m) => m[1]);
	const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server'] });
	const context = await browser.newContext({ serviceWorkers: 'block' });
	await context.addCookies([...owner.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
	const p = await context.newPage();
	const errors: string[] = [];
	p.on('pageerror', (e) => errors.push(e.message));
	p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
	await p.goto(`${app.url}/activity/analytics`);
	await p.waitForTimeout(2500);
	const words = await p.locator('body').innerText();
	if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/same-name.png` });
	await browser.close();
	expect.soft(errors).toEqual([]);
	expect.soft(words).toContain('Not watched in six months');
	// Neither of the two, since the size could be the other one’s.
	expect.soft(html.slice(html.indexOf("ready:true"))).not.toContain("The Last Orchard");
	expect.soft(new Set(links).size, links.join(' ')).toBe(links.length);
}, 60_000);
