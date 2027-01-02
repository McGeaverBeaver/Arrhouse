import { createECDH, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
// @ts-expect-error It has no types.
import ece from 'http_ece';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, home, KEYS, LIBRARY, PEOPLE, resetSeerr, resetWork, seerrState, startStandIns, work } from './stand-ins.ts';

/** "Notify me", and the messages for whoever runs the site. */
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let boss: Visitor;
let dana: Visitor;
const phone = createECDH('prime256v1');
phone.generateKeys();
const auth = randomBytes(16);
const emit = Server.prototype.emit;
/** The episodes that Plex has, by the key of the show, and how many hours ago they came. */
let episodes: Record<string, [season: number, number: number, hours: number][]> = {};
let asked: string[] = [];
const was = { movies: [...LIBRARY['1'].items], shows: [...LIBRARY['2'].items], hidden: [...LIBRARY['3'].items], tapes: [...home.recordings] };
const sql = (query: string, ...values: (string | number)[]) => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try { return db.prepare(query).all(...values) as Record<string, string | number>[]; } finally { db.close(); }
};
const file = () => join(app.config, 'pushed.txt');
const pushed = () => readFileSync(file(), 'utf8').split('\n').filter(Boolean).map((l) => {
	const p = JSON.parse(l) as { path: string; body: string };
	const { title, body } = JSON.parse(String(ece.decrypt(Buffer.from(p.body, 'base64'), { version: 'aes128gcm', privateKey: phone, authSecret: auth.toString('base64url') }))) as { title: string; body: string };
	return `${p.path.split('/').at(-1)}: ${title}. ${body}`;
}).sort();
/** Everything is read again, as it is every few minutes, and exactly this is said. */
const then = async (...news: string[]) => {
	writeFileSync(file(), '');
	await app.stop();
	await app.start({ PUSH_FILE: file(), LOCAL_LOGIN: 'true' });
	await expect.poll(() => pushed().length, { timeout: news.length ? 5000 : 10 }).toBeGreaterThanOrEqual(news.length);
	await new Promise((r) => setTimeout(r, news.length ? 400 : 1500));
	expect(pushed()).toEqual(news.sort());
};
const as = async (who: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
	control.person = who;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
const ring = (who: Visitor, title: string, on = true) => who.go('/bell', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title, on }) });
const extras = async (who: Visitor, key: string) => (JSON.parse((await who.go(`/title/${key}/extras`)).html) as { bell?: boolean | null }).bell;
const film = { ...was.movies[0], ratingKey: '150', title: 'Harlan’s Crossing', Guid: [{ id: 'tmdb://504' }] };
const request = (id: number, by: number, tmdbId = 504) => seerrState.requests.push({ id, type: 'movie', status: 2, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), requestedBy: seerrState.users[by], seasons: [], media: { id, tmdbId, mediaType: 'movie', status: 3, seasons: [], downloadStatus: [] } } as never);

