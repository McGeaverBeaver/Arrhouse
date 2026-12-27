import { connection } from './connections.js';
import { getJson, join, ServiceError } from './http.js';

/**
 * Whether the Plex server is well, the way its own page about remote access sees it. Plex checks that by itself and keeps
 * the answer, so asking for it makes it do nothing. The account, addresses and ports that come with it stay in here.
 */
export interface Health { healthy: boolean; /** What is wrong, for admins. */ why: string }
interface Account { MyPlex?: { mappingState?: unknown; mappingError?: unknown; signInState?: unknown } }
interface Prefs { MediaContainer?: { Setting?: { id?: unknown; value?: unknown }[] } }

const FRESH = 60_000;
const ERRORS: Record<string, string> = {
	badauth: 'Plex can’t sign in to its account',
	unreachable: 'Plex can’t be reached from outside your network',
	myplexgone: 'Plex can’t reach plex.tv',
	publisherror: 'Plex couldn’t tell plex.tv where it is',
	doublenat: 'There are two routers in a row (double NAT)',
	jumboframes: 'Jumbo frames on the network get in the way'
};
const fine: Health = { healthy: true, why: '' };
const ill = (why: string): Health => ({ healthy: false, why });

let last: { of: string; until: number; health: Promise<Health | null> } | undefined;

/** Null when Plex isn't connected, or doesn't say. */
export function plexHealth(now = Date.now()): Promise<Health | null> {
	const c = connection('plex');
	if (!c) return Promise.resolve(null);
	const of = JSON.stringify(c);
	if (last?.of !== of || now >= last.until) last = { of, until: now + FRESH, health: ask(c.url, c.key) };
	return last.health;
}

async function ask(url: string, key: string): Promise<Health | null> {
	const get = <T>(path: string) => getJson<T>(join(url, path), { 'x-plex-token': key }, 5000);
	const [account, prefs] = await Promise.allSettled([get<Account>('/myplex/account'), get<Prefs>('/:/prefs')]);
	if (account.status === 'rejected') {
		const { status, cause } = account.reason as ServiceError;
		if (status >= 500) return ill(`Plex answers with an error (${status})`);
		// With a cause nothing answered at all. Anything else, such as a key that isn't the owner's, says nothing about Plex.
		return cause && !status ? ill('Plex doesn’t answer') : null;
	}
	const said = account.value?.MyPlex;
	if (typeof said?.mappingState !== 'string') return null;
	const error = typeof said.mappingError === 'string' ? said.mappingError : '';
	const why = error
		? Object.hasOwn(ERRORS, error) ? ERRORS[error] : 'Plex reports a problem with remote access'
		: said.signInState === 'none' || said.signInState === 'invalid' ? 'Plex isn’t signed in to its account'
		: said.mappingState === 'failed' ? 'Plex couldn’t open its port on the router' : '';
	if (!why) return fine;
	// Remote access that is off on purpose is no fault, whatever Plex noted down about it.
	const list = prefs.status === 'fulfilled' ? prefs.value?.MediaContainer?.Setting : undefined;
	const on = Array.isArray(list) ? list.find((s) => s.id === 'PublishServerOnPlexOnlineKey')?.value : undefined;
	return on == null ? null : on === true || on === 1 || on === '1' || on === 'true' ? ill(why) : fine;
}
