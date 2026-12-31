import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import type * as Seerr from '../src/lib/server/services/seerr.ts';

/** How long suggestions wait while TMDB or Seerr is down. */
const config = mkdtempSync(join(tmpdir(), 'gently-'));
let seerr: typeof Seerr;
beforeAll(async () => {
	vi.stubEnv('CONFIG_DIR', config);
	seerr = await import('../src/lib/server/services/seerr.ts');
});
afterEach(() => void vi.useRealTimers());
afterAll(() => rmSync(config, { recursive: true, force: true }));

it('waits longer each time, for everyone, and starts afresh once there is an answer', async () => {
	vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
	let [down, asked] = [true, 0];
	const ask = () => seerr.gently('alike', async () => {
		asked++;
		if (down) throw new Error('down');
		return 'answer';
	}).catch(() => 'nothing');
	/** Twenty people for a day, each asking every minute. */
	for (let minute = 0; minute < 24 * 60; minute++) {
		await Promise.all(Array.from({ length: 20 }, ask));
		vi.setSystemTime(Date.now() + 60_000);
	}
	// Those that ask at the very same moment are on their way before the first failure: 20 at a time, about once an hour.
	expect(asked).toBeLessThanOrEqual(20 * 29);
	const waits: number[] = [];
	down = false;
	vi.setSystemTime(Date.now() + 3_600_000);
	expect(await ask()).toBe('answer');
	down = true;
	for (let i = 0; i < 7; i++) {
		while (!seerr.resting('alike')) await ask();
		let minutes = 0;
		for (; seerr.resting('alike'); minutes++) vi.setSystemTime(Date.now() + 60_000);
		waits.push(minutes);
	}
	expect(waits).toEqual([5, 10, 20, 40, 60, 60, 60]);
});

it('passes over a title that got an error for an hour, so the next ones get their turn', async () => {
	vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
	const { saveConnection } = await import('../src/lib/server/services/connections.ts');
	saveConnection('seerr', 'http://192.168.1.10:5055', 'key');
	seerr.forgetSeerr();
	vi.stubGlobal('fetch', async (input: URL) => (/\/movie\/[123]\//.test(String(input)) ? new Response('{}', { status: 500 }) : Response.json({ results: [] })));
	for (const id of [1, 2, 3]) await seerr.titlesLike('movie', id).catch(() => {});
	expect(seerr.resting('alike')).toBe(true);
	// Not asked, so not to blame.
	await seerr.titlesLike('movie', 4).catch(() => {});
	expect([1, 2, 3, 4].map((id) => seerr.isPassedOver('movie', id))).toEqual([true, true, true, false]);
	vi.setSystemTime(Date.now() + 6 * 60_000);
	expect(await seerr.titlesLike('movie', 4)).toEqual([]);
	expect(seerr.isPassedOver('movie', 1)).toBe(true);
	vi.setSystemTime(Date.now() + 3_600_000);
	expect(seerr.isPassedOver('movie', 1)).toBe(false);
	vi.unstubAllGlobals();
});

it('says that it looks for episodes of a show, and for a copy of a movie', () => {
	const words = (type: 'movie' | 'tv', status = 3) => seerr.describe({ id: 1, type, status: 2, seasons: [], media: { tmdbId: 1, status, seasons: [], downloadStatus: [] } } as never).text;
	expect([words('tv'), words('tv', 4), words('movie')]).toEqual(['Approved. Looking for episodes', 'Approved. Looking for episodes', 'Approved. Looking for a copy']);
});
