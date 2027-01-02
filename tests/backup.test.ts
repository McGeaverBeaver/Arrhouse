import { createCipheriv, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request as ask, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, startStandIns, type Persona } from './stand-ins.ts';

/** Opening a file is slow on purpose. */
vi.setConfig({ testTimeout: 60_000 });
const PASSWORD = 'a long password';
const ROBIN: Persona = { sub: 'u-robin', name: 'Robin Reed', email: 'robin@example.com', groups: ['arrhouse-admins'] };
const DANA: Persona = { sub: 'u-dana', name: 'Dana Reed', email: 'dana@example.com', groups: ['arrhouse-family'] };
const LOGO = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>');

let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let robin: Visitor;
let made: Buffer;

/** A folder that speaks WebDAV, under /files, as someone@example.com would have it. */
const dav = { files: new Map<string, Buffer>(), folders: new Set(['/files']), asked: [] as string[], status: 0, loses: false, server: null as Server | null, url: '' };
const DAV_KEY = 'dav-secret';

const signIn = async (person: Persona, to = app) => {
	control.person = person;
	const v = new Visitor(to.url);
	expect((await v.go('/')).url).toBe('/');
	return v;
};
const read = <T>(site: App, sql: string) => {
	const db = new DatabaseSync(join(site.config, 'home.db'), { timeout: 5000 });
	const rows = db.prepare(sql).all().map((r) => ({ ...r })) as T[];
	db.close();
	return rows;
};
const write = (site: App, sql: string) => {
	const db = new DatabaseSync(join(site.config, 'home.db'), { timeout: 5000 });
	db.exec(sql);
	db.close();
};
/** Everything a backup has to bring back. Saved keys differ in how they are locked, so only their names are compared. */
const state = (site: App) => {
	const own = (sql: string) => read<Record<string, unknown>>(site, sql).map((r) => JSON.stringify(r));
	return {
		settings: own("SELECT name, value FROM settings WHERE name NOT LIKE 'secret:%' AND name NOT IN ('setup', 'logo_version', 'background_version', 'plex_machine', 'plex_shares', 'owner_id', 'owner_named') AND name NOT LIKE 'backup_%' ORDER BY name"),
		secrets: own("SELECT name FROM settings WHERE name LIKE 'secret:%' ORDER BY name"),
		...Object.fromEntries(['tiles', 'choices', 'put_away', 'favorites', 'reports', 'approvals', 'reminders', 'followed_movies', 'seerr_before', 'ready', 'news'].map((t) => [t, own(`SELECT * FROM ${t} ORDER BY 1`)])),
		// After it was put back, what wasn't there yet is looked at once more.
		bells: own('SELECT user_id, kind, tmdb, title, CASE mark WHEN -3 THEN -1 ELSE mark END AS mark, made FROM bells ORDER BY 1'),
		icons: own('SELECT tile_id, hex(bytes) FROM icons WHERE uploaded = 1'), users: own('SELECT id, name, email, role, rules, home_order, genre_defaults, alerts, app_groups, app_order, parts FROM users ORDER BY id')
	};
};
const download = async (who: Visitor, fields: Record<string, string> = { password: PASSWORD, again: PASSWORD }) => {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.append(k, v);
	return fetch(`${who.base}/manage/backup/file`, { method: 'POST', body, redirect: 'manual', headers: { origin: who.base, cookie: [...who.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
};
const file = (bytes: Buffer) => new File([new Uint8Array(bytes)], 'x.arrhouse');
const check = (who: Visitor, bytes: Buffer, password = PASSWORD, at = '/manage/backup?/') => who.post(`${at}check`, { file: file(bytes), password });

/** The way a backup is locked, written out once more, to make ones that are wrong inside. */
function seal(contents: unknown, format = 1, raw?: Buffer) {
	const head = Buffer.concat([Buffer.from('ARRHOUSE'), Buffer.from([format]), Buffer.alloc(16, 1), Buffer.alloc(12, 2)]);
	const cipher = createCipheriv('aes-256-gcm', scryptSync(PASSWORD, head.subarray(9, 25), 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 }), head.subarray(25));
	cipher.setAAD(head);
	const body = Buffer.concat([cipher.update(raw ?? gzipSync(JSON.stringify(contents))), cipher.final()]);
	return Buffer.concat([head, cipher.getAuthTag(), body]);
}
const user = { id: 'u1', name: 'Sam', email: 'sam@example.com', role: 'admin', last_seen: 1 };
const tile = { id: 1, name: 'Photos', url: 'https://photos.example.com/', position: 1 };
const contents = (over: object = {}) => ({ made: 1, site: 'Test', logo: null, settings: {}, secrets: {}, tables: { users: [user] }, ...over });

beforeAll(async () => {
	services = await startStandIns();
	dav.server = createServer(async (req, res) => {
		const path = decodeURIComponent(req.url!).replace(/\/$/, '');
		const parts: Buffer[] = [];
		for await (const p of req) parts.push(p as Buffer);
		dav.asked.push(`${req.method} ${path}`);
		const end = (status: number, body = '') => void res.writeHead(status).end(body);
		if (req.headers.authorization !== `Basic ${Buffer.from(`robin:${DAV_KEY}`).toString('base64')}`) return end(401);
		if (dav.status) return end(dav.status);
		const parent = path.slice(0, path.lastIndexOf('/'));
		if (req.method === 'MKCOL') return dav.folders.has(path) ? end(405) : dav.folders.has(parent) ? (dav.folders.add(path), end(201)) : end(409);
		if (req.method === 'PUT') return dav.folders.has(parent) ? (dav.loses || dav.files.set(path, Buffer.concat(parts)), end(201)) : end(409);
		if (req.method === 'DELETE') return dav.files.delete(path) ? end(204) : end(404);
		if (req.method === 'PROPFIND') {
			if (!dav.folders.has(path)) return end(404);
			const all = [`${path}/`, ...[...dav.files.keys()].filter((f) => f.startsWith(`${path}/`))];
			return end(207, `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${all.map((f) => `<d:response><d:href>${encodeURI(f)}</d:href></d:response>`).join('')}</d:multistatus>`);
		}
		end(405);
	}).listen(0, '127.0.0.1');
	await new Promise((done) => dav.server!.once('listening', done));
	dav.url = `http://127.0.0.1:${(dav.server.address() as AddressInfo).port}`;

	app = await new App({ PLEX_TV_URL: services.tv }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'tautulli', 'sonarr'] as const) expect((await local.post('/manage?/save', { id, url: services[id], key: KEYS[id] })).status).toBe(200);
	await local.post('/manage/appearance?/save', { name: 'Reed house', tagline: 'Popcorn is ready', hint: 'Ask Robin', accent: '#88ccff', wall: 'drawn', angle: '7', depth: '21', speed: '150', logo: new File([LOGO], 'l.svg'), background: new File([await sharp({ create: { width: 60, height: 40, channels: 3, background: '#336699' } }).png().toBuffer()], 'b.png') });
	await local.post('/manage/apps?/save', { name: 'Photos', url: 'https://photos.example.com/', who: 'some', seen: ['role:family', 'role:admin'], group: 'Everyday', icon: new File([LOGO], 'i.svg') });
	await local.post('/manage/apps?/save', { name: 'Files', url: 'https://files.example.com/', who: 'everyone' });
	await app.stop();
	await app.start();
	const dana = await signIn(DANA);
	await dana.post('/settings/home?/order', { order: 'movies,week', for: 'me' });
	robin = await signIn(ROBIN);
	write(app, `INSERT INTO reports (user_id, who, key, title, what, note, season, at) VALUES ('u-dana', 'Dana Reed', '101', 'Low Orbit', 'sound', 'It’s in “French”', 2, 5);
		INSERT INTO approvals (user_id, kind, n, at) VALUES ('u-dana', 'movie', 1, 5); INSERT INTO seerr_before VALUES (4, 'made:5', 32, NULL); INSERT INTO reminders VALUES (77, 'tv-502', 5); INSERT INTO bells VALUES ('u-dana', 'movie', 504, 'Harbour', -1, 5); INSERT INTO followed VALUES (70, 'Tin Fox', date('now', 'localtime'), 0, ''); INSERT INTO followed_movies VALUES (7001); INSERT INTO tv_requests VALUES (6, 'u-dana', 'Dana', 'Harbour News', 'S1', '9.1', 'City TV', 5, 6, 'declined', 5, 5); UPDATE users SET alerts = '{"ready":false}' WHERE id = 'u-dana'; INSERT INTO ready VALUES (77); INSERT INTO news VALUES (77, 'waiting'), (77, 'approved');
		INSERT INTO put_away VALUES ('u-dana', 2); INSERT INTO favorites VALUES (3, 'u-dana', 'popular', 'Friday & co', 'kind=movie&genre=35'); INSERT INTO choices VALUES ('u-dana', 1, 'out', 5); UPDATE users SET genre_defaults = '{"movie":"sort=new&young=5","tv":"still=1"}', rules = '{"apps":true,"movies":"auto","shows":"no","movieMax":2}' WHERE id = 'u-dana';`);
}, 60_000);
afterAll(async () => {
	await app.stop();
	dav.server?.close();
	services.close();
});

it('knows about every table and column, so nothing new is forgotten', async () => {
	const text = readFileSync('src/lib/server/backup.ts', 'utf8');
	const known = text.slice(text.indexOf('export const TABLES'), text.indexOf('/** Left out on purpose'));
	const leftOut = text.match(/LEFT_OUT = \[(.*)\]/)![1];
	for (const { name } of read<{ name: string }>(app, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")) {
		if (leftOut.includes(`'${name}'`)) continue;
		const at = known.match(new RegExp(`\\n\\t${name}: \\{([\\s\\S]*?)\\}(?:,|\\n)`))?.[1];
		expect(at, `${name} is new. Add it to a backup or to LEFT_OUT, and raise FORMAT`).toBeTruthy();
		for (const c of read<{ name: string }>(app, `SELECT name FROM pragma_table_info('${name}')`)) expect(at, `${name}.${c.name} is new. Add it, and raise FORMAT`).toMatch(new RegExp(`(?<!: )\\b${c.name}\\b`));
	}
});

it('is for the owner alone, and only when the site itself asks', async () => {
	const dana = await signIn(DANA);
	const stranger = new Visitor(app.url);
	expect((await dana.go('/manage/backup')).status).toBe(403);
	expect((await download(dana)).status).toBe(403);
	expect((await download(stranger)).status).toBe(401);
	expect((await check(dana, Buffer.from('x'))).status).toBe(403);
	expect((await check(stranger, Buffer.from('x'))).status).toBe(401);
	expect((await fetch(`${app.url}/manage/backup`, { redirect: 'manual' })).headers.get('location')).toContain('/auth/login');
	expect((await robin.go('/manage/backup/file')).status).toBe(405);
	const body = new URLSearchParams({ password: PASSWORD, again: PASSWORD });
	const cookie = [...robin.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
	expect((await fetch(`${app.url}/manage/backup/file`, { method: 'POST', body, headers: { origin: 'https://elsewhere.example.com', cookie } })).status).toBe(403);

	// With an owner, not even other admins.
	await app.stop();
	await app.start({ OWNER: 'dana@example.com' });
	const other = await signIn({ ...DANA, groups: ['arrhouse-admins'] });
	expect((await other.go('/manage/backup')).status).toBe(200);
	const admin = await signIn(ROBIN);
	expect((await admin.go('/manage/backup')).status).toBe(403);
	expect((await admin.go('/settings')).html).not.toContain('/manage/backup');
	expect((await download(admin)).status).toBe(403);
	await app.stop();
	await app.start();
	await signIn(DANA);
	robin = await signIn(ROBIN);
	expect((await robin.go('/settings')).html).toContain('/manage/backup');
});

it('makes one file that gives nothing away without the password', async () => {
	expect((await download(robin, { password: 'short', again: 'short' })).headers.get('location')).toBe('/manage/backup?problem=short');
	expect((await download(robin, { password: PASSWORD, again: 'something else' })).headers.get('location')).toBe('/manage/backup?problem=differs');
	const response = await download(robin);
	expect(response.status).toBe(200);
	expect(response.headers.get('cache-control')).toBe('no-store');
	expect(response.headers.get('content-disposition')).toMatch(/^attachment; filename="arrhouse-backup-\d{4}-\d\d-\d\d-\d{6}\.arrhouse"$/);
	made = Buffer.from(await response.arrayBuffer());
	for (const word of [...Object.values(KEYS), PASSWORD, 'Dana', 'example.com']) expect(made.includes(word)).toBe(false);
	expect(readdirSync(app.config).filter((f) => /backup|arrhouse$/.test(f))).toEqual([]);
	expect(app.log).not.toContain(PASSWORD);
	expect((await robin.go('/manage/changes')).html).toContain('Downloaded a backup');
});

it('still makes a backup when a role has a right from a newer version, and leaves that right out', async () => {
	const before = read<{ value: string }>(app, "SELECT value FROM settings WHERE name = 'roles'");
	write(app, `INSERT OR REPLACE INTO settings VALUES ('roles', '[{"id":"viewer","name":"Viewer"},{"id":"family","name":"Family","rights":["tv","time-travel"]},{"id":"admin","name":"Admin"}]')`);
	const response = await download(robin);
	expect(response.status).toBe(200);
	expect((await check(robin, Buffer.from(await response.arrayBuffer()))).html).toContain('Replace everything');
	await robin.post('/manage/backup?/forget', {});
	write(app, before.length ? `UPDATE settings SET value = '${before[0].value.replaceAll("'", "''")}' WHERE name = 'roles'` : "DELETE FROM settings WHERE name = 'roles'");
});

it('says what is wrong with a file, and changes nothing', async () => {
	const before = state(app);
	const flipped = Buffer.from(made);
	flipped[flipped.length - 20] ^= 1;
	const older = Buffer.from(made);
	older[8] = 25;
	const tries: [Buffer, string, string][] = [
		[Buffer.from('not a backup at all, but long enough to be one'), PASSWORD, 'This isn’t a backup'],
		[made, 'the wrong password', 'doesn’t open this file'],
		[flipped, PASSWORD, 'doesn’t open this file'],
		[made.subarray(0, 300), PASSWORD, 'doesn’t open this file'],
		[older, PASSWORD, 'newer version']
	];
	for (const [bytes, password, says] of tries) {
		const { status, html } = await check(robin, bytes, password);
		expect(status).toBe(400);
		expect(html).toContain(says);
	}
	expect((await robin.post('/manage/backup?/restore', {})).html).toContain('That took too long');
	expect(state(app)).toEqual(before);
	expect(app.log).not.toContain('the wrong password');
	// Nobody guesses forever, and the owner isn't shut out of anything else.
	for (let i = 0; i < 5; i++) await check(robin, made, 'the wrong password');
	expect((await check(robin, made)).html).toContain('Wait five minutes');
	expect((await robin.go('/')).status).toBe(200);
});

it('refuses a file with something in it that no form would take', async () => {
	const bad: [string, unknown][] = [
		['script address', contents({ tables: { tiles: [{ ...tile, url: 'javascript:alert(1)' }] } })],
		['icon address', contents({ tables: { tiles: [{ ...tile, icon_from: 'file:///etc/passwd' }] } })],
		['unknown setting', contents({ settings: { setup: 'open' } })],
		['owner', contents({ settings: { owner_id: 'u1' } })],
		['unknown table', contents({ tables: { sessions: [{ id: 'x' }] } })],
		['unknown column', contents({ tables: { users: [{ ...user, 'id) SELECT 1 --': 1 }] } })],
		['role', contents({ tables: { users: [{ ...user, role: 'god' }] } })],
		['a role that makes admins', contents({ settings: { roles: JSON.stringify([{ id: 'r1', name: 'Kids', groups: 'kids', to: 'admin' }]) } })],
		['a role without a name', contents({ settings: { roles: JSON.stringify([{ id: 'r1', name: '' }]) } })],
		['who sees an app', contents({ tables: { tiles: [{ ...tile, seen_by: '["anyone"]' }] } })],
		['colour', contents({ settings: { accent: 'red;}body{display:none' } })],
		['key', contents({ secrets: { other: 'x' } })],
		['logo', contents({ logo: Buffer.from('<html><script>1</script>').toString('base64') })],
		['icon', contents({ tables: { tiles: [tile], icons: [{ tile_id: 1, uploaded: 1, asked: '', bytes: Buffer.from('<html>').toString('base64'), at: 1 }] } })],
		['limits', contents({ tables: { users: [{ ...user, rules: '{"movies":"all"}' }] } })],
		['background', contents({ background: LOGO.toString('base64') })],
		['prototype', JSON.parse('{"made":1,"site":"x","logo":null,"settings":{"__proto__":"x"},"secrets":{},"tables":{}}')],
		['test service', contents({ settings: { test_services: JSON.stringify([{ id: 1, name: 'A', url: 'https://a;script-src', on: true }]) } })],
		['any test service', contents({ settings: { test_services: JSON.stringify([{ id: 1, name: 'A', url: 'https://*', on: true }]) } })],
		['list', []], ['nothing', null]
	];
	const site = await new App({ PLEX_TV_URL: services.tv }).start();
	let me = new Visitor(site.url);
	const begin = async () => {
		await site.stop();
		await site.start();
		me = new Visitor(site.url);
		await me.post('/auth/local', { code: site.code() });
	};
	await begin();
	let n = 0;
	const refuse = async (what: string, bytes: Buffer) => {
		if (++n % 9 === 0) await begin();
		const { status, html } = await check(me, bytes, PASSWORD, '/setup?step=restore&/');
		expect(status, what).toBe(400);
		expect(html, what).toContain('damaged');
	};
	for (const [what, c] of bad) await refuse(what, seal(c));
	await refuse('not JSON', seal(null, 1, gzipSync('nope')));
	await refuse('a bomb', seal(null, 1, gzipSync(Buffer.alloc(210_000_000))));
	// It passes the checks, and then the database refuses it halfway.
	await begin();
	await me.post('/manage/appearance?/save', { name: 'Still here', accent: '#88ccff' });
	const before = state(site);
	expect((await check(me, seal(contents({ settings: { site_name: 'Taken over', test_address: 'an old setting' }, tables: { users: [user, user] } })), PASSWORD, '/setup?step=restore&/')).html).toContain('Backup of Test');
	const { html } = await me.post('/setup?step=restore&/restore', {});
	expect(html).toContain('damaged');
	expect(state(site)).toEqual(before);
	expect((await me.go('/setup')).status).toBe(200);
	await site.stop();
});

it('stops anything big that isn’t a backup before reading it', async () => {
	const big = new File([new Uint8Array(4_000_000)], 'x');
	const stranger = new Visitor(app.url);
	expect((await stranger.post('/auth/local', { code: big })).status).toBe(413);
	expect((await stranger.post('/manage/backup?/check', { file: big })).status).toBe(413);
	expect((await robin.post('/manage/appearance?/save', { logo: big })).status).toBe(413);
	expect((await robin.post('/manage/backup?/check', { file: big, password: PASSWORD })).status).toBe(400);
	// The same from a proxy that doesn't say how much is coming.
	const unsaid = (size: number) => new Promise<number>((done) => {
		const q = ask(`${app.url}/settings/home?/order`, { method: 'POST', headers: { origin: app.url, 'content-type': 'application/x-www-form-urlencoded', cookie: [...robin.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } }, (r) => (r.resume(), done(r.statusCode!)));
		// It may hang up on someone who goes on sending.
		q.on('error', () => done(413));
		q.write('for=reset');
		q.end(`&x=${'x'.repeat(size)}`);
	});
	expect(await unsaid(10)).toBe(200);
	expect(await unsaid(4_000_000)).toBe(413);
});

it('brings everything to a new server, with another key', async () => {
	const site = await new App({ PLEX_TV_URL: services.tv }).start();
	const stranger = new Visitor(site.url);
	expect((await check(stranger, made, PASSWORD, '/setup?step=restore&/')).status).toBe(401);
	const me = new Visitor(site.url);
	await me.post('/auth/local', { code: site.code() });
	expect((await me.go('/setup')).html).toContain('/setup?step=restore');
	expect((await me.go('/setup?step=restore')).html).toContain('Restore a backup');
	const { html } = await check(me, made, PASSWORD, '/setup?step=restore&/');
	expect(html).toContain('Backup of Reed house');
	for (const word of ['Robin Reed', '2 people', '2 apps', 'Plex, Sonarr, Tautulli']) expect(html).toContain(word);
	for (const key of Object.values(KEYS)) expect(html).not.toContain(key);
	// Someone else can't finish what I started.
	expect((await stranger.post('/setup?step=restore&/restore', {})).status).toBe(401);

	const done = await me.post('/setup?step=restore&/restore', {});
	expect(done.url).toBe('/auth/restored');
	expect(done.html).toContain('/auth/callback');
	expect(state(site)).toEqual(state(app));
	expect(readFileSync(join(site.config, 'logo'))).toEqual(LOGO);
	expect(readFileSync(join(site.config, 'background'))).toEqual(readFileSync(join(app.config, 'background')));
	expect((await fetch(`${site.url}/background`)).headers.get('content-type')).toBe('image/webp');
	expect(readFileSync(join(site.config, 'secret.key'))).not.toEqual(readFileSync(join(app.config, 'secret.key')));
	expect(read(site, "SELECT value FROM settings WHERE name = 'secret:oidc'")).not.toEqual(read(app, "SELECT value FROM settings WHERE name = 'secret:oidc'"));
	expect(existsSync(join(site.config, 'backups'))).toBe(false);

	// The keys work here, and a viewer who comes first doesn't close the way back in.
	const dana = await signIn(DANA, site);
	expect((await dana.go('/manage')).status).toBe(403);
	expect((await new Visitor(site.url).go('/auth/local')).status).toBe(200);
	const admin = await signIn(ROBIN, site);
	expect((await admin.go('/manage')).status).toBe(200);
	expect((await new Visitor(site.url).go('/auth/local')).status).toBe(404);
	expect((await me.post('/setup?/theirs', {})).status).toBe(401);
	expect((await admin.go('/auth/restored')).url).toBe('/');
	// The setup was open again after restoring. The admin sees what is next once, and then it is gone.
	expect((await dana.go('/setup')).url).toBe('/');
	expect((await admin.go('/setup')).html).toContain('is ready');
	expect((await admin.go('/setup')).url).toBe('/');
	expect((await admin.post('/setup?/restore', {})).url).toBe('/');
	await site.stop();
	await site.start();
	expect((await admin.go('/setup')).url).toBe('/');
	expect((await admin.go('/manage/changes')).html).toContain('Restored the backup of');
	await site.stop();
	expect(site.log).not.toContain("can't be read");
});

it('replaces a site that is in use, after saving it', async () => {
	await app.stop();
	await app.start();
	robin = await signIn(ROBIN);
	const dana = await signIn(DANA);
	const phone = { endpoint: 'https://fcm.googleapis.com/fcm/send/dana', keys: { p256dh: 'BPhonePublicKey_1', auth: 'phone-auth-1' } };
	const push = (who: Visitor, method: string) => who.go('/push', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(phone) }).then((r) => r.html);
	expect(await push(dana, 'POST')).toBe('{"ok":true}');
	const then = state(app);
	const log = read<{ n: number }>(app, 'SELECT count(*) AS n FROM audit')[0].n;
	await robin.post('/manage/appearance?/save', { name: 'Something else', accent: '#ffffff' });
	await robin.post('/manage/apps?/save', { name: 'New', url: 'https://new.example.com/', who: 'everyone' });
	// A movie that came and went after the backup stays away after restoring it too.
	write(app, 'INSERT INTO followed_movies VALUES (424242)');
	const changed = state(app);
	expect(changed).not.toEqual(then);
	expect((await check(robin, made)).html).toContain('Replace everything');
	// Cancelling forgets the file.
	expect((await robin.post('/manage/backup?/forget', {})).html).not.toContain('Replace everything');
	expect((await robin.post('/manage/backup?/restore', {})).html).toContain('That took too long');
	await check(robin, made);
	expect((await robin.post('/manage/backup?/restore', {})).url).toBe('/auth/restored');
	expect(read(app, 'SELECT movie FROM followed_movies')).toContainEqual({ movie: 424242 });
	write(app, 'DELETE FROM followed_movies WHERE movie = 424242');
	expect(state(app)).toEqual(then);
	expect(read<{ n: number }>(app, 'SELECT count(*) AS n FROM audit')[0].n).toBeLessThanOrEqual(log + 1);

	// Old sign-ins are over for everyone.
	for (const v of [robin, dana]) expect((await v.post('/settings/home?/order', {})).status).toBe(401);
	expect(app.log).toContain('A backup was restored');
	expect(read(app, 'SELECT user_id, session FROM pushes')).toEqual([{ user_id: 'u-dana', session: '' }]);
	expect(await push(await signIn(DANA), 'PUT')).toBe('{"on":true}');
	const [name] = readdirSync(join(app.config, 'backups'));
	expect(name).toMatch(/^before-restore-.*\.arrhouse$/);
	expect(statSync(join(app.config, 'backups', name)).mode & 0o777).toBe(0o600);

	// And what was replaced can come back the same way, with the code from the log.
	const local = new Visitor(app.url);
	expect((await local.post('/auth/local', { code: app.code() })).url).toContain('/setup');
	await check(local, readFileSync(join(app.config, 'backups', name)));
	expect((await local.post('/manage/backup?/restore', {})).url).toBe('/auth/restored');
	expect(state(app)).toEqual(changed);
	expect((await local.go('/setup?step=people')).html).toContain('How will people sign in?');
	robin = await signIn(ROBIN);
	expect((await local.post('/setup?/theirs', {})).status).toBe(401);
});

const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
it('finishes, and lets someone back in, when only the logo can’t be put in place', async () => {
	const at = join(app.config, 'logo');
	const now = Buffer.from(await (await download(robin)).arrayBuffer());
	await check(robin, made);
	rmSync(at, { force: true });
	mkdirSync(join(at, 'in-the-way'), { recursive: true });
	expect((await robin.post('/manage/backup?/restore', {})).url).toBe('/auth/restored');
	expect(app.log).toContain('The logo from the backup could not be put in place');
	rmSync(at, { recursive: true });
	// No room for it: then nothing changes at all.
	robin = new Visitor(app.url);
	expect((await robin.post('/auth/local', { code: app.code() })).status).toBe(200);
	const behind = readFileSync(join(app.config, 'background'));
	mkdirSync(`${at}.new`);
	await check(robin, made);
	const before = state(app);
	expect((await robin.post('/manage/backup?/restore', {})).html).toContain('nothing was changed');
	expect(state(app)).toEqual(before);
	rmSync(`${at}.new`, { recursive: true });
	// The second one doesn't fit: nothing of the first is left either, and the one in use stays whole.
	const next = join(app.config, 'background.new');
	mkdirSync(next);
	await check(robin, made);
	expect((await robin.post('/manage/backup?/restore', {})).html).toContain('nothing was changed');
	expect(existsSync(`${at}.new`)).toBe(false);
	const picture = await sharp({ create: { width: 30, height: 20, channels: 3, background: '#aa3300' } }).png().toBuffer();
	const full = await robin.post('/manage/appearance?/save', { accent: '#88ccff', background: new File([new Uint8Array(picture)], 'b.png') });
	expect([full.status, full.html.includes('Check that the config folder has room')]).toEqual([500, true]);
	expect(readFileSync(join(app.config, 'background'))).toEqual(behind);
	rmSync(next, { recursive: true });
	await check(robin, now);
	expect((await robin.post('/manage/backup?/restore', {})).url).toBe('/auth/restored');
	robin = await signIn(ROBIN);
});

const every = { every: 'day', step: '7', time: '04:00', from: today(), date: '1', keep: '3', password: PASSWORD, again: PASSWORD };
const cloud = () => ({ ...every, to: 'nextcloud', nextcloudUrl: `${dav.url}/files/`, user: 'robin', davPassword: DAV_KEY, path: 'Backups/Home' });

it('keeps a few by itself in the config folder', async () => {
	expect((await robin.post('/manage/backup?/plan', { ...every, to: 'folder', password: 'short', again: 'short' })).html).toContain('at least 10');
	expect((await robin.post('/manage/backup?/plan', { ...every, to: 'folder', again: 'not the same' })).html).toContain('aren’t the same');
	expect(read(app, "SELECT 1 FROM settings WHERE name = 'backup_to'")).toEqual([]);
	const folder = join(app.config, 'backups');
	const mine = () => readdirSync(folder).filter((f) => f.startsWith('arrhouse-')).sort();
	const saved = await robin.post('/manage/backup?/plan', { ...every, to: 'folder' });
	expect(saved.html).toContain('the first backup is made');
	expect(saved.html).not.toContain(PASSWORD);
	expect(mine()).toHaveLength(1);
	// Only its own older ones go, and nothing else in the folder.
	const start = mine()[0].slice(0, 'arrhouse-'.length + 7);
	for (const day of ['01', '02', '03']) writeFileSync(join(folder, `${start}2020-01-${day}-040000.arrhouse`), 'x');
	for (const other of ['arrhouse-zzzzzz-2020-01-01-040000.arrhouse', 'holiday.jpg', `${start}notes.txt`]) writeFileSync(join(folder, other), 'x');
	await robin.post('/manage/backup?/now', {});
	expect(mine().filter((f) => f.startsWith(start) && f.endsWith('.arrhouse'))).toHaveLength(3);
	for (const other of ['arrhouse-zzzzzz-2020-01-01-040000.arrhouse', 'holiday.jpg', `${start}notes.txt`]) expect(existsSync(join(folder, other))).toBe(true);
	expect((await check(robin, readFileSync(join(folder, mine().filter((f) => f.startsWith(start) && f.endsWith('.arrhouse')).at(-1)!)))).html).toContain('Backup of Something else');
	await robin.post('/manage/backup?/forget', {});
});

it('takes any schedule, and only makes a backup when there is something to prove', async () => {
	const count = () => readdirSync(join(app.config, 'backups')).length;
	const before = count();
	const save = (over: object) => robin.post('/manage/backup?/plan', { ...every, password: '', again: '', to: 'folder', ...over } as Record<string, string>);
	for (const [over, says] of [
		[{ step: '0' }, 'Pick how often'], [{ step: '1.5' }, 'Pick how often'], [{ every: 'year' }, 'Pick how often'], [{ every: 'month', step: '13' }, 'Pick how often'], [{ every: 'week' }, 'at least one day'], [{ every: 'week', days: '8' }, 'Pick a day'],
		[{ every: 'month', date: '32' }, 'Pick a day'], [{ time: '24:00' }, 'Enter a time'], [{ time: '' }, 'Enter a time'], [{ from: '2026-02-30' }, 'day to start on'], [{ keep: '0' }, 'Keep between'], [{ keep: '366' }, 'Keep between']
	] as [object, string][]) expect((await save(over)).html, JSON.stringify(over)).toContain(says);
	const { html } = await save({ every: 'week', step: '2', days: '5', time: '18:30', keep: '12' });
	expect(html).toContain('Saved.');
	expect(html).toContain('every 2 weeks on Friday at 6:30 PM. The newest 12 are kept.');
	expect(html).toMatch(/The next one is on Friday, \w+ \d+ at 6:30/);
	expect(count()).toBe(before);
	// It comes along in a backup, and one from before this could be picked still opens.
	const saved = Buffer.from(await (await download(robin)).arrayBuffer());
	expect(saved[8]).toBe(24);
	expect((await check(robin, saved)).html).toContain('Replace everything');
	const old = seal(contents({ settings: { backup_to: 'folder', backup_every: 'month', backup_keep: '7' } }));
	expect((await check(robin, old)).html).toContain('Backup of Test');
	for (const [name, value] of [['step', '0'], ['days', '1,9'], ['date', '40'], ['time', '4 AM'], ['from', 'today']])
		expect((await check(robin, seal(contents({ settings: { [`backup_${name}`]: value } })))).html, name).toMatch(/damaged|Wait five/);
	await robin.post('/manage/backup?/forget', {});
	// Wrong files count as tries, so begin again.
	await app.stop();
	await app.start();
	// The first version only knew this much.
	write(app, "DELETE FROM settings WHERE name IN ('backup_step', 'backup_days', 'backup_date', 'backup_time', 'backup_from', 'backup_set'); UPDATE settings SET value = 'month' WHERE name = 'backup_every'");
	expect((await robin.go('/manage/backup')).html).toMatch(/every month on the .* at 4:00 AM/);
	await save({ step: '7' });
});

it('sends them to WebDAV, and says so when that fails', async () => {
	// Nothing is kept until it worked once.
	dav.folders.add('/files/remote.php').add('/files/remote.php/dav').add('/files/remote.php/dav/files').add('/files/remote.php/dav/files/robin');
	expect((await robin.post('/manage/backup?/plan', { ...cloud(), davPassword: 'wrong' })).html).toContain('didn’t accept the username');
	expect(read(app, "SELECT value FROM settings WHERE name = 'backup_to'")).toEqual([{ value: 'folder' }]);
	const saved = await robin.post('/manage/backup?/plan', cloud());
	expect(saved.html).toContain('Saved, and a backup is made');
	expect(saved.html).not.toContain(DAV_KEY);
	const at = '/files/remote.php/dav/files/robin/Backups/Home/';
	const [name] = [...dav.files.keys()];
	expect(name.startsWith(at)).toBe(true);
	expect((await check(robin, dav.files.get(name)!)).html).toContain('Backup of Something else');
	await robin.post('/manage/backup?/forget', {});
	// A saved password doesn't go to another address.
	const { davPassword: _, ...without } = cloud();
	expect((await robin.post('/manage/backup?/plan', { ...without, password: '', again: '', path: 'Backups/Home' })).html).toContain('Saved.');
	expect((await robin.post('/manage/backup?/plan', { ...without, nextcloudUrl: services.sonarr })).html).toContain('Enter the app password');
	expect((await robin.post('/manage/backup?/plan', { ...every, to: 'webdav', webdavUrl: `${dav.url}/files/nothing/here`, user: 'robin' })).html).toContain('no such folder');

	const start = name.slice(0, at.length + 'arrhouse-'.length + 7);
	for (const day of ['01', '02', '03']) dav.files.set(`${start}2020-01-${day}-040000.arrhouse`, Buffer.from('x'));
	dav.files.set(`${at}photo.jpg`, Buffer.from('x')).set(`${at}arrhouse-zzzzzz-2020-01-01-040000.arrhouse`, Buffer.from('x'));
	// When the new one doesn't arrive, the old ones stay. Names go by the second.
	await new Promise((done) => setTimeout(done, 1100));
	dav.loses = true;
	expect((await robin.post('/manage/backup?/now', {})).html).toContain('it isn’t in the folder');
	expect(dav.files.has(`${start}2020-01-01-040000.arrhouse`)).toBe(true);
	dav.loses = false;
	dav.status = 507;
	expect((await robin.post('/manage/backup?/now', {})).html).toContain('no room left');
	const activity = (await robin.go('/activity')).html;
	expect(activity).toContain('The last backup didn’t work');
	expect(activity).toContain('no room left');
	expect(app.log).not.toContain(DAV_KEY);
	dav.status = 0;
	expect((await robin.post('/manage/backup?/now', {})).html).toContain('The backup is made');
	expect((await robin.go('/activity')).html).not.toContain('The last backup didn’t work');
	expect([...dav.files.keys()].filter((f) => f.startsWith(start))).toHaveLength(3);
	expect(dav.files.has(`${at}photo.jpg`) && dav.files.has(`${at}arrhouse-zzzzzz-2020-01-01-040000.arrhouse`)).toBe(true);
});

it('makes one at the start when it is time, tries again after an hour, and stops when it is off', async () => {
	const puts = () => dav.asked.filter((a) => a.startsWith('PUT')).length;
	const restart = async (sql: string) => {
		await app.stop();
		write(app, sql);
		const before = puts();
		await app.start();
		await new Promise((done) => setTimeout(done, 1500));
		return puts() - before;
	};
	const set = (name: string, ago: number) => `INSERT OR REPLACE INTO settings VALUES ('${name}', '${Date.now() - ago}');`;
	const HOUR = 3_600_000;
	const from = (days: number) => `INSERT OR REPLACE INTO settings VALUES ('backup_from', '${new Date(Date.now() - days * 24 * HOUR).toISOString().slice(0, 10)}');`;
	expect(await restart('')).toBe(0);
	// Every seven days, and the last time it should have been made was two days ago.
	expect(await restart(from(9) + set('backup_at', 1 * 24 * HOUR) + set('backup_set', 10 * 24 * HOUR))).toBe(0);
	expect(await restart(set('backup_at', 8 * 24 * HOUR))).toBe(1);
	expect(await restart('')).toBe(0);
	// A plan that was changed after that doesn't count what it would have done before.
	expect(await restart(set('backup_at', 8 * 24 * HOUR) + set('backup_set', 0))).toBe(0);
	// The clock of the server was a year ahead.
	expect(await restart(set('backup_at', -365 * 24 * HOUR))).toBe(1);
	expect(await restart('')).toBe(0);
	// It was ahead when the plan was saved. One is made, and not another one every minute until that day.
	const mine = () => [...dav.files.keys()].filter((f) => /arrhouse-(?!zzzzzz)/.test(f));
	const future = mine()[0].replace(/\d{4}-\d\d-\d\d-\d{6}/, '2098-01-0');
	for (const n of [1, 2, 3]) dav.files.set(future.replace('2098-01-0', `2098-01-0${n}-040000`), Buffer.from('x'));
	expect(await restart(set('backup_at', 24 * HOUR) + set('backup_set', -30 * 24 * HOUR))).toBe(1);
	// The files from then hold every place, and still the new one isn't thrown away.
	expect(mine().filter((f) => !f.includes('2098'))).toHaveLength(1);
	expect(await restart('')).toBe(0);
	expect(await restart('')).toBe(0);
	for (const f of mine().filter((f) => f.includes('2098'))) dav.files.delete(f);
	await restart(set('backup_set', 10 * 24 * HOUR));
	dav.status = 500;
	expect(await restart(set('backup_at', 8 * 24 * HOUR))).toBe(0);
	expect(read<{ value: string }>(app, "SELECT value FROM settings WHERE name = 'backup_error'")[0].value).toContain('answered with an error (500)');
	dav.status = 0;
	expect(await restart('')).toBe(0);
	expect(await restart(set('backup_tried', 2 * HOUR))).toBe(1);
	expect(read(app, "SELECT value FROM settings WHERE name = 'backup_error'")).toEqual([]);
	robin = await signIn(ROBIN);
	expect((await robin.post('/manage/backup?/stop', {})).html).toContain('Automatic backups are off');
	expect(read(app, "SELECT name FROM settings WHERE name IN ('secret:backup', 'secret:webdav', 'backup_to')")).toEqual([]);
	expect(await restart(set('backup_at', 90 * 24 * HOUR))).toBe(0);
}, 60_000);

it('still restores when the saved keys can’t be read anymore', async () => {
	await app.stop();
	rmSync(join(app.config, 'secret.key'));
	await app.start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	expect((await download(local)).headers.get('location')).toBe('/manage/backup?problem=failed');
	expect((await check(local, made)).html).toContain('Backup of Reed house');
	expect((await local.post('/manage/backup?/restore', {})).url).toBe('/auth/restored');
	await app.stop();
	await app.start();
	expect((await (await signIn(ROBIN)).go('/manage/backup')).status).toBe(200);
});
