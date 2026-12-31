import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { KEYS, PEOPLE, seerrState, startStandIns } from './stand-ins.ts';

/** Stands in for the files of IMDb and TMDB. */
const files = { asked: [] as string[], down: false, headers: [] as string[], ratings: '', people: (_days: number) => '' };
const server = createServer((req, res) => {
	files.asked.push(req.url!);
	files.headers.push(JSON.stringify(req.headers));
	if (files.down) return void res.writeHead(500).end();
	const day = req.url!.match(/person_ids_(\d\d)_(\d\d)_(\d{4})\.json\.gz$/);
	if (!day) return void res.end(gzipSync(files.ratings));
	res.end(gzipSync(files.people(Math.round((Date.now() - Date.UTC(Number(day[3]), Number(day[1]) - 1, Number(day[2]))) / 86_400_000))));
});
const person = (id: number, popularity: number) => JSON.stringify({ adult: false, id, name: `Someone "é" ${id}`, popularity });

let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let v: Visitor;
const enter = async () => void (await v.post('/auth/local', { code: app.code() }));
const begin = async () => {
	await app.start({ LOCAL_LOGIN: 'true' });
	await enter();
};
const again = async () => {
	await app.stop();
	await begin();
};
const famous = (html: string) => Object.fromEntries([...html.matchAll(/name:"([^"]+)",role:"[^"]*",photo:"[^"]*",fame:"(\w*)"/g)].map((m) => [m[1], m[2]]));

beforeAll(async () => {
	files.ratings = ['tconst\taverageRating\tnumVotes', 'tt9201\t7.8\t5000', 'tt0000501\t6.4\t800', 'tt9101\t8.0\t120000', 'tt502\t9.9\t12', 'nonsense', 'tt77\t99\t500', ''].join('\n');
	// 71 was as popular a month ago. 72 comes from nowhere, and 73 is one of many.
	files.people = (days) => [...Array.from({ length: 7000 }, (_, i) => person(1000 + i, 9 - i / 1000)), person(71, 40), ...(days < 10 ? [person(72, 8.95)] : []), person(73, 0.4), 'broken'].join('\n');
	seerrState.scores = { 'movie-9101': { title: 'The Long Tide', criticsScore: 91, audienceScore: 86, url: 'https://www.rottentomatoes.com/m/long_tide' }, 'movie-501': { criticsScore: 0, audienceScore: 77, url: 'javascript:alert(1)' } };
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, OWNER: PEOPLE.admin.email, IMDB_FILES_URL: at, TMDB_FILES_URL: at }).start({ LOCAL_LOGIN: 'true' });
	v = new Visitor(app.url);
	await enter();
	await v.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
	// Without Seerr nobody can say who is who, so the big files stay where they are.
	expect(files.asked.filter((a) => a.includes('person'))).toEqual([]);
	await v.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	await again();
}, 60_000);
afterAll(async () => {
	seerrState.scores = {};
	await app?.stop();
	s?.close();
	server.close();
});

it('reads this day and a month ago the first time', async () => {
	await expect.poll(() => files.asked.filter((a) => a.includes('person')).length, { timeout: 8000 }).toBe(2);
});

it('shows what IMDb and Rotten Tomatoes say, and leaves out what nobody knows', async () => {
	const movie = (await v.go('/title/101')).html;
	expect(movie).toMatch(/href="https:\/\/www\.imdb\.com\/title\/tt9101\/"[^>]*>IMDb <b[^>]*>8\.0</);
	expect(movie).toContain('{name:"Rotten Tomatoes",value:"91%",href:"https://www.rottentomatoes.com/m/long_tide"},{name:"Audience",value:"86%"');
	// A show, which has no page at Rotten Tomatoes here.
	const show = (await v.go('/title/201')).html;
	expect(show).toMatch(/>IMDb <b[^>]*>7\.8</);
	expect(show).not.toContain('Rotten');
	// Not in the library. Critics said nothing, and an address that isn't theirs is left out.
	const outside = (await v.go('/title/movie-501')).html;
	expect(outside).toContain('[{name:"Audience",value:"77%",href:""}]');
	expect(outside).not.toContain('javascript:alert');
	// Twelve votes are too few.
	expect((await v.go('/title/tv-502')).html).not.toContain('IMDb');
});

it('shows IMDb’s rating of a title that Plex knows only by its TMDB number', async () => {
	const numbers = (to: string) => {
		const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
		db.prepare("UPDATE items SET guids = ? WHERE key = '101'").run(to);
		db.close();
	};
	numbers('tmdb://9101');
	expect((await v.go('/title/101')).html).toContain('[{name:"IMDb",value:"8.0",href:"https://www.imdb.com/title/tt9101/"},{name:"Rotten Tomatoes",value:"91%"');
	numbers('imdb://tt9101 tmdb://9101');
});

it('finds a rating whether or not its number starts with zeros', async () => {
	expect((await v.go('/title/movie-501')).html).toMatch(/IMDb <b[^>]*>6\.4</);
});

it('asks again soon when Rotten Tomatoes itself is down', async () => {
	seerrState.scored = [];
	seerrState.scores['tv-611'] = { broken: true };
	expect((await v.go('/title/tv-611')).html).not.toContain('Rotten');
	seerrState.scores['tv-611'] = { criticsScore: 70 };
	expect((await v.go('/title/tv-611')).html).toContain('value:"70%"');
	expect(seerrState.scored).toEqual(['tv-611', 'tv-611']);
});

it('asks Seerr for the scores of a title once a day, also when there are none', async () => {
	seerrState.scored = [];
	for (let i = 0; i < 3; i++) for (const t of ['101', '201']) await v.go(`/title/${t}`);
	expect(seerrState.scored).toEqual([]);
});

it('marks who is popular all the time, and who is on the way up', async () => {
	await expect.poll(async () => famous((await v.go('/title/movie-501')).html)).toMatchObject({ 'Ruth Hallam': 'star', 'Mara Ellison': 'trending', 'Priya Nair': '' });
	expect(famous((await v.go('/title/101')).html)).toMatchObject({ 'Mara Ellison': 'trending', 'Tom Adeyemi': '' });
});

it('keeps what it read, reads it again when it is old, and does without when that fails', async () => {
	const tells = files.headers.join();
	for (const own of [app.url, PEOPLE.admin.email, KEYS.seerr, KEYS.plex, 'cookie']) expect(tells).not.toContain(own);
	files.asked = [];
	await again();
	expect((await v.go('/title/101')).html).toContain('IMDb');
	expect(famous((await v.go('/title/movie-501')).html)).toMatchObject({ 'Ruth Hallam': 'star' });
	expect(files.asked).toEqual([]);

	// Four days later, by the file, and IMDb is down.
	const at = join(app.config, 'imdb-ratings.bin');
	const kept = readFileSync(at);
	kept.writeDoubleLE(Date.now() - 4 * 86_400_000, 0);
	await app.stop();
	writeFileSync(at, kept);
	files.down = true;
	await begin();
	await expect.poll(() => files.asked).toEqual(['/title.ratings.tsv.gz']);
	expect((await v.go('/title/101')).html).toContain('IMDb');

	// Damaged files are the same as none.
	await app.stop();
	writeFileSync(at, 'x');
	writeFileSync(join(app.config, 'tmdb-people.json'), '[]');
	await begin();
	const page = await v.go('/title/101');
	expect(page.status).toBe(200);
	expect(page.html).not.toContain('>IMDb');
	expect(app.log).toContain('IMDb’s ratings could not be read');
}, 30_000);
