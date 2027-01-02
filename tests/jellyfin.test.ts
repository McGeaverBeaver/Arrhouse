import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { startJellyfin } from './jellyfin-stand-in.ts';
import { control, KEYS, PEOPLE, seerrState, startStandIns, type Persona, world } from './stand-ins.ts';

/**
 * A site with Jellyfin, from its setup on. JELLYFIN_REAL=file.json#name runs the same against a real one. The file
 * says its url, key and users, and it has to have the same people and titles as the pretend one.
 */
const [file, name] = (process.env.JELLYFIN_REAL ?? '').split('#');
const real = file ? (JSON.parse(readFileSync(file, 'utf8'))[name] as { url: string; key: string; users: Record<string, string> }) : null;

const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);

let pretend: Awaited<ReturnType<typeof startJellyfin>>;
let jelly: { url: string; key: string; users: Record<string, string> };
let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
const PUBLIC = 'https://jellyfin.example.com';

const sql = (query: string, ...values: (string | number)[]) => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try {
		return db.prepare(query).all(...values) as Record<string, string | number>[];
	} finally {
		db.close();
	}
};
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const until = async (what: () => Promise<boolean> | boolean) => {
	for (let i = 0; i < 60; i++) {
		if (await what()) return;
		await wait(100);
	}
	throw new Error('It didn’t happen.\n' + app.log);
};
/** Asks Jellyfin itself, as the key or as someone who watches. */
const ask = async <T = unknown>(method: string, path: string, body?: object, token = jelly.key, device = 'test'): Promise<T> => {
	const r = await fetch(jelly.url + path, { method, headers: { 'content-type': 'application/json', authorization: `MediaBrowser Client="Arrhouse", Device="Living room", DeviceId="${device}", Version="1"${token && `, Token="${token}"`}` }, body: body && JSON.stringify(body) });
	const text = await r.text();
	if (!r.ok) throw new Error(`${path}: ${r.status} ${text}`);
	return (text ? JSON.parse(text) : undefined) as T;
};
const policy = async (who: string, change: object) => ask('POST', `/Users/${jelly.users[who]}/Policy`, { ...(await ask<{ Policy: object }>('GET', `/Users/${jelly.users[who]}`)).Policy, ...change });
const keyOf = async (title: string, type = 'Movie,Series') => (await ask<{ Items: { Id: string }[] }>('GET', `/Items?recursive=true&includeItemTypes=${type}&searchTerm=${encodeURIComponent(title)}`)).Items[0].Id;

const enter = async (who: string, password = `${who}-password`, v = new Visitor(app.url)) => ({ v, page: await v.post('/auth/jellyfin?/enter', { name: who, password }) });
const viaAuthentik = async (person: Persona) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	expect((await v.go('/settings')).html).toContain(person.name);
	return v;
};
/** Makes what is remembered about people old, so it is asked again. */
const restart = async (env: Record<string, string> = {}) => {
	await app.stop();
	await app.start({ PLEX_TV_URL: 'http://127.0.0.1:9', ...env });
	await until(() => sql('SELECT count(*) AS n FROM items')[0].n === 7);
};

beforeAll(async () => {
	services = await startStandIns();
	pretend = await startJellyfin();
	jelly = real ?? pretend;
	// A real one may still be the way an earlier run left it.
	await policy('gone', { IsDisabled: false });
	await policy('Zoë Ünal', { MaxParentalRating: null });
	for (const who of Object.values(jelly.users)) {
		const { Items } = await ask<{ Items: { Id: string }[] }>('GET', `/Items?userId=${who}&recursive=true&includeItemTypes=Movie,Episode`);
		for (const i of Items) await ask('DELETE', `/UserPlayedItems/${i.Id}?userId=${who}`);
	}
	// Nothing about a site with Jellyfin may need plex.tv.
	app = await new App({ PLEX_TV_URL: 'http://127.0.0.1:9' }).start();
}, 60_000);
afterAll(async () => {
	if (process.env.SHOW_LOG) console.log(app.log);
	await app.stop();
	pretend.close();
	services.close();
});

