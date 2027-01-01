import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type * as Connections from '../src/lib/server/services/connections.ts';
import type * as Gone from '../src/lib/server/services/gone.ts';
import type * as Seerr from '../src/lib/server/services/seerr.ts';

/** Requests for titles that were deleted in Sonarr itself. */
const config = mkdtempSync(join(tmpdir(), 'left-'));
let seerr: typeof Seerr;
let gone: typeof Gone;
let servers: Server[] = [];
let shows: { id: number; title: string; tvdbId: number }[] | 'down' = [];
/** When Sonarr was last restarted. The requests are from the first of January 2026. */
let started = '';
let asks: object[] = [];
let deleted: string[] = [];
const serve = async (answer: (method: string, path: string) => unknown) => {
	const server = createServer((req, res) => {
		const body = answer(req.method!, new URL(req.url!, 'http://x').pathname);
		res.writeHead(body === 'down' ? 502 : 200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
	});
	await new Promise<void>((go) => server.listen(0, '127.0.0.1', go));
	servers.push(server);
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};
beforeAll(async () => {
	vi.stubEnv('CONFIG_DIR', config);
	const connections: typeof Connections = await import('../src/lib/server/services/connections.ts');
	seerr = await import('../src/lib/server/services/seerr.ts');
	gone = await import('../src/lib/server/services/gone.ts');
	connections.saveConnection('sonarr', await serve((_, path) => (path.endsWith('/system/status') ? { startTime: started } : shows)), 'key');
	connections.saveConnection('seerr', await serve((method, path) => {
		if (method === 'DELETE') return (deleted.push(path), (asks = asks.filter((r) => !path.endsWith(`/${(r as { id: number }).id}`))), {});
		return path.endsWith('/request') ? { results: asks } : { name: 'Ferry Lane', externalIds: { tvdbId: 400 + Number(path.split('/').at(-1)) } };
	}), 'key');
});
afterAll(() => {
	for (const s of servers) s.close();
	rmSync(config, { recursive: true, force: true });
});
/** `there` is its number in Sonarr by Seerr. */
const ask = (id: number, there: number | null, more: object = {}) => ({
	id, status: 2, type: 'tv', is4k: false, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', requestedBy: { id: 2 }, seasons: [{ seasonNumber: 1, status: 2 }],
	media: { id, tmdbId: 500 + id, tvdbId: 900 + id, status: 3, serviceId: 0, externalServiceId: there }, ...more
});
const show = (id: number, tvdb: number) => ({ id, title: `Show ${id}`, tvdbId: tvdb });
beforeEach(() => void ((deleted = []), (started = '2025-12-01T00:00:00Z')));
/** As the minutes go by. */
async function look(times = 2, sure = 0) {
	await seerr.refreshAfterChange();
	for (let i = 0; i < times; i++) await gone.clearLeftBehind(sure);
	return deleted;
}

it('takes back what Sonarr doesn’t have anymore', async () => {
	asks = [ask(1, 11), ask(2, 12), ask(3, 13, { status: 1 }), ask(4, null)];
	shows = [show(11, 901)];
	// Not at once: it has to be missing for a while.
	expect(await look(3, 60_000)).toEqual([]);
	// What waits for approval, and what never came there, stays.
	expect(await look()).toEqual(['/api/v1/request/2']);
});

it.for([
	['Sonarr doesn’t answer', 'down' as const],
	['Sonarr has nothing, as after a fresh start', []],
	['it’s another Sonarr, with other shows under those numbers', [show(11, 1), show(12, 2), show(13, 3)]],
	['it’s another Sonarr, with none of them', [show(70, 1), show(71, 2)]],
	['more are missing than are there', [show(11, 901)]]
] as [string, typeof shows][])('leaves everything when %s', async ([, now]) => {
	asks = [ask(1, 11), ask(2, 12), ask(3, 13)];
	shows = now;
	expect(await look()).toEqual([]);
});

it('starts over when a title is back in between', async () => {
	asks = [ask(1, 11), ask(2, 12)];
	shows = [show(11, 901)];
	await look(1, 60_000);
	shows = [show(11, 901), show(99, 902)];
	expect(await look()).toEqual([]);
	// Something that was approved just now may still be on its way there.
	shows = [show(11, 901)];
	asks = [ask(1, 11), ask(2, 12, { updatedAt: new Date().toISOString() })];
	expect(await look(3, 60_000)).toEqual([]);
});

it('leaves a request that went to a second Sonarr alone', async () => {
	const second = ask(3, 40);
	second.media.serviceId = 1;
	// Number 4 was really deleted in the first Sonarr. Number 3 is still being looked for by the second one.
	asks = [ask(1, 11), ask(2, 12), second, ask(4, 13)];
	shows = [show(11, 901), show(12, 902)];
	expect(await look()).toEqual(['/api/v1/request/4']);
});
it('doesn’t cancel what a second Sonarr is looking for', async () => {
	const second = ask(3, 40);
	second.media.serviceId = 1;
	asks = [ask(1, 11), second];
	shows = [show(11, 901)];
	await seerr.refreshAfterChange();
	await expect(gone.stop(seerr.allRequests().find((r) => r.id === 3)!)).rejects.toThrow();
});
it('cancels only what it can prove to have stopped', async () => {
	const other = { media: { id: 2, tmdbId: 502, tvdbId: 902, status: 3, serviceId: 1, externalServiceId: 60 } };
	// Approved just now, so Seerr may still be sending it.
	asks = [ask(1, 11), ask(2, 12), ask(5, null, { updatedAt: new Date().toISOString() }), ask(6, null), ask(7, 12, other)];
	shows = [show(11, 901), show(13, 902)];
	await seerr.refreshAfterChange();
	const stop = (id: number) => gone.stop(seerr.allRequests().find((r) => r.id === id)!);
	// It was deleted there, and the other one that is still there says that this is the same Sonarr.
	asks = [ask(1, 11), ask(8, 18)];
	await expect(stop(5)).rejects.toThrow('just now');
	await expect(stop(6)).resolves.toBeUndefined();
	// The same show is here, and the request went to the second Sonarr.
	await expect(stop(7)).rejects.toThrow('somewhere else');
	await seerr.refreshAfterChange();
	await expect(stop(8)).resolves.toBeUndefined();
});

it('leaves the newest requests when an older backup of Sonarr is put back', async () => {
	// Shows 1 to 3 are in the backup. 4 to 6 were approved after it was made, and nobody deleted them.
	started = '2026-02-01T00:00:00Z';
	asks = [...[1, 2, 3].map((n) => ask(n, 10 + n, { status: 5 })), ...[4, 5, 6].map((n) => ask(n, 10 + n))];
	shows = [1, 2, 3].map((n) => show(10 + n, 900 + n));
	expect(await look()).toEqual([]);
});

it('needs something newer there, once Sonarr was restarted', async () => {
	started = '2026-02-01T00:00:00Z';
	asks = [ask(1, 11), ask(2, 12)];
	shows = [show(11, 901)];
	expect(await look()).toEqual([]);
	shows = [show(11, 901), show(14, 77)];
	expect(await look()).toEqual(['/api/v1/request/2']);
});

it('goes by the same rules for single episodes', async () => {
	const { db } = await import('../src/lib/server/db.ts');
	const at = Date.parse('2026-01-01T00:00:00Z');
	/** Show 2 is number 12 in Sonarr. */
	const make = (status: number) => void db.prepare("INSERT INTO episode_requests (user_id, who, tmdb, season, episodes, status, series, ids, made, changed) VALUES ('u', 'Dana', 502, 1, '[{\"number\":1,\"date\":\"\"}]', ?, 12, '[1201]', ?, ?)").run(status, at, at);
	const left = () => db.prepare('SELECT status FROM episode_requests ORDER BY id').all().map((r) => r.status);
	asks = [ask(1, 11)];
	for (const status of [1, 2, 4, 5]) make(status);
	for (const [now, since] of [
		['down', ''], [[], ''], [[show(70, 1), show(71, 2)], ''], [[show(11, 1)], ''], [[show(11, 901), show(40, 902)], ''],
		// An older backup was put back.
		[[show(11, 901)], '2026-02-01T00:00:00Z']
	] as [typeof shows, string][]) {
		shows = now;
		started = since || '2025-12-01T00:00:00Z';
		await look();
		expect(left(), JSON.stringify(now)).toEqual([1, 2, 4, 5]);
	}
	shows = [show(11, 901), show(13, 77)];
	await look(3, 60_000);
	expect(left()).toEqual([1, 2, 4, 5]);
	// What waits for approval stays, and so does what was there once.
	await look();
	expect(left()).toEqual([1, 5]);
});
