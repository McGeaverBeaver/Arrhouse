import { LIMITS, written, type BrowseFilters, type GenreDefaults, type Option } from '#lib/browse.ts';
import type { SessionUser } from '#lib/types.ts';
import { readBrowse } from './browse.js';
import { db } from './db.js';
import { historyReady } from './services/history.js';
import { genresOf } from './services/seerr.js';

/**
 * What a genre shows a person before they touch a filter. Only a plain link to a genre uses it. It leads to the same
 * page with the filters in the address, so everything there can be seen and changed like any other filter.
 */
const KINDS = ['movie', 'tv'] as const;
const read = (query: string | URLSearchParams) => readBrowse(new URL(`http://x/?${query}`), 'popular');
/** The filters that make sense for every genre. */
function only(f: BrowseFilters): string {
	const plain = read(`kind=${f.kind}`);
	const { sort, young, still, where, skip, studio, channel, score } = f;
	const query = written({ ...plain, sort, young, still, where, skip, studio, channel, score: [score[0], LIMITS.score[1]] });
	return query === `kind=${f.kind}` ? '' : query;
}

export function genreDefaults(user: SessionUser): GenreDefaults {
	const { genre_defaults: text = '' } = (db.prepare('SELECT genre_defaults FROM users WHERE id = ?').get(user.id) as { genre_defaults: string } | undefined) ?? {};
	const saved = (text ? JSON.parse(text) : {}) as Partial<GenreDefaults>;
	return { movie: only(read(`kind=movie&${saved.movie ?? ''}`)), tv: only(read(`kind=tv&${saved.tv ?? ''}`)) };
}

/** From the form: every field begins with the kind it is for. */
export function saveGenreDefaults(data: FormData, user: SessionUser): { ok: boolean; message: string } {
	if (user.kind === 'local') return { ok: false, message: 'Sign in with your own account for that.' };
	const off = data.has('off');
	const saved = Object.fromEntries(KINDS.map((kind) => {
		const q = new URLSearchParams([...data].flatMap(([k, v]) => (k.startsWith(`${kind}.`) && typeof v === 'string' ? [[k.slice(kind.length + 1), v]] : [])));
		q.set('kind', kind);
		return [kind, off ? '' : only(read(q))];
	})) as GenreDefaults;
	const text = saved.movie || saved.tv ? JSON.stringify(saved) : '';
	if (text.length > 10_000) return { ok: false, message: 'That’s too many filters.' };
	db.prepare('UPDATE users SET genre_defaults = ? WHERE id = ?').run(text, user.id);
	return { ok: true, message: off ? 'Turned off.' : 'Saved.' };
}

/** The same genres with this person's defaults, or nothing when they have none for this kind. */
export function withDefaults(f: BrowseFilters, user: SessionUser): string {
	const mine = f.kind !== 'all' && f.genre.length ? genreDefaults(user)[f.kind] : '';
	if (!mine) return '';
	// A genre that was pressed is wanted, whatever is left out otherwise.
	const d = read(mine);
	const wanted = written({ ...d, genre: f.genre, mix: f.mix, skip: d.skip.filter((g) => !f.genre.includes(g)) });
	// When that was all there is, the page is the same as without defaults, and would lead to itself.
	return wanted === written({ ...read(`kind=${f.kind}`), genre: f.genre, mix: f.mix }) ? '' : wanted;
}
/** A link to one or more genres and nothing else. */
export const isPlain = (url: URL) => [...url.searchParams.keys()].every((k) => ['kind', 'genre', 'mix'].includes(k)) && url.searchParams.has('genre');

export interface DefaultsForm { filters: Record<'movie' | 'tv', BrowseFilters>; genres: Record<'movie' | 'tv', Option[]>; /** Whether anything keeps what people watched. */ history: boolean; on: boolean }
export async function defaultsForm(user: SessionUser): Promise<DefaultsForm> {
	const mine = genreDefaults(user);
	const lists = await Promise.all(KINDS.map((kind) => genresOf(kind).then((l) => l.map((g) => ({ value: String(g.id), label: g.name })), () => [])));
	return { filters: { movie: read(mine.movie || 'kind=movie'), tv: read(mine.tv || 'kind=tv') }, genres: { movie: lists[0], tv: lists[1] }, history: historyReady(), on: !!(mine.movie || mine.tv) };
}
