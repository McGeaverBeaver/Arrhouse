import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { getJson } from '../src/lib/server/services/http.ts';

it('stops reading an answer that never ends', async () => {
	const server = createServer((_, res) => {
		const part = Buffer.alloc(4e6, 'x');
		const more = () => {
			while (!res.destroyed && res.write(part));
			if (!res.destroyed) res.once('drain', more);
		};
		more();
	}).listen(0);
	const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
	await expect(getJson(url, {}, 14_000)).rejects.toThrow('was too long');
	server.closeAllConnections();
	server.close();
});
