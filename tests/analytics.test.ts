import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor, visible } from './app.ts';
import { arrShelf, GB, movie, show } from './arr-shelf.ts';
import { control, KEYS, LIBRARY, PEOPLE, plays, startStandIns, type Persona } from './stand-ins.ts';

/** Analytics: the numbers add up, each disk counts once, and what somebody may not see isn't in it. */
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
	Object.assign(LIBRARY['1'].items.find((i) => i.ratingKey === '103')!, { Guid: undefined, guid: 'com.plexapp.agents.themoviedb://9103?lang=en' });
	movies = await arrShelf('movie', KEYS.radarr, [
		movie(1, 'The Long Tide', { tmdbId: 9101, sizeOnDisk: 20 * GB }), movie(2, 'Saltwater Road', { tmdbId: 9102, sizeOnDisk: 30 * GB }), movie(3, 'The Last Orchard', { tmdbId: 9103, sizeOnDisk: 12 * GB }),
		movie(4, 'Private Home Video', { tmdbId: 9301, sizeOnDisk: 50 * GB }), movie(5, 'Only in Radarr', { sizeOnDisk: 90 * GB })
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

it('shows only storage until something keeps the history', async () => {
	const html = await page(owner);
	expect(html).toContain('4.2 TB');
	expect(html).toContain('How fast it fills up shows here after a week.');
	expect(visible(html)).toContain('Storage');
	expect(visible(html)).not.toContain('Watching</h2>');
	expect(visible(html)).not.toContain('Not watched in six months');
	expect((await owner.post('/manage?/save', { id: 'tautulli', url: services.tautulli, key: KEYS.tautulli })).html).toContain('Saved. Connected');
});

it('counts a disk once that Sonarr and Radarr share, and leaves out the others', async () => {
	const html = await page(owner);
	expect(html.match(/free:"/g)).toHaveLength(1);
	expect(html).toContain('total:"20.0 TB"');
	expect(html).toContain('{name:"Movies",size:"202 GB"');
	expect(html).toContain('{name:"TV shows",size:"47 GB"');
	expect(html).not.toContain('21 GB');
});

it('says how fast it fills up, from what was saved', async () => {
	db((d) => d.prepare('INSERT INTO storage (day, disk, used) VALUES (?, ?, ?)').run(day(60), 'sonarr /data/tv', 13_800 * GB));
	expect(await page(owner)).toContain('About 1.0 TB more each month. Full in about 4 months.');
	db((d) => d.prepare('UPDATE storage SET used = ? WHERE day = ?').run(15_799 * GB, day(60)));
	expect(await page(owner)).toContain('Hardly changing.');
	db((d) => d.prepare('UPDATE storage SET used = ? WHERE day = ?').run(17_000 * GB, day(60)));
	expect(await page(owner)).toContain('About 600 GB less each month.');
});

it('adds up what was watched, without music, addresses or live TV', async () => {
	const html = await page(owner);
	expect(html).toContain('week:21,before:14');
	expect(html).toContain('busiest:"9 PM"');
	expect(html).toContain('{name:"Dana",time:"10 h",share:100}');
	expect(html).toContain('name:"someone",time:"25 min"');
	expect(html).toMatch(/load:\{most:5,at:"[^"]+",converted:2,share:25\}/);
	for (const hidden of ['someone@', 'dana@example.com', '203.0.113.9', 'On a channel']) expect(html, hidden).not.toContain(hidden);
	expect(html).toContain('Gone Movie');
	expect(html).toContain('{title:"Private Home Video",href:"/title/301"');
});

it('lists the biggest titles nobody watched, also after a title got another number', async () => {
	const html = await page(owner);
	expect(plays.archived).toBe(2);
	const part = html.slice(html.indexOf('ready:true'));
	expect(part).toContain('count:3,size:"102 GB"');
	expect([...part.matchAll(/title:"([^"]+)"/g)].map((m) => m[1]).slice(0, 3)).toEqual(['Private Home Video', 'Kitchen Rivals', 'The Last Orchard']);
	expect(part).toContain('note:"Never watched"');
	expect(part).toMatch(/out:"(?:[A-Z][a-z]+ )?\d{4}",size:"/);
	expect(part).toContain('note:"Last watched ');
	expect(html).not.toContain('Only in Radarr');
	// A title without any number is found by its name and year, and not by its name alone.
	const without = (year: number) => db((d) => d.prepare("UPDATE items SET guids = '', year = ? WHERE key = '301'").run(year));
	without(movie(4, 'x').year);
	expect(await page(owner)).toContain('count:3,size:"102 GB"');
	without(1950);
	expect(await page(owner)).toContain('count:2,size:"52 GB"');
	db((d) => d.prepare("UPDATE items SET guids = 'tmdb://9301', year = 0 WHERE key = '301'").run());
});

it('shows a role with this right only the titles they may see, and nothing else of Activity', async () => {
	const html = await page(crew);
	expect(html).toContain('{title:"The Long Tide"');
	expect(html).toContain('count:2,size:"52 GB"');
	for (const hidden of ['Private Home Video', 'Gone Movie']) expect(html, hidden).not.toContain(hidden);
	expect((await crew.go('/')).html).toContain('href="/activity/analytics"');
	expect((await crew.go('/activity')).status).toBe(403);
	expect((await friend.go('/activity/analytics')).status).toBe(403);
	expect((await friend.go('/')).html).not.toContain('/activity');
});

it('asks Tautulli once for everyone', async () => {
	await Promise.all([page(owner), page(crew), page(owner)]);
	const count = (what: string) => plays.asked.filter((a) => a === what).length;
	expect(count('most_concurrent')).toBeLessThanOrEqual(2);
	expect(count('get_plays_by_date')).toBe(count('most_concurrent'));
	expect(count('top_movies')).toBeLessThanOrEqual(count('most_concurrent') + 1);
});

it('shows two disks of the same size as two, and a full one as full', async () => {
	const [m, t] = [movies.disks, shows.disks];
	movies.disks = [{ path: '/data', freeSpace: 70 * GB, totalSpace: 8000 * GB }];
	shows.disks = [{ path: '/data', freeSpace: 0, totalSpace: 8000 * GB }];
	await app.stop();
	await app.start();
	const html = await page(owner);
	expect(html).toContain('free:"70 GB"');
	expect(html).toContain('free:"0 GB"');
	// Each app can have its own disk under the same path, and each goes by its own readings.
	movies.folder = shows.folder = '/data';
	db((d) => d.exec("DELETE FROM storage; INSERT INTO storage VALUES ('" + day(1) + "', '/data', 5)"));
	await app.stop();
	await app.start();
	const rows = () => db((d) => d.prepare('SELECT disk, used FROM storage ORDER BY disk').all().map((r) => ({ ...r })));
	for (let i = 0; i < 50 && rows().length !== 2; i++) await new Promise((r) => setTimeout(r, 100));
	expect(rows()).toEqual([{ disk: 'radarr /data', used: 7930 * GB }, { disk: 'sonarr /data', used: 8000 * GB }]);
	db((d) => d.prepare('INSERT INTO storage SELECT ?, disk, used FROM storage').run(day(10)));
	const later = await page(owner);
	expect(later.match(/Hardly changing\./g)).toHaveLength(2);
	expect(later).not.toContain('Full within a month');
	[movies.disks, shows.disks] = [m, t];
	movies.folder = shows.folder = '';
});

it('keeps the rest of the page when Tautulli is away, and says why to admins only', async () => {
	await app.stop();
	control.down.tautulli = true;
	await app.start();
	const [mine, theirs] = [await page(owner), await page(crew)];
	control.down.tautulli = false;
	for (const html of [mine, theirs]) expect(html).toContain('4.2 TB');
	expect(theirs).toContain('This can’t be read right now.');
	expect(theirs).not.toContain('127.0.0.1:');
	expect(mine).not.toContain('This can’t be read right now.');
});