beforeAll(async () => {
	Server.prototype.emit = function (this: Server, name: string, ...rest: unknown[]) {
		const [req, res] = rest as [IncomingMessage, ServerResponse];
		if (name === 'request' && req.headers['x-plex-token'] === KEYS.plex) {
			const url = new URL(req.url!, 'http://x');
			const say = (all: object[]) => void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ MediaContainer: { totalSize: all.length, Metadata: all } })) as never;
			const of = (key: string) => (episodes[key] ?? []).map(([season, n, hours]) => ({ ratingKey: `${key}s${season}e${n}`, type: 'episode', title: 'x', grandparentRatingKey: key, parentIndex: season, index: n, addedAt: Math.floor(Date.now() / 1000) - hours * 3600 }));
			const leaves = url.pathname.match(/^\/library\/metadata\/(\w+)\/allLeaves$/)?.[1];
			if (leaves) return asked.push(leaves), slow ? (setTimeout(() => say(of(leaves)), slow) as never) : say(of(leaves));
			const section = url.pathname.match(/^\/library\/sections\/(\w+)\/all$/)?.[1];
			if (section && url.searchParams.get('type') === '4') return say(LIBRARY[section].items.flatMap((i) => of(i.ratingKey)));
		}
		return emit.call(this, name, ...rest) as never;
	} as typeof emit;
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr, NODE_OPTIONS: `--import=${join(import.meta.dirname, 'push-catcher.mjs')} --import=${join(import.meta.dirname, 'clock.mjs')}` }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-admin': 'arrhouse-admins', 'groups-family': 'arrhouse-family', 'groups-viewer': 'arrhouse-users' });
	for (const id of ['plex', 'seerr', 'sonarr', 'radarr', 'opendvr'] as const) await v.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	for (let i = 0; i < 100 && !(await v.go('/')).html.includes('The Long Tide'); i++) await new Promise((r) => setTimeout(r, 100));
	writeFileSync(file(), '');
	await app.stop();
	await app.start({ PUSH_FILE: file(), LOCAL_LOGIN: 'true' });
	boss = await as(PEOPLE.admin);
	dana = await as(PEOPLE.friend);
	await boss.go('/push');
	for (const [who, path] of [[boss, 'alex'], [dana, 'dana']] as const) {
		const body = JSON.stringify({ endpoint: `https://fcm.googleapis.com/fcm/send/${path}`, keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } });
		expect((await who.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status).toBe(200);
	}
}, 60_000);
let slow = 0;
let round = 5000;
beforeEach(async () => {
	resetSeerr();
	resetWork();
	work.rows.sonarr = [];
	work.rows.radarr = [];
	work.free = 9e12;
	seerrState.next = round += 100;
	home.recordings = [...was.tapes];
	LIBRARY['1'].items = [...was.movies];
	LIBRARY['2'].items = [...was.shows];
	LIBRARY['3'].items = [...was.hidden];
	episodes = { '201': [[1, 1, 900], [1, 2, 900], [2, 1, 30]] };
	sql('DELETE FROM bells');
	sql('DELETE FROM troubles WHERE key NOT LIKE \'recording %\'');
	sql("UPDATE users SET alerts = ''");
	await then();
	asked = [];
}, 30_000);
afterAll(async () => {
	Server.prototype.emit = emit;
	Object.assign(LIBRARY['1'], { items: was.movies });
	Object.assign(LIBRARY['2'], { items: was.shows });
	Object.assign(LIBRARY['3'], { items: was.hidden });
	home.recordings = was.tapes;
	await app?.stop();
	s?.close();
});

it('tells about new episodes once, all of a day together, and not about old ones', async () => {
	expect(await extras(dana, '201')).toBe(false);
	expect((await dana.go('/title/201')).html).toMatch(/aria-pressed="false"[^>]*aria-label="Notify me about Kitchen Rivals"/);
	expect((await ring(dana, 'tv-9201')).html).toContain('You’ll hear about new episodes.');
	expect(await extras(dana, '201')).toBe(true);
	expect(await extras(boss, '201')).toBe(false);
	await then();
	episodes['201'].push([2, 2, 1]);
	await then('dana: Kitchen Rivals. Season 2, episode 2 is ready to watch.');
	await then();
	// A better copy of one that was there, one that was missing, and a special.
	episodes['201'] = [[1, 1, 0], [1, 2, 900], [1, 3, 0], [2, 1, 30], [2, 2, 0], [0, 9, 0]];
	await then();
	episodes['201'].push([2, 3, 0], [2, 4, 0], [3, 1, 0]);
	await then('dana: Kitchen Rivals. 3 new episodes to watch.');
	// Plex was asked once, when the bell was pressed.
	expect(asked.filter((k) => k === '201').length).toBe(1);
	expect(wordsOf((await dana.go('/settings')).html)).toMatch(/What I follow\s*Kitchen Rivals\s*New episodes\s*Stop/);
	expect((await dana.post('/settings?/stop', { title: 'tv-9201' })).status).toBe(200);
	episodes['201'].push([3, 2, 0]);
	await then();
}, 60_000);

