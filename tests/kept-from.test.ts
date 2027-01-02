import { createECDH, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
// @ts-expect-error It has no types.
import ece from 'http_ece';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { startJellyfin, TITLES } from './jellyfin-stand-in.ts';
import { startStandIns } from './stand-ins.ts';

/** An episode that Jellyfin keeps from somebody is never news for them, and doesn't silence those that they may see. */
let services: Awaited<ReturnType<typeof startStandIns>>;
let jelly: Awaited<ReturnType<typeof startJellyfin>>;
let app: App;
let kid: Visitor;
const phone = createECDH('prime256v1');
phone.generateKeys();
const auth = randomBytes(16);
const file = () => join(app.config, 'pushed.txt');
const pushed = () => readFileSync(file(), 'utf8').split('\n').filter(Boolean).map((l) => {
	const { title, body } = JSON.parse(String(ece.decrypt(Buffer.from((JSON.parse(l) as { body: string }).body, 'base64'), { version: 'aes128gcm', privateKey: phone, authSecret: auth.toString('base64url') }))) as { title: string; body: string };
	return `${title}. ${body}`;
});
const sql = (query: string) => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try { return db.prepare(query).all() as Record<string, string | number>[]; } finally { db.close(); }
};
/** Everything is read again, and this is said. */
const then = async (env: Record<string, string>, ...news: string[]) => {
	writeFileSync(file(), '');
	await app.stop();
	await app.start({ PUSH_FILE: file(), PLEX_TV_URL: 'http://127.0.0.1:9', ...env });
	await new Promise((r) => setTimeout(r, 2500));
	expect(pushed()).toEqual(news);
};
const enter = async (name: string) => {
	const v = new Visitor(app.url);
	await v.post('/auth/jellyfin?/enter', { name, password: `${name}-password` });
	return v;
};
const place = (season: number, number: number) => TITLES.find((t) => t.SeriesName === 'Signal Station' && t.Type === 'Episode' && t.ParentIndexNumber === season && t.IndexNumber === number)!;

beforeAll(async () => {
	[services, jelly] = [await startStandIns(), await startJellyfin()];
	// Of all episodes only season 2, episode 2 is new, and that one is for older people.
	for (const t of TITLES) if (t.Type === 'Episode' ? t !== place(2, 2) : t.Type === 'Movie' && t.Name !== 'Low Orbit') t.made = Date.now() - 400 * 3_600_000;
	app = await new App({ PLEX_TV_URL: 'http://127.0.0.1:9', NODE_OPTIONS: `--import=${join(import.meta.dirname, 'push-catcher.mjs')} --import=${join(import.meta.dirname, 'clock.mjs')}` }).start();
	const me = new Visitor(app.url);
	await me.post('/auth/local', { code: app.code() });
	await me.post('/setup?/media', { to: 'jellyfin' });
	await me.post('/setup?/connect', { id: 'jellyfin', url: jelly.url, key: jelly.key });
	await me.post('/setup?/theirs', {});
	await me.post('/auth/jellyfin?next=%2Fsetup&/enter', { name: 'alex', password: 'alex-password' });
	for (let i = 0; i < 60 && sql('SELECT key FROM items').length < 7; i++) await new Promise((r) => setTimeout(r, 100));
	kid = await enter('kid');
	await kid.go('/push');
	const body = JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/kid', keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } });
	expect((await kid.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status).toBe(200);
}, 60_000);
afterAll(async () => {
	await app?.stop();
	jelly?.close();
	services?.close();
});

it('leaves it out of New this week, and of the new episodes on Home', async () => {
	await kid.post('/settings?/alert', { kind: 'week', on: '1' });
	// The app runs in New York.
	const clock = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
	const friday = new Date(clock.getFullYear(), clock.getMonth(), clock.getDate() - ((clock.getDay() + 2) % 7), 18);
	if (friday > clock) friday.setDate(friday.getDate() - 7);
	sql("DELETE FROM settings WHERE name = 'week_told'");
	await then({ CLOCK_SHIFT: String(+friday - +clock) }, 'New this week. 1 movie: Low Orbit.');
	await then({});
	expect(wordsOf((await (await enter('alex')).go('/')).html)).toContain('1 new episode');
	expect(wordsOf((await kid.go('/')).html)).not.toContain('new episode');
	// When Jellyfin can't say which episodes, those that were known stay.
	place(2, 1).made = Date.now();
	await then({});
	expect(wordsOf((await kid.go('/')).html)).toContain('1 new episode');
	jelly.state.mute = true;
	try {
		await then({});
		expect(wordsOf((await kid.go('/')).html)).toContain('1 new episode');
		// But not for good: after a day without an answer nobody knows anymore.
		sql("UPDATE settings SET value = (SELECT json_group_object(key, json_set(value, '$.episodes', 5)) FROM json_each(value)) WHERE name = 'jellyfin_sees'");
		await then({});
		expect(wordsOf((await kid.go('/')).html)).not.toContain('new episode');
	} finally { jelly.state.mute = false; }
}, 60_000);

it('goes by the last episode that somebody may see', async () => {
	const ring = (who: Visitor) => who.go('/bell', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'tv-9203', on: true }) });
	expect((await ring(kid)).status).toBe(200);
	expect(sql('SELECT mark FROM bells')).toEqual([{ mark: 20001 }]);
	// It was the last one, so the one after the first must still be news.
	Object.assign(place(2, 2), { rating: 5, made: Date.now() });
	await then({}, 'Signal Station. Season 2, episode 2 is ready to watch.');
}, 60_000);
