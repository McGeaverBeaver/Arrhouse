import { expect, it } from 'vitest';
import { isAnothers, likely, type Expected } from '../src/lib/server/services/release-names.ts';

const show: Expected = { titles: ['Tin Whistle', 'Blikken Fluit'], year: 2023, episodes: [{ season: 1, episode: 2, title: 'The Silver Key' }] };
const film: Expected = { titles: ['The Harp Maker'], year: 2025, episodes: [] };

it.each([
	['Tin.Whistle.and.the.Harbour.S01E02.1080p.AMZN.WEB-DL.DUAL.DDP5.1.H.264-GRP', true],
	['Tin.Whistle.and.the.Harbour.2023.S01E02.1080p.HMAX.WEB-DL.MULTi.DDP5.1.Atmos.H.265-GRP', true],
	['Tin Whistle and the Harbour’s Song S01E02 The Silver Key 1080p WEB-DL', true],
	['The.Tin.Whistle.S01E02.The.Silver.Key.with.Audio.Description.1080p', false],
	['Blikken.Fluit.S01E02.720p.HDTV', false]
])('takes %s for the right one', (name, longer) => expect(likely(name, show)).toMatchObject({ longer }));

it.each([
	['another episode', 'Tin.Whistle.and.the.Harbour.S01E03.1080p.WEB-DL'],
	['another season', 'Tin.Whistle.and.the.Harbour.S02E02.1080p.WEB-DL'],
	['two episodes', 'Tin.Whistle.and.the.Harbour.S01E02E03.1080p.WEB-DL'],
	['a range', 'Tin.Whistle.and.the.Harbour.S01E02-03.1080p.WEB-DL'],
	['a whole season', 'Tin.Whistle.and.the.Harbour.S01.1080p.WEB-DL'],
	['another year', 'Tin.Whistle.and.the.Harbour.2009.S01E02.1080p.WEB-DL'],
	['another episode name', 'Tin.Whistle.and.the.Harbour.S01E02.The.Lost.Boat.1080p.WEB-DL'],
	['the version of another country', 'Tin.Whistle.US.S01E02.1080p.WEB-DL'],
	['a longer word', 'Tin.Whistlers.S01E02.1080p.WEB-DL'],
	['something else', 'Copper.Canyon.S01E02.1080p.WEB-DL']
])('isn’t sure about %s', (_, name) => expect(likely(name, show)).toBeNull());

it('knows movies by their year', () => {
	expect(likely('The.Harp.Maker.A.Winters.Tale.2025.1080p.BluRay-GRP', film)).toMatchObject({ name: 'harp maker a winters tale', longer: true });
	for (const name of ['The.Harp.Maker.A.Winters.Tale.1080p.BluRay', 'The.Harp.Maker.A.Winters.Tale.1998.1080p', 'The.Harp.Maker.2.2025.1080p', 'The.Harp.Maker.Part.II.2025.1080p']) expect(likely(name, film), name).toBeNull();
	expect(likely('Harbour.2049.The.Return.2017.2160p', { titles: ['Harbour 2049'], year: 2017, episodes: [] })).toMatchObject({ longer: true });
});

it('gives way to something that is really called that', () => {
	const found = likely('Tin.Whistle.The.Harbour.Years.S01E02.1080p', show)!;
	expect(isAnothers(found, 'Tin Whistle: The Harbour Years')).toBe(true);
	expect(isAnothers(found, 'Tin Whistle: The Harbour (2019)')).toBe(true);
	expect(isAnothers(found, 'Tin Whistle (1987)')).toBe(false);
	expect(isAnothers(found, 'Harbour Years')).toBe(false);
});
