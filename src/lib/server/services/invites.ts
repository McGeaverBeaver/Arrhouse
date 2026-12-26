import { randomInt } from 'node:crypto';
import { connection, mediaServer } from './connections.js';
import { join, request, ServiceError } from './http.js';
import * as jellyfin from './jellyfin.js';
import * as plex from './plex.js';
import { plexHeaders, plexTv } from './plextv.js';

/**
 * Lets an admin invite someone without opening Plex or Jellyfin. With Plex, plex.tv sends the invite and the person
 * accepts it with their own account. Jellyfin has no invites, so there it makes the account, with a first password.
 * This site keeps neither.
 */

export interface Shelf { id: string; name: string }
/** `password` only when there is a new account, to pass on once. */
export interface Invited { who: string; shelves: string[]; password?: string }

/** Every library there is, music and photos too. */
export const shelves = (): Promise<Shelf[]> => (mediaServer() === 'jellyfin' ? jellyfin.folders() : plexShelves());

/** Throws a ServiceError that says what is wrong. */
export async function invite(who: string, ids: string[]): Promise<Invited> {
	const all = await shelves();
	const picked = all.filter((s) => ids.includes(s.id));
	if (!picked.length || picked.length !== new Set(ids).size) throw new ServiceError('Those libraries changed. Reload the page and pick them again.');
	const at = picked.map((s) => s.id);
	const password = mediaServer() === 'jellyfin' ? await makeAccount(who, at) : await askPlex(who, at);
	return { who, shelves: picked.map((s) => s.name), ...(password && { password }) };
}

/** Whether nothing came back, so nobody knows if it worked. */
const unclear = (error: unknown) => error instanceof ServiceError && error.status === 0;

// ---- Plex.

/** plex.tv has numbers of its own for the libraries, and wants those. */
async function plexShelves(): Promise<Shelf[]> {
	const { machine } = await plex.sharing(15 * 60_000);
	const xml = await (await request(plexTv(`/api/servers/${encodeURIComponent(machine)}`), { ...plexHeaders(connection('plex')!.key), accept: 'application/xml' })).text();
	return [...xml.matchAll(/<Section\b([^>]*)>/g)].map((m) => plex.attributes(m[1])).filter((s) => s.id && s.title).map((s) => ({ id: s.id, name: s.title }));
}

async function askPlex(who: string, ids: string[]): Promise<undefined> {
	const { machine, list } = await plex.sharing(0);
	if (list.some((s) => s.names.includes(who.toLowerCase()))) throw new ServiceError(`${who} already has access. Change their libraries in Plex.`);
	try {
		await request(plexTv(`/api/servers/${encodeURIComponent(machine)}/shared_servers`), { ...plexHeaders(connection('plex')!.key), 'content-type': 'application/json' }, 15_000, {
			method: 'POST',
			body: JSON.stringify({
				server_id: machine,
				shared_server: { library_section_ids: ids.map(Number), invited_email: who },
				sharing_settings: { allowSync: '0', allowCameraUpload: '0', allowChannels: '0', filterMovies: '', filterTelevision: '', filterMusic: '' }
			})
		});
	} catch (error) {
		if (unclear(error)) throw new ServiceError('Plex didn’t answer. Check in Plex whether the invite went out before you try again.', 0, '', { cause: error });
		const said = error instanceof ServiceError ? reason(error.detail) : '';
		if (said) throw new ServiceError(`Plex said: ${said}`, 0, '', { cause: error });
		throw error;
	}
	plex.askAgain();
}

/** plex.tv answers in XML or JSON, whatever was asked for. */
function reason(detail: string): string {
	const quoted = detail.match(/"message"\s*:\s*("(?:[^"\\]|\\.)*")/)?.[1];
	if (quoted) {
		try {
			return (JSON.parse(quoted) as string).trim().slice(0, 200);
		} catch {
			return '';
		}
	}
	const found = detail.match(/<error\b[^>]*>([^<]+)</)?.[1] ?? detail.match(/<Response\b[^>]*\bstatus="([^"]+)"/)?.[1] ?? '';
	return plex.unescape(found).trim().slice(0, 200);
}

// ---- Jellyfin.

/** Without letters and numbers that look like each other, because somebody may have to type it. */
const SIGNS = 'abcdefghjkmnpqrstuvwxyz23456789';
const newPassword = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => SIGNS[randomInt(SIGNS.length)]).join('')).join('-');

async function makeAccount(name: string, folders: string[]): Promise<string> {
	const c = connection('jellyfin');
	if (!c) throw new ServiceError('Jellyfin is not connected.');
	const send = (path: string, method: string, body?: object) =>
		request(join(c.url, path), { ...jellyfin.asks(c.key), ...(body && { 'content-type': 'application/json' }) }, 15_000, { method, ...(body && { body: JSON.stringify(body) }) });
	// What Jellyfin itself takes as a name.
	if (!/^[\p{L}\p{M}\p{N}\p{Pc} \-'._@+]+$/u.test(name)) throw new ServiceError('Use only letters, numbers, spaces and - \' . _ @ + in the name.');
	if ((await jellyfin.api<jellyfin.Person[]>('/Users')).some((p) => p.Name.toLowerCase() === name.toLowerCase())) throw new ServiceError(`${name} already has an account. Change their libraries in Jellyfin.`);
	const password = newPassword();
	let made: jellyfin.Person;
	try {
		made = (await (await send('/Users/New', 'POST', { Name: name, Password: password })).json()) as jellyfin.Person;
	} catch (error) {
		// An answer that was cut off isn't a ServiceError.
		if (error instanceof ServiceError && !unclear(error)) throw error;
		throw new ServiceError(`Jellyfin didn’t finish its answer. If ${name} is in Jellyfin now, that account sees every library, so delete it there before you try again.`, 0, '', { cause: error });
	} finally {
		jellyfin.lookAgain();
	}
	try {
		// A new account sees every library until this is done.
		await send(`/Users/${encodeURIComponent(made.Id)}/Policy`, 'POST', { ...made.Policy, IsAdministrator: false, EnableAllFolders: false, EnabledFolders: folders });
	} catch (error) {
		const gone = await send(`/Users/${encodeURIComponent(made.Id)}`, 'DELETE').then(() => true, () => false);
		throw new ServiceError(gone ? 'Jellyfin didn’t take the libraries, so no account was made. Try again.' : `Jellyfin made the account, but it sees every library. Change or delete ${name} in Jellyfin.`, 0, '', { cause: error });
	}
	return password;
}
