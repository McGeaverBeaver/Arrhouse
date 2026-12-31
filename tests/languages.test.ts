import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, plays, seerrState, startStandIns, world, worldTitle } from './stand-ins.ts';

/** Which languages the rows with something to ask for have, and what "Show others" does. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
const usual = plays.history;
const as = async (person: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
const LANGUAGE = ['en', 'de', 'zh', 'ko'];
/** The titles of both rows, popular first. The thousands of a number stand for the language. */
const rows = async (v: Visitor) => {
	const { html } = await v.go('/');
	// They arrive in any order, under the number they were promised with.
	return [...html.matchAll(/resolve\((\d+), \(\) => \[\{cards:\[(.*?)\],more:(true|false)\}/gs)]
		.sort((a, b) => Number(a[1]) - Number(b[1]))
		.map((m) => ({ more: m[3] === 'true', ids: [...m[2].matchAll(/key:"(?:movie|tv)-(\d+)"/g)].map((k) => Number(k[1])) }));
};
const spoken = (ids: number[]) => [...new Set(ids.map((id) => LANGUAGE[Math.floor(id / 1000) - 10]))].sort();
const seen = (key: string, days: number, extra: object = {}) => ({ user_id: 5, media_type: 'movie', title: `Seen ${key}`, full_title: `Seen ${key}`, rating_key: key, days, percent_complete: 99, ...extra }) as (typeof plays.history)[number];
const made = (languages: Record<string, string>) => (world.library = Object.fromEntries(Object.entries(languages).map(([key, l]) => [`/${key.startsWith('2') ? 'tv' : 'movie'}/9${key}`, l])));
const again = async () => {
	await app.stop();
	// A title's language is only asked for once, and here they change.
	const db = new DatabaseSync(join(app.config, 'home.db'));
	db.exec('DELETE FROM languages');
	db.close();
	await app.start();
	const v = await as(PEOPLE.friend);
	await expect.poll(async () => (await rows(v)).map((r) => r.ids.length > 0), { timeout: 10_000 }).toEqual([true, true]);
	return v;
};

beforeAll(async () => {
	s = await startStandIns();
	seerrState.requests = [];
	// Sixty in English, and ten in each other language.
	world.titles = LANGUAGE.flatMap((l, i) => Array.from({ length: i ? 10 : 60 }, (_, n) => worldTitle((10 + i) * 1000 + n, n % 2 ? 'tv' : 'movie', l === 'zh' && n % 2 ? 'cn' : l)));
	made({ 101: 'en' });
	app = await new App({ PLEX_TV_URL: s.tv }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await v.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
	await v.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	await v.post('/manage?/save', { id: 'tautulli', url: s.tautulli, key: KEYS.tautulli });
}, 60_000);
beforeEach(() => void (world.asked = []));
afterAll(async () => {
	Object.assign(world, { titles: [], library: {}, asked: [] });
	plays.history = usual;
	await app?.stop();
	s?.close();
});

it('keeps to English for somebody who watches English, whatever others watch', async () => {
	made({ 101: 'en', 102: 'en', 103: 'en', 104: 'cn', 105: 'zh', 106: 'zh', 107: 'ko' });
	// One Korean film among theirs, and somebody else's Chinese ones.
	plays.history = [seen('107', 1), seen('101', 2), seen('102', 3), seen('103', 4), ...['104', '105', '106'].map((k) => seen(k, 1, { user_id: 777 }))];
	const v = await again();
	for (const r of await rows(v)) expect(spoken(r.ids)).toEqual(['en']);
	expect(world.asked.filter((p) => p.includes('/language/'))).toEqual([]);
});

it('adds a language that person really watches, about as much as they do', async () => {
	made({ 101: 'en', 102: 'en', 103: 'de', 104: 'de' });
	plays.history = ['101', '103', '102', '104'].map((k, i) => seen(k, i + 1));
	const v = await again();
	const both = await rows(v);
	for (const r of both) expect(spoken(r.ids)).toEqual(['de', 'en']);
	const popular = both[0].ids;
	expect(popular.filter((id) => id >= 11_000)).toHaveLength(popular.length / 2);
	expect(world.asked).toContain('/discover/movies/language/de');
	// Not lately anymore. The first few always count, and those are English now.
	plays.history = [seen('101', 1), seen('102', 2), seen('105', 3), seen('103', 400), seen('104', 401)];
	made({ 101: 'en', 102: 'en', 103: 'de', 104: 'de', 105: 'en' });
	for (const r of await rows(await again())) expect(spoken(r.ids)).toEqual(['en']);
});

it('has only the main language of the library without a history', async () => {
	plays.history = [];
	made({ 101: 'de', 102: 'de', 103: 'de', 104: 'zh', 105: 'zh', 201: 'en' });
	for (const r of await rows(await again())) expect(spoken(r.ids)).toEqual(['de']);
	// Tautulli not answering doesn't let everything in, and doesn't empty the rows.
	control.down.tautulli = true;
	const v = await again().finally(() => (control.down.tautulli = false));
	for (const r of await rows(v)) expect(spoken(r.ids)).toEqual(['de']);
});

it('shows others after a press, for that person only, without asking anybody', async () => {
	made({ 101: 'en', 102: 'en', 103: 'en' });
	plays.history = ['101', '102', '103'].map((k, i) => seen(k, i + 1));
	const v = await again();
	const other = await as(PEOPLE.admin);
	await expect.poll(async () => (await rows(other))[0].ids.length).toBe(15);
	const [first, others] = [await rows(v), await rows(other)];
	expect(first.map((r) => r.more)).toEqual([true, true]);
	world.asked = [];
	const met = new Set(first[0].ids);
	let turns = 0;
	for (; turns < 10; turns++) {
		expect((await v.post('/?/others', { row: 'popular' })).status).toBe(200);
		const [popular, forYou] = await rows(v);
		expect(forYou).toEqual(first[1]);
		if (popular.ids[0] === first[0].ids[0]) break;
		expect(popular.ids.filter((id) => !met.has(id))).toHaveLength(15);
		popular.ids.forEach((id) => met.add(id));
	}
	// Sixty titles, at most sixteen at a time, and as many in each row.
	expect([turns, met.size]).toEqual([3, 60]);
	await v.post('/?/others', { row: 'forYou' });
	const [popular, forYou] = await rows(v);
	expect(popular).toEqual(first[0]);
	expect(forYou.ids.some((id) => first[1].ids.includes(id))).toBe(false);
	expect(await rows(other)).toEqual(others);
	expect(world.asked).toEqual([]);
	expect((await v.post('/?/others', { row: 'requests' })).status).toBe(400);
});