it('is chosen in the setup, and makes the first person the admin', async () => {
	const me = new Visitor(app.url);
	await me.post('/auth/local', { code: app.code() });
	expect((await me.go('/setup')).html).toContain('Connect your Plex server');
	const chosen = await me.post('/setup?/media', { to: 'jellyfin' });
	expect(chosen.html).toContain('Connect your Jellyfin server');
	expect((await me.post('/setup?/connect', { id: 'plex', url: services.plex, key: KEYS.plex })).status).toBe(400);
	expect((await me.post('/setup?/connect', { id: 'jellyfin', url: jelly.url, key: 'nope' })).html).toContain('did not accept the key');
	expect((await me.post('/setup?/connect', { id: 'jellyfin', url: services.plex, key: jelly.key })).status).toBe(400);
	const connected = await me.post('/setup?/connect', { id: 'jellyfin', url: jelly.url, key: jelly.key, public: PUBLIC });
	expect(connected.html).toContain('Your other apps');
	// Tautulli only works with Plex.
	expect(connected.html).not.toContain('Tautulli');
	expect(connected.html).not.toContain(jelly.key);
	expect((await me.go('/setup?step=people')).html).toContain('Use Jellyfin, and sign in');
	const first = await me.post('/setup?/theirs', {});
	expect(first.url).toBe('/auth/jellyfin?next=%2Fsetup');
	expect(first.html).toContain('You become the admin');
	const done = await me.post('/auth/jellyfin?next=%2Fsetup&/enter', { name: 'alex', password: 'alex-password' });
	expect(done.url).toBe('/setup');
	expect(done.html).toContain('Everyone with an account on your Jellyfin server can sign in now');
	owner = me;
	expect(sql('SELECT id, role FROM users')).toEqual([{ id: `jellyfin:${jelly.users.alex}`, role: 'admin' }]);
	await until(() => sql('SELECT count(*) AS n FROM items')[0].n === 7);
});

it('reads movies, shows, seasons and pictures', async () => {
	const home = (await owner.go('/')).html;
	for (const t of ['The Long Tide', 'Paper Moons', 'Night Terror', 'Signal Station', 'Little Foxes']) expect(home).toContain(t);
	const rows = sql('SELECT title, type, year, genre, duration, seasons, guids, added_at FROM items ORDER BY title');
	expect(rows.find((r) => r.title === 'The Long Tide')).toMatchObject({ type: 'movie', year: 2026, genre: 'Drama', guids: 'tmdb://9101' });
	expect(rows.find((r) => r.title === 'The Long Tide')!.duration).toBeGreaterThan(599_000);
	// Its specials aren't counted as a season.
	expect(rows.find((r) => r.title === 'Little Foxes')).toMatchObject({ type: 'show', seasons: 1, guids: 'tmdb://9202 tvdb://8202' });
	for (const r of rows) expect(r.added_at).toBeGreaterThan(1.5e9);
	const key = await keyOf('Signal');
	const page = (await owner.go(`/title/${key}`)).html;
	expect(page).toContain(`${PUBLIC}/web/#/details?id=${key}&amp;serverId=`);
	// The streaming test looks for it there too.
	expect((await owner.go('/settings/test')).headers.get('content-security-policy')).toContain(`connect-src 'self' ${PUBLIC};`);
	expect(page).toContain('Play in Jellyfin');
	for (const words of ['Mia Hart', 'Inspector', 'Season 1', 'Season 2']) expect(page).toContain(words);
	expect(page).toMatch(/episodes:3,|3 episodes/);
	if (!real) {
		const movie = (await owner.go(`/title/${await keyOf('The Long Tide')}`)).html;
		const face = movie.match(/name:"Mia Hart",role:"Keeper",photo:"([^"]+)"/)![1];
		expect((await owner.go(face)).headers.get('content-type')).toBe('image/jpeg');
		expect(movie).toMatch(/name:"Leo Finch",role:"Sailor",photo:""/);
	}
	for (const kind of ['poster', 'backdrop']) {
		const picture = await owner.go(`/img/${key}/${kind}`);
		expect(picture.status).toBe(200);
		expect(picture.headers.get('content-type')).toBe('image/jpeg');
	}
	expect((await owner.go('/search?q=signl+station')).html).toContain('Signal Station');
});

it('takes the name and password from Jellyfin, and keeps neither', async () => {
	expect((await enter('dana', 'wrong')).page.html).toContain('don’t go together');
	expect((await enter('nobody')).page.html).toContain('don’t go together');
	const { v, page } = await enter('dana');
	expect(page.url).toBe('/');
	expect((await v.go('/settings/account')).html).toContain('signed in with Jellyfin');
	expect((await v.go('/manage')).status).toBe(403);
	// A name can be written in another way, and it is still the same person.
	expect((await enter('DANA', 'dana-password')).page.url).toBe('/');
	expect((await enter('Zoë Ünal')).page.url).toBe('/');
	expect(sql("SELECT count(*) AS n FROM users WHERE id LIKE 'jellyfin:%'")[0].n).toBe(3);
	const wrong = await new Visitor(app.url).post('/auth/jellyfin?/enter', { name: 'dana', password: 'a-very-secret-word' });
	expect(wrong.html).not.toContain('a-very-secret-word');
	const everything = JSON.stringify(sql('SELECT * FROM settings').concat(sql('SELECT * FROM users'), sql('SELECT * FROM sessions'), sql('SELECT * FROM audit'))) + app.log;
	for (const secret of ['dana-password', 'a-very-secret-word', jelly.key]) expect(everything).not.toContain(secret);
	// Nothing stays behind on Jellyfin either.
	if (!real) expect(pretend.state.tokens.size).toBe(0);
	expect((await ask<{ DeviceId: string }[]>('GET', '/Sessions')).filter((s) => s.DeviceId.startsWith('arrhouse-'))).toHaveLength(0);
});

