import type { RequestEvent } from '@sveltejs/kit';
import { isPublicName } from './services/http.js';
import { publicAddress } from './services/places.js';

/**
 * Who is asking, as far as that can be known. Behind a proxy every visit comes from the proxy, which says in a header
 * who it was for. Someone who reaches the proxy directly can make that up, so nothing may rest on this alone.
 */
function visitor({ request, getClientAddress }: Pick<RequestEvent, 'request' | 'getClientAddress'>): string {
	const said = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',').at(-1);
	const address = said?.trim().slice(0, 45) || getClientAddress();
	// One connection has a whole range of the longer addresses.
	return address.includes(':') && !address.includes('.') ? address.split(':').slice(0, 4).join(':') : address;
}

/** The same as in web/ports.ts. */
const OWN_HTTPS = Boolean(process.env.CERT_DIR?.trim()) || process.env.SELF_SIGNED?.trim().toLowerCase() === 'true';

/**
 * Counts what visitors who aren't signed in can start, for things that cost another service something. Each visitor has
 * a limit, so one of them can't use up everyone's, and all of them together have one too.
 */
export function limiter(each: number, all: number, window: number) {
	const recent: { who: string; at: number }[] = [];
	return (event: Pick<RequestEvent, 'request' | 'getClientAddress'>, now = Date.now()): boolean => {
		while (recent.length && now - recent[0].at >= window) recent.shift();
		const who = visitor(event);
		if (recent.length >= all || recent.filter((r) => r.who === who).length >= each) return false;
		recent.push({ who, at: now });
		return true;
	};
}

/**
 * Whether someone is on the home network. Any address on the internet in what the proxy says is enough for no, so
 * making up a home address next to it doesn't help. When the site has a public name or address and nothing says who is
 * asking, that is a no as well: Docker can hide where a visitor comes from. The same goes for a site that does HTTPS
 * itself, because without a proxy only the visitor says it.
 */
export function atHome({ request, getClientAddress, url }: Pick<RequestEvent, 'request' | 'getClientAddress' | 'url'>): boolean {
	const said = ['cf-connecting-ip', 'x-real-ip', 'x-forwarded-for'].flatMap((name) => request.headers.get(name)?.split(',') ?? []);
	if ((!said.length || OWN_HTTPS) && (isPublicName(url.hostname) || publicAddress(url.hostname))) return false;
	return publicAddress(...said, getClientAddress()) === '';
}
