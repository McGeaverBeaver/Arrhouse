import type { Piece } from '#lib/fromplex.ts';
import { connection } from './connections.js';

/**
 * What the streaming test downloads from Plex, to see how fast it comes in. Plex gives its own web app to anyone who
 * asks, without a token, so these files are always there and always big enough. Their names change with every version
 * of Plex, so they are looked up for each test. The browser can't see their size, and is told.
 */
const NAMED = /(?:src|href)="(\/web\/[\w./-]{1,200}\.(?:js|css))"/g;
const MOST = 8;
/** Without a file of this size there's too little to go by. */
const ENOUGH = 300_000;
const LARGEST = 20_000_000;

/** Without addresses, for whoever reads the log. */
function nothing(why: string): Piece[] {
	console.error(`The streaming test can’t measure Plex: ${why}.`);
	return [];
}

/** Names of pictures, as they are in the scripts and styles. Those stay the same size on the way, and a page may show them where it may not download anything else. */
const PICTURED = /static\/[\w@.-]{1,100}\.(?:jpg|png)/g;
const MOST_PICTURES = 20;

/** Milliseconds for finding the pictures. Without them the test still works for most people. */
const LOOKING = 6000;

/** The names in one script or style. Read bit by bit, because they can be large, and never more than `LARGEST`. */
async function namesIn(response: Response): Promise<string[]> {
	const names = new Set<string>();
	const text = new TextDecoder('latin1');
	let read = 0;
	let rest = '';
	// Leaving the loop also ends the download.
	for await (const bytes of response.body ?? []) {
		rest += text.decode(bytes, { stream: true });
		for (const [name] of rest.matchAll(PICTURED)) names.add(name);
		// A name can be cut in two.
		rest = rest.slice(-120);
		read += bytes.length;
		if (read > LARGEST || names.size >= MOST_PICTURES) break;
	}
	return [...names];
}

/** The names change when Plex does, and until then everything stays as it was. */
let known: { page: string; files: Piece[] } | undefined;
/** Tests at the same time share one look. */
let looking: { base: string; files: Promise<Piece[]> } | undefined;

export function plexFiles(): Promise<Piece[]> {
	const base = connection('plex')?.url.replace(/\/+$/, '');
	if (!base) return Promise.resolve([]);
	if (looking?.base === base) return looking.files;
	const mine = { base, files: look(base).finally(() => looking === mine && (looking = undefined)) };
	looking = mine;
	return mine.files;
}

async function look(base: string): Promise<Piece[]> {
	const ask = (path: string, method = 'GET', signal = AbortSignal.timeout(3000)) => fetch(base + path, { method, redirect: 'manual', headers: { 'accept-encoding': 'identity' }, signal });
	try {
		const index = await ask('/web/index.html');
		if (!index.ok) {
			await index.body?.cancel();
			return nothing(`its web app answered with ${index.status}`);
		}
		const page = (await index.text()).slice(0, 100_000);
		if (known?.page === base + page) return known.files;
		/** Whether all of it was found. If Plex was busy for a moment, the next test looks again. */
		let whole = true;
		const sized = async (path: string, signal?: AbortSignal): Promise<Piece> => {
			const response = await ask(path, 'HEAD', signal);
			if (!response.ok && response.status !== 404) whole = false;
			return { path, size: response.ok && !response.headers.has('content-encoding') ? Number(response.headers.get('content-length')) : 0 };
		};
		const paths = [...new Set([...page.matchAll(NAMED)].map((m) => m[1]))].filter((p) => !p.includes('..')).slice(0, MOST);
		const files = await Promise.all(paths.map((p) => sized(p)));
		const pictures: Piece[] = [];
		try {
			const late = AbortSignal.timeout(LOOKING);
			const names = new Set<string>(page.match(PICTURED));
			// One after the other, to keep little in memory.
			for (const { path } of files.filter((f) => f.size > 0 && f.size <= LARGEST)) {
				const response = await ask(path, 'GET', late);
				if (response.ok) for (const name of await namesIn(response)) names.add(name);
				else {
					whole = false;
					await response.body?.cancel();
				}
			}
			pictures.push(...(await Promise.all([...names].filter((n) => !n.includes('..')).slice(0, MOST_PICTURES).map((n) => sized(`/web/${n}`, late)))));
		} catch {
			whole = false;
		}
		const good = [...files.filter((f) => f.size > 10_000), ...pictures.filter((p) => p.size > 0).map((p) => ({ ...p, picture: true }))].filter((f) => f.size <= LARGEST).sort((a, b) => a.size - b.size);
		if (!good.some((f) => f.size >= ENOUGH)) return nothing(`its web app names ${paths.length} files, and ${files.filter((f) => f.size).length} of them say how big they are`);
		if (whole) known = { page: base + page, files: good };
		return good;
	} catch (error) {
		return nothing(error instanceof Error && error.name === 'TimeoutError' ? 'its web app didn’t answer in time' : 'its web app didn’t answer');
	}
}
