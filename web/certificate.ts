import { createHash, createPrivateKey, generateKeyPairSync, randomBytes, sign, X509Certificate, type KeyObject } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { createSecureContext } from 'node:tls';

export interface Pair { cert: string; key: string; /** Changes when the certificate does. */ id: string; from: string }

const DAY = 86_400_000;
const pairOf = (cert: string, key: string, from: string): Pair => ({ cert, key, from, id: createHash('sha256').update(cert).update(key).digest('hex') });

/** What certbot, SWAG, acme.sh, Kubernetes and most guides call the two files. */
const NAMES = [['fullchain.pem', 'privkey.pem'], ['fullchain.cer', 'privkey.key'], ['tls.crt', 'tls.key'], ['cert.pem', 'key.pem'], ['cert.pem', 'privkey.pem'], ['cert.crt', 'cert.key'], ['server.crt', 'server.key']];

/** Says what is wrong with a file in words for the log. */
function read(folder: string, name: string): string {
	const file = join(folder, name);
	try {
		return readFileSync(file, 'utf8');
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === 'ENOENT' && lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${name} is a link to a file outside that folder, which the container can't see. Copy the files there, or mount the folder they are really in.`);
		if (code === 'EACCES' || code === 'EPERM') throw new Error(`${name} can't be read. Let the user the container runs as (${process.getuid?.()}:${process.getgid?.()}) read it.`);
		throw error;
	}
}

/** The certificate and key in a folder. Throws what is wrong with them. */
export function suppliedPair(folder: string): Pair {
	let files: string[];
	try {
		files = readdirSync(folder);
	} catch (error) {
		throw new Error((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'There is no such folder in the container. Is it mounted?' : `The folder can't be read. Let the user the container runs as (${process.getuid?.()}:${process.getgid?.()}) read it.`);
	}
	const has = (name: string) => files.includes(name);
	const [cert, key] =
		NAMES.find((n) => n.every(has)) ??
		files.toSorted().flatMap((name) => /^(.+)\.(crt|cer|pem)$/i.test(name) ? [[name, `${name.replace(/\.[^.]+$/, '')}.key`]] : []).find((n) => has(n[1])) ??
		[];
	if (!cert) throw new Error(`It needs a certificate and its key, such as fullchain.pem and privkey.pem, or NAME.crt and NAME.key.${files.length ? '' : ' The folder is empty.'}`);
	const pair = pairOf(read(folder, cert), read(folder, key), join(folder, cert));
	let private_: KeyObject, own: X509Certificate;
	try {
		private_ = createPrivateKey(pair.key);
	} catch {
		throw new Error(`${key} isn't a private key that can be used. It has to be in PEM format, without a password.`);
	}
	try {
		own = new X509Certificate(pair.cert);
	} catch {
		throw new Error(`${cert} isn't a certificate in PEM format.`);
	}
	if (!own.checkPrivateKey(private_)) throw new Error(`${cert} and ${key} don't belong together.`);
	try {
		// Also reads the rest of the chain, which the check above doesn't.
		createSecureContext({ cert: pair.cert, key: pair.key });
	} catch (error) {
		throw new Error(`${cert} can't be used, maybe because it isn't complete: ${error instanceof Error ? error.message : error}.`);
	}
	return pair;
}

export const endsIn = (cert: string) => (Date.parse(new X509Certificate(cert).validTo) - Date.now()) / DAY;

// ---- A certificate of our own. Node can sign, but has nothing that writes certificates, so this puts the few fields together (X.509, in DER).

function der(tag: number, ...parts: Buffer[]): Buffer {
	const body = Buffer.concat(parts);
	const size = body.length < 128 ? [body.length] : body.length < 256 ? [0x81, body.length] : [0x82, body.length >> 8, body.length & 255];
	return Buffer.concat([Buffer.from([tag, ...size]), body]);
}
const list = (...parts: Buffer[]) => der(0x30, ...parts);
const id = (hex: string) => der(0x06, Buffer.from(hex, 'hex'));
const bits = (body: Buffer) => der(0x03, Buffer.from([0]), body);
/** GeneralizedTime from 2050 on, as the standard wants. Before that, two digits for the year. */
const time = (at: number) => {
	const said = new Date(at).toISOString().replace(/[-:T]|\.\d+/g, '');
	return said >= '2050' ? der(0x18, Buffer.from(said)) : der(0x17, Buffer.from(said.slice(2)));
};
const TRUE = der(0x01, Buffer.from([255]));
const ECDSA_SHA256 = list(id('2a8648ce3d040302'));

const addressBytes = (ip: string): Buffer => {
	if (isIP(ip) === 4) return Buffer.from(ip.split('.').map(Number));
	const [head, tail] = ip.split('::').map((half) => half.split(':').filter(Boolean));
	const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] : head;
	return Buffer.from(groups.map((g) => g.padStart(4, '0')).join(''), 'hex');
};

/** Browsers take at most 825 days from a certificate that someone trusts by hand. */
const LASTS = 820;

export function makeCertificate(host: string, now = Date.now()): { cert: string; key: string } {
	const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
	const name = (common: string) => list(der(0x31, list(id('550403'), der(0x0c, Buffer.from(common)))));
	const serial = randomBytes(16);
	serial[0] = (serial[0] & 0x3f) | 0x40;
	const hosts = [...new Set([host, 'localhost', '127.0.0.1'])].map((h) => (isIP(h) ? der(0x87, addressBytes(h)) : der(0x82, Buffer.from(h))));
	const extension = (oid: string, value: Buffer, critical = false) => list(id(oid), ...(critical ? [TRUE] : []), der(0x04, value));
	const common = name('Arrhouse (self-signed)');
	const body = list(
		der(0xa0, der(0x02, Buffer.from([2]))),
		der(0x02, serial),
		ECDSA_SHA256,
		common,
		list(time(now - DAY), time(now + LASTS * DAY)),
		common,
		publicKey.export({ type: 'spki', format: 'der' }),
		der(0xa3, list(
			extension('551d13', list(), true),
			extension('551d0f', der(0x03, Buffer.from([7, 0x80])), true),
			extension('551d25', list(id('2b06010505070301'))),
			extension('551d11', list(...hosts))
		))
	);
	const whole = list(body, ECDSA_SHA256, bits(sign('sha256', body, privateKey)));
	return { cert: `-----BEGIN CERTIFICATE-----\n${whole.toString('base64').replace(/.{64}(?=.)/g, '$&\n')}\n-----END CERTIFICATE-----\n`, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string };
}

/** The certificate the site made for itself. It is kept, so browsers that trust it go on doing so after an update, until the address changes or it is about to end. */
export function ownPair(folder: string, host: string): Pair {
	const at = join(folder, 'self-signed.pem');
	try {
		const saved = readFileSync(at, 'utf8');
		const own = new X509Certificate(saved);
		const key = createPrivateKey(saved);
		const fits = isIP(host) ? own.checkIP(host) : own.checkHost(host);
		if (fits && endsIn(saved) > 30 && own.checkPrivateKey(key)) return pairOf(saved, saved, at);
	} catch {
		// Not made yet, or damaged.
	}
	const { cert, key } = makeCertificate(host);
	mkdirSync(folder, { recursive: true, mode: 0o700 });
	// One file, renamed into place, so the certificate and its key can't end up apart.
	writeFileSync(`${at}.new`, cert + key, { mode: 0o600 });
	renameSync(`${at}.new`, at);
	return pairOf(cert + key, cert + key, at);
}
