import type { Found, Peek } from './types.ts';

export const kindOf = (c: Pick<Found, 'meta'>) => (c.meta.startsWith('Show') ? 'show' : 'movie');
export const goTo = (kind: string) => (kind === 'show' ? 'Go to the show' : 'Go to the movie');
/** What the preview shows of a title in a row. */
export const fromFound = (c: Found): Peek => ({
	kind: kindOf(c), title: c.title, line: c.meta, episode: '', text: c.summary, poster: c.poster, backdrop: c.backdrop,
	href: c.href, more: goTo(kindOf(c)), status: c.status, play: c.play, request: c.request, seasons: c.seasons, run: c.run
});
