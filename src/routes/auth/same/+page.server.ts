import { redirect } from '@sveltejs/kit';
import { takeNote } from '#lib/server/flash.ts';
import { serverOn, type ServerPerson } from '#lib/server/server-login.ts';
import { serverName } from '#lib/server/services/connections.ts';
import { safePath } from '#lib/server/roles.ts';
import { enterWithServer } from '#lib/server/sessions.ts';
import type { Actions, PageServerLoad } from './$types';

interface Note { person?: ServerPerson; next: string }

export const load: PageServerLoad = ({ cookies, url }) => {
	const note = takeNote<Note>(cookies, url.protocol === 'https:', 'join', true);
	if (!note?.person) redirect(303, '/auth/login');
	return { name: serverName(), email: note.person.email, next: note.next };
};

export const actions: Actions = {
	default: ({ cookies, url }) => {
		const secure = url.protocol === 'https:';
		const note = takeNote<Note>(cookies, secure, 'join');
		if (!note?.person || !serverOn()) redirect(303, '/auth/login');
		enterWithServer(cookies, secure, note.person);
		redirect(303, safePath(note.next));
	}
};
