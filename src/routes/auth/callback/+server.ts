import { redirect } from '@sveltejs/kit';
import { putNote, takeNote } from '#lib/server/flash.ts';
import { finishSignIn } from '#lib/server/oidc.ts';
import { join, oidcOn, serverOn } from '#lib/server/server-login.ts';
import { safePath } from '#lib/server/roles.ts';
import { createSession, rememberUser, roleOf } from '#lib/server/sessions.ts';
import type { RequestHandler } from './$types';

interface Checks { verifier: string; state: string; nonce: string }
interface Started { verifier: string; state: string; nonce: string; next: string; test: boolean; join?: boolean }

// Every failure ends on a page with a button. Nothing here starts another sign-in by itself, so it can't loop.
export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const secure = url.protocol === 'https:';
	const stop = (why: string, extra: object = {}): never => {
		putNote(cookies, secure, 'problem', { why, ...extra }, 5);
		redirect(303, '/auth/problem');
	};
	/** Signs someone in, unless none of their groups may open this site. */
	const enter = ({ person, refreshToken }: Awaited<ReturnType<typeof finishSignIn>>) => {
		const role = roleOf(person);
		if (!role) return false;
		rememberUser(person, role, true);
		createSession(cookies, secure, { id: person.id, name: person.name, email: person.email, role, kind: 'oidc', groups: person.groups }, refreshToken);
		return true;
	};
	// The sign-in page asked without showing anything. It only reads where this ends, and shows a page itself if need be.
	const quiet = takeNote<Checks>(cookies, secure, 'quiet', true);
	if (quiet && quiet.state === url.searchParams.get('state')) {
		takeNote(cookies, secure, 'quiet');
		const answer = (what: string): never => redirect(303, `/auth/checked?${what}`);
		if (!oidcOn() || !serverOn()) return answer('no');
		if (locals.user) return answer('in');
		const refused = url.searchParams.get('error');
		if (refused) return answer(refused === 'access_denied' ? 'blocked' : 'no');
		let result;
		try {
			result = await finishSignIn(url, quiet);
		} catch (error) {
			console.error('Sign-in failed:', error instanceof Error ? error.message : error);
			return answer('down');
		}
		return answer(enter(result) ? 'in' : 'blocked');
	}
	const started = takeNote<Started>(cookies, secure, 'signin');
	if (!started) return stop('expired');
	const test = started.test && locals.manages.includes('sign-in');
	if (!test && !oidcOn()) return stop('expired');
	const blocked = (): never => redirect(303, `/auth/choose?${new URLSearchParams({ next: safePath(started.next), why: 'blocked' })}`);
	const choice = serverOn() && !test && !started.join && !locals.user;
	if (url.searchParams.get('error') === 'access_denied') return choice ? blocked() : stop('refused', { test });

	let result;
	try {
		result = await finishSignIn(url, started);
	} catch (error) {
		console.error('Sign-in failed:', error instanceof Error ? error.message : error);
		return stop('failed', { test });
	}
	const { person } = result;
	const role = roleOf(person);
	const account = person.email || person.name;
	if (test) return stop('test', { account, groups: person.groups, role, renewable: result.refreshToken !== null });
	if (!enter(result)) return choice ? blocked() : stop('no-access', { account });
	const other = started.join ? takeNote<{ account: string }>(cookies, secure, 'join') : null;
	if (other && serverOn() && join(person.id, other.account) === 'taken') return stop('taken');
	redirect(303, safePath(started.next));
};
