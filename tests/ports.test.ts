import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { request as secure } from 'node:https';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TLSSocket } from 'node:tls';
import { afterEach, expect, test } from 'vitest';
import { makeCertificate, ownPair, suppliedPair } from '../web/certificate.ts';

const folder = () => mkdtempSync(join(tmpdir(), 'arrhouse-ports-'));
const free = () => new Promise<number>((done) => {
	const s = createServer().listen(0, '127.0.0.1', () => {
		const { port } = s.address() as AddressInfo;
		s.close(() => done(port));
	});
});
const put = (at: string, host: string, names = ['fullchain.pem', 'privkey.pem']) => {
	const pair = makeCertificate(host);
	writeFileSync(join(at, names[0]), pair.cert);
	writeFileSync(join(at, names[1]), pair.key);
	return new X509Certificate(pair.cert).fingerprint256;
};

let running: ChildProcess[] = [];
afterEach(() => {
	for (const c of running) c.kill('SIGKILL');
	running = [];
});
async function start(env: Record<string, string>) {
	const [port, tls] = [await free(), await free()];
	const child = spawn('node', ['start.js'], { env: { PATH: process.env.PATH, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port), HTTPS_PORT: String(tls), ORIGIN: `https://localhost:${tls}`, CONFIG_DIR: folder(), CERT_CHECK_SECONDS: '0.2', ...env } });
	running.push(child);
	const site = { port, tls, child, log: '' };
	for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (site.log += d));
	await until(() => /Listening on/.test(site.log) && (!/CERT_DIR|SELF_SIGNED/.test(Object.keys(env).join()) || /HTTPS (is|can)/.test(site.log)), site);
	return site;
}
async function until(ok: () => boolean | Promise<boolean>, site: { log: string }) {
	for (let i = 0; i < 200; i++) {
		if (await ok()) return;
		await new Promise((r) => setTimeout(r, 50));
	}
	throw new Error(`Took too long:\n${site.log}`);
}
const ask = (port: number, path = '/health', headers: Record<string, string> = {}, tls = false, method = 'GET') =>
	new Promise<{ status: number; to?: string; cookie: string; print: string }>((done, failed) => {
		(tls ? secure : request)({ host: '127.0.0.1', port, path, method, headers, agent: false, ...(tls ? { rejectUnauthorized: false, servername: 'localhost' } : {}) }, (r) => {
			const print = tls ? (r.socket as TLSSocket).getPeerCertificate().fingerprint256 : '';
			r.resume().on('end', () => done({ status: r.statusCode!, to: r.headers.location, cookie: String(r.headers['set-cookie'] ?? ''), print }));
		}).on('error', failed).end();
	});

test('without a certificate it is plain HTTP, and nothing is sent on to HTTPS', async () => {
	const site = await start({ ORIGIN: 'https://home.example.com' });
	expect((await ask(site.port)).status).toBe(200);
	expect((await ask(site.port, '/auth/choose')).to ?? '').not.toContain('https://home');
	await expect(ask(site.tls, '/health', {}, true)).rejects.toThrow();
});

test('SELF_SIGNED makes a certificate that is kept', async () => {
	const config = folder();
	const site = await start({ SELF_SIGNED: 'True', CONFIG_DIR: config });
	const first = await ask(site.tls, '/health', {}, true);
	expect(first.status).toBe(200);
	const file = join(config, 'tls/self-signed.pem');
	expect(statSync(file).mode & 0o777).toBe(0o600);
	site.child.kill('SIGTERM');
	const again = await start({ SELF_SIGNED: 'true', CONFIG_DIR: config });
	expect((await ask(again.tls, '/health', {}, true)).print).toBe(first.print);
});

test('it is made for the address people open, and again when that changes', () => {
	const at = folder();
	const one = ownPair(at, 'home.example.com');
	expect(new X509Certificate(one.cert).checkHost('home.example.com')).toBeTruthy();
	expect(ownPair(at, 'home.example.com').id).toBe(one.id);
	for (const ip of ['192.168.1.10', 'fd00::1', '::1']) expect(new X509Certificate(ownPair(at, ip).cert).checkIP(ip)).toBeTruthy();
	writeFileSync(join(at, 'self-signed.pem'), 'broken');
	expect(new X509Certificate(ownPair(at, 'home.example.com').cert).checkHost('home.example.com')).toBeTruthy();
	// About to end.
	const old = makeCertificate('home.example.com', Date.now() - 800 * 86_400_000);
	writeFileSync(join(at, 'self-signed.pem'), old.cert + old.key);
	expect(new Date(new X509Certificate(ownPair(at, 'home.example.com').cert).validTo).getTime()).toBeGreaterThan(Date.now() + 700 * 86_400_000);
});

