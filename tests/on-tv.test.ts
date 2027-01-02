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
	Object.assign(home, { recordings: [...was.recordings], upcoming: [...was.upcoming], passes: [...was.passes], dvrTuner: true, dvrWait: 0, guide: [], dvrAsked: [], asked: [] });
	run('DELETE FROM tv_requests');
	run("UPDATE users SET alerts = '', rules = ''");
	await again();
	writeFileSync(file(), '');
});
afterAll(async () => {
	Object.assign(home, was, { dvrTuner: true, dvrWait: 0, guide: [] });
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
	expect(all).toEqual(['alex: Two. The recording failed.', 'dana: One. It was recorded.', 'dana: Three. It wasn’t recorded.', 'dana: Two. It wasn’t recorded.']);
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
	expect(flat(mine)).toMatch(/Notifications On this device .*For you Approved or declined ?Ready to watch ?Recordings ?Reported problem fixed ?What I follow ?New this week/);
	expect(wordsOf(mine)).not.toContain('Running the site');
	expect(names(mine)).toBe(7);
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
	expect([await on(dana), await on(sam), await on(boss)]).toEqual([4, 5, 8]);
});

const soon = (days: number, hour: number) => Math.floor(new Date().setHours(24 * days + hour, 0, 0, 0) / 1000);
const entry = (title: unknown, more: object = {}) => ({ channel: '9.1', channelName: 'City TV', program: { title, start: soon(2, 9), end: soon(2, 10), synopsis: '', ...more } });
const ask = (v: Visitor, show: OnTvShow, whole = false) => v.post('/search?/tv', { title: show.title, series: show.series, ...(whole ? {} : { channel: show.times[0].channel, airing: String(show.times[0].airing) }) });

it('declines at once while OpenDVR takes its time, and can’t be taken back while it’s approved', async () => {
	await press(dana);
	await heard(/^alex/);
	const id = waiting();
	home.dvrWait = 1500;
	const asking = tv(sam, 'evening');
	const begun = Date.now();
	expect((await boss.post('/requests?/decideTv', { id, choice: 'decline' })).html).toContain('Declined');
	expect(Date.now() - begun).toBeLessThan(1200);
	await asking;
	home.dvrWait = 0;
	await heard(/^dana.*declined/);
	await press(dana);
	await heard(/^alex/);
	home.dvrWait = 700;
	const approving = boss.post('/requests?/decideTv', { id: waiting(), choice: 'approve' });
	await new Promise((r) => setTimeout(r, 400));
	expect((await dana.post('/requests?/cancelTv', { id: waiting() })).html).toContain('being answered right now');
	expect((await approving).html).toContain('Signal Station will be recorded.');
});

it('finds a recording that started later, and waits when there are none at all', async () => {
	const ago = Math.floor(Date.now() / 1000) - 86_400;
	run("INSERT INTO tv_requests (id, user_id, who, title, channel, place, airing, ending, status, made, changed) SELECT 1, id, name, 'Late One', '9.1', 'City TV', ?, ?, 'approved', 5, 5 FROM users WHERE name = 'Dana Friend'", ago, ago + 1800);
	const tape = (at: number, status = 'ready') => ({ ...was.recordings[1], id: `t${at}`, title: 'Late One', channel: '9.1', airing: at, airingEnd: at + 1800, status }) as (typeof home.recordings)[number];
	home.recordings = [];
	await again();
	await heard();
	// The next episode, right after it, is another one.
	home.recordings = [tape(ago + 1800)];
	await again();
	await heard('dana: Late One. It wasn’t recorded.');
	home.recordings = [tape(ago + 600), tape(ago + 1800)];
	await again();
	await heard('dana: Late One. It was recorded after all.');
});