it('shows each person what they may see, and nothing else', async () => {
	const [dana, kid] = [(await enter('dana')).v, (await enter('kid')).v];
	const [paper, terror] = [await keyOf('Paper Moons'), await keyOf('Night Terror')];
	for (const [v, may, mayNot, theirs, other] of [[dana, 'Night Terror', 'Paper Moons', terror, paper], [kid, 'Paper Moons', 'Night Terror', paper, terror]] as const) {
		const home = (await v.go('/')).html;
		expect(home).toContain(may);
		expect(home).toContain('Signal Station');
		expect(home).not.toContain(mayNot);
		expect((await v.go(`/search?q=${encodeURIComponent(mayNot)}`)).html).not.toContain(other);
		expect((await v.go(`/search?q=${encodeURIComponent(mayNot.replace('o', 'oo'))}`)).html).not.toContain(other);
		expect((await v.go(`/title/${theirs}`)).status).toBe(200);
		expect((await v.go(`/title/${other}`)).status).toBe(404);
		expect((await v.go(`/img/${other}/poster`)).status).toBe(404);
	}
});

it('follows a change in Jellyfin, also while Jellyfin is down', async () => {
	const { v } = await enter('Zoë Ünal');
	const terror = await keyOf('Night Terror');
	expect((await v.go(`/title/${terror}`)).status).toBe(200);
	await policy('Zoë Ünal', { MaxParentalRating: 10 });
	await restart();
	expect((await v.go(`/title/${terror}`)).status).toBe(404);
	expect((await v.go('/')).html).toContain('Paper Moons');
	await policy('Zoë Ünal', { MaxParentalRating: null });
	if (real) return;
	pretend.state.down = true;
	await app.stop();
	await app.start();
	await wait(500);
	const home = (await v.go('/')).html;
	expect(home).toContain('Paper Moons');
	expect(home).not.toContain('Night Terror');
	expect((await enter('dana')).page.html).toContain('Jellyfin isn’t answering right now');
	pretend.state.down = false;
	await restart();
});

it.skipIf(!CHROME)('works in a browser, from the first setup to a wrong password', async () => {
	const other = await new App({ PLEX_TV_URL: 'http://127.0.0.1:9' }).start();
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	try {
		const page = await browser.newPage();
		page.setDefaultTimeout(20_000);
		await page.goto(`${other.url}/auth/local`);
		await page.fill('input[name=code]', other.code());
		await page.keyboard.press('Enter');
		await page.getByText('I use Jellyfin instead').click();
		await page.fill('input[name=url]', jelly.url);
		await page.fill('input[name=key]', jelly.key);
		await page.getByRole('button', { name: 'Connect Jellyfin' }).click();
		await page.getByText('Your other apps').waitFor();
		await page.goto(`${other.url}/setup?step=people`);
		await page.getByRole('button', { name: 'Use Jellyfin, and sign in' }).click();
		await page.fill('input[name=name]', 'alex');
		await page.fill('input[name=password]', 'wrong');
		await page.keyboard.press('Enter');
		await page.getByText('don’t go together').waitFor();
		// The name stays, and what is typed is what is sent.
		expect(await page.inputValue('input[name=name]')).toBe('alex');
		await page.fill('input[name=password]', 'alex-password');
		await page.keyboard.press('Enter');
		await page.getByText('You’re its admin').waitFor();
		await page.goto(`${other.url}/title/${await keyOf('Signal')}`);
		await page.getByRole('link', { name: 'Open Season 1 in Jellyfin' }).waitFor();
	} finally {
		await browser.close();
		await other.stop();
	}
}, 40_000);

it('lets nobody in whose account is turned off, and ends what they had', async () => {
	const { v, page } = await enter('gone');
	expect(page.url).toBe('/');
	await policy('gone', { IsDisabled: true });
	expect((await enter('gone')).page.html).toContain('doesn’t let this account in');
	sql('UPDATE sessions SET checked_at = ? WHERE user_id = ?', Date.now() - 16 * 60_000, `jellyfin:${jelly.users.gone}`);
	expect((await v.go('/settings')).url).not.toBe('/settings');
	expect(sql('SELECT 1 FROM sessions WHERE user_id = ?', `jellyfin:${jelly.users.gone}`)).toHaveLength(0);
});

