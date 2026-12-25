import type { Cookies } from '@sveltejs/kit';
import { decrypt, encrypt } from './crypto.js';

/** Small sealed notes carried between two pages during sign-in. */
export function putNote(cookies: Cookies, secure: boolean, name: string, value: object, minutes: number) {
	cookies.set(name, encrypt(JSON.stringify({ ...value, until: Date.now() + minutes * 60_000 })), {
		path: '/auth', httpOnly: true, secure, sameSite: 'lax', maxAge: minutes * 60
	});
}

export function takeNote<T>(cookies: Cookies, secure: boolean, name: string, keep = false): T | null {
	const sealed = cookies.get(name);
	if (!sealed) return null;
	if (!keep) cookies.delete(name, { path: '/auth', httpOnly: true, secure, sameSite: 'lax' });
	try {
		const value = JSON.parse(decrypt(sealed));
		return value.until > Date.now() ? value : null;
	} catch {
		return null;
	}
}
