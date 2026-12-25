import { redirect } from '@sveltejs/kit';
import { settingUp } from '#lib/server/first.ts';
import { limiter } from '#lib/server/limits.ts';
import { putNote, takeNote } from '#lib/server/flash.ts';
import { finishPlexLogin } from '#lib/server/plex-login.ts';
import { hasAccess, join, maybeAlso, oidcOn, serverOn } from '#lib/server/server-login.ts';
import { mediaServer } from '#lib/server/services/connections.ts';
import { safePath } from '#lib/server/roles.ts';
import { enterWithServer } from '#lib/server/sessions.ts';
import type { RequestHandler } from './$types';

/** Coming back asks plex.tv several things, and a browser can send the same note again. */
const mayFinish = limiter(20, 100, 5 * 60_000);

/** Back from Plex. As with authentik, every failure ends on a page with a button. */
export const GET: RequestHandler = async (event) => {
	const { url, cookies, locals } = event;
	const secure = url.protocol === 'https:';
	const stop = (why: string, extra: object = {}): never => {
		putNote(cookies, secure, 'problem', { why, ...extra }, 5);
		redirect(303, '/auth/problem');
	};
	const note = takeNote<{ pin: number; next: string; user: string }>(cookies, secure, 'plexin');
	if (!note || !serverOn() || mediaServer() !== 'plex') return stop('expired');
	if (!mayFinish(event)) return stop('busy');

	let person, allowed;
	try {
		person = await finishPlexLogin(note.pin);
		// Someone the library was shared with a moment ago isn't turned away because of an older list.
		allowed = person !== null && ((await hasAccess(person.id, 60_000)) || (await hasAccess(person.id, 0)));
	} catch (error) {
		console.error('Sign-in with Plex failed:', error instanceof Error ? error.message : error);
		return stop('unavailable');
	}
	if (!person) return stop('cancelled');
	if (!allowed) return stop('no-plex', { account: person.name });

	if (note.user) {
		if (locals.user?.id !== note.user || locals.user.kind !== 'oidc') return stop('expired');
		if (join(note.user, person.id) === 'taken') return stop('taken');
		redirect(303, '/settings/account');
	}
	const first = settingUp() && locals.user?.kind === 'local';
	if (!first && oidcOn() && maybeAlso(person)) {
		putNote(cookies, secure, 'join', { account: person.id, person, next: note.next }, 15);
		redirect(303, '/auth/same');
	}
	enterWithServer(cookies, secure, person, first);
	redirect(303, safePath(note.next));
};
