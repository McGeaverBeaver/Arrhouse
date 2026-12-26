import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as createSecure, type Server as SecureServer } from 'node:https';
import type { AddressInfo, Socket } from 'node:net';
import { join, resolve } from 'node:path';
import { endsIn, ownPair, suppliedPair, type Pair } from './certificate.ts';

/**
 * Where the site can be reached. The app listens on one port by itself (build/index.js). This chooses that port, and lets
 * the same app answer on others: 3000, which was the port until 1.0.4, and 443 when there is a certificate.
 */

const HOST = process.env.HOST || '0.0.0.0';
/** What every install up to 1.0.4 used. Reverse proxies and port mappings still point at it. */
const OLD = 3000;
const CERT_DIR = process.env.CERT_DIR?.trim() ?? '';
const SELF_SIGNED = process.env.SELF_SIGNED?.trim().toLowerCase() === 'true';
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 443);
const LOOK_EVERY = Number(process.env.CERT_CHECK_SECONDS || 300) * 1000;
const why = (error: unknown) => (error instanceof Error ? error.message : String(error));

const opened = (server: Server | SecureServer, port: number) =>
	new Promise<string>((done) => {
		server.once('error', (error: NodeJS.ErrnoException) => done(error.code ?? 'ERROR'));
		server.listen(port, HOST, () => done(''));
	});
const REASONS: Record<string, string> = { EACCES: 'this container may not use ports below 1024, as is usual with host networking', EADDRINUSE: 'something else uses it' };
const reason = (code: string) => REASONS[code] ?? code;

/** The port for the app itself. Someone who sets PORT gets that one and no other. */
export async function choosePort(): Promise<void> {
	if (process.env.PORT || process.env.SOCKET_PATH) return;
	const probe = createServer();
	const failed = await opened(probe, 80);
	if (!failed) await new Promise((done) => probe.close(done));
	else console.warn(`Port 80 can't be used, because ${reason(failed)}. The site is at port ${OLD} instead. To choose another, set PORT.`);
	process.env.PORT = failed ? String(OLD) : '80';
	alsoOld = !failed;
}
let alsoOld = false;

/** Headers that a reverse proxy adds. */
const PROXIED = ['x-forwarded-proto', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'cf-connecting-ip', 'forwarded', 'via'];

