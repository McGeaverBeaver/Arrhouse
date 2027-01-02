import { createECDH, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
// @ts-expect-error It has no types.
import ece from 'http_ece';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { OnTvShow } from '#lib/types.ts';
import { App, Visitor, wordsOf } from './app.ts';
import { control, home, KEYS, PEOPLE, startStandIns } from './stand-ins.ts';

/** The TV guide in the search, asking for recordings, and choosing notifications. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let boss: Visitor;
let dana: Visitor;
let sam: Visitor;
const phone = createECDH('prime256v1');
phone.generateKeys();
const auth = randomBytes(16);
const was = { recordings: [...home.recordings], upcoming: [...home.upcoming], passes: [...home.passes] };
const run = (query: string, ...values: (string | number)[]) => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try { return db.prepare(query).all(...values) as Record<string, string | number>[]; } finally { db.close(); }
};
const file = () => join(app.config, 'pushed.txt');
const pushed = () => readFileSync(file(), 'utf8').split('\n').filter(Boolean).map((l) => {
	const p = JSON.parse(l) as { path: string; body: string };
	const { title, body } = JSON.parse(String(ece.decrypt(Buffer.from(p.body, 'base64'), { version: 'aes128gcm', privateKey: phone, authSecret: auth.toString('base64url') }))) as { title: string; body: string };
	return `${p.path.split('/').at(-1)}: ${title}. ${body}`;
});
/** Exactly these, and nothing after them. */
const heard = async (...news: (string | RegExp)[]) => {
	await expect.poll(() => pushed().length, { timeout: 4000 }).toBeGreaterThanOrEqual(news.length);
	await new Promise((r) => setTimeout(r, 250));
	const all = pushed();
	expect(all.length, all.join('\n')).toBe(news.length);
	news.forEach((n, i) => expect(all[i]).toMatch(n));
	writeFileSync(file(), '');
};
const again = async () => {
	await app.stop();
	await app.start({ PUSH_FILE: file(), LOCAL_LOGIN: 'true' });
	await new Promise((r) => setTimeout(r, 500));
};
const as = async (who: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
	control.person = who;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
const tv = async (v: Visitor, q = 'signal') => JSON.parse((await v.go(`/search/tv?q=${q}`)).html) as { shows: OnTvShow[]; may: string };
const station = async (v: Visitor) => (await tv(v)).shows[0];
const press = async (v: Visitor, whole = false) => {
	const show = await station(v);
	return v.post('/search?/tv', { title: show.title, series: show.series, ...(whole ? {} : { channel: show.times[0].channel, airing: String(show.times[0].airing) }) });
};
const flat = (html: string) => wordsOf(html).replace(/\s+/g, ' ');
const list = async (v: Visitor, path = '/requests') => flat((await v.go(path)).html);
const waiting = () => String(run("SELECT id FROM tv_requests WHERE status = 'waiting'")[0].id);

beforeAll(async () => {
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr, NODE_OPTIONS: `--import=${join(import.meta.dirname, 'push-catcher.mjs')}` }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-admin': 'arrhouse-admins', 'groups-family': 'arrhouse-family', 'groups-viewer': 'arrhouse-users' });
	for (const id of ['plex', 'seerr', 'opendvr'] as const) await v.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	writeFileSync(file(), '');
	await app.stop();
	await app.start({ PUSH_FILE: file(), LOCAL_LOGIN: 'true' });
	boss = await as(PEOPLE.admin);
	dana = await as(PEOPLE.friend);
	sam = await as(PEOPLE.family);
	await boss.go('/push');
	for (const [who, path] of [[boss, 'alex'], [dana, 'dana']] as const) {
		const body = JSON.stringify({ endpoint: `https://fcm.googleapis.com/fcm/send/${path}`, keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } });
		expect((await who.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status).toBe(200);
	}
}, 60_000);
beforeEach(async () => {
	Object.assign(home, { recordings: [...was.recordings], upcoming: [...was.upcoming], passes: [...was.passes], dvrTuner: true, asked: [] });
	run('DELETE FROM tv_requests');
	run("UPDATE users SET alerts = '', rules = ''");
	await again();
	writeFileSync(file(), '');
});
afterAll(async () => {
	Object.assign(home, was, { dvrTuner: true });
	await app?.stop();
	s?.close();
});

it('finds what is called that and can be recorded, one line per show', async () => {
	const found = await tv(dana);
	expect(found.may).toBe('ask');
	// Not the talk show that only mentions it, nor the copy-protected channel.
	expect(found.shows.map((x) => [x.title, x.times.length, x.state, x.times[0].state])).toEqual([['Signal Station', 1, '', '']]);
	expect(found.shows[0].times[0].line).toMatch(/^Tomorrow, 8:00 PM · City TV · .*New · S02E04 Low Tide$/);
	expect((await tv(boss)).may).toBe('record');
	expect((await tv(boss, 'nothing-like-it')).shows).toEqual([]);
	expect((await fetch(`${app.url}/search/tv?q=signal`, { redirect: 'manual' })).status).toBe(303);
	// Somebody without an account in Seerr, or who may not ask for shows, gets no button, and the server says no as well.
	expect((await tv(sam)).may).toBe('');
	expect((await press(sam)).status).toBe(400);
	run("UPDATE users SET rules = ? WHERE id = (SELECT id FROM users WHERE name = 'Dana Friend')", JSON.stringify({ apps: true, movies: 'ask', shows: 'no', movieMax: 0, seasonMax: 0, days: 7 }));
	expect((await tv(dana)).may).toBe('');
	expect((await press(dana)).status).toBe(400);
	expect(home.asked).toEqual([]);
});

it('goes on without the guide when OpenDVR is away', async () => {
	control.down.opendvr = true;
	try {
		expect(await tv(dana, 'harbour')).toEqual({ shows: [], may: '' });
		expect((await dana.go('/search?q=harbour')).status).toBe(200);
	} finally { control.down.opendvr = false; }
});

it('lets somebody ask, and whoever may record decide', async () => {
	expect((await press(dana)).status).toBe(200);
	await heard(/^alex: Signal Station\. Dana Friend asked to record it: Tomorrow, 8:00 PM · City TV\.$/);
	// Nothing was set to record, and nobody asks for it twice.
	expect(home.asked).toEqual([]);
	expect((await station(sam)).times[0].state).toBe('Requested');
	expect((await press(sam)).status).toBe(400);
	expect(await list(boss)).toMatch(/Waiting for you Signal Station Tomorrow, 8:00 PM · City TV · Asked for by Dana Friend Recording, waiting for approval Approve Decline/);
	expect(await list(dana, '/requests?show=mine')).toMatch(/Signal Station.*Cancel request/);
	expect(await list(sam)).not.toContain('Signal Station');
	expect(flat((await boss.go('/activity')).html)).toMatch(/requests? waits? for approval/);
	const id = waiting();
	for (const v of [dana, sam]) expect((await v.post('/requests?/decideTv', { id, choice: 'approve' })).status).toBe(403);
	expect((await sam.post('/requests?/cancelTv', { id })).status).toBe(400);
	expect((await boss.post('/requests?/decideTv', { id, choice: 'approve' })).html).toContain('Signal Station will be recorded.');
	expect(home.asked.length).toBe(1);
	await heard(/^dana: Signal Station\. It will be recorded: Tomorrow/);
	expect((await boss.post('/requests?/decideTv', { id, choice: 'decline' })).status).toBe(400);
	expect((await station(dana)).times[0].state).toBe('Will be recorded');
	expect(await list(dana)).toMatch(/Signal Station.*Will be recorded/);
});

it('says so when no tuner is free', async () => {
	home.dvrTuner = false;
	await press(dana);
	await heard(/^alex/);
	expect((await boss.post('/requests?/decideTv', { id: waiting(), choice: 'approve' })).html).toContain('No tuner is free then');
	await heard(/^dana: Signal Station\. It was approved, but no tuner is free then/);
	expect(await list(boss)).toContain('No tuner is free then');
});

it('checks with the guide what somebody asks for', async () => {
	const show = await station(dana);
	const [time] = show.times;
	for (const more of [{ title: 'Free money' }, { airing: String(time.airing + 60) }, { channel: '5.1' }, { channel: '7.1' }, { airing: 'x' }, { series: 'S1' }])
		expect((await dana.post('/search?/tv', { title: show.title, series: show.series, channel: time.channel, airing: String(time.airing), ...more })).status, JSON.stringify(more)).toBe(400);
	expect(run('SELECT * FROM tv_requests')).toEqual([]);
});

it('asks for a whole show, declines, and takes back', async () => {
	await press(dana, true);
	await heard('alex: Signal Station. Dana Friend asked to record every new episode.');
	expect((await station(dana)).state).toBe('Requested');
	await boss.post('/requests?/decideTv', { id: waiting(), choice: 'decline' });
	await heard('dana: Signal Station. Your request to record it was declined.');
	expect(await list(dana)).toMatch(/Finished lately.*Signal Station.*Declined/);
	await press(dana, true);
	await heard(/^alex/);
	expect((await dana.post('/requests?/cancelTv', { id: waiting() })).status).toBe(200);
	// An admin who records it answers whoever asked.
	await press(dana, true);
	await heard(/^alex/);
	expect((await press(boss, true)).status).toBe(200);
	await heard('dana: Signal Station. Every new episode will be recorded.');
	expect((await station(dana)).state).toBe('New episodes are recorded');
	expect((await press(dana, true)).status).toBe(400);
	expect(home.passes.length).toBe(2);
});

it('tells what came of it, and never guesses while OpenDVR is away', async () => {
	const ago = Math.floor(Date.now() / 1000) - 7200;
	const put = (id: number, title: string, status: string, airing: number) => run("INSERT INTO tv_requests (id, user_id, who, title, channel, place, airing, ending, status, made, changed) SELECT ?, id, name, ?, '9.1', 'City TV', ?, ?, ?, 5, 5 FROM users WHERE name = 'Dana Friend'", id, title, airing, airing + 3600, status);
	put(1, 'One', 'approved', ago);
	put(2, 'Two', 'approved', ago - 60);
	put(3, 'Three', 'approved', ago - 86_400);
	put(4, 'Four', 'approved', ago + 60);
	put(5, 'Five', 'waiting', ago);
	const tape = (title: string, airing: number, status: string) => ({ ...was.recordings[1], id: title, title, channel: '9.1', airing, airingEnd: airing + 3600, status });
	home.recordings = [...was.recordings, tape('One', ago, 'ready'), tape('Two', ago - 60, 'failed')] as typeof home.recordings;
	control.down.opendvr = true;
	try {
		await again();
		await heard('dana: Five. Nobody answered your request in time.');
	} finally { control.down.opendvr = false; }
	await again();
	const all = pushed().sort();
	expect(all).toEqual(['dana: One. It was recorded.', 'dana: Three. It wasn’t recorded.', 'dana: Two. It wasn’t recorded.']);
	writeFileSync(file(), '');
	// Four ended only just now, so it may still be worked on.
	expect(await list(dana)).toMatch(/Four.*Finishing up/);
	expect(await list(dana)).toMatch(/Five.*Not answered in time/);
	await again();
	await heard();
});

it('has a switch for every notification somebody can get', async () => {
	const names = (html: string) => [...html.matchAll(/role="switch"[^>]*>/g)].length;
	const mine = (await dana.go('/settings')).html;
	expect(flat(mine)).toMatch(/Notifications On this device .*For you Approved or declined ?Ready to watch ?Recordings ?Reported problem fixed/);
	expect(wordsOf(mine)).not.toContain('Running the site');
	expect(names(mine)).toBe(5);
	expect(flat((await boss.go('/settings')).html)).toMatch(/Running the site New requests ?New recording requests ?Reported problems/);
	expect((await boss.post('/settings?/alert', { kind: 'tv' })).status).toBe(200);
	expect((await boss.post('/settings?/alert', { kind: 'no' })).status).toBe(400);
	await press(dana);
	await heard();
	expect((await boss.post('/settings?/alert', { kind: 'tv', on: '1' })).status).toBe(200);
	await dana.post('/settings?/alert', { kind: 'recordings' });
	await boss.post('/requests?/decideTv', { id: waiting(), choice: 'approve' });
	await heard();
	// Each person has their own.
	const on = async (v: Visitor) => [...(await v.go('/settings')).html.matchAll(/<input[^>]*role="switch"[^>]*>/g)].filter(([t]) => /\schecked/.test(t)).length;
	expect([await on(dana), await on(sam), await on(boss)]).toEqual([3, 4, 6]);
});
