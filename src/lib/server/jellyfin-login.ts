import { hash, token } from './crypto.js';
import { sameServer, type ServerPerson } from './server-login.js';
import { connection } from './services/connections.js';
import { getJson, join, request, ServiceError } from './services/http.js';
import { asks, machine, personAt, type Person } from './services/jellyfin.js';
import { isJellyfinId } from './services/linked.js';

/**
 * Signing in with Jellyfin, by name and password or with Quick Connect. Jellyfin itself checks the password, also when
 * it gets its accounts from LDAP. It passes through here once: it isn't kept, and it is in no log. The session that
 * Jellyfin starts for it is ended right away, because all that is needed is who it was.
 */

/**
 * Which server is connected. Its number is no secret, so anyone could set up another one that says the same. That is
 * why the address and the key count too: after a change of those, the owner has to switch this on again.
 */
export async function whose(maxAge: number): Promise<string> {
	const c = connection('jellyfin');
	return `${await machine(maxAge === 0)} ${c ? hash(`${c.url} ${c.key}`).slice(0, 32) : ''}`;
}

/** Everyone with an account on the server that isn't turned off. */
export const mayEnter = async (account: string): Promise<boolean> => {
	const person = await personAt(account);
	return person !== null && person.Policy?.IsDisabled !== true;
};

/** What came of it. "away" is for an account that may only be used at home. */
export type Outcome = { person: ServerPerson } | { why: 'wrong' | 'off' | 'away' };

async function post<T>(path: string, headers: Record<string, string>, body?: object): Promise<T> {
	const c = connection('jellyfin');
	if (!c) throw new ServiceError('Jellyfin is not connected.');
	const response = await request(join(c.url, path), { ...headers, 'content-type': 'application/json' }, 15_000, { method: 'POST', body: body && JSON.stringify(body) });
	const text = await response.text();
	return (text ? JSON.parse(text) : undefined) as T;
}

interface Entered { User?: Person; AccessToken?: string }
async function enter(path: string, body: object, atHome: boolean): Promise<Outcome> {
	// The password only ever goes to the server that the owner switched this on for.
	await sameServer(60_000);
	// A name of its own for each try. With the same one, Jellyfin would end somebody else's.
	const device = `arrhouse-${token().slice(0, 16)}`;
	let answer: Entered;
	try {
		answer = await post<Entered>(path, asks('', device), body);
	} catch (error) {
		if (error instanceof ServiceError && error.status === 401) return { why: 'wrong' };
		// Turned off, locked after too many wrong passwords, or outside of the hours that were set for it.
		if (error instanceof ServiceError && error.status === 403) return { why: 'off' };
		throw error;
	}
	const { User: user, AccessToken: access } = answer;
	if (access) await post('/Sessions/Logout', asks(access, device)).catch((error) => console.error('A session in Jellyfin could not be ended:', error instanceof Error ? error.message : error));
	if (!user || !isJellyfinId(user.Id)) throw new Error('Jellyfin did not say who signed in.');
	if (user.Policy?.IsDisabled) return { why: 'off' };
	if (user.Policy?.EnableRemoteAccess === false && !atHome) return { why: 'away' };
	return { person: { id: user.Id, name: user.Name, email: '' } };
}

export const withPassword = (name: string, password: string, atHome: boolean) => enter('/Users/AuthenticateByName', { Username: name, Pw: password }, atHome);

// ---- Quick Connect: a code to type in Jellyfin, where someone is signed in already.

export const quickOn = async (): Promise<boolean> => {
	const c = connection('jellyfin');
	return c !== null && (await getJson<boolean>(join(c.url, '/QuickConnect/Enabled'), asks(), 4000).catch(() => false)) === true;
};

export async function startQuick(): Promise<{ code: string; secret: string }> {
	await sameServer(60_000);
	const { Code: code, Secret: secret } = await post<{ Code?: string; Secret?: string }>('/QuickConnect/Initiate', asks());
	if (!code || !secret) throw new Error('Jellyfin gave no code.');
	return { code, secret };
}

/** Null while nobody has typed the code yet. "wrong" once it is too old. */
export async function finishQuick(secret: string, atHome: boolean): Promise<Outcome | null> {
	const c = connection('jellyfin');
	if (!c) throw new ServiceError('Jellyfin is not connected.');
	await sameServer(60_000);
	const state = await getJson<{ Authenticated?: boolean }>(join(c.url, '/QuickConnect/Connect', { secret }), asks()).catch((error) => {
		if (error instanceof ServiceError && error.status === 404) return null;
		throw error;
	});
	if (!state) return { why: 'wrong' };
	return state.Authenticated ? enter('/Users/AuthenticateWithQuickConnect', { Secret: secret }, atHome) : null;
}