/** Opens the other ports for the app that `main` belongs to. */
export async function openPorts(main: Server): Promise<void> {
	const extras: (Server | SecureServer)[] = [];
	/** Connections that haven't asked for anything yet. Node doesn't count these as idle, so they would keep the container from stopping. */
	const silent = new Map<string, Socket>();
	const nameOf = (socket: Socket) => `${socket.localPort} ${socket.remoteAddress} ${socket.remotePort}`;
	const watch = (server: Server | SecureServer) =>
		server.on('connection', (socket: Socket) => {
			const name = nameOf(socket);
			silent.set(name, socket);
			socket.on('close', () => silent.delete(name));
		});
	watch(main);
	main.on('request', (req: IncomingMessage) => silent.delete(nameOf(req.socket)));
	let leaving = false;
	const answer = (server: Server | SecureServer) =>
		watch(server).on('request', (req: IncomingMessage, res: ServerResponse) => {
			res.on('close', () => leaving && server.closeIdleConnections());
			main.emit('request', req, res);
		});

	if (alsoOld) {
		const old = createServer();
		answer(old);
		// Not worth a word when it is taken: nobody was told about it.
		if (!(await opened(old, OLD))) extras.push(old);
	}
	if (CERT_DIR || SELF_SIGNED) await openSecure();

	const leave = () => {
		if (leaving) return;
		leaving = true;
		for (const socket of silent.values()) socket.destroy();
		for (const server of extras) {
			server.close();
			setTimeout(() => server.closeAllConnections(), 30_000).unref();
		}
	};
	process.on('SIGTERM', leave);
	process.on('SIGINT', leave);

	async function openSecure() {
		const origin = URL.parse(process.env.ORIGIN ?? '');
		const host = origin?.hostname.replace(/^\[|\]$/g, '') || 'localhost';
		let said = '';
		/** The same problem is said once, not every few minutes. */
		const say = (problem: string) => {
			if (problem && problem !== said) console.error(problem);
			said = problem;
		};
		let current: Pair | undefined;
		/** Whether that one is from CERT_DIR. */
		let supplied = false;
		// Someone who never finishes connecting doesn't keep a place for long.
		const secure = createSecure({ handshakeTimeout: 10_000 });
		// Nothing stands in front of this port, so what a visitor says about their own address is made up.
		secure.on('request', (req: IncomingMessage) => {
			for (const name of PROXIED) delete req.headers[name];
		});
		answer(secure);
		let isOpen = false;

		const look = async () => {
			let pair: Pair | undefined;
			let problem = '';
			let own = false;
			if (CERT_DIR) {
				try {
					pair = suppliedPair(CERT_DIR);
				} catch (error) {
					problem = `The certificate in CERT_DIR (${CERT_DIR}) can't be used. ${why(error)}`;
				}
			}
			// A new one that is half written or wrong doesn't replace one that works.
			if (!pair && supplied) return say(`${problem} The one from before stays in use.`);
			if (!pair && SELF_SIGNED) {
				try {
					pair = ownPair(join(resolve(process.env.CONFIG_DIR || '/config'), 'tls'), host);
					own = true;
					if (problem) problem += ' Until it can, the site uses a self-signed one.';
				} catch (error) {
					problem = `${problem} A self-signed certificate could not be made: ${why(error)}`.trim();
				}
			}
			if (!pair) return say(`${problem} HTTPS is off until that is fixed. HTTP still works.`);
			say(problem);
			if (pair.id === current?.id) return;
			secure.setSecureContext({ cert: pair.cert, key: pair.key });
			const renewed = current !== undefined;
			current = pair;
			supplied = !own;
			const days = Math.floor(endsIn(pair.cert));
			const which = own ? 'a self-signed certificate. Browsers warn about it' : `the certificate ${pair.from}`;
			if (!isOpen) {
				const failed = await opened(secure, HTTPS_PORT);
				if (failed) {
					current = undefined;
					supplied = false;
					return say(`HTTPS can't use port ${HTTPS_PORT}, because ${reason(failed)}. HTTP still works. To choose another port, set HTTPS_PORT.`);
				}
				isOpen = true;
				extras.push(secure);
			}
			console.log(`${renewed ? 'Changed to' : `HTTPS is on, at port ${(secure.address() as AddressInfo).port}, with`} ${which}.`);
			if (!renewed && origin?.protocol !== 'https:') console.warn(`ORIGIN is ${process.env.ORIGIN}. Signing in only works at that address, so change it to the one that starts with https://.`);
			if (days < 0) console.error('That certificate has expired. Browsers refuse it.');
			else if (days < 14) console.warn(`That certificate ends in ${days} days.`);
		};
		await look();
		setInterval(() => void look(), LOOK_EVERY).unref();

		if (origin?.protocol !== 'https:') return;
		// Whoever comes over plain HTTP goes on to HTTPS. Not at the old port, and not what a reverse proxy sends: that has HTTPS already, and would come back here forever.
		const app = main.listeners('request') as ((req: IncomingMessage, res: ServerResponse) => void)[];
		const direct = (req: IncomingMessage) => req.socket.server === main;
		main.removeAllListeners('request');
		main.on('request', (req: IncomingMessage, res: ServerResponse) => {
			const reading = req.method === 'GET' || req.method === 'HEAD';
			if (isOpen && direct(req) && reading && req.url?.startsWith('/') && req.url !== '/health' && !PROXIED.some((name) => req.headers[name]) && !/(?:^|;\s*)to-https=1/.test(req.headers.cookie ?? '')) {
				// The cookie is for a proxy that doesn't say it is one: coming back at once with it gets the page, not another round.
				res.writeHead(307, { location: origin.origin + req.url, 'cache-control': 'no-store', 'set-cookie': 'to-https=1; Path=/; Max-Age=10; HttpOnly; SameSite=Lax' }).end();
				return;
			}
			for (const listener of app) listener.call(main, req, res);
		});
	}
}