test('openssl agrees that it is a proper certificate', () => {
	const at = join(folder(), 'c.pem');
	writeFileSync(at, makeCertificate('192.168.1.10').cert);
	const said = spawnSync('openssl', ['verify', '-x509_strict', '-purpose', 'sslserver', '-verify_ip', '192.168.1.10', '-partial_chain', '-trusted', at, at], { encoding: 'utf8' });
	if (said.error) return;
	expect(said.stdout + said.stderr).toMatch(/: OK/);
});

test('a certificate folder wins over SELF_SIGNED, and a renewed one is used without a restart', async () => {
	const certs = folder();
	const one = put(certs, 'localhost');
	const site = await start({ CERT_DIR: certs, SELF_SIGNED: 'true' });
	expect((await ask(site.tls, '/health', {}, true)).print).toBe(one);
	// Half of a renewal doesn't take the site down.
	const next = makeCertificate('localhost');
	writeFileSync(join(certs, 'fullchain.pem'), next.cert);
	await until(() => site.log.includes('don\'t belong together. The one from before stays in use.'), site);
	expect((await ask(site.tls, '/health', {}, true)).print).toBe(one);
	writeFileSync(join(certs, 'privkey.pem'), next.key);
	await until(async () => (await ask(site.tls, '/health', {}, true)).print === new X509Certificate(next.cert).fingerprint256, site);
	expect(site.log.match(/belong together/g)).toHaveLength(1);
});

test('without a usable certificate the site stays up over HTTP, says why, and turns HTTPS on once there is one', async () => {
	const certs = folder();
	const site = await start({ CERT_DIR: certs });
	expect(site.log).toContain('It needs a certificate and its key');
	expect(await ask(site.port, '/auth/choose')).not.toMatchObject({ status: 307, to: expect.stringContaining('https://localhost') });
	const print = put(certs, 'localhost', ['my.site.crt', 'my.site.key']);
	await until(() => site.log.includes('HTTPS is on'), site);
	expect((await ask(site.tls, '/health', {}, true)).print).toBe(print);
});

test('it says what is wrong with a certificate folder', () => {
	const at = folder();
	expect(() => suppliedPair(join(at, 'none'))).toThrow('Is it mounted?');
	symlinkSync('../../archive/privkey1.pem', join(at, 'privkey.pem'));
	symlinkSync('../../archive/fullchain1.pem', join(at, 'fullchain.pem'));
	expect(() => suppliedPair(at)).toThrow('a link to a file outside that folder');
	rmSync(join(at, 'privkey.pem'));
	rmSync(join(at, 'fullchain.pem'));
	put(at, 'a.example.com', ['tls.crt', 'tls.key']);
	expect(suppliedPair(at).from).toBe(join(at, 'tls.crt'));
	writeFileSync(join(at, 'tls.key'), 'nonsense');
	expect(() => suppliedPair(at)).toThrow('isn\'t a private key');
});

test('plain HTTP goes on to HTTPS, but never in circles behind a reverse proxy', async () => {
	const site = await start({ SELF_SIGNED: 'true' });
	const sent = await ask(site.port, '/title/movie/5?a=b');
	expect(sent).toMatchObject({ status: 307, to: `https://localhost:${site.tls}/title/movie/5?a=b` });
	expect((await ask(site.port, '//evil.example')).to).toBe(`https://localhost:${site.tls}//evil.example`);
	const stays = (r: { to?: string }) => expect(r.to ?? '').not.toContain('/title/movie/5');
	for (const name of ['x-forwarded-proto', 'x-real-ip', 'x-forwarded-for', 'cf-connecting-ip']) stays(await ask(site.port, '/title/movie/5', { [name]: name.endsWith('proto') ? 'https' : '192.0.2.1' }));
	// A proxy that says nothing about itself.
	stays(await ask(site.port, '/title/movie/5', { cookie: sent.cookie.split(';')[0] }));
	expect((await ask(site.port)).status).toBe(200);
});

test('an address with http:// is pointed out, and nothing is sent on', async () => {
	const site = await start({ SELF_SIGNED: 'true', ORIGIN: 'http://localhost:8080' });
	await until(() => site.log.includes('change it to the one that starts with https://'), site);
	expect((await ask(site.port, '/title/movie/5')).to ?? '').not.toContain('https:');
	expect((await ask(site.tls, '/health', {}, true)).status).toBe(200);
});

test('it stops when asked, also with a connection left open', async () => {
	const site = await start({ SELF_SIGNED: 'true' });
	await ask(site.tls, '/health', { connection: 'keep-alive' }, true);
	const ended = new Promise((done) => site.child.on('exit', done));
	site.child.kill('SIGTERM');
	await ended;
}, 10_000);
