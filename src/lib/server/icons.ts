import type { Native, Tile } from '#lib/types.ts';
import { db } from './db.js';
import { imageType } from './logo.js';
import { isPublicHost } from './services/http.js';
import { allTiles, setSeems } from './tiles.js';

/** The icons on the Apps page. They are fetched by this server and kept, so a browser never has to ask the other site. */
interface Saved { tile_id: number; uploaded: number; asked: string; bytes: Uint8Array | null; at: number }

export const MAX_ICON = 1_000_000;
/** Big enough to fill a tile on a sharp screen. */
const GOOD = 96;
const DAY = 86_400_000;

// ---- Reading pictures.

/** Goes by the contents, like the logo, and also knows the .ico files of older sites. */
export const iconType = (bytes: Uint8Array): string | null =>
	imageType(bytes) ?? (bytes.length > 22 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0 ? 'image/x-icon' : null);

/** The width in pixels. A drawing, or a picture that doesn't say, counts as big enough. */
export function iconWidth(bytes: Uint8Array): number {
	const b = Buffer.from(bytes);
	const type = iconType(b);
	if (type === 'image/png' && b.length > 24) return b.readUInt32BE(16);
	if (type === 'image/x-icon') return Math.max(...Array.from({ length: Math.min(b.readUInt16LE(4), 20) }, (_, i) => (6 + i * 16 < b.length ? b[6 + i * 16] || 256 : 0)), 0);
	return 512;
}

// ---- Finding them.

class Elsewhere extends Error {}
const AGENT = 'Mozilla/5.0 (compatible; icon fetcher)';

/**
 * Follows redirects only while they stay on the same site. An app behind a sign-in page sends us to
 * another one, and that page's icon would be the wrong one.
 */
async function get(start: URL, limit: number, accept: string): Promise<{ url: URL; bytes: Buffer; html: boolean } | null> {
	let url = start;
	for (let i = 0; i < 6; i++) {
		const response = await fetch(url, { redirect: 'manual', headers: { accept, 'user-agent': AGENT }, signal: AbortSignal.timeout(5000) });
		const to = response.headers.get('location');
		if (response.status >= 300 && response.status < 400 && to) {
			void response.body?.cancel();
			const next = new URL(to, url);
			if (next.hostname !== start.hostname || !/^https?:$/.test(next.protocol)) throw new Elsewhere();
			url = next;
			continue;
		}
		if (!response.ok || !response.body) return void response.body?.cancel(), null;
		const parts: Uint8Array[] = [];
		let size = 0;
		for await (const part of response.body) {
			parts.push(part);
			if ((size += part.length) > limit) return null;
		}
		return { url, bytes: Buffer.concat(parts), html: /html/.test(response.headers.get('content-type') ?? '') };
	}
	return null;
}