it('tells whoever asked when a recording or a series is cancelled in Activity', async () => {
	await press(dana);
	await boss.post('/requests?/decideTv', { id: waiting(), choice: 'approve' });
	await heard(/^alex/, /^dana/);
	expect((await boss.post('/activity/tv?/cancel', { id: home.upcoming.at(-1)!.id })).status).toBe(200);
	await heard('dana: Signal Station. It won’t be recorded after all.');
	expect(await list(dana)).toMatch(/Signal Station.*Won’t be recorded/);
	// The same when somebody took it off the list in OpenDVR.
	await press(dana);
	await boss.post('/requests?/decideTv', { id: waiting(), choice: 'approve' });
	await heard(/^alex/, /^dana/);
	home.upcoming = [...was.upcoming];
	run("DELETE FROM tv_requests WHERE status = 'cancelled'");
	await again();
	expect(await list(dana)).toMatch(/Signal Station.*Won’t be recorded/);
	await press(dana, true);
	await boss.post('/requests?/decideTv', { id: waiting(), choice: 'approve' });
	await heard(/^alex/, /^dana/);
	expect((await boss.post('/activity/tv?/stop', { id: 'p2' })).status).toBe(200);
	await heard('dana: Signal Station. New episodes aren’t recorded anymore.');
});

it('tells whoever asked that no tuner is free, also when somebody else records it', async () => {
	await press(dana);
	await heard(/^alex/);
	home.dvrTuner = false;
	expect((await press(boss)).status).toBe(200);
	await heard(/^dana: Signal Station\. It was approved, but no tuner is free then/);
});

it('copes with what a guide can hold', async () => {
	const long = `Harbour ${'x'.repeat(230)}`;
	home.guide = [{ channel: '9.1' }, entry(undefined), entry(7), entry(long), entry('Harbour Walk ', { seriesId: 812, start: soon(2, 10), end: soon(2, 11) }), entry('Harbour Twins', { seriesId: 'A1', start: soon(2, 11), end: soon(2, 12) }), entry('Harbour Twins', { seriesId: 'B2', start: soon(2, 12), end: soon(2, 13) })];
	const { shows } = await tv(dana, 'harbour');
	expect(shows.map((x) => [x.title, x.series])).toEqual(expect.arrayContaining([[long, ''], ['Harbour Walk ', '812'], ['Harbour Twins', 'A1'], ['Harbour Twins', 'B2']]));
	for (const show of shows) expect((await ask(dana, show, true)).status, show.title).toBe(200);
	expect(run('SELECT id FROM tv_requests').length).toBe(4);
	expect((await boss.go('/activity/tv?q=harbour')).status).toBe(200);
	// The list of channels isn't asked for again with each word.
	home.dvrAsked = [];
	await tv(dana, 'harbour walk');
	await tv(dana, 'signal');
	expect(home.dvrAsked.filter((a) => a.endsWith('/api/channels'))).toEqual([]);
});

it('shows a waiting request in Activity to somebody who has only the TV recordings', async () => {
	await boss.post('/manage/people/roles?/save', { id: '', name: 'Recorder', rights: '1', right: ['tv'] });
	const role = (await boss.go('/manage/people/roles')).html.match(/name="id" value="([^"]+)"[^]*?Recorder|id:"([^"]+)",name:"Recorder"/)?.slice(1).find(Boolean) ?? '';
	await boss.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', 'groups-admin': 'arrhouse-admins', 'groups-family': 'arrhouse-family', 'groups-viewer': 'arrhouse-users', [`groups-${role}`]: 'tapes' });
	const kim = await as({ sub: 'u-kim', name: 'Kim Tapes', email: 'kim@example.com', groups: ['tapes'] } as never);
	expect((await kim.go('/')).html).not.toMatch(/need attention/);
	await press(dana);
	const { html } = await kim.go('/activity/tv');
	expect(flat(html)).toMatch(/1 request waits for approval ?Look at it/);
	expect(html).toMatch(/1 need attention/);
	expect(JSON.parse((await kim.go('/streams')).html).attention).toBe(1);
});
