import type { Card } from '#lib/types.ts';
import { imageVersion, type Item } from './services/media.js';
import { seasonsRun } from './services/seasons.js';
import { plural, runtime } from './text.js';

const picture = (item: Item, kind: 'poster' | 'backdrop', path: string | null) => (path ? `/img/${item.key}/${kind}?v=${imageVersion(path)}` : '');

/** What the browser gets to know about a title. */
export function toCard(item: Item, note = ''): Card {
	const seasons = item.type === 'show' && seasonsRun(item);
	const length = item.type === 'movie' ? runtime(item.duration) : seasons ? plural(seasons, 'season') : '';
	return {
		key: item.key,
		title: item.title,
		note,
		meta: [item.type === 'movie' ? 'Movie' : 'Show', item.year, item.genre, length].filter(Boolean).join(' · '),
		summary: item.summary,
		poster: picture(item, 'poster', item.thumb),
		backdrop: picture(item, 'backdrop', item.art)
	};
}
