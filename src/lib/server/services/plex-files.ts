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

export async function plexFiles(): Promise<Piece[]> {
	const base = connection('plex')?.url.replace(/\/+$/, '');
	if (!base) return [];
	const ask = (path: string, method = 'GET') => fetch(base + path, { method, redirect: 'manual', headers: { 'accept-encoding': 'identity' }, signal: AbortSignal.timeout(3000) });
	try {
		const index = await ask('/web/index.html');
		const page = index.ok ? (await index.text()).slice(0, 100_000) : '';
		if (!index.ok) await index.body?.cancel();
		const paths = [...new Set([...page.matchAll(NAMED)].map((m) => m[1]))].filter((p) => !p.includes('..')).slice(0, MOST);
		const files = await Promise.all(paths.map(async (path): Promise<Piece> => {
			const response = await ask(path, 'HEAD');
			const size = response.ok && !response.headers.has('content-encoding') ? Number(response.headers.get('content-length')) : 0;
			return { path, size };
		}));
		const good = files.filter((f) => f.size > 10_000 && f.size <= LARGEST).sort((a, b) => a.size - b.size);
		return good.some((f) => f.size >= ENOUGH) ? good : [];
	} catch {
		return [];
	}
}
