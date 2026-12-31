import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const freePort = () =>
	new Promise<number>((done) => {
		const s = createServer().listen(0, '127.0.0.1', () => {
			const { port } = s.address() as { port: number };
			s.close(() => done(port));
		});
	});

/** Runs the built app the way the container does. */
export class App {
	log = '';
	url = '';
	private child?: ChildProcess;
	constructor(readonly env: Record<string, string>, readonly config = mkdtempSync(join(tmpdir(), 'home-'))) {}

	async start(extra: Record<string, string> = {}, port?: number): Promise<this> {
		const own = port ?? Number(this.url.split(':')[2]);
		port = own || (await freePort());
		this.url = `http://127.0.0.1:${port}`;
		this.log = '';
		this.child = spawn('node', ['build'], {
			env: { PATH: process.env.PATH, NODE_ENV: 'production', TZ: 'America/New_York', HOST: '127.0.0.1', PORT: String(port), ORIGIN: this.url, BODY_SIZE_LIMIT: '25M', CONFIG_DIR: this.config, GITHUB_API_URL: 'http://127.0.0.1:9', IMDB_FILES_URL: 'http://127.0.0.1:9', TMDB_FILES_URL: 'http://127.0.0.1:9', TEST_PACE: '0.01', ...this.env, ...extra }
		});
		for (const s of [this.child.stdout!, this.child.stderr!]) s.on('data', (d) => (this.log += d));
		for (let i = 0; i < 100; i++) {
			if (this.child.exitCode !== null) {
				// Another test took the port first, and its site would answer here.
				if (own || !this.log.includes('EADDRINUSE')) break;
				this.url = '';
				return this.start(extra);
			}
			if (this.log.includes('Listening on') && (await fetch(this.url + '/health').then((r) => r.ok, () => false))) return this;
			await new Promise((r) => setTimeout(r, 100));
		}
		throw new Error('The app did not start:\n' + this.log);
	}
	async stop() {
		const child = this.child!;
		if (child.exitCode !== null) return;
		child.kill('SIGKILL');
		await new Promise((done) => child.once('exit', done));
	}
	/** What it uses at the moment, in MB. Linux only. */
	memory = () => Number(readFileSync(`/proc/${this.child!.pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)![1]) / 1024;
	code() {
		return [...this.log.matchAll(/(?:[A-Z0-9]{4}-){3}[A-Z0-9]{4}/g)].at(-1)?.[0] ?? '';
	}
}

/** A small browser: keeps cookies and follows redirects. */
export class Visitor {
	cookies = new Map<string, string>();
	hops: string[] = [];
	/** As the proxy in front of the site would say it. */
	address = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 256)).join('.')}`;
	constructor(readonly base: string) {}

	async go(path: string, init: RequestInit = {}): Promise<{ status: number; url: string; html: string; headers: Headers }> {
		let url = new URL(path, this.base);
		this.hops = [];
		for (let i = 0; i < 12; i++) {
			const own = url.origin === this.base;
			const response = await fetch(url, {
				...init, redirect: 'manual',
				headers: { accept: 'text/html', ...(own ? { origin: this.base, 'cf-connecting-ip': this.address, cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } : {}), ...init.headers }
			});
			if (own)
				for (const c of response.headers.getSetCookie()) {
					const [, name, value] = c.match(/^([^=]+)=([^;]*)/)!;
					if (/max-age=0/i.test(c)) this.cookies.delete(name);
					else this.cookies.set(name, decodeURIComponent(value));
				}
			const to = response.headers.get('location');
			if (!to || response.status < 300 || response.status > 399) return { status: response.status, url: url.href.replace(this.base, ''), html: await response.text(), headers: response.headers };
			url = new URL(to, url);
			this.hops.push(url.href);
			init = {};
		}
		throw new Error('Redirect loop: ' + this.hops.join(' > '));
	}
	post(path: string, fields: Record<string, string | Blob | string[]>) {
		const body = new FormData();
		for (const [k, v] of Object.entries(fields)) for (const one of Array.isArray(v) ? v : [v]) body.append(k, one);
		return this.go(path, { method: 'POST', body });
	}
}

/** Without the parts that begin with `from` and end with `to`. Cut by position, because CodeQL takes a regex for a poor filter against bad HTML. */
function without(html: string, from: string, to: string, put = ''): string {
	const kept: string[] = [];
	let at = 0;
	for (;;) {
		const start = html.indexOf(from, at);
		if (start < 0) return kept.join(put) + (kept.length ? put : '') + html.slice(at);
		kept.push(html.slice(at, start));
		const end = html.indexOf(to, start + from.length);
		if (end < 0) return kept.join(put);
		at = end + to.length;
	}
}
/** What a page shows: our own HTML without its scripts and comments. */
export const visible = (html: string) => without(without(html, '<script', '</script>'), '<!--', '-->');
/** Whether these words are on a page, for someone to read. Give the name of an app, not its address. */
export const shows = (html: string, words: string) => wordsOf(html, ' ').includes(words);
/** Only the words of it, with `put` in place of each tag. */
export const wordsOf = (html: string, put = '') => without(visible(html), '<', '>', put);
