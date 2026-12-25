import { redirect } from '@sveltejs/kit';
import { lastWay, rememberWay } from '#lib/server/device.ts';
import { limiter } from '#lib/server/limits.ts';
import { putNote } from '#lib/server/flash.ts';
import { settingUp } from '#lib/server/first.ts';
import { oidcReady, startSignIn } from '#lib/server/oidc.ts';
import { startPlexLogin } from '#lib/server/plex-login.ts';
import { accountIdOf, oidcOn, serverOn } from '#lib/server/server-login.ts';
import { mediaServer } from '#lib/server/services/connections.ts';
import { isServerOnly, safePath } from '#lib/server/roles.ts';
import type { RequestHandler } from './$types';

/** Each start asks plex.tv for a code, and anyone on the internet can press that button. */
const mayStart = limiter(20, 100, 5 * 60_000);

/**
 * Starts signing in. "with" says how, "join" adds that way in to the account someone already uses, and "fresh"
 * asks for another account. "quiet" is asked by the sign-in page, in a frame nobody sees.
 */
export const GET: RequestHandler = async (event) => {
	const { url, cookies, locals } = event;
	const secure = url.protocol === 'https:';
	const asked = (name: string) => url.searchParams.has(name);
	const user = locals.user;
	const test = asked('test') && locals.manages.includes('sign-in');
	const join = asked('join');
	/** The end of the setup: whoever has the code signs in as themselves. */
	const first = user?.kind === 'local' && settingUp();
	const next = safePath(url.searchParams.get('next'));
	if (user && asked('quiet')) redirect(303, '/auth/checked?in');
	if (user && !test && !join && !asked('fresh') && !first) redirect(303, next);

	if (asked('quiet')) {
		if (!oidcOn() || !serverOn()) redirect(303, '/auth/checked?no');
		let answers;
		try {
			const { url: at, ...checks } = await startSignIn(`${url.origin}/auth/callback`, { quiet: true });
			putNote(cookies, secure, 'quiet', checks, 2);
			answers = at;
		} catch (error) {
			console.error('authentik could not be asked:', error instanceof Error ? error.message : error);
			redirect(303, '/auth/checked?down');
		}
		redirect(303, answers, { external: true });
	}

	const choose = (why?: string): never => redirect(303, `/auth/choose?${new URLSearchParams({ next, ...(asked('fresh') ? { fresh: '' } : {}), ...(why ? { why } : {}) })}`);
	const theirs = mediaServer();
	let way = url.searchParams.get('with');
	let quick = false;
	if (!test && serverOn() && way !== theirs && !(way === 'authentik' && oidcOn())) {
		// Whoever used authentik here before goes there without a page of ours in between.
		const last = lastWay(cookies);
		if (way || asked('fresh') || user || !oidcOn() || last.way !== 'oidc' || last.then !== 'in') choose();
		way = 'authentik';
		quick = true;
	}
	if (!(test ? oidcReady() : way === theirs ? serverOn() : oidcOn())) redirect(303, '/auth/setup');
	// Jellyfin has no page of its own for this, so it is on ours.
	if (way === 'jellyfin' && !test) redirect(303, `/auth/jellyfin?${new URLSearchParams({ next, ...(join ? { join: '' } : {}), ...(asked('fresh') ? { fresh: '' } : {}) })}`);

	const withPlex = way === 'plex' && !test;
	if (withPlex && !mayStart(event)) {
		putNote(cookies, secure, 'problem', { why: 'busy' }, 5);
		redirect(303, '/auth/problem');
	}
	let destination;
	try {
		if (withPlex) {
			const pin = await startPlexLogin(`${url.origin}/auth/with-plex`);
			destination = pin.url;
			putNote(cookies, secure, 'plexin', { pin: pin.id, next, user: join && user?.kind === 'oidc' ? user.id : '' }, 15);
		} else {
			const { url: at, ...checks } = await startSignIn(`${url.origin}/auth/callback`, { fresh: asked('fresh'), quick });
			destination = at;
			// Someone who is in with their account on the server has shown whose that is. The other half is this sign-in.
			if (join && user?.kind === theirs && isServerOnly(user.id)) putNote(cookies, secure, 'join', { account: accountIdOf(user.id) }, 15);
			putNote(cookies, secure, 'signin', { ...checks, next, test, join }, 15);
			if (quick) rememberWay(cookies, secure, 'oidc', 'sent');
		}
	} catch (error) {
		console.error('Sign-in could not start:', error instanceof Error ? error.message : error);
		if (!withPlex && !test && !join && !user && serverOn()) choose('down');
		putNote(cookies, secure, 'problem', { why: 'unavailable', test }, 5);
		redirect(303, '/auth/problem');
	}
	// The address comes from Plex, or from authentik's own configuration.
	redirect(303, destination, { external: true });
};
