import { BackupError } from './backup.js';

/** Just enough WebDAV to keep files in one folder, on Nextcloud or anything else that speaks it. */
export interface Dav { /** The folder, without a slash at the end. */ url: string; /** How many of its last parts may be made when they aren't there yet. */ own: number; user: string; password: string }

/** Where Nextcloud keeps someone's files. */
export const nextcloudFolder = (address: string, user: string, path: string) => [`${address.replace(/\/+$/, '')}/remote.php/dav/files/${encodeURIComponent(user)}`, ...parts(path).map(encodeURIComponent)].join('/');
export const parts = (path: string) => path.split('/').map((p) => p.trim()).filter((p) => p && p !== '.' && p !== '..');

async function ask(dav: Dav, method: string, url: string, body?: Buffer, headers: Record<string, string> = {}): Promise<Response> {
	const host = new URL(url).host;
	try {
		return await fetch(url, {
			method, body: body && new Uint8Array(body), signal: AbortSignal.timeout(body ? 120_000 : 20_000),
			// Not followed, so the password is never sent on to another address.
			redirect: 'manual',
			headers: { authorization: `Basic ${Buffer.from(`${dav.user}:${dav.password}`).toString('base64')}`, ...headers }
		});
	} catch (error) {
		throw new BackupError(error instanceof Error && error.name === 'TimeoutError' ? `${host} didn’t answer in time.` : `${host} can’t be reached. Check the address.`, { cause: error });
	}
}

function refused(status: number, host: string): BackupError {
	if (status === 401) return new BackupError(`${host} didn’t accept the username and password. With Nextcloud, use an app password.`);
	if (status === 403) return new BackupError(`${host} doesn’t let this account write there.`);
	if (status === 507) return new BackupError(`There is no room left at ${host}.`);
	if (status >= 300 && status < 400) return new BackupError(`${host} sent us to another page, usually a login page. Use the address that leads straight to it.`);
	if (status === 404 || status === 405 || status === 409) return new BackupError(`There is no such folder at ${host}. Check the address.`);
	return new BackupError(`${host} answered with an error (${status}).`);
}
const good = (response: Response, ...also: number[]) => {
	void response.body?.cancel();
	if (!response.ok && !also.includes(response.status)) throw refused(response.status, new URL(response.url).host);
};

/** The names of the files in the folder. */
async function names(dav: Dav): Promise<string[]> {
	const response = await ask(dav, 'PROPFIND', `${dav.url}/`, Buffer.from('<?xml version="1.0"?><propfind xmlns="DAV:"><prop><resourcetype/></prop></propfind>'), { depth: '1', 'content-type': 'application/xml' });
	if (response.status !== 207) {
		void response.body?.cancel();
		throw response.ok ? new BackupError(`${new URL(dav.url).host} answered, but it isn’t a WebDAV folder. Check the address.`) : refused(response.status, new URL(dav.url).host);
	}
	return [...(await response.text()).matchAll(/<(?:[\w-]+:)?href[^<>]*>([^<]+)</gi)].flatMap(([, href]) => {
		try {
			return decodeURIComponent(href.trim().replace(/\/$/, '').split('/').at(-1)!);
		} catch {
			return [];
		}
	});
}

/** Saves a file, makes sure it arrived, and only then removes the oldest ones that `old` picks. */
export async function saveAt(dav: Dav, name: string, file: Buffer, old: (names: string[]) => string[]) {
	const all = dav.url.split('/');
	// 405 means that the folder is there already.
	for (let i = dav.own - 1; i >= 0; i--) good(await ask(dav, 'MKCOL', `${all.slice(0, all.length - i).join('/')}/`), 405);
	good(await ask(dav, 'PUT', `${dav.url}/${encodeURIComponent(name)}`, file, { 'content-type': 'application/octet-stream' }));
	const there = await names(dav);
	if (!there.includes(name)) throw new BackupError(`${new URL(dav.url).host} took the backup, but it isn’t in the folder.`);
	for (const gone of old(there)) good(await ask(dav, 'DELETE', `${dav.url}/${encodeURIComponent(gone)}`), 404);
}