/** The & comes last, or &amp;quot; would be read twice. */
const plain = (s: string) => s.replace(/&#x2F;/gi, '/').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const attribute = (tag: string, name: string) => plain(tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(1).find((v) => v !== undefined) ?? '');
const largest = (sizes: string) => Math.max(0, ...sizes.split(/\s+/).map((s) => parseInt(s) || 0));

interface Candidate { url: URL; rank: number }

/** The icons a page names, the ones meant for a home screen first, because those are large and made to fill a square. */
export function iconsIn(html: string, base: URL): { icons: Candidate[]; manifest: URL | null } {
	// A tag ends before the next one starts. Without that, a page of unfinished tags would take minutes to read.
	const icons: Candidate[] = [];
	let manifest: URL | null = null;
	const from = URL.parse(attribute(html.match(/<base\s[^<>]*>/i)?.[0] ?? '', 'href'), base) ?? base;
	let left = 300;
	for (const [tag] of html.matchAll(/<link\s[^<>]*>/gi)) {
		if (!left--) break;
		const rel = attribute(tag, 'rel').toLowerCase().split(/\s+/);
		const href = attribute(tag, 'href');
		const url = href && !href.startsWith('data:') ? URL.parse(href, from) : null;
		if (!url) continue;
		if (rel.includes('manifest')) manifest = url;
		else if (rel.some((r) => r.startsWith('apple-touch-icon'))) icons.push({ url, rank: 2000 + largest(attribute(tag, 'sizes')) });
		else if (rel.includes('icon')) icons.push({ url, rank: /svg/i.test(attribute(tag, 'type') + url.pathname) ? 900 : largest(attribute(tag, 'sizes')) });
	}
	return { icons, manifest };
}

function iconsInManifest(text: string, base: URL): Candidate[] {
	try {
		const { icons = [] } = JSON.parse(text) as { icons?: { src?: string; sizes?: string; purpose?: string }[] };
		return icons.slice(0, 100).flatMap((i) => {
			const url = i.src && !i.src.startsWith('data:') ? URL.parse(i.src, base) : null;
			// The ones for a round mask have wide edges, and the one-colour ones can't be seen on a dark page.
			return url && !(i.purpose && !/any/.test(i.purpose)) ? [{ url, rank: 1000 + Math.min(512, largest(i.sizes ?? '')) }] : [];
		});
	} catch {
		return [];
	}
}

export type Found = { bytes: Buffer; message: '' } | { bytes: null; message: string };

/** Reads an app's page and the description it gives of itself as an installed app. */
async function readSite(address: string) {
	const start = new URL(address);
	const seen = { walled: false, reached: false };
	const ask = async (url: URL, limit: number, accept: string) => {
		// The site itself was entered by an admin. Anything it points to has to be on the same site or on the internet.
		if (!/^https?:$/.test(url.protocol) || (url.hostname !== start.hostname && !isPublicHost(url))) return null;
		try {
			const answer = await get(url, limit, accept);
			seen.reached = true;
			return answer;
		} catch (error) {
			if (error instanceof Elsewhere) seen.walled = seen.reached = true;
			return null;
		}
	};
	const page = await ask(start, 3_000_000, 'text/html,image/*;q=0.9');
	const html = page?.html ? page.bytes.toString('utf8') : '';
	const links = page?.html ? iconsIn(html, page.url) : { icons: [], manifest: null };
	const manifest = links.manifest && (await ask(links.manifest, 200_000, 'application/manifest+json,application/json'));
	return { start, seen, ask, page, html, links, manifest };
}

export async function findIcon(address: string): Promise<Found> {
	const { start, seen, ask, page, links, manifest } = await readSite(address);
	if (page && !page.html && iconType(page.bytes) && page.bytes.length <= MAX_ICON) return { bytes: page.bytes, message: '' };
	const usual = ['/apple-touch-icon.png', '/favicon.svg', '/favicon.ico'].map((p) => ({ url: new URL(p, start), rank: -1 }));
	const list = [...links.icons, ...(manifest ? iconsInManifest(manifest.bytes.toString('utf8'), manifest.url) : []), ...usual]
		.sort((a, b) => b.rank - a.rank)
		.filter((c, i, all) => all.findIndex((o) => o.url.href === c.url.href) === i);

	let best: { bytes: Buffer; width: number } | null = null;
	for (const { url } of seen.reached ? list.slice(0, 8) : []) {
		const bytes = (await ask(url, MAX_ICON, 'image/*'))?.bytes;
		if (!bytes || !iconType(bytes)) continue;
		const width = iconWidth(bytes);
		if (!best || width > best.width) best = { bytes, width };
		if (width >= GOOD) break;
	}
	if (best) return { bytes: best.bytes, message: '' };
	return {
		bytes: null,
		message: !seen.reached ? 'The site didn’t answer, so it shows a letter for now.' : seen.walled ? 'The site is behind a sign-in page, so its icon can’t be read. Add a picture, or its address inside your network.' : 'The site has no icon we can use. You can add a picture.'
	};
}

// ---- Knowing which app it is.

const KNOWN: [RegExp, Native][] = [
	[/\bimmich\b/i, 'immich'],
	[/\bnextcloud\b/i, 'nextcloud'],
	[/\bhome ?assistant\b/i, 'homeassistant'],
	[/\b(vaultwarden|bitwarden)\b/i, 'bitwarden'],
	// Many other apps have Plex in their name.
	[/^(plex|app\.plex\.tv)$/im, 'plex']
];

/** The known app behind an address: by what the site calls itself, or else by the name and address an admin gave it. */
export async function recognize(tile: Pick<Tile, 'name' | 'url'>): Promise<Native | ''> {
	const { html, manifest } = await readSite(tile.url);
	let own: { name?: unknown; short_name?: unknown } = {};
	try {
		own = JSON.parse(manifest?.bytes.toString('utf8') ?? '{}') ?? {};
	} catch {
		// It has none that can be read.
	}
	const says = [own.name, own.short_name, html.match(/<title[^<>]*>([^<]{0,200})/i)?.[1]?.trim(), tile.name.trim(), new URL(tile.url).hostname].join('\n');
	return KNOWN.find(([name]) => name.test(says))?.[1] ?? '';
}

// ---- Keeping them.

const row = (id: number) => db.prepare('SELECT * FROM icons WHERE tile_id = ?').get(id) as unknown as Saved | undefined;
const put = (id: number, uploaded: boolean, asked: string, bytes: Uint8Array | null) =>
	db.prepare(
		`INSERT INTO icons (tile_id, uploaded, asked, bytes, at) VALUES (?, ?, ?, ?, ?)
		 ON CONFLICT (tile_id) DO UPDATE SET uploaded = excluded.uploaded, asked = excluded.asked, bytes = excluded.bytes, at = excluded.at`
	).run(id, Number(uploaded), asked, bytes, Date.now());

export const uploadIcon = (id: number, bytes: Uint8Array) => void put(id, true, '', bytes);
export const forgetIcon = (id: number) => void db.prepare('DELETE FROM icons WHERE tile_id = ?').run(id);
export const readIcon = (id: number) => row(id)?.bytes ?? null;

/** Looks again when the address changed or it has been a while. Returns what an admin should know, or nothing. */
export async function refreshIcon(tile: Pick<Tile, 'id' | 'url' | 'iconFrom'>, always = false): Promise<string> {
	const asked = tile.iconFrom || tile.url;
	const old = row(tile.id);
	if (old?.uploaded) return '';
	const same = old?.asked === asked;
	if (same && !always && Date.now() - old.at < (old.bytes ? 7 * DAY : DAY)) return '';
	const { bytes, message } = await findIcon(asked).catch(() => ({ bytes: null, message: '' }));
	// It may have been changed or removed while we were looking.
	const now = allTiles().find((t) => t.id === tile.id);
	if (!now || (now.iconFrom || now.url) !== asked || row(tile.id)?.uploaded) return '';
	// A site that is down for a moment keeps the icon it had.
	put(tile.id, false, asked, bytes ?? (same ? old.bytes : null));
	return bytes ? '' : message;
}

const lookedAt = new Map<number, { url: string; at: number }>();

export async function refreshSeems(tile: Pick<Tile, 'id' | 'name' | 'url' | 'seems'>, always = false) {
	const last = lookedAt.get(tile.id);
	if (!always && last?.url === tile.url && Date.now() - last.at < DAY) return;
	lookedAt.set(tile.id, { url: tile.url, at: Date.now() });
	const seems = await recognize(tile).catch(() => '' as const);
	// A site that is down for a moment stays what it was.
	if (seems) setSeems(tile, seems);
}

export async function refreshIcons() {
	for (const tile of allTiles()) {
		await refreshIcon(tile);
		await refreshSeems(tile);
	}
}
