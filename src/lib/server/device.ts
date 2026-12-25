import type { Cookies } from '@sveltejs/kit';

/**
 * How someone last signed in on this device, so the next time starts there. It opens nothing.
 * "sent": they were sent to authentik by themselves and haven't come back in. Doing that again could leave someone
 * without an authentik account at the same dead end every time, so they get to choose.
 * "out": they signed out, so nothing signs them in until they press something.
 */
export interface LastWay { way: 'oidc' | 'plex' | 'jellyfin' | null; then: 'in' | 'sent' | 'out' }

const NAME = 'way';

export function lastWay(cookies: Cookies): LastWay {
	const [, way, then] = cookies.get(NAME)?.match(/^(oidc|plex|jellyfin|none)-(in|sent|out)$/) ?? [];
	return { way: way === 'none' || !way ? null : (way as LastWay['way']), then: (then as LastWay['then']) ?? 'in' };
}

export function rememberWay(cookies: Cookies, secure: boolean, way: LastWay['way'], then: LastWay['then']) {
	cookies.set(NAME, `${way ?? 'none'}-${then}`, { path: '/', httpOnly: true, secure, sameSite: 'lax', maxAge: 400 * 86_400 });
}