it('tells when something that somebody else asked for is ready', async () => {
	// Nobody asked for it, or they did themselves.
	expect(await extras(dana, 'movie-504')).toBeNull();
	expect((await ring(dana, 'movie-504')).status).toBe(400);
	request(round + 1, 1);
	await then();
	expect(await extras(dana, 'movie-504')).toBeNull();
	seerrState.requests = [];
	request(round + 2, 2);
	await then();
	expect(await extras(dana, 'movie-504')).toBe(false);
	expect((await ring(dana, 'movie-504')).html).toContain('You’ll hear when it’s ready.');
	await then();
	LIBRARY['1'].items = [...was.movies, film];
	await then('dana: Harlan’s Crossing. It’s ready to watch.');
	await then();
	expect(sql('SELECT * FROM bells')).toEqual([]);
	expect(await extras(dana, '150')).toBeNull();
}, 60_000);

it('tells when a show arrives, and goes on with its episodes', async () => {
	const show = { ...was.shows[0], ratingKey: '250', title: 'Lantern Row', Guid: [{ id: 'tmdb://9550' }] };
	sql("INSERT INTO bells SELECT id, 'tv', 9550, 'Lantern Row', -1, 1 FROM users WHERE name = 'Dana Friend'");
	await then();
	LIBRARY['2'].items = [...was.shows, show];
	episodes['250'] = [[1, 1, 0], [1, 2, 0]];
	await then('dana: Lantern Row. It’s ready to watch.');
	await then();
	episodes['250'].push([1, 3, 0]);
	await then('dana: Lantern Row. Season 1, episode 3 is ready to watch.');
}, 60_000);

it('never tells of what isn’t shared with them', async () => {
	LIBRARY['3'].items = [...was.hidden, film];
	sql("INSERT INTO bells SELECT id, 'movie', 504, 'Harlan’s Crossing', -1, 1 FROM users WHERE name = 'Dana Friend'");
	await then();
	expect(sql('SELECT * FROM bells').length).toBe(1);
	expect((await ring(new Visitor(app.url), 'tv-9201')).status).not.toBe(200);
	for (const title of ['tv-0', 'x', '201', 'movie-9101']) expect((await ring(dana, title)).status, title).toBe(400);
}, 30_000);

it('can be turned off, and a bell turns it on again', async () => {
	await ring(dana, 'tv-9201');
	await dana.post('/settings?/alert', { kind: 'follows' });
	episodes['201'].push([2, 2, 0]);
	await then();
	await ring(dana, 'tv-9202');
	expect(sql("SELECT json_extract(alerts, '$.follows') AS \"on\" FROM users WHERE name = 'Dana Friend'")[0].on).toBe(1);
	// What came in the meantime isn't news anymore.
	await then();
	episodes['201'].push([2, 3, 0]);
	await then('dana: Kitchen Rivals. Season 2, episode 3 is ready to watch.');
}, 30_000);
it('stays off when it’s turned off while it’s still being turned on', async () => {
	slow = 800;
	try {
		const on = ring(dana, 'tv-9201');
		await new Promise((r) => setTimeout(r, 300));
		await ring(dana, 'tv-9201', false);
		expect((await on).html).toContain('You won’t hear about it anymore.');
		expect(sql('SELECT * FROM bells')).toEqual([]);
	} finally { slow = 0; }
	await ring(dana, 'tv-9201');
	expect(sql('SELECT * FROM bells').length).toBe(1);
}, 30_000);

