import type { Found, Peek } from './types.ts';

export const goTo = (kind: string) => (kind === 'show' ? 'Go to the show' : 'Go to the movie');
/** What the preview shows of a title in a row. */
export const fromFound = (c: Found): Peek => ({
	title: c.title, line: c.meta, episode: '', text: c.summary, poster: c.poster, backdrop: c.backdrop,
	href: c.href, more: goTo(c.meta.startsWith('Show') ? 'show' : 'movie'), status: c.status, play: c.play, request: c.request
});
