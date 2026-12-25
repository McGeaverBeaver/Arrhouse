import * as client from 'openid-client';
import { getSecret } from './db.js';
import { getJson, join, ServiceError } from './services/http.js';
import { oidcSettings } from './settings.js';

export interface Person {
	id: string;
	name: string;
	email: string;
	groups: string[];
}

/** authentik did not answer. The sign-in itself was not refused. */
export class Unavailable extends Error {}

let cached: { id: string; config: client.Configuration; at: number } | null = null;

export const oidcReady = () => {
	const s = oidcSettings();
	return Boolean(s.issuer && s.clientId);
};

/**
 * The provider's own spelling of its address. authentik's ends with a slash and others don't, and it has to match
 * exactly. Whatever part of it was pasted, the provider has to call itself that.
 */
export async function issuerAt(typed: string): Promise<string> {
	const base = typed.replace(/\/\.well-known\/openid-configuration$/, '').replace(/\/+$/, '');
	const nothing = 'Something answered, but not a sign-in provider. Copy the issuer address from the provider’s own page.';
	const { issuer } = await getJson<{ issuer?: string }>(join(base, '/.well-known/openid-configuration'), {}).catch((error) => {
		throw error instanceof ServiceError && error.status ? new ServiceError(nothing, error.status) : error;
	});
	if (typeof issuer !== 'string') throw new ServiceError(nothing);
	if (issuer.replace(/\/+$/, '') !== base) throw new ServiceError(`The provider calls itself ${issuer}. Enter that address.`);
	return issuer;
}

let looking: { id: string; work: Promise<client.Configuration> } | null = null;

async function config(maxAge = 3_600_000): Promise<client.Configuration> {
	const s = oidcSettings();
	const secret = getSecret('oidc');
	const id = [s.issuer, s.clientId, secret].join('\n');
	if (cached?.id === id && Date.now() - cached.at < maxAge) return cached.config;
	// Visitors who arrive together share one question.
	if (looking?.id === id) return looking.work;
	const issuer = new URL(s.issuer);
	const work = client.discovery(issuer, s.clientId, undefined, secret ? client.ClientSecretPost(secret) : client.None(), {
		timeout: 10,
		execute: issuer.protocol === 'http:' ? [client.allowInsecureRequests] : []
	});
	const mine = { id, work };
	looking = mine;
	try {
		const found = await work;
		cached = { id, config: found, at: Date.now() };
		return found;
	} finally {
		if (looking === mine) looking = null;
	}
}

/** Gives up after this many milliseconds. */
const within = <T>(ms: number, work: Promise<T>): Promise<T> => {
	let timer: NodeJS.Timeout;
	return Promise.race([work, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Unavailable('authentik did not answer in time')), ms)))]).finally(() => clearTimeout(timer));
};

/** Where authentik's own pages are, for the policy on the page that asks it something. */
export const oidcOrigins = () => {
	const at = [oidcSettings().issuer, cached?.config.serverMetadata().authorization_endpoint].filter((a) => a && URL.canParse(a));
	return [...new Set(at.map((a) => new URL(a!).origin))];
};

/**
 * "fresh" asks for another account. "quiet" lets authentik only answer, never show a page. "quick" is for when nobody
 * asked for authentik: then it has to answer promptly, or something else is shown.
 */
export async function startSignIn(redirectUri: string, options: { fresh?: boolean; quiet?: boolean; quick?: boolean }) {
	const verifier = client.randomPKCECodeVerifier();
	const state = client.randomState();
	const nonce = client.randomNonce();
	// Asking authentik first means an outage gets our own message instead of a broken page.
	// The quiet question finds out by itself, and skips that to be fast.
	const cfg = await within(options.quick || options.quiet ? 1500 : 10_000, config(options.quiet ? undefined : options.quick ? 60_000 : 0));
	const scopes = cfg.serverMetadata().scopes_supported;
	// Some providers refuse a scope they don't know, and some only send groups when asked.
	const scope = ['openid', 'profile', 'email', ...(scopes?.includes('groups') ? ['groups'] : []), ...(!scopes || scopes.includes('offline_access') ? ['offline_access'] : [])].join(' ');
	const url = client.buildAuthorizationUrl(cfg, {
		redirect_uri: redirectUri,
		scope,
		code_challenge: await client.calculatePKCECodeChallenge(verifier),
		code_challenge_method: 'S256',
		state,
		nonce,
		...(options.quiet ? { prompt: 'none' } : options.fresh ? { prompt: 'login' } : {})
	});
	return { url: url.href, verifier, state, nonce };
}

async function person(cfg: client.Configuration, accessToken: string, subject: string): Promise<Person> {
	const info = await client.fetchUserInfo(cfg, accessToken, subject);
	return {
		id: info.sub,
		name: String(info.name || info.preferred_username || info.email || 'Someone'),
		email: String(info.email ?? '').toLowerCase(),
		groups: Array.isArray(info.groups) ? info.groups.map(String) : []
	};
}

export async function finishSignIn(url: URL, checks: { verifier: string; state: string; nonce: string }) {
	const cfg = await config();
	const tokens = await client.authorizationCodeGrant(cfg, url, {
		pkceCodeVerifier: checks.verifier,
		expectedState: checks.state,
		expectedNonce: checks.nonce,
		idTokenExpected: true
	});
	return { person: await person(cfg, tokens.access_token, tokens.claims()!.sub), refreshToken: tokens.refresh_token ?? null };
}

/**
 * Asks authentik who this person is now. Returns null when authentik refuses (the account was
 * disabled or access was removed), and throws Unavailable when it can't be reached.
 * A refresh token works only once, so `keep` gets the next one before anything else can go wrong.
 */
export async function recheck(refreshToken: string, subject: string, keep: (next: string) => void): Promise<Person | null> {
	try {
		const cfg = await config();
		const tokens = await client.refreshTokenGrant(cfg, refreshToken);
		if (tokens.refresh_token) keep(tokens.refresh_token);
		return await person(cfg, tokens.access_token, subject);
	} catch (error) {
		// Only this answer is about the person. Others, such as a wrong client secret, are setup faults.
		if (error instanceof client.ResponseBodyError && error.error === 'invalid_grant') return null;
		throw new Unavailable('authentik did not answer', { cause: error });
	}
}
