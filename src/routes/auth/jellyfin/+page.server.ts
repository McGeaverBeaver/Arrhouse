import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { lastWay } from '#lib/server/device.ts';
import { settingUp } from '#lib/server/first.ts';
import { putNote, takeNote } from '#lib/server/flash.ts';
import { text } from '#lib/server/form.ts';
import { finishQuick, quickOn, startQuick, withPassword, type Outcome } from '#lib/server/jellyfin-login.ts';
import { atHome, limiter } from '#lib/server/limits.ts';
import { signInPosters } from '#lib/server/posters.ts';
import { safePath } from '#lib/server/roles.ts';
import { join, oidcOn, serverOn } from '#lib/server/server-login.ts';
import { mediaServer } from '#lib/server/services/connections.ts';
import { enterWithServer } from '#lib/server/sessions.ts';
import type { Actions, PageServerLoad } from './$types';

/** Anyone on the internet can guess here, and each guess is a question for Jellyfin. */
const mayTry = limiter(10, 100, 5 * 60_000);
/** The page asks every few seconds whether the code was typed. */
const mayAsk = limiter(400, 4000, 5 * 60_000);
const QUICK_MINUTES = 10;

const on = () => mediaServer() === 'jellyfin' && serverOn();
/** Whoever sets up the site signs in as themselves at the end of it. */
const isFirst = (locals: App.Locals) => settingUp() && locals.user?.kind === 'local';
/** Someone who is in with authentik, and wants to use this account too. */
const joins = (url: URL, locals: App.Locals) => url.searchParams.has('join') && locals.user?.kind === 'oidc';

export const load: PageServerLoad = async ({ url, locals, cookies }) => {
	if (!on()) redirect(303, '/auth/login');
	const next = safePath(url.searchParams.get('next'));
	const [joining, first] = [joins(url, locals), isFirst(locals)];
	if (locals.user && !joining && !first && !url.searchParams.has('fresh')) redirect(303, next);
	const both = oidcOn() && !joining && !first;
	return {
		wall: signInPosters(), joining, first, out: url.searchParams.get('why') === 'out', back: lastWay(cookies).way !== null, quick: await quickOn(),
		account: both ? `/auth/login?with=authentik&next=${encodeURIComponent(next)}` : ''
	};
};

const SAYS: Record<Exclude<Outcome, { person: unknown }>['why'], string> = {
	wrong: 'That name and password don’t go together. Try again, with the ones you use in Jellyfin.',
	off: 'Jellyfin doesn’t let this account in right now. Ask the person who runs the site.',
	away: 'This account can only be used at home. Ask the person who runs the site to allow it from elsewhere.'
};
const no = (status: number, message: string, name = '') => fail(status, { message, name, code: '' });
const DOWN = 'Jellyfin isn’t answering right now. Please try again in a few minutes.';

/** The last step of both ways. */
function finish({ url, locals, cookies }: RequestEvent, came: Outcome, name = '') {
	if ('why' in came) return no(400, SAYS[came.why], name);
	const next = safePath(url.searchParams.get('next'));
	if (joins(url, locals)) {
		if (join(locals.user!.id, came.person.id) === 'taken') return no(400, 'That account is already connected to someone else here.', name);
		redirect(303, next === '/' ? '/settings/account' : next);
	}
	enterWithServer(cookies, url.protocol === 'https:', came.person, isFirst(locals));
	redirect(303, next);
}

export const actions: Actions = {
	enter: async (event) => {
		if (!on()) redirect(303, '/auth/login');
		const data = await event.request.formData();
		const name = text(data, 'name');
		// As it was typed: a password can begin or end with a space, and some have none.
		const password = String(data.get('password') ?? '').slice(0, 1000);
		if (!name) return no(400, 'Enter your name in Jellyfin.');
		if (!mayTry(event)) return no(429, 'Too many tries. Please wait a few minutes.', name);
		let came;
		try {
			came = await withPassword(name, password, atHome(event));
		} catch (error) {
			console.error('Sign-in with Jellyfin failed:', error instanceof Error ? error.message : error);
			return no(502, DOWN, name);
		}
		return finish(event, came, name);
	},
	quick: async (event) => {
		if (!on()) redirect(303, '/auth/login');
		if (!mayTry(event)) return no(429, 'Too many tries. Please wait a few minutes.');
		try {
			const { code, secret } = await startQuick();
			putNote(event.cookies, event.url.protocol === 'https:', 'quickin', { code, secret }, QUICK_MINUTES);
			return { message: '', name: '', code };
		} catch (error) {
			console.error('Quick Connect could not start:', error instanceof Error ? error.message : error);
			return no(502, DOWN);
		}
	},
	/** Whether the code was typed in Jellyfin. */
	check: async (event) => {
		if (!on()) redirect(303, '/auth/login');
		const secure = event.url.protocol === 'https:';
		const note = takeNote<{ code: string; secret: string }>(event.cookies, secure, 'quickin', true);
		if (!note) return no(400, 'That code is too old. Get a new one.');
		if (!mayAsk(event)) return no(429, 'Too many tries. Please wait a few minutes.');
		let came;
		try {
			came = await finishQuick(note.secret, atHome(event));
		} catch (error) {
			console.error('Quick Connect failed:', error instanceof Error ? error.message : error);
			return no(502, DOWN);
		}
		if (!came) return { message: '', name: '', code: note.code };
		takeNote(event.cookies, secure, 'quickin');
		return 'why' in came && came.why === 'wrong' ? no(400, 'That code is too old. Get a new one.') : finish(event, came);
	}
};
