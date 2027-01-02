import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { arrange, showsIn, toSave, turnedOff } from '../src/lib/home.ts';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, seerrState, startStandIns } from './stand-ins.ts';

/** Favorite filters as rows on somebody's own Home. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let friend: Visitor;
let local: Visitor;
let boss: Visitor;
let browser: Browser | undefined;
const CHROME = ['/usr/bin/google-chrome', '/opt/google/chrome/chrome', '/usr/bin/chromium'].find((p) => existsSync(p));

/** What Seerr was asked for those rows, and how it answers. */
let asked: string[] = [];
const seerr = { down: false, empty: false, busy: 0, most: 0 };
const made = (kind: string, n: number) => ({
	id: (kind === 'tv' ? 41_000 : 40_000) + n, mediaType: kind, ...(kind === 'tv' ? { name: `Show ${n}`, firstAirDate: `2026-0${n}-20` } : { title: `Movie ${n}`, releaseDate: `2026-0${n}-10` }),
	overview: '', posterPath: '/harp.jpg', backdropPath: '/harp-wide.jpg', adult: false, voteAverage: 7, voteCount: 500, popularity: kind === 'tv' ? 100 - n : 50 * n
});
const emit = Server.prototype.emit;
const as = async (person: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
const save = async (who: Visitor, name: string, query: string, page = 'popular', over = '') => {
	expect((await who.post(`/browse/${page}?/save`, { name, query, over })).status).toBe(200);
	const { html } = await who.go(`/browse/${page}`);
	return Number(html.match(new RegExp(`fav=(\\d+)"[^>]*>${name}<`))![1]);
};
const order = (who: Visitor, list: string, whose = 'me') => who.post('/settings/home?/order', { order: list, for: whose });
/** The list that the settings would save again. */
const saved = async (who: Visitor) => (await who.go('/settings/home')).html.match(/name="order" value="([^"]*)"/)![1].split(',');
/** The rows on Home as somebody sees them: name, address, and the titles. */
async function home(who: Visitor) {
	const context = await browser!.newContext({ viewport: { width: 1400, height: 1000 }, serviceWorkers: 'block' });
	try {
		await context.addCookies([...who.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.goto(app.url, { waitUntil: 'networkidle' });
		return await page.locator('main section').evaluateAll((all) => all.flatMap((e) => {
			const name = e.querySelector('h2');
			return name ? [{ name: name.textContent!.trim(), href: name.querySelector('a')?.getAttribute('href') ?? '', titles: [...e.querySelectorAll('li a')].map((a) => a.getAttribute('href')!.split('/').at(-1)!) }] : [];
		}));
	} finally {
		await context.close();
	}
}

beforeAll(async () => {
	Server.prototype.emit = function (this: Server, name: string, ...rest: unknown[]) {
		const [req, res] = rest as [IncomingMessage, ServerResponse];
		const kind = name === 'request' && req.headers['x-api-key'] === KEYS.seerr && req.url!.match(/^\/api\/v1\/discover\/(movies|tv)\?/)?.[1];
		if (!kind) return emit.call(this, name, ...rest) as never;
		asked.push(decodeURIComponent(req.url!));
		seerr.most = Math.max(seerr.most, ++seerr.busy);
		return void setTimeout(() => {
			seerr.busy--;
			const results = seerr.empty ? [] : [1, 2, 3].map((n) => made(kind === 'tv' ? 'tv' : 'movie', n));
			res.writeHead(seerr.down ? 500 : 200, { 'content-type': 'application/json' }).end(JSON.stringify(seerr.down ? { message: 'Unable to retrieve' } : { results, totalResults: results.length }));
		}, 60) as never;
	} as typeof emit;
	s = await startStandIns();
	seerrState.requests = [];
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await v.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
	await v.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	await v.post('/manage?/save', { id: 'tautulli', url: s.tautulli, key: KEYS.tautulli });
	local = v;
	friend = await as(PEOPLE.friend);
	boss = await as(PEOPLE.admin);
	if (CHROME) browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
}, 60_000);
beforeEach(() => void (asked = []));
afterAll(async () => {
	Server.prototype.emit = emit;
	await browser?.close();
	await app?.stop();
	s?.close();
});

it('keeps favorites in the saved order, off until somebody turns them on', () => {
	expect(arrange('fav2.m,week', ['fav1', 'fav2']).slice(0, 2)).toEqual(['fav2', 'week']);
	expect(arrange('fav2.m,week', ['fav1', 'fav2']).at(-1)).toBe('fav1');
	expect(turnedOff('fav2.m,genres', ['fav1', 'fav2'])).toEqual(['fav1']);
	expect(turnedOff('-fav2.mt,genres', ['fav2'])).toEqual(['fav2']);
	// It is gone, or somebody else's.
	expect(arrange('fav2.m,week')).not.toContain('fav2');
	expect(showsIn('week,-fav12.t', 'fav12')).toEqual({ movie: false, tv: true });
	expect(showsIn('week,fav12.t', 'fav1')).toBe(null);
	expect(toSave(['week', 'fav1', 'fav2'], ['fav2'], { fav1: { movie: true, tv: true }, fav2: { movie: false, tv: true } })).toBe('week,fav1.mt,-fav2.t');
});

it.skipIf(!CHROME)('shows a favorite as a row, with movies and shows in the order that was saved with it', async () => {
	const id = await save(friend, 'New English', 'kind=movie&language=en&sort=new');
	expect((await saved(friend)).at(-1)).toBe(`-fav${id}.m`);
	expect((await home(friend)).map((r) => r.name)).not.toContain('New English');
	expect(asked.filter((a) => a.includes('language=en') && a.includes('release_date.desc'))).toEqual([]);

	asked = [];
	await order(friend, `fav${id}.mt,movies`);
	const [row] = await home(friend);
	expect(row).toEqual({ name: 'New English', href: `/browse/popular?kind=movie&language=en&sort=new&fav=${id}`, titles: ['tv-41003', 'movie-40003', 'tv-41002', 'movie-40002', 'tv-41001', 'movie-40001'] });
	expect(asked.map((a) => a.match(/sortBy=(\w+\.\w+)/)![1]).sort()).toEqual(['first_air_date.desc', 'primary_release_date.desc']);

	// Only one of the two. The full page then begins with that kind as well.
	await order(friend, `fav${id}.t,movies`);
	expect((await home(friend))[0]).toEqual({ name: 'New English', href: `/browse/popular?kind=tv&language=en&sort=new&fav=${id}`, titles: ['tv-41001', 'tv-41002', 'tv-41003'] });

	// The row follows when it is changed, and is gone with it.
	await save(friend, 'Loved English', 'kind=movie&language=en', 'popular', String(id));
	await order(friend, `fav${id}.mt,movies`);
	expect((await home(friend))[0]).toMatchObject({ name: 'Loved English', titles: ['movie-40003', 'movie-40002', 'tv-41001', 'tv-41002', 'tv-41003', 'movie-40001'] });
	await friend.post('/browse/popular?/remove', { id: String(id) });
	expect((await home(friend))[0].name).toBe('New movies');
	expect((await saved(friend)).join()).not.toContain('fav');
});

it('never leaves out a filter that only one of the two kinds has', async () => {
	const ages = await save(friend, 'For kids', 'kind=movie&age=PG');
	const going = await save(friend, 'Going on', 'kind=tv&state=0');
	const scary = await save(friend, 'Scary or funny', 'kind=movie&genre=27&genre=35');
	const space = await save(friend, 'Space', 'kind=movie&genre=878');
	await order(friend, [ages, going, scary, space].map((id) => `fav${id}.mt`).join());
	expect((await saved(friend)).slice(0, 4)).toEqual([`fav${ages}.m`, `fav${going}.t`, `fav${scary}.m`, `fav${space}.mt`]);
	const { html } = await friend.go('/settings/home');
	for (const why of ['Only movies have age ratings', 'Only shows have a status', 'Shows don’t have this genre']) expect(html).toContain(`title="${why}"`);
	await friend.go('/');
	const [tv, movies] = ['tv', 'movies'].map((kind) => asked.filter((a) => a.includes(`/discover/${kind}?`)));
	expect(tv.filter((a) => a.includes('genre=')).map((a) => a.match(/genre=([\d|]+)/)![1])).toEqual(['10765']);
	expect(tv.some((a) => a.includes('certification='))).toBe(false);
	expect(movies.some((a) => a.includes('status='))).toBe(false);
	for (const id of [ages, going, scary, space]) await friend.post('/browse/popular?/remove', { id: String(id) });
});

it('keeps them to the person who saved them', async () => {
	const id = await save(boss, 'Mine', 'kind=movie&genre=18');
	expect((await boss.post('/manage/home?/order', { order: `week,fav${id}.m,movies` })).status).toBe(200);
	expect((await boss.go('/manage/home')).html).not.toContain(`fav${id}`);
	await order(boss, `week,fav${id}.m,movies`);
	// It stays for who saved it, where it was put, and nobody else gets it.
	expect((await saved(boss)).slice(0, 3)).toEqual(['week', `fav${id}.m`, 'movies']);
	expect((await boss.go('/')).html).toContain('name:"Mine"');
	await order(friend, '', 'reset');
	expect((await saved(friend)).slice(0, 2)).toEqual(['week', 'movies']);
	await order(friend, `fav${id}.m,week`);
	expect((await saved(friend)).join()).not.toContain('fav');
	expect((await friend.go('/')).html).not.toContain('name:"Mine"');
	await boss.post('/browse/popular?/remove', { id: String(id) });
});

it('takes a list of our own as well', async () => {
	const id = await save(friend, 'Here, by title', 'kind=movie&sort=title', 'new-movies');
	await order(friend, `fav${id}.mt`);
	expect((await saved(friend))[0]).toBe(`fav${id}.m`);
	expect((await friend.go('/')).html).toContain(`/browse/new-movies?kind=movie&sort=title&fav=${id}`);
	expect(asked.filter((a) => !a.includes('language/'))).toEqual([]);
	await friend.post('/browse/new-movies?/remove', { id: String(id) });
});

it('asks Seerr for a few at a time, once, and rests when it is down', async () => {
	const ids: number[] = [];
	for (let n = 0; n < 10; n++) ids.push(await save(friend, `Row ${n}`, `kind=movie&year=${2010 + n}`));
	await order(friend, ids.map((id) => `fav${id}.mt`).join());
	asked = [];
	seerr.most = 0;
	expect((await friend.go('/')).html).toContain('name:"Row 9"');
	expect(asked).toHaveLength(20);
	expect(seerr.most).toBe(4);
	for (let i = 0; i < 3; i++) await friend.go('/');
	expect(asked).toHaveLength(20);

	// The same rows with other years, and no answer.
	for (const [n, id] of ids.entries()) await save(friend, `Row ${n}`, `kind=movie&year=${1990 + n}`, 'popular', String(id));
	asked = [];
	seerr.down = true;
	for (let i = 0; i < 3; i++) expect((await friend.go('/')).status).toBe(200);
	expect(asked.length).toBeLessThanOrEqual(7);
	// Somebody who opens the page itself isn't held up by that.
	seerr.down = false;
	asked = [];
	expect((await friend.go('/browse/popular?kind=movie&year=1990')).html).toContain('movie-40001');
	expect(asked.length).toBeGreaterThan(0);
	for (const id of ids) await friend.post('/browse/popular?/remove', { id: String(id) });
});

it.skipIf(!CHROME)('is set with a switch and two boxes, where the last box turns it off', async () => {
	const id = await save(boss, 'Evenings', 'kind=movie&genre=35');
	await order(boss, '', 'reset');
	const context = await browser!.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
	try {
		await context.addCookies([...boss.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		page.setDefaultTimeout(4000);
		await page.goto(`${app.url}/settings/home`, { waitUntil: 'networkidle' });
		const on = page.getByRole('checkbox', { name: 'Show Evenings' });
		const box = (kind: string) => page.getByRole('checkbox', { name: `${kind} in Evenings` });
		expect(await box('Movies').count()).toBe(0);
		await on.check();
		expect([await box('Movies').isChecked(), await box('TV shows').isChecked()]).toEqual([true, false]);
		await box('Movies').click();
		expect(await on.isChecked()).toBe(false);
		// The box is gone, so the switch has the focus.
		expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Show Evenings');
		await on.check();
		await box('TV shows').check();
		await box('Movies').uncheck();
		expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await expect.poll(() => saved(boss)).toContain(`fav${id}.t`);
		await page.reload({ waitUntil: 'networkidle' });
		expect([await on.isChecked(), await box('Movies').isChecked(), await box('TV shows').isChecked()]).toEqual([true, false, true]);
	} finally {
		await context.close();
	}
	// Nothing fits it anymore, so there is no empty row.
	await save(boss, 'Evenings', 'kind=tv&genre=35&year=1950s', 'popular', String(id));
	seerr.empty = true;
	try {
		expect((await home(boss)).map((r) => r.name)).not.toContain('Evenings');
	} finally {
		seerr.empty = false;
	}
});

const sql = (q: string, ...v: string[]) => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try {
		db.prepare(q).run(...v);
	} finally {
		db.close();
	}
};

const PW = 'a long password';
const download = async (who: Visitor) => {
	const body = new FormData();
	for (const name of ['password', 'again']) body.append(name, PW);
	const r = await fetch(`${who.base}/manage/backup/file`, { method: 'POST', body, redirect: 'manual', headers: { origin: who.base, cookie: [...who.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
	return new Uint8Array(await r.arrayBuffer());
};
const restore = async (to: App, bytes: Uint8Array<ArrayBuffer>) => {
	const me = new Visitor(to.url);
	await me.post('/auth/local', { code: to.code() });
	expect((await me.post('/setup?step=restore&/check', { file: new File([bytes], 'x.arrhouse'), password: PW })).status).toBe(200);
	expect((await me.post('/setup?step=restore&/restore', {})).status).toBe(200);
};

const rows = async (who: Visitor) => Object.fromEntries((await home(who)).filter((r) => r.href.includes('fav=')).map((r) => [r.name, r.titles]));

it.skipIf(!CHROME)('never shows movies in a row for TV shows when the list behind it has only movies', async () => {
	const [tv, film, going] = [await save(friend, 'My shows', 'kind=tv&sort=title', 'for-you'), await save(friend, 'My movies', 'kind=movie&sort=title', 'for-you'), await save(friend, 'Going on', 'kind=tv&state=0', 'for-you')];
	await order(friend, `fav${tv}.t,fav${film}.m,fav${going}.t`);
	// Somebody who may only request movies has only movies in For you.
	sql('update users set rules = ? where id = ?', '{"shows":"no"}', 'u-friend');
	const a = await rows(friend);
	sql('update users set rules = ? where id = ?', '{"movies":"no"}', 'u-friend');
	const b = await rows(friend);
	sql("update users set rules = '' where id = ?", 'u-friend');
	for (const id of [tv, film, going]) await friend.post('/browse/for-you?/remove', { id: String(id) });
	expect.soft((a['My shows'] ?? []).filter((t) => t.startsWith('movie-'))).toEqual([]);
	expect.soft((a['Going on'] ?? []).filter((t) => t.startsWith('movie-'))).toEqual([]);
	expect.soft((b['My movies'] ?? []).filter((t) => t.startsWith('tv-'))).toEqual([]);
}, 60_000);

it('does not turn on a new favorite in the place of a removed one after a restore on another install', async () => {
	await save(friend, 'Stays', 'kind=movie&genre=35');
	const gone = await save(friend, 'Gone', 'kind=movie&genre=18');
	await order(friend, `fav${gone}.m,week`);
	await friend.post('/browse/popular?/remove', { id: String(gone) });
	expect((await saved(friend)).join()).not.toContain(`fav${gone}.`);
	// As in a backup from before removing did that.
	sql("UPDATE users SET home_order = ? || home_order WHERE id = 'u-friend'", `fav${gone}.m,`);
	const bytes = await download(local);
	const fresh = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	try {
		await restore(fresh, bytes);
		control.person = PEOPLE.friend;
		const dana = new Visitor(fresh.url);
		await dana.go('/auth/login?with=authentik');
		await save(dana, 'Brand new', 'kind=movie&genre=27');
		expect((await saved(dana))[0]).toBe('week');
	} finally {
		await fresh.stop();
	}
}, 60_000);

it('opens its full page with both kinds, and is not offered where it can not be saved', async () => {
	const id = await save(friend, 'Both', 'kind=movie&sort=title', 'for-you');
	await order(friend, `fav${id}.mt`);
	expect((await friend.go('/')).html).toContain(`/browse/for-you?kind=all&sort=title&fav=${id}`);
	await friend.post('/browse/for-you?/remove', { id: String(id) });
	expect((await local.post('/browse/popular?/save', { name: 'Nowhere', query: 'kind=movie&genre=35' })).status).toBe(200);
	expect((await local.go('/settings/home')).html).not.toContain('Show Nowhere');
});

it.skipIf(!CHROME)('says on the cover whether it is a movie or a show, but only where both can be', async () => {
	const id = await save(friend, 'Both kinds', 'kind=movie&language=en&sort=new');
	const look = async (at: string) => {
		const context = await browser!.newContext({ viewport: { width: 1400, height: 1000 }, serviceWorkers: 'block' });
		try {
			await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
			const page = await context.newPage();
			await page.goto(app.url + at, { waitUntil: 'networkidle' });
			return await page.locator('main section, main ul.grid').evaluateAll((all) => Object.fromEntries(all.map((e) => [e.querySelector('h2')?.textContent!.trim() ?? 'grid', [...e.querySelectorAll('.pic')].map((p) => p.querySelector('[role=img]')?.getAttribute('aria-label') ?? '')])));
		} finally {
			await context.close();
		}
	};
	await order(friend, `fav${id}.mt,movies,watched`);
	const rows = await look('/');
	expect(rows['Both kinds']).toEqual(['TV show', 'Movie', 'TV show', 'Movie', 'TV show', 'Movie']);
	expect(new Set(rows['New movies'])).toEqual(new Set(['']));
	await order(friend, `fav${id}.t,movies`);
	expect(new Set((await look('/'))['Both kinds'])).toEqual(new Set(['']));
	expect(new Set((await look('/browse/popular?kind=movie')).grid)).toEqual(new Set(['']));
	await friend.post('/browse/popular?/remove', { id: String(id) });
}, 30_000);
