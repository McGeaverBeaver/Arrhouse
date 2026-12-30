import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { CONFIG_DIR } from './env.js';
import { seerrReady } from './services/seerr.js';

/**
 * What IMDb and TMDB publish for everyone as files: the ratings of titles, and how much people are looked at. No key is
 * needed, the media apps aren't asked for any of it, and nothing about this site is told. Only the part that is used stays.
 */
const IMDB = process.env.IMDB_FILES_URL || 'https://datasets.imdbws.com';
const TMDB = process.env.TMDB_FILES_URL || 'https://files.tmdb.org';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** More than either file has, unpacked. A wrong answer can't go on forever. */
const MOST = 2_000_000_000;

/** Gives every line, a part of the file at a time, so that pages are answered in between. */
async function lines(url: string, each: (line: string) => void): Promise<void> {
	const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20 * 60_000) });
	if (!response.ok || !response.body) throw new Error(`${new URL(url).host} answered with ${response.status}`);
	let rest = '';
	let size = 0;
	await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), createGunzip(), async (parts: AsyncIterable<Buffer>) => {
		const text = new TextDecoder();
		for await (const part of parts) {
			if ((size += part.length) > MOST) throw new Error('That file is too big');
			const all = (rest + text.decode(part, { stream: true })).split('\n');
			rest = all.pop()!;
			if (rest.length > 1_000_000) throw new Error('That is not the file it should be');
			for (const line of all) each(line);
		}
	});
	if (rest) each(rest);
}

async function save(name: string, content: string | Uint8Array): Promise<void> {
	const file = join(CONFIG_DIR, name);
	try {
		await writeFile(`${file}.new`, content);
		await rename(`${file}.new`, file);
	} catch (error) {
		await rm(`${file}.new`, { force: true }).catch(() => {});
		throw error;
	}
}

// ---- Ratings by IMDb.

const RATINGS = 'imdb-ratings.bin';
const FEWEST = 50;
/** Several times as many as there are, so an endless file can't fill the memory. */
const MOST_RATED = 5_000_000;
/** The numbers of the titles, in order, and ten times the rating of each. */
let rated = { at: 0, ids: new Uint32Array(), tens: new Uint8Array() };

async function readRatings(): Promise<void> {
	/** Both in one number, which takes far less room for all of them. */
	const found: number[] = [];
	await lines(`${IMDB}/title.ratings.tsv.gz`, (line) => {
		const [id, rating, votes] = line.split('\t');
		const number = /^tt\d{1,9}$/.test(id) ? Number(id.slice(2)) : 0;
		const tens = Math.round(Number(rating) * 10);
		if (number && tens >= 10 && tens <= 100 && Number(votes) >= FEWEST && found.push(number * 128 + tens) > MOST_RATED) throw new Error('That is not the file it should be');
	});
	if (!found.length) throw new Error('IMDb’s file has no ratings');
	const all = Float64Array.from(found).sort();
	rated = { at: Date.now(), ids: Uint32Array.from(all, (f) => Math.floor(f / 128)), tens: Uint8Array.from(all, (f) => f % 128) };
	const head = new Float64Array([rated.at, all.length]);
	await save(RATINGS, Buffer.concat([head, rated.ids, rated.tens].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength))));
}
function openRatings(bytes: Buffer): void {
	const own = Uint8Array.from(bytes).buffer;
	const [at, count] = new Float64Array(own, 0, 2);
	if (own.byteLength !== 16 + count * 5) throw new Error('Not whole');
	rated = { at, ids: new Uint32Array(own, 16, count), tens: new Uint8Array(own, 16 + count * 4, count) };
}
/** Such as 8.2, or 0 for a title without a rating. Takes "tt0111161". */
export function imdbRating(id: string): number {
	if (!/^tt\d{1,9}$/.test(id)) return 0;
	const wanted = Number(id.slice(2));
	let [low, high] = [0, rated.ids.length];
	while (low < high) {
		const middle = (low + high) >> 1;
		if (rated.ids[middle] < wanted) low = middle + 1;
		else high = middle;
	}
	return rated.ids[low] === wanted ? rated.tens[low] / 10 : 0;
}

// ---- People, by how much they are looked at on TMDB.

export type Fame = 'star' | 'trending' | '';
const PEOPLE = 'tmdb-people.json';
/** How many are kept of a day. Nobody further down gets a mark. */
const KEPT = 6000;
/** Everyone who stands this high, now and a month ago taken together, is a star. */
const STARS = 1000;
/** Someone else in the first 1500 is trending after coming from three times as far down. */
const [HIGH, CLIMB] = [1500, 3];
/** The first is the most popular. `day` is what the file is of. */
interface Chart { day: number; people: [id: number, popularity: number][] }
let charts: Chart[] = [];
let fame = new Map<number, Fame>();

