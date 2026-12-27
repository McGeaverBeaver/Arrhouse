import https from 'node:https';
import { connect, type TLSSocket } from 'node:tls';
import { setTimeout as pause } from 'node:timers/promises';
import { getSecret, getSetting, setSetting } from '../db.js';
import { connection } from './connections.js';
import { explain, getJson, join, ServiceError } from './http.js';
import { seconds } from './recent.js';

/**
 * How much the whole home is sending over the internet, as counted by OPNsense. This is somebody's firewall, so it does
 * one thing only: read the counters that its own traffic graph uses. That needs one permission, "Reporting: Traffic".
 * Nothing runs in the background. It's asked while somebody has the gauge open, and once for everyone who looks.
 */
const PATH = '/api/diagnostics/traffic/interface';
const EVERY = 29;
const PRESSED = 10;
/** Older than this says nothing about now. */
const OLD = 90;

interface Counters { time: number; sent: Map<string, number>; names: { id: string; name: string }[] }

// ---- OPNsense makes its own certificate. That one is remembered when an admin saves the connection and types the key, and
// from then on the saved key goes to no other. Nothing is sent as long as none is remembered.

/** For an address whose certificate any browser would accept, and for one without HTTPS. */
const PUBLIC = 'public';

/** Opens a line without sending anything yet, so the key can wait until the certificate has been looked at. */
function open(url: URL): Promise<TLSSocket> {
	return new Promise((done, fail) => {
		const host = url.hostname.replace(/^\[|\]$/g, '');
		const socket = connect({ host, port: Number(url.port) || 443, servername: /^[\d.]+$|:/.test(host) ? '' : host, rejectUnauthorized: false, ALPNProtocols: ['http/1.1'] });
		socket.setTimeout(8000, () => socket.destroy(Object.assign(new Error(), { name: 'TimeoutError' })));
		socket.once('secureConnect', () => done(socket)).on('error', (error: NodeJS.ErrnoException) => fail(new ServiceError(explain(error.name === 'TimeoutError' ? error : { cause: error }, url))));
	});
}
const printOf = (socket: TLSSocket) => socket.getPeerCertificate().fingerprint256 ?? '';

/** The certificate to hold on to for an address. */
async function certificateAt(address: string): Promise<string> {
	const url = new URL(address);
	if (url.protocol !== 'https:') return PUBLIC;
	const socket = await open(url);
	const print = socket.authorized ? PUBLIC : printOf(socket);
	socket.destroy();
	return print;
}

async function ask(url: URL, authorization: string, print: string): Promise<unknown> {
	if (!print) throw new ServiceError('Enter the key and secret again, and save.');
	if (print === PUBLIC) return getJson(url, { authorization }, 8000);
	const socket = await open(url);
	if (printOf(socket) !== print) {
		socket.destroy();
		throw new ServiceError('Its certificate has changed. If that was you, enter the key and secret again, and save.');
	}
	const { status, body } = await new Promise<{ status: number; body: string }>((done, fail) => {
		// A socket's own error has its code on itself, and explain() looks for it one level down.
		const no = (error?: Error) => fail(new ServiceError(explain(error?.cause ? error : { cause: error }, url)));
		https.get(url, { createConnection: () => socket, headers: { authorization, accept: 'application/json', connection: 'close' }, signal: AbortSignal.timeout(8000) }, (r) => {
			let body = '';
			r.setEncoding('utf8').on('data', (part: string) => {
				body += part;
				if (body.length > 1_000_000) r.destroy(new Error());
			}).on('end', () => done({ status: r.statusCode ?? 0, body })).on('error', no);
		}).on('error', no);
	});
	if (status !== 200) throw new ServiceError(`It answered with an error (${status}).`, status);
	try {
		return JSON.parse(body);
	} catch {
		throw new ServiceError('Something answered, but not OPNsense. Check the address and port.');
	}
}

async function count(url: string, key: string, print: string): Promise<Counters> {
	const answer = (await ask(join(url, PATH), `Basic ${Buffer.from(key).toString('base64')}`, print).catch((error) => {
		if (error instanceof ServiceError && error.status === 401) throw new ServiceError('It answered, but it did not accept the key and secret.');
		if (error instanceof ServiceError && error.status === 403) throw new ServiceError('The key works, but its user is missing the privilege “Reporting: Traffic”.');
		throw error;
	})) as { time?: unknown; interfaces?: Record<string, Record<string, unknown>> } | null;
	if (!answer?.interfaces || typeof answer.interfaces !== 'object') throw new ServiceError('Something answered, but not OPNsense. Check the address and port.');
	const all = Object.entries(answer.interfaces).filter(([id, i]) => i && /^\w{1,40}$/.test(id) && Number.isFinite(Number(i['bytes transmitted'] ?? NaN)));
	return {
		time: Number(answer.time) || Date.now() / 1000,
		sent: new Map(all.map(([id, i]) => [id, Number(i['bytes transmitted'])])),
		names: all.map(([id, i]) => ({ id, name: String(i.name || id).slice(0, 60) }))
	};
}