it('tells whoever runs the site of downloads that stay stuck, once', async () => {
	const stuck = (id: number, title: string) => ({ id, downloadId: `s${id}`, title, size: 2e9, sizeleft: 0, status: 'completed', trackedDownloadStatus: 'warning', trackedDownloadState: 'importBlocked', statusMessages: [{ title: 'x', messages: ['x'] }] });
	work.rows.sonarr = [stuck(60, 'Some.Show')] as never;
	await then();
	sql("UPDATE troubles SET at = at - 3700000 WHERE key LIKE 'stuck %'");
	await then('alex: Some.Show. The download is stuck.');
	await then();
	// An outage doesn't make it new.
	control.down.sonarr = true;
	await then();
	control.down.sonarr = false;
	await then();
	work.rows.sonarr = [60, 61, 62, 63, 64].map((n) => stuck(n, `Show.${n}`)) as never;
	await then();
	sql("UPDATE troubles SET at = at - 3700000 WHERE key LIKE 'stuck %'");
	await then('alex: 4 stuck downloads. They need a look in Activity.');
}, 60_000);

it('says which seasons were approved', async () => {
	seerrState.requests.push({ id: round + 9, type: 'tv', status: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), requestedBy: seerrState.users[1], seasons: [1, 2, 3].map((seasonNumber) => ({ seasonNumber, status: 1 })), media: { id: round + 9, tmdbId: 502, mediaType: 'tv', status: 2, seasons: [], downloadStatus: [] } } as never);
	await then('alex: Harbourmouth. Dana asked for seasons 1, 2 and 3. It’s waiting for your approval.');
	writeFileSync(file(), '');
	expect((await boss.post('/requests?/decide', { id: String(round + 9), choice: 'approve', season: ['1', '2'] })).status).toBe(200);
	await expect.poll(pushed, { timeout: 5000 }).toEqual(['dana: Harbourmouth. Seasons 1 and 2 were approved. You can ask for the others later.']);
}, 30_000);

it('tells admins of a full disk once, until there is clearly more room', async () => {
	work.free = 100e9;
	await then('alex: Disk almost full. Movies and shows have 100 GB left.');
	await then();
	work.free = 260e9;
	await then();
	work.free = 240e9;
	await then();
	work.free = 900e9;
	await then();
	work.free = 240e9;
	await then('alex: Disk almost full. Movies and shows have 240 GB left.');
}, 60_000);

it('tells of a recording that failed, and not of old ones', async () => {
	const now = Math.floor(Date.now() / 1000);
	home.recordings = [...was.tapes, { ...was.tapes[6], id: 'r90', title: 'Night Market', airing: now - 7200, airingEnd: now - 3600 }, { ...was.tapes[6], id: 'r91', title: 'Long Ago', airing: now - 900_000, airingEnd: now - 896_400 }] as never;
	await then('alex: Night Market. The recording failed.');
	await then();
	await boss.post('/settings?/alert', { kind: 'failed' });
	home.recordings = [...home.recordings, { ...was.tapes[6], id: 'r92', title: 'Night Market', airing: now - 7200, airingEnd: now - 3600 }] as never;
	await then();
}, 30_000);

