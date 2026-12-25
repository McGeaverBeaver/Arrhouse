import dns from 'node:dns/promises';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import { parentPort } from 'node:worker_threads';
import { answer, begin, comeAs } from './world.ts';

/** Runs the app itself for one visitor, in a thread that has no way out: every question is answered by world.ts. */

net.Socket.prototype.connect = function (this: net.Socket) {
	return this.destroy(new Error('The demo has no network'));
} as typeof net.Socket.prototype.connect;
dns.lookup = (async () => {
	throw new Error('The demo has no network');
}) as unknown as typeof dns.lookup;
syncBuiltinESMExports();

let open = 0;
let quiet = Date.now();
globalThis.fetch = (async (input, init) => {
	open++;
	try {
		return await answer(input as string | URL | Request, init);
	} finally {
		open--;
		quiet = Date.now();
	}
}) as typeof fetch;

parentPort!.on('message', (m: { begin?: true; as?: string }) => {
	if (m.begin) begin();
	if (m.as) comeAs(m.as);
	parentPort!.postMessage('heard');
});

const { server } = (await import(new URL('../build/index.js', import.meta.url).href)) as { server: net.Server };
if (!server.listening) await new Promise((done) => server.once('listening', done));
// The app asks every service something when it starts. After that its pages are complete.
const look = setInterval(() => {
	if (open || Date.now() - quiet < 60) return;
	clearInterval(look);
	parentPort!.postMessage('ready');
}, 20);
