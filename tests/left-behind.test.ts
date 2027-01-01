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
	connections.saveConnection('sonarr', await serve(() => shows), 'key');
	connections.saveConnection('seerr', await serve((method, path) => {
		if (method === 'DELETE') return (deleted.push(path), (asks = asks.filter((r) => !path.endsWith(`/${(r as { id: number }).id}`))), {});
		return path.endsWith('/request') ? { results: asks } : { name: 'Ferry Lane' };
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
beforeEach(() => void (deleted = []));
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