it('sends what is new on Fridays, to whoever wants it', async () => {
	// The app runs in New York.
	const there = (ms: number) => new Date(new Date(ms).toLocaleString('en-US', { timeZone: 'America/New_York' }));
	const clock = there(Date.now());
	const friday = new Date(clock.getFullYear(), clock.getMonth(), clock.getDate() - ((clock.getDay() + 2) % 7), 18);
	if (friday > clock) friday.setDate(friday.getDate() - 7);
	const shift = +friday - +clock;
	const at = async (ms: number, ...news: RegExp[]) => {
		writeFileSync(file(), '');
		await app.stop();
		await app.start({ PUSH_FILE: file(), LOCAL_LOGIN: 'true', CLOCK_SHIFT: String(ms) });
		await new Promise((r) => setTimeout(r, 2000));
		const all = pushed();
		expect(all.length, all.join()).toBe(news.length);
		news.forEach((n, i) => expect(all[i]).toMatch(n));
	};
	const forget = () => sql("DELETE FROM settings WHERE name = 'week_told'");
	LIBRARY['3'].items = [{ ...film, ratingKey: '350', title: 'Only For Alex' }];
	await then();
	forget();
	await at(shift);
	forget();
	await dana.post('/settings?/alert', { kind: 'week', on: '1' });
	// Not on a Thursday, and not long after either.
	await at(shift - 86_400_000);
	forget();
	await at(shift, /^dana: New this week\. 9 movies, 1 show with new episodes: The Long Tide, Saltwater Road, Kitchen Rivals and 7 more\.$/);
	await at(shift);
}, 60_000);
it('tells an admin whose first device has a lesser role there', async () => {
	// Alex signed in twice: as a viewer on the first device, as an admin on the second one.
	const v = await as(PEOPLE.admin);
	await v.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/alex2', keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } }) });
	sql("UPDATE sessions SET role = 'viewer' WHERE id = (SELECT session FROM pushes WHERE endpoint LIKE '%/alex')");
	try {
		work.free = 100e9;
		await then('alex2: Disk almost full. Movies and shows have 100 GB left.');
	} finally {
		sql("UPDATE sessions SET role = 'admin' WHERE id = (SELECT session FROM pushes WHERE endpoint LIKE '%/alex')");
		sql("DELETE FROM pushes WHERE endpoint LIKE '%/alex2'");
	}
}, 60_000);
it('isn’t silenced by a library that isn’t shared, while it was turned off', async () => {
	const hidden = LIBRARY['3'] as unknown as { type: string; items: object[] };
	const type = hidden.type;
	try {
		hidden.type = 'show';
		hidden.items = [{ ...was.shows[0], ratingKey: '390' }];
		await ring(dana, 'tv-9201');
		await dana.post('/settings?/alert', { kind: 'follows' });
		episodes['390'] = [[4, 1, 0]];
		await then();
		await dana.post('/settings?/alert', { kind: 'follows', on: '1' });
		episodes['201'].push([2, 2, 0]);
		await then('dana: Kitchen Rivals. Season 2, episode 2 is ready to watch.');
	} finally { hidden.type = type; }
}, 60_000);
it('stays off after on, on, off', async () => {
	slow = 900;
	try {
		const first = ring(dana, 'tv-9201');
		await new Promise((r) => setTimeout(r, 200));
		const second = ring(dana, 'tv-9201');
		await new Promise((r) => setTimeout(r, 200));
		await ring(dana, 'tv-9201', false);
		await Promise.all([first, second]);
		expect(sql('SELECT * FROM bells')).toEqual([]);
	} finally { slow = 0; }
}, 60_000);
it('doesn’t tell of the same failed recording twice after an empty list', async () => {
	const now = Math.floor(Date.now() / 1000);
	const all = [...was.tapes, { ...was.tapes[6], id: 'r95', title: 'Night Market', airing: now - 7200, airingEnd: now - 3600 }] as never;
	home.recordings = all;
	await then('alex: Night Market. The recording failed.');
	home.recordings = [];
	await then();
	home.recordings = all;
	await then();
}, 60_000);
it('sends nothing to a device whose role may not see the title', async () => {
	const v = await as(PEOPLE.admin);
	await v.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/alex2', keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } }) });
	sql("UPDATE sessions SET role = 'viewer' WHERE id = (SELECT session FROM pushes WHERE endpoint LIKE '%/alex')");
	try {
		sql("INSERT INTO bells SELECT id, 'movie', 504, 'Harlan’s Crossing', -1, 1 FROM users WHERE name = ?", PEOPLE.admin.name);
		LIBRARY['3'].items = [...was.hidden, { ...film, ratingKey: '350' }];
		await then('alex2: Harlan’s Crossing. It’s ready to watch.');
	} finally {
		sql("UPDATE sessions SET role = 'admin' WHERE id = (SELECT session FROM pushes WHERE endpoint LIKE '%/alex')");
		sql("DELETE FROM pushes WHERE endpoint LIKE '%/alex2'");
	}
}, 60_000);
it('tells again of a download that went on and got stuck once more', async () => {
	const row = { id: 70, downloadId: 's70', title: 'Some.Show', size: 2e9, sizeleft: 0, status: 'completed', trackedDownloadStatus: 'warning', trackedDownloadState: 'importBlocked', statusMessages: [{ title: 'x', messages: ['x'] }] };
	const stuck = async (...news: string[]) => {
		work.rows.sonarr = [row] as never;
		await then();
		sql("UPDATE troubles SET at = at - 3700000 WHERE key LIKE 'stuck %'");
		await then(...news);
	};
	await stuck('alex: Some.Show. The download is stuck.');
	work.rows.sonarr = [{ ...row, sizeleft: 1e9, status: 'downloading', trackedDownloadStatus: 'ok', trackedDownloadState: 'downloading', statusMessages: [] }] as never;
	await then();
	await stuck('alex: Some.Show. The download is stuck.');
	// One empty answer isn't the end of it.
	work.rows.sonarr = [];
	await then();
	await stuck();
}, 60_000);
it('waits with a trouble until there is a device to tell', async () => {
	const saved = sql("SELECT user_id, keys, session FROM pushes WHERE endpoint LIKE '%/alex'")[0];
	sql("DELETE FROM pushes WHERE endpoint LIKE '%/alex'");
	work.free = 100e9;
	await then();
	sql('INSERT INTO pushes (endpoint, user_id, keys, session) VALUES (?, ?, ?, ?)', 'https://fcm.googleapis.com/fcm/send/alex', saved.user_id, saved.keys, saved.session);
	await then('alex: Disk almost full. Movies and shows have 100 GB left.');
	await then();
}, 60_000);
it('still tells by the bell when “Ready to watch” is turned off', async () => {
	// Dana asked for it, and has a bell from before.
	sql("INSERT INTO bells SELECT id, 'movie', 504, 'Harlan’s Crossing', -1, 1 FROM users WHERE name = 'Dana Friend'");
	await dana.post('/settings?/alert', { kind: 'ready' });
	request(round + 1, 1);
	await then();
	LIBRARY['1'].items = [...was.movies, film];
	seerrState.requests = seerrState.requests.map((r) => (r.media.tmdbId === 504 ? { ...r, media: { ...r.media, status: 5 } } : r)) as never;
	await then('dana: Harlan’s Crossing. It’s ready to watch.');
}, 60_000);
it('doesn’t tell again after a backup was put back', async () => {
	// What the backup has as not here yet, and is here by now.
	sql("INSERT INTO bells SELECT id, 'tv', 9201, 'Kitchen Rivals', -3, 1 FROM users WHERE name = 'Dana Friend'");
	sql("INSERT INTO bells SELECT id, 'movie', 504, 'Harlan’s Crossing', -3, 1 FROM users WHERE name = 'Dana Friend'");
	await then();
	expect(sql('SELECT tmdb, mark FROM bells ORDER BY tmdb')).toEqual([{ tmdb: 504, mark: -1 }, { tmdb: 9201, mark: 20001 }]);
	LIBRARY['1'].items = [...was.movies, film];
	await then('dana: Harlan’s Crossing. It’s ready to watch.');
}, 60_000);
it('saves the bell while the browser’s question is still open', async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ serviceWorkers: 'block' });
		await context.addCookies([...dana.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.addInitScript(() => {
			Object.defineProperty(Notification, 'permission', { value: 'default' });
			Notification.requestPermission = () => new Promise(() => {});
		});
		await page.goto(`${app.url}/title/201`);
		await page.waitForTimeout(700);
		const bell = page.getByRole('button', { name: 'Notify me about Kitchen Rivals' });
		await bell.click();
		await expect.poll(() => sql('SELECT * FROM bells').length, { timeout: 5000 }).toBe(1);
		await expect.poll(() => bell.getAttribute('aria-busy')).toBe('false');
		await bell.click();
		await expect.poll(() => sql('SELECT * FROM bells').length, { timeout: 5000 }).toBe(0);
	} finally { await browser.close(); }
}, 60_000);