// ---- For Settings.

export const interfaces = (): { id: string; name: string }[] => JSON.parse(getSetting('opnsense_interfaces') || '[]');
export const internet = () => ({ speed: getSetting('opnsense_speed'), chosen: getSetting('opnsense_interface'), interfaces: interfaces() });

export async function tryOpnsense(url: string, key: string) {
	// Whatever the address looks like: the saved key only ever goes to the certificate that was accepted with it.
	const saved = key === getSecret('opnsense');
	const { names } = await count(url, key, saved ? getSetting('opnsense_cert') : await certificateAt(url));
	if (!names.length) throw new ServiceError('It answered, but it has no interfaces to count.');
	if (saved && !getSetting('opnsense_interface')) throw new ServiceError('No interface is chosen yet. Save it again.');
	return 'Connected.';
}

/**
 * After saving: remembers the interfaces, and picks the usual one for the internet. Only somebody who `typed` the key can
 * accept another certificate, and it's remembered before the key goes out, so it also stays when the rest fails.
 */
export async function settle(url: string, key: string, typed: boolean): Promise<{ ok: boolean; message: string }> {
	try {
		if (typed) {
			setSetting('opnsense_cert', '');
			setSetting('opnsense_cert', await certificateAt(url));
		}
		const { names } = await count(url, key, getSetting('opnsense_cert'));
		setSetting('opnsense_interfaces', JSON.stringify(names));
		// OPNsense calls the first way out "wan" inside, whatever name somebody gave it.
		if (!names.some((n) => n.id === getSetting('opnsense_interface'))) setSetting('opnsense_interface', names.some((n) => n.id === 'wan') ? 'wan' : '');
		const chosen = names.find((n) => n.id === getSetting('opnsense_interface'));
		return chosen ? { ok: true, message: `Connected. It counts what goes out on ${chosen.name}.` } : { ok: false, message: 'Choose the interface that goes to the internet, and save again.' };
	} catch (error) {
		return { ok: false, message: error instanceof ServiceError ? error.message : 'It answered in a way we did not expect.' };
	}
}
export const unsettle = () => ['cert', 'interfaces', 'interface', 'speed'].forEach((name) => setSetting(`opnsense_${name}`, ''));

// ---- For the gauge.

let last: Counters | null = null;
/** The last two speeds. The higher one counts, because a short pause in the traffic isn't room for a movie. */
let speeds: number[] = [];
let at = 0;
let failed = 0;
let error = '';
let busy: Promise<void> | null = null;

export function forgetInternet() {
	[last, speeds, at, failed, error, busy] = [null, [], 0, 0, '', null];
}
const age = () => Date.now() - at;

async function measure() {
	const c = connection('opnsense')!;
	const way = getSetting('opnsense_interface');
	const look = () => count(c.url, c.key, getSetting('opnsense_cert'));
	const mine = busy;
	let [before, found] = [last, speeds];
	if (!before || age() > seconds(OLD)) {
		[before, found] = [await look(), []];
		await pause(seconds(3));
	}
	const now = await look();
	// Something else was saved while this was on its way.
	if (busy !== mine) return;
	const [from, to] = [before.sent.get(way), now.sent.get(way)];
	if (to === undefined) throw new ServiceError('Its interface for the internet is gone. Choose it again.');
	last = now;
	// The counters start again when the firewall does.
	if (from !== undefined && to >= from && now.time > before.time) speeds = [...found, ((to - from) * 8) / 1000 / (now.time - before.time)].slice(-2);
}

/** Whether there is anything to ask. */
export const counts = () => Boolean(connection('opnsense') && getSetting('opnsense_interface'));

/** Asks again when it's time. A press may do that sooner, but not over and over, whoever presses. */
export async function look(pressed = false) {
	if (!counts()) return;
	if (busy) return busy;
	// After a failure it waits longer each time.
	if (at && age() < seconds(pressed ? PRESSED : EVERY * 2 ** Math.min(failed, 3))) return;
	const mine: Promise<void> = Promise.resolve().then(measure).then(
		() => { if (busy === mine) [failed, error] = [0, '']; },
		(e) => { if (busy === mine) [failed, error, last, speeds] = [failed + 1, e instanceof ServiceError ? e.message : 'It answered in a way we did not expect.', null, []]; }
	).finally(() => { if (busy === mine) [at, busy] = [Date.now(), null]; });
	busy = mine;
	return mine;
}

/** What is known now, in kilobits per second, without asking anything. `total` is 0 when only Plex has a limit. `out` is null as long as nothing was counted. */
export function line(): { total: number; out: number | null; error: string } | null {
	if (!counts()) return null;
	return { total: Number(getSetting('opnsense_speed')) * 1000, out: speeds.length && age() < seconds(OLD) ? Math.max(...speeds) : null, error };
}
