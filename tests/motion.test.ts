import { expect, it } from 'vitest';
import { motionOf, readMotion, USUAL, written } from '#lib/motion.ts';
import { guidsOf } from '#lib/server/services/plex.ts';

it('takes three whole numbers within their range, and nothing else', () => {
	expect(motionOf(['-20', '45', '300'])).toEqual({ angle: -20, depth: 45, speed: 300 });
	for (const bad of [['21', '0', '100'], ['0', '-1', '100'], ['0', '46', '100'], ['0', '0', '19'], ['0', '0', '301'], ['1.5', '0', '100'], ['', '0', '100'], ['0;color:red', '0', '100'], ['0', '0'], ['0', '0', '100', '1'], [0, 0, 100]]) expect(motionOf(bad), String(bad)).toBeNull();
	expect(readMotion('posters', '')).toBe(USUAL.posters);
	expect(readMotion('drawn', 'nonsense here now')).toBe(USUAL.drawn);
	expect(readMotion('drawn', written({ angle: 4, depth: 0, speed: 20 }))).toEqual({ angle: 4, depth: 0, speed: 20 });
});

it('reads the number of a title that one of Plex’s old agents matched', () => {
	expect(guidsOf({ guid: 'com.plexapp.agents.themoviedb://4321?lang=en' })).toBe('tmdb://4321');
	expect(guidsOf({ guid: 'com.plexapp.agents.imdb://tt7654321?lang=en' })).toBe('imdb://tt7654321');
	expect(guidsOf({ guid: 'com.plexapp.agents.thetvdb://8765?lang=en' })).toBe('tvdb://8765');
	expect(guidsOf({ guid: 'com.plexapp.agents.themoviedb://4321?lang=en', Guid: [{ id: 'tmdb://7' }, { id: 'imdb://tt7' }] })).toBe('tmdb://7 imdb://tt7');
	for (const guid of [undefined, 'plex://movie/0123456789abcdef01234567', 'local://12', 'com.plexapp.agents.none://abc123', 'com.plexapp.agents.imdb://4321', 'com.plexapp.agents.themoviedb://tt5?lang=en']) expect(guidsOf({ guid }), guid).toBe('');
});