/** A file is there from 8:00 UTC, and stays for three months. */
async function readChart(at: number): Promise<Chart> {
	const day = Math.floor(at / DAY) * DAY;
	const [year, month, date] = new Date(day).toISOString().slice(0, 10).split('-');
	let people: Chart['people'] = [];
	let least = 0;
	const tidy = () => {
		people = people.sort((a, b) => b[1] - a[1]).slice(0, KEPT);
		if (people.length === KEPT) least = people[KEPT - 1][1];
	};
	await lines(`${TMDB}/p/exports/person_ids_${month}_${date}_${year}.json.gz`, (line) => {
		const popularity = Number(line.match(/"popularity":([\d.]+)/)?.[1]);
		const id = Number(line.match(/"id":(\d+)/)?.[1]);
		if (!(popularity > least) || !id) return;
		people.push([id, popularity]);
		if (people.length > KEPT * 4) tidy();
	});
	tidy();
	if (!people.length) throw new Error('TMDB’s file has no people');
	return { day, people };
}

function judge(now: Chart, before: Chart): Map<number, Fame> {
	const [a, b] = [now, before].map(({ people }) => new Map(people.map(([id, popularity], i) => [id, { popularity, place: i + 1 }])));
	const [lowA, lowB] = [now, before].map((c) => c.people.at(-1)![1]);
	const both = [...new Set([...a.keys(), ...b.keys()])].map((id) => ({ id, score: (a.get(id)?.popularity ?? lowA) * (b.get(id)?.popularity ?? lowB) }));
	const found = new Map<number, Fame>(both.sort((x, y) => y.score - x.score).slice(0, STARS).map(({ id }) => [id, 'star']));
	for (const [id, { place }] of a) if (place <= HIGH && !found.has(id) && (b.get(id)?.place ?? KEPT * 2) >= place * CLIMB) found.set(id, 'trending');
	return found;
}
/** The one closest to a month before the newest. */
function monthBefore(now: Chart): Chart | undefined {
	const away = (c: Chart) => Math.abs((now.day - c.day) / DAY - 30);
	return charts.filter((c) => c !== now && away(c) <= 10).sort((x, y) => away(x) - away(y))[0];
}
async function readPeople(): Promise<void> {
	const now = await readChart(Date.now() - 1.5 * DAY);
	charts = [...charts.filter((c) => c.day < now.day), now];
	let before = monthBefore(now);
	if (!before) charts = [(before = await readChart(now.day - 30 * DAY)), ...charts].sort((x, y) => x.day - y.day);
	fame = judge(now, before);
	charts = charts.filter((c) => now.day - c.day <= 40 * DAY);
	await save(PEOPLE, JSON.stringify(charts));
}
function openPeople(text: string): void {
	const kept = JSON.parse(text) as Chart[];
	const now = kept.at(-1)!;
	charts = kept;
	const before = monthBefore(now);
	if (before) fame = judge(now, before);
	else charts = [];
}
/** By someone's number at TMDB. */
export const fameOf = (id = 0): Fame => fame.get(id) ?? '';

// ---- When.

let opened = false;
const tried = { ratings: 0, people: 0 };
const reason = (error: unknown) => (error instanceof Error ? `${error.message}${error.cause instanceof Error ? ` (${error.cause.message})` : ''}` : error);
/** Tried again after some hours when it didn't work. What was there stays until then. */
export async function refreshKnown(): Promise<void> {
	if (!opened) {
		opened = true;
		// A file that is missing or damaged is read again below.
		await readFile(join(CONFIG_DIR, RATINGS)).then(openRatings).catch(() => {});
		await readFile(join(CONFIG_DIR, PEOPLE), 'utf8').then(openPeople).catch(() => {});
	}
	const old = (at: number, days: number) => Math.abs(Date.now() - at) > days * DAY;
	const again = (at: number) => Math.abs(Date.now() - at) > 6 * HOUR;
	if (old(rated.at, 3) && again(tried.ratings)) {
		tried.ratings = Date.now();
		await readRatings().catch((error) => console.error('IMDb’s ratings could not be read:', reason(error)));
	}
	// Only Seerr says who is who in a cast.
	if (seerrReady() && old(charts.at(-1)?.day ?? 0, 8.5) && again(tried.people)) {
		tried.people = Date.now();
		await readPeople().catch((error) => console.error('TMDB’s people could not be read:', reason(error)));
	}
}
