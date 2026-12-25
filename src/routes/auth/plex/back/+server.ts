import { error, redirect } from '@sveltejs/kit';
import { audit } from '#lib/server/db.ts';
import { settingUp } from '#lib/server/first.ts';
import { takeNote } from '#lib/server/flash.ts';
import { finishPlex, offerServers, ownServers, usePlex } from '#lib/server/services/setup.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	if (!locals.user || !locals.manages.includes('connections')) error(403, 'You can’t change the connections.');
	const note = takeNote<{ pin: number; user: string }>(cookies, url.protocol === 'https:', 'plex');
	let outcome = 'cancelled';
	if (note?.user === locals.user.id) {
		try {
			const token = await finishPlex(note.pin);
			if (token) {
				const { found, unreachable } = await ownServers(token);
				if (found.length === 1 && !unreachable.length) {
					outcome = (await usePlex(found[0], token)).ok ? 'connected' : 'refused';
					if (outcome === 'connected') audit(locals.user.name, 'Connected Plex by signing in');
				} else if (found.length) {
					offerServers(locals.user.id, token, found);
					outcome = 'choose';
				} else outcome = unreachable.length ? 'unreachable' : 'none';
			}
		} catch (problem) {
			console.error('Plex sign-in did not finish:', problem instanceof Error ? problem.message : problem);
			outcome = 'unavailable';
		}
	}
	redirect(303, `${settingUp() && locals.user.kind === 'local' ? '/setup' : '/manage'}?plex=${outcome}`);
};