it('lets an account for at home in from there only', async () => {
	const away = new Visitor(app.url);
	away.address = '203.0.113.9';
	expect((await enter('home', undefined, away)).page.html).toContain('can only be used at home');
	// An address from home that someone adds themselves doesn't help.
	const sly = await away.go('/auth/jellyfin?/enter', { method: 'POST', body: new URLSearchParams({ name: 'home', password: 'home-password' }), headers: { 'cf-connecting-ip': '192.168.1.5', 'x-forwarded-for': '203.0.113.9' } });
	expect(sly.html).toContain('can only be used at home');
	expect((await enter('home')).page.url).toBe('/');
});

it('stops someone who keeps guessing', async () => {
	const v = new Visitor(app.url);
	for (let i = 0; i < 10; i++) expect((await v.post('/auth/jellyfin?/enter', { name: 'nobody', password: String(i) })).status).toBe(400);
	const asked = pretend.state.passwords;
	expect((await v.post('/auth/jellyfin?/enter', { name: 'dana', password: 'dana-password' })).status).toBe(429);
	expect(pretend.state.passwords).toBe(asked);
	expect((await enter('dana')).page.url).toBe('/');
});

it('signs in with Quick Connect', async () => {
	const v = new Visitor(app.url);
	expect((await v.go('/auth/jellyfin')).html).toContain('Use Quick Connect');
	const page = await v.post('/auth/jellyfin?/quick', {});
	const code = page.html.match(/Code ((?:\d ){5}\d)/)![1].replaceAll(' ', '');
	const check = () => v.post('/auth/jellyfin?next=/settings&/check', {});
	expect((await check()).url).toContain('/auth/jellyfin');
	const { AccessToken } = await ask<{ AccessToken: string }>('POST', '/Users/AuthenticateByName', { Username: 'dana', Pw: 'dana-password' }, '', 'tv');
	await ask('POST', `/QuickConnect/Authorize?code=${code}`, undefined, AccessToken, 'tv');
	expect((await check()).url).toBe('/settings');
	expect(sql('SELECT DISTINCT kind FROM sessions WHERE user_id = ?', `jellyfin:${jelly.users.dana}`)).toEqual([{ kind: 'jellyfin' }]);
	await ask('POST', '/Sessions/Logout', undefined, AccessToken, 'tv');
	// Somebody without a code has nothing to check.
	expect((await new Visitor(app.url).post('/auth/jellyfin?/check', {})).status).toBe(400);
});

