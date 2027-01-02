import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { readFile, rename, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { hash, hide, token } from './crypto.js';
import { CONFIG_DIR } from './env.js';
import { error } from '@sveltejs/kit';
import { fetchImage, type SIZES } from './services/media.js';
import { posterOf, type Arr } from './services/arr.js';
import { connection } from './services/connections.js';
import { request } from './services/http.js';
import { whiteLogo } from './logos.js';
import { coverOf } from './services/library.js';
import { gently } from './services/seerr.js';
import { inTurn } from './turns.js';

const folder = join(CONFIG_DIR, 'cache');
mkdirSync(folder, { recursive: true });

/** Anyone who is signed in can ask for pictures of other titles, so all of them together have a limit. */
const MOST = Number(process.env.PICTURE_CACHE_MB || 1000) * 1_000_000;
const BIGGEST = 15_000_000;
let total = 0;
/** Removes pictures nobody asked for lately, and more, the oldest first, when there are too many. */
function tidy() {
	const files = readdirSync(folder).flatMap((name) => {
		const file = join(folder, name);
		const { size, mtimeMs } = statSync(file, { throwIfNoEntry: false }) ?? {};
		return size === undefined ? [] : [{ file, size, at: mtimeMs! }];
	});
	total = files.reduce((sum, f) => sum + f.size, 0);
	const goal = total > MOST ? MOST * 0.8 : MOST;
	for (const f of files.sort((a, b) => a.at - b.at)) {
		if (total <= goal && Date.now() - f.at < 60 * 86_400_000) break;
		rmSync(f.file, { force: true });
		total -= f.size;
	}
}
tidy();

const running = new Map<string, Promise<Buffer>>();

type Kind = keyof typeof SIZES;

/** Plex shrinks each picture once; after that it comes from disk. */
export const cachedImage = (path: string, kind: Kind) => cached(`${kind}:${path}`, () => fetchImage(path, kind));

/**
 * Where the browser gets the photo of someone in the cast. Plex can say that it is anywhere, also inside the house or with a
 * key in the address, so nobody can read it, and nobody can have the server fetch anything else.
 */
export const faceAddress = (path: string) => (path ? `/img/face/${hide(path)}` : '');

const TVDB = process.env.TVDB_IMAGE_URL || 'https://artworks.thetvdb.com';
const TMDB = process.env.TMDB_IMAGE_URL || 'https://image.tmdb.org';
/** Logos are drawn in dark greys, because many of them are white, and they stand on something light. Those of channels stand on a dark card, so they are made white here. */
const TMDB_SIZES = { poster: 'w342', backdrop: 'w1280', wide: 'w780', service: 'w92', face: 'w185', portrait: 'h632', logo: 'w300_filter(duotone,111113,6b6b70)', station: 'w300' };
export type Outside = keyof typeof TMDB_SIZES;
export const isOutside = (kind: string): kind is Outside => Object.hasOwn(TMDB_SIZES, kind);
/** Pictures of titles that aren't in the library, and of people. They come through here so browsers only talk to this site. */
export const outsideImage = (file: string, kind: Outside) =>
	cached(`tmdb:${kind}:${file}`, async () => {
		if (kind === 'station' && unclear.has(file)) throw new Error('That logo says nothing in white');
		const got = await request(new URL(`${TMDB}/t/p/${TMDB_SIZES[kind]}/${file}`), {}, 15_000);
		if (kind !== 'station' || !got.headers.get('content-type')?.startsWith('image/')) return got;
		if (Number(got.headers.get('content-length')) > BIGGEST) throw new Error('That picture is too big');
		const white = await whiteLogo(Buffer.from(await got.arrayBuffer()));
		if (!white) unclear.add(file);
		return new Response(white && new Uint8Array(white), { headers: { 'content-type': white ? 'image/png' : '' } });
	});
/** Logos that can't be recognized in white, so the name of the channel stands there. */
const unclear = new Set<string>();

/** How long a page waits for a cover, and how many may do that at once. A browser has few connections, and whoever wants to go on needs one. */
const [WAIT, WAITING] = [400, 4];
/**
 * The poster of a show that TMDB has none of. Looked up one at a time, and only once a page shows it. That goes on when it takes
 * longer, and then `keep` is 0: the page asks again a little later. Otherwise that is for how many seconds there is none.
 */
export async function coverImage(tmdb: number): Promise<{ image: Buffer | null; keep: number }> {
	const work = findCover(tmdb).catch(() => null);
	let over: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<'late'>((go) => (over = setTimeout(go, looks > WAITING ? 50 : WAIT, 'late')));
	const image = await Promise.race([work, late]).finally(() => clearTimeout(over));
	return image === 'late' ? { image: null, keep: 0 } : { image, keep: Math.max(0, Math.min(3600, Math.floor(((noCover.get(tmdb) ?? 0) - Date.now()) / 1000))) };
}
const findCover = (tmdb: number) =>
	cached(`cover:${tmdb}`, async () => {
		const none = () => new Error('There is no poster of that show');
		if ((noCover.get(tmdb) ?? 0) > Date.now() || looks >= 40) throw none();
		looks++;
		const path = await inTurn('covers', () => gently('covers', () => coverOf(tmdb))).finally(() => looks--);
		if (!path) {
			// Seerr may only have had trouble with a number that it doesn't know.
			noCover.set(tmdb, Date.now() + (path === null ? 3600_000 : 7 * 86_400_000));
			if (noCover.size > 5000) noCover.delete(noCover.keys().next().value!);
			throw none();
		}
		return request(new URL(`${TVDB}/${path}`), {}, 15_000);
	});
const noCover = new Map<number, number>();
/** How many are waited for. */
let looks = 0;

export const guideImage = (url: URL) => cached(`guide:${url.href}`, () => request(url, {}, 15_000));

/** Posters of the Library, from Radarr or Sonarr. `version` changes with the picture. */
export const libraryImage = (arr: Arr, id: number, version: string) => cached(`${arr}:${connection(arr)?.url}:${id}:${version}`, () => posterOf(arr, id));
/** Pictures of shows that aren't in the Library yet. Sonarr finds them at TheTVDB. */
export const tvdbImage = (path: string) => cached(`tvdb:${path}`, () => request(new URL(`${TVDB}/${path}`), {}, 15_000));

/** For pictures that can be of any type. Only real pictures get a type a browser would show. */
export function pictureResponse(bytes: Buffer | null): Response {
	const type = !bytes ? '' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : bytes[0] === 0x89 ? 'image/png' : bytes.subarray(8, 12).toString('latin1') === 'WEBP' ? 'image/webp' : '';
	if (!type) error(502, 'The picture isn’t available right now.');
	return new Response(new Uint8Array(bytes!), { headers: { 'content-type': type, 'cache-control': 'private, max-age=604800' } });
}

async function cached(name: string, load: () => Promise<Response>): Promise<Buffer> {
	const file = join(folder, hash(name));
	try {
		const bytes = await readFile(file);
		// A picture that is still used counts as new again, once a day.
		void stat(file).then((s) => (Date.now() - s.mtimeMs > 86_400_000 ? utimes(file, new Date(), new Date()) : undefined)).catch(() => {});
		return bytes;
	} catch {
		// Not saved yet.
	}
	let work = running.get(file);
	if (!work) {
		work = (async () => {
			const response = await load();
			if (!response.headers.get('content-type')?.startsWith('image/')) throw new Error('Not a picture');
			const parts: Uint8Array[] = [];
			let size = 0;
			for await (const part of response.body ?? []) {
				if ((size += part.length) > BIGGEST) throw new Error('That picture is too big');
				parts.push(part);
			}
			const bytes = Buffer.concat(parts);
			const partial = `${file}.${token().slice(0, 8)}`;
			await writeFile(partial, bytes);
			await rename(partial, file);
			if ((total += size) > MOST) tidy();
			return bytes;
		})().finally(() => running.delete(file));
		running.set(file, work);
	}
	return work;
}
