import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { readFile, rename, rm, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomInt } from 'node:crypto';
import sharp from 'sharp';
import { hash, token } from './crypto.js';
import { getSetting, setSetting } from './db.js';
import { CONFIG_DIR } from './env.js';
import { posterOf } from './services/arr.js';
import { connection } from './services/connections.js';
import { ARR, libraryOn, pictured, type Kind } from './services/library.js';

/**
 * The posters behind the sign-in page. There is a small copy of each one in the config folder, so a visitor never makes
 * Radarr or Sonarr do anything. Each picture gets a new address in every draw, which says nothing about the title.
 */
const folder = join(CONFIG_DIR, 'posters');
/** In one draw: eight columns of eight. */
export const DRAWN = 64;
/** With fewer than this it would be the same few over and over. */
const FEWEST = 12;
const BIGGEST = 5_000_000;
/** What stays free on the disk, because the rest of the site is on it too. */
const SPARE = 100_000_000;

export const postersOn = () => getSetting('posters') === '1';
/** Whether there is anything to get them from. */
export const canHavePosters = () => Object.values(libraryOn()).some(Boolean);

/** The copies that are there. A name begins with its kind, and changes when the title gets another poster. */
const ready = new Set<string>();
const kindOf = (name: string) => name.slice(0, name.indexOf('-')) as Kind;
try {
	for (const name of readdirSync(folder)) {
		if (/^(movie|tv)-[0-9a-f]+\.webp$/.test(name)) ready.add(name);
		// Half a copy, from when the app was stopped.
		else if (name.endsWith('.new')) rmSync(join(folder, name), { force: true });
	}
} catch {
	// None yet.
}

function clear() {
	ready.clear();
	drawn.clear();
	last = null;
	rmSync(folder, { recursive: true, force: true });
}

// ---- Copying them.

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Posters that couldn't be read, and until when they are left alone. */
const skipped = new Map<string, number>();
const SKIP = 6 * 3_600_000;

async function copy(kind: Kind, id: number, name: string) {
	const { bavail, bsize } = await statfs(CONFIG_DIR);
	if (bavail * bsize < SPARE) throw Object.assign(new Error('The disk with the config folder is almost full.'), { full: true });
	const response = await posterOf(ARR[kind], id, 500);
	const parts: Uint8Array[] = [];
	let size = 0;
	for await (const part of response.body ?? []) {
		if ((size += part.length) > BIGGEST) throw new Error('That poster is too big');
		parts.push(part);
	}
	const small = await sharp(Buffer.concat(parts), { limitInputPixels: 50_000_000 }).resize(334, 501, { fit: 'cover' }).flatten({ background: '#111113' }).webp({ quality: 70 }).toBuffer();
	const file = join(folder, name);
	try {
		mkdirSync(folder, { recursive: true });
		await writeFile(`${file}.new`, small);
		await rename(`${file}.new`, file);
	} catch (error) {
		await rm(`${file}.new`, { force: true }).catch(() => {});
		throw Object.assign(new Error(`The posters can’t be saved: ${error instanceof Error ? error.message : error}`), { full: true });
	}
	ready.add(name);
}

let running: Promise<void> | null = null;
/** Makes the copies the same as what is in Radarr and Sonarr. The first ones quickly, and the rest without a hurry. */
export function freshPosters(): Promise<void> {
	return (running ??= copyAll()
		.catch((error) => console.error('The posters for the sign-in page could not be updated:', error instanceof Error ? error.message : error))
		.finally(() => (running = null)));
}
async function copyAll() {
	const wanted = new Map<string, { kind: Kind; id: number }>();
	const unknown = new Set<Kind>();
	for (const kind of ['movie', 'tv'] as const) {
		const from = connection(ARR[kind])?.url;
		if (!from) continue;
		try {
			for (const t of await pictured(kind)) wanted.set(`${kind}-${hash(`${from}:${t.id}:${t.picture}`)}.webp`, { kind, id: t.id });
		} catch {
			// It doesn't answer now, so what is here from it stays.
			unknown.add(kind);
		}
	}
	for (const name of ready)
		if (!wanted.has(name) && !unknown.has(kindOf(name))) {
			ready.delete(name);
			await rm(join(folder, name), { force: true });
		}
	const todo = shuffle([...wanted].filter(([name]) => !ready.has(name) && (skipped.get(name) ?? 0) < Date.now()));
	let failed: string[] = [];
	const work = async (quick: boolean) => {
		while (todo.length && failed.length < 10 && (quick ? ready.size < DRAWN : postersOn())) {
			const [name, { kind, id }] = todo.pop()!;
			try {
				await copy(kind, id, name);
				failed = [];
			} catch (error) {
				if (error instanceof Error && 'full' in error) throw error;
				failed.push(name);
				skipped.set(name, Date.now() + SKIP);
			}
			if (!quick) await pause(250);
		}
	};
	const first = await Promise.allSettled([1, 2, 3, 4].map(() => work(true)));
	for (const one of first) if (one.status === 'rejected') throw one.reason;
	await work(false);
	// So many in a row is not about those posters, so they get another chance the next time.
	if (failed.length >= 10) for (const name of failed) skipped.delete(name);
}

/** Every hour: new titles come in, and what isn't there any more goes. */
export async function keepPosters() {
	if (postersOn()) await freshPosters();
	else if (!running) clear();
}
export function turnPosters(on: boolean) {
	setSetting('posters', on ? '1' : '');
	// One that is under way began with how it was before.
	const before = running;
	if (!on) clear();
	else if (!before) void freshPosters();
	void before?.then(keepPosters).catch(() => {});
}

// ---- Drawing from them.

function shuffle<T>(list: T[]): T[] {
	for (let i = list.length - 1; i > 0; i--) {
		const j = randomInt(i + 1);
		[list[i], list[j]] = [list[j], list[i]];
	}
	return list;
}

/** Where each address of the last hour leads. */
const drawn = new Map<string, { name: string; until: number }>();
const HOUR = 3_600_000;
/** Everyone in these seconds gets the same ones, so nobody gets through a library quickly by asking again and again. */
const SAME = 10_000;
let last: { at: number; wall: string[] } | null = null;

/** Random posters, or null when there aren't enough. Only for the sign-in page and its preview. */
export function drawPosters(): string[] | null {
	const on = libraryOn();
	const names = [...ready].filter((name) => on[kindOf(name)]);
	if (names.length < FEWEST) return null;
	const now = Date.now();
	if (last && now - last.at < SAME) return last.wall;
	for (const [address, { until }] of drawn) {
		if (until > now) break;
		drawn.delete(address);
	}
	const picked = shuffle(names).slice(0, DRAWN).map((name) => {
		const address = token().slice(0, 22);
		drawn.set(address, { name, until: now + HOUR });
		return `/wall/${address}`;
	});
	// A small library comes round again, and as far from itself as it can.
	const wall = Array.from({ length: DRAWN }, (_, i) => picked[i % picked.length]);
	last = { at: now, wall };
	return wall;
}
export const signInPosters = () => (postersOn() ? drawPosters() : null);

export async function drawnPoster(address: string): Promise<Buffer | null> {
	const one = drawn.get(address);
	if (!one || one.until < Date.now() || !ready.has(one.name)) return null;
	return readFile(join(folder, one.name)).catch(() => null);
}

/** For someone who is about to turn it on: the first ones, without waiting for the rest. */
export async function tryPosters(): Promise<string[] | null> {
	const work = freshPosters();
	const until = Date.now() + 20_000;
	let done = false;
	void work.then(() => (done = true));
	while (!done && ready.size < DRAWN && Date.now() < until) await pause(100);
	return drawPosters();
}