it('knows who is watching, and can stop them', async () => {
	const tide = await keyOf('The Long Tide');
	const { AccessToken: token } = await ask<{ AccessToken: string }>('POST', '/Users/AuthenticateByName', { Username: 'dana', Pw: 'dana-password' }, '', 'tv');
	const told: string[] = [];
	const socket = real && new WebSocket(`${jelly.url.replace('http', 'ws')}/socket?ApiKey=${token}&deviceId=tv`);
	socket?.addEventListener('message', (m) => {
		const { MessageType, Data } = JSON.parse(String(m.data));
		if (MessageType === 'GeneralCommand') told.push(Data.Arguments.Text);
		if (MessageType === 'Playstate') told.push(Data.Command);
	});
	if (socket) await new Promise((done, fail) => (socket.addEventListener('open', done), socket.addEventListener('error', fail)));
	const play = { ItemId: tide, MediaSourceId: tide, PositionTicks: 300 * 1e7, PlayMethod: 'DirectPlay', CanSeek: true, AudioStreamIndex: 1 };
	await ask('POST', '/Sessions/Capabilities/Full', { PlayableMediaTypes: ['Video'], SupportedCommands: ['DisplayMessage'], SupportsMediaControl: true }, token, 'tv');
	await ask('POST', '/Sessions/Playing', play, token, 'tv');
	await ask('POST', '/Sessions/Playing/Progress', play, token, 'tv');
	const now = JSON.parse((await owner.go('/streams')).html) as { list: { id: string; title: string; who: string; note: string; percent: number; href: string; canStop: boolean; facts: { name: string; value: string }[] }[] };
	expect(now.list).toHaveLength(1);
	const [s] = now.list;
	expect(s).toMatchObject({ title: 'The Long Tide', percent: 50, href: `/title/${tide}`, canStop: true });
	expect([s.who, s.note]).toEqual(['dana', 'Living room · 5 minutes left']);
	expect(Object.fromEntries(s.facts.map((f) => [f.name, f.value]))).toMatchObject({ Playing: 'Direct play', Video: '360p H.264', Audio: 'AAC mono', Device: 'Arrhouse' });
	expect((await owner.go('/activity')).html).toContain('The Long Tide');
	// Dana may see it in the library, but not who plays it, and where.
	const others = JSON.parse((await (await enter('dana')).v.go('/streams')).html) as typeof now;
	expect(others.list.map((x) => [x.id, x.title, x.who, x.note, x.canStop])).toEqual([['0', 'The Long Tide', '', '5 minutes left', false]]);
	expect(JSON.stringify(others)).not.toMatch(/Living room|[Hh]ome|Location|LAN|127\.0|"dana/);
	const stopped = await owner.go('/manage/streams', { method: 'POST', body: JSON.stringify({ id: s.id, message: 'Dinner is ready' }), headers: { 'content-type': 'application/json' } });
	expect(stopped.html).toContain('Jellyfin is stopping it for dana');
	await until(() => (real ? told : pretend.state.told).length === 2);
	expect(real ? told : pretend.state.told).toEqual(['Dinner is ready', 'Stop']);
	await ask('POST', '/Sessions/Playing/Stopped', { ItemId: tide, PositionTicks: 300 * 1e7 }, token, 'tv');
	socket?.close();
	await ask('POST', '/Sessions/Logout', undefined, token, 'tv');
});

it('says what was watched last, to admins only, and what is popular to everyone', async () => {
	const episode = (await ask<{ Items: { Id: string }[] }>('GET', `/Shows/${await keyOf('Signal')}/Episodes`)).Items[0].Id;
	for (const who of ['dana', 'kid']) await ask('POST', `/UserPlayedItems/${episode}?userId=${jelly.users[who]}`);
	await ask('POST', `/UserPlayedItems/${await keyOf('Low Orbit')}?userId=${jelly.users.dana}`);
	const seen = JSON.parse((await owner.go(`/manage/people/watched?who=jellyfin:${jelly.users.dana}`)).html).list as { title: string; note: string }[];
	expect(seen).toHaveLength(3);
	expect(seen.find((w) => w.title === 'Signal Station')!.note).toBe('S1 E1 · just now');
	expect(seen.find((w) => w.title === 'The Long Tide')!.note).toBe('just now · stopped at 50%');
	const { v } = await enter('dana');
	expect((await v.go(`/manage/people/watched?who=jellyfin:${jelly.users.kid}`)).status).toBe(403);
	await restart();
	// Two people saw Signal Station, and only one saw Low Orbit.
	await until(async () => (await v.go('/')).html.includes('watched:[{'));
	const popular = (await v.go('/')).html.match(/watched:\[(.*?)\],tv:/)![1];
	expect(popular).toContain('Signal Station');
	expect(popular).not.toContain('Low Orbit');
	// Analytics has the same from Jellyfin, without what only Tautulli keeps.
	const numbers = (await owner.go('/activity/analytics')).html;
	expect(numbers).toMatch(/people:\[\{name:"(dana|kid)"/);
	expect(numbers).toMatch(/shows:\[\{title:"Signal Station",[^}]*note:"2 plays"/);
	expect(numbers).toContain('load:null');
	expect((await v.go('/activity/analytics')).status).toBe(403);
});

it('finds someone’s requests in Seerr by their account, and never by a name', async () => {
	seerrState.jellyfin = { serverId: '0'.repeat(32) };
	expect((await owner.post('/manage?/test', { id: 'seerr', url: services.seerr, key: KEYS.seerr })).html).toContain('another Jellyfin server');
	seerrState.jellyfin = { serverId: String(sql("SELECT value FROM settings WHERE name = 'jellyfin_machine'")[0].value) };
	expect((await owner.post('/manage?/fill', { url: services.seerr })).html).toContain('Enter Seerr’s API key');
	expect((await owner.post('/manage?/save', { id: 'seerr', url: services.seerr, key: KEYS.seerr })).html).toContain('Saved. Connected.');
	const [one, two] = [seerrState.users[1], seerrState.users[2]];
	const dashed = jelly.users.dana.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
	Object.assign(one, { plexId: null, email: 'someone@example.com', jellyfinUserId: dashed });
	Object.assign(two, { plexId: null, email: '', username: 'kid', displayName: 'kid', jellyfinUserId: 'f'.repeat(32) });
	const people = (await owner.go('/manage/people')).html;
	const asks = (who: string) => people.match(new RegExp(`id:"jellyfin:${jelly.users[who]}".*?asks:(true|false)`))![1];
	expect(asks('dana')).toBe('true');
	expect(asks('kid')).toBe('false');
});

it('has Seerr make an account for who signs in, when it knows them on Jellyfin', async () => {
	seerrState.imports = [];
	// Seerr would make one without a name for an account it can't find, so it isn't even asked.
	const { v } = await enter('kid');
	await v.go('/browse/popular');
	expect(seerrState.imports).toEqual([]);
	seerrState.friends = [{ id: jelly.users.kid.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-'), name: 'kid', email: 'kid' }];
	await app.stop();
	await app.start();
	await expect.poll(() => seerrState.imports, { timeout: 8000 }).toEqual([jelly.users.kid]);
	seerrState.friends = [];
});

it.skipIf(Boolean(real))('leaves out what somebody watched, and only for them', async () => {
	const foxes = await keyOf('Little Foxes');
	world.find = (kind) => (kind === 'movie' ? [9108, 9101, 21] : [9202, 9203]).map((id) => ({ id, mediaType: kind, title: `Title ${id}`, name: `Title ${id}`, releaseDate: '2026-01-02', firstAirDate: '2026-01-02', genreIds: [18], popularity: 5, overview: '', posterPath: '/x.jpg', voteAverage: 7, voteCount: 300, originalLanguage: 'en' }));
	await ask('POST', `/UserPlayedItems/${foxes}?userId=${jelly.users.dana}`);
	try {
		await restart();
		const count = async (who: Visitor, kind: string) => [...(await who.go(`/browse/popular?kind=${kind}&score=1-10&where=unseen`)).html.matchAll(/href="\/title\/[\w-]+" aria-haspopup/g)].length;
		const [{ v: dana }, { v: alex }] = [await enter('dana'), await enter('alex')];
		// Low Orbit to its end, The Long Tide only half, and every episode of Little Foxes.
		expect([await count(dana, 'movie'), await count(dana, 'tv')]).toEqual([2, 1]);
		expect([await count(alex, 'movie'), await count(alex, 'tv')]).toEqual([3, 2]);
	} finally {
		world.find = null;
		await ask('DELETE', `/UserPlayedItems/${foxes}?userId=${jelly.users.dana}`);
	}
});

it('opens one account here from Jellyfin and from authentik', async () => {
	await owner.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-admin': 'arrhouse-admins', 'groups-family': 'arrhouse-family', 'groups-viewer': 'arrhouse-users' });
	const v = await viaAuthentik(PEOPLE.friend);
	// Someone from authentik is nobody on Jellyfin yet, whatever they are called.
	expect((await v.go('/')).html).toContain('couldn’t find your Jellyfin account');
	expect((await v.go('/settings/account')).html).toContain('Connect Jellyfin');
	const form = await v.go('/auth/login?with=jellyfin&join');
	expect(form.html).toContain('Connect your Jellyfin account');
	expect((await v.post(`${form.url}&/enter`, { name: 'dana', password: 'dana-password' })).url).toBe('/settings/account');
	expect((await v.go('/')).html).toContain('Night Terror');
	expect((await v.go('/')).html).not.toContain('Paper Moons');
	expect((await enter('dana')).page.url).toBe('/');
	expect(sql('SELECT id FROM users WHERE plex_id = ?', jelly.users.dana)).toEqual([{ id: 'u-friend' }]);
	// The page asks which way when it can't know.
	const choose = (await new Visitor(app.url).go('/')).html;
	expect(choose).toContain('Continue with Jellyfin');
	expect(choose).not.toContain('Plex');
});

it('lets an admin pick the account', async () => {
	const v = await viaAuthentik(PEOPLE.family);
	expect((await v.go('/')).html).toContain('couldn’t find your Jellyfin account');
	expect((await owner.post('/manage/people', { id: 'u-family', account: 'kid' })).status).toBe(400);
	expect((await owner.post('/manage/people', { id: 'u-family', account: jelly.users.kid })).html).toContain('Saved.');
	const home = (await v.go('/')).html;
	expect(home).toContain('Paper Moons');
	expect(home).not.toContain('Night Terror');
	expect((await owner.go('/manage/changes')).html).toContain('to the Jellyfin account kid');
});

it('goes on after a new key, and stops when somebody else changes the server', async () => {
	expect((await owner.post('/manage?/save', { id: 'jellyfin', url: `${jelly.url}/`, key: jelly.key, public: PUBLIC })).html).toContain('Saved. Connected');
	expect((await enter('dana')).page.url).toBe('/');
	// As if a person who may change the connections put in a server of their own, with the same number.
	const kept = sql("SELECT value FROM settings WHERE name = 'login_jellyfin'")[0].value as string;
	sql("UPDATE settings SET value = ? WHERE name = 'login_jellyfin'", `${kept.split(' ')[0]} ${'0'.repeat(32)}`);
	const asked = pretend.state.passwords;
	expect((await enter('dana')).page.html).toContain('isn’t answering');
	expect(pretend.state.passwords).toBe(asked);
	expect((await owner.go('/manage/sign-in')).html).toContain('Jellyfin was changed in Connections');
	sql("UPDATE settings SET value = ? WHERE name = 'login_jellyfin'", kept);
});

it('comes back from a backup on another site', async () => {
	const password = 'correct horse battery';
	const cookie = [...owner.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
	const made = await fetch(`${app.url}/manage/backup/file`, { method: 'POST', body: new URLSearchParams({ password, again: password }), headers: { origin: app.url, cookie } });
	const file = new File([await made.arrayBuffer()], 'x.arrhouse');
	const other = await new App({ PLEX_TV_URL: 'http://127.0.0.1:9' }).start();
	try {
		const me = new Visitor(other.url);
		await me.post('/auth/local', { code: other.code() });
		expect((await me.post('/setup?/check', { file, password })).status).toBe(200);
		expect((await me.post('/setup?/restore', {})).url).toBe('/auth/restored');
		const db = new DatabaseSync(join(other.config, 'home.db'), { timeout: 5000 });
		await until(() => db.prepare('SELECT count(*) AS n FROM items').get()!.n === 7);
		const people = 'SELECT id, name, role, plex_id FROM users ORDER BY id';
		expect(db.prepare(people).all()).toEqual(sql(people));
		db.close();
		const v = new Visitor(other.url);
		expect((await enter('dana', undefined, v)).page.url).toBe('/');
		const home = (await v.go('/')).html;
		expect(home).toContain('Night Terror');
		expect(home).not.toContain('Paper Moons');
		expect((await enter('alex', undefined, new Visitor(other.url))).v.cookies.size).toBeGreaterThan(0);
		expect((await v.go(`/title/${await keyOf('Signal')}`)).html).toContain(`${PUBLIC}/web/`);
	} finally {
		await other.stop();
	}
});

it('makes an account with a first password and only the picked libraries', async () => {
	const { list } = JSON.parse((await owner.go('/manage/people/libraries')).html) as { list: { id: string; name: string }[] };
	const of = (name: string) => list.find((l) => l.name === name)!.id;
	expect(list.map((l) => l.name)).toEqual(expect.arrayContaining(['Movies', 'Shows', 'Kids movies']));
	const invite = (who: string, library: string) => owner.post('/manage/people', { id: 'invite', who, library });
	const there = async () => (await ask<{ Id: string; Name: string; Policy: { EnableAllFolders: boolean; EnabledFolders: string[]; IsAdministrator: boolean } }[]>('GET', '/Users')).find((u) => u.Name === 'Ana-Lía 2');
	// Left from an earlier run against a real one.
	const old = await there();
	if (old) await ask('DELETE', `/Users/${old.Id}`);
	expect((await invite('dana', of('Shows'))).html).toContain('already has an account');
	expect((await invite('no/slash', of('Shows'))).html).toContain('Use only letters');
	const made = await invite('Ana-Lía 2', of('Shows'));
	const password = made.html.match(/<code[^>]*>([a-z\d]{4}-[a-z\d]{4}-[a-z\d]{4})<\/code>/)![1];
	expect(made.headers.get('cache-control')).toBe('no-store');
	expect((await there())!.Policy).toMatchObject({ EnableAllFolders: false, EnabledFolders: [of('Shows')], IsAdministrator: false });
	const { v } = await enter('Ana-Lía 2', password);
	expect((await v.go(`/title/${await keyOf('Signal')}`)).status).toBe(200);
	expect((await v.go(`/title/${await keyOf('The Long Tide')}`)).status).toBe(404);
	// Shown once, and kept nowhere.
	expect((await owner.go('/manage/people?who=invite')).html).not.toContain(password);
	expect(app.log).not.toContain(password);
	expect(JSON.stringify([...sql('SELECT * FROM audit'), ...sql('SELECT * FROM settings'), ...sql('SELECT * FROM users')])).not.toContain(password);
	expect((await owner.go('/manage/changes')).html).toContain('Made a Jellyfin account for Ana-Lía 2, with Shows');
	if (!real) {
		pretend.state.stubborn = true;
		expect((await invite('Lee', of('Shows'))).html).toContain('no account was made');
		expect(pretend.state.users.some((u) => u.Name === 'Lee')).toBe(false);
		pretend.state.stubborn = false;
		pretend.state.cut = true;
		expect((await invite('Lee', of('Shows'))).html).toContain('If Lee is in Jellyfin now, that account sees every library');
		pretend.state.cut = false;
		pretend.state.users.splice(pretend.state.users.findIndex((u) => u.Name === 'Lee'), 1);
	}
	await ask('DELETE', `/Users/${(await there())!.Id}`);
});

it('goes to Plex and back without losing anyone', async () => {
	expect((await owner.post('/manage?/media', { to: 'plex' })).html).toContain('You’re signed in with Jellyfin now');
	const admin = await viaAuthentik(PEOPLE.admin);
	const before = sql('SELECT id, plex_id, plex_account FROM users ORDER BY id');
	expect((await admin.post('/manage?/media', { to: 'plex' })).html).toContain('This site uses Plex now. Connect it here.');
	expect(sql('SELECT count(*) AS n FROM items')[0].n).toBe(0);
	expect(sql('SELECT count(*) AS n FROM sees')[0].n).toBe(0);
	expect(sql("SELECT count(*) AS n FROM sessions WHERE kind = 'jellyfin'")[0].n).toBe(0);
	const page = (await admin.go('/manage')).html;
	expect(page).toContain('Sign in with Plex');
	expect(page).toContain('Tautulli');
	expect((await new Visitor(app.url).go('/auth/jellyfin')).url).not.toContain('jellyfin');
	expect((await admin.post('/manage?/media', { to: 'jellyfin' })).html).toContain('This site uses Jellyfin now.');
	await until(() => sql('SELECT count(*) AS n FROM items')[0].n === 7);
	expect(sql('SELECT id, plex_id, plex_account FROM users ORDER BY id')).toEqual(before);
	expect((await enter('dana')).page.url).toBe('/');
});

it('says which episodes and movies of this week can be watched already', async () => {
	const at = new Date(Date.now() + 60_000).toISOString();
	const ep = (title: string, tvdbId: number, seasonNumber: number, episodeNumber: number) => ({ title: 'Pilot', seasonNumber, episodeNumber, airDateUtc: at, series: { title, tvdbId } });
	const film = (title: string, tmdbId: number) => ({ title, tmdbId, digitalRelease: `${new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })}T00:00:00Z` });
	const arr = createServer((req, res) => {
		const radarr = req.headers['x-api-key'] === KEYS.radarr;
		const answer = req.url!.startsWith('/api/v3/calendar') ? (radarr ? [film('Night Terror', 9105), film('Deep Field', 503)] : [ep('Signal Station', 8203, 2, 2), ep('Little Foxes', 8202, 1, 3)]) : { appName: radarr ? 'Radarr' : 'Sonarr', version: '5.0' };
		res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
	});
	await new Promise<void>((done) => arr.listen(0, '127.0.0.1', done));
	try {
		const admin = await viaAuthentik(PEOPLE.admin);
		for (const id of ['sonarr', 'radarr'] as const) await admin.post('/manage?/save', { id, url: `http://127.0.0.1:${(arr.address() as AddressInfo).port}`, key: KEYS[id] });
		const plays = (html: string) => Object.fromEntries([...html.matchAll(/title:"([^"]*)",time:[^{}]*play:"([^"]*)"/g)].map((m) => [m[1], m[2]]));
		await until(async () => Object.keys(plays((await admin.go('/')).html)).length === 4);
		const all = plays((await admin.go('/')).html);
		expect(all['Signal Station']).toContain(`${PUBLIC}/web/#/details?id=`);
		expect(all['Night Terror']).toContain(await keyOf('Night Terror'));
		expect([all['Little Foxes'], all['Deep Field']]).toEqual(['', '']);
		// Jellyfin keeps this movie from a child, so they don't see that it's here.
		const kid = plays((await (await enter('kid')).v.go('/')).html);
		expect(kid['Night Terror']).toBeUndefined();
		expect(kid['Deep Field']).toBe('');
		// Nor is an episode that is kept from them, while they may see the rest of the show.
		expect(kid['Signal Station']).toBe('');
		expect(plays((await (await enter('dana')).v.go('/')).html)['Signal Station']).toBe(all['Signal Station']);
	} finally {
		arr.close();
	}
});

it.skipIf(Boolean(real))('shows the library to someone new when only the episodes can’t be read', async () => {
	pretend.state.mute = true;
	try {
		await restart();
		expect((await (await enter('dana')).v.go('/')).html).toContain('The Long Tide');
		expect(app.log).toContain('Could not read which episodes someone may see');
	} finally {
		pretend.state.mute = false;
	}
});

it.skipIf(Boolean(real))('says what is wrong with a server it can’t use', async () => {
	const admin = await viaAuthentik(PEOPLE.admin);
	const test = async () => (await admin.post('/manage?/test', { id: 'jellyfin', url: jelly.url, key: jelly.key })).html;
	pretend.state.version = '10.9.11';
	expect(await test()).toContain('Update it to version 10.10 or later');
	pretend.state.version = '10.10.0';
	expect(await test()).toContain('Connected to House, version 10.10.0');
	pretend.state.product = 'Emby Server';
	expect(await test()).toContain('but not Jellyfin');
	pretend.state.product = 'Jellyfin Server';
	pretend.state.quick = false;
	expect((await new Visitor(app.url).go('/auth/jellyfin')).html).not.toContain('Quick Connect');
	pretend.state.quick = true;
});
