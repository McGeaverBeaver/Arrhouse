import { error, redirect } from '@sveltejs/kit';
import { settingUp } from '#lib/server/first.ts';
import { putNote } from '#lib/server/flash.ts';
import { startPlex } from '#lib/server/services/setup.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	if (!locals.user || !locals.manages.includes('connections')) error(403, 'You can’t change the connections.');
	let started;
	try {
		started = await startPlex(`${url.origin}/auth/plex/back`);
	} catch (problem) {
		console.error('Plex sign-in could not start:', problem instanceof Error ? problem.message : problem);
		redirect(303, `${settingUp() && locals.user.kind === 'local' ? '/setup' : '/manage'}?plex=unavailable`);
	}
	putNote(cookies, url.protocol === 'https:', 'plex', { pin: started.id, user: locals.user.id }, 15);
	redirect(303, started.url, { external: true });
};
