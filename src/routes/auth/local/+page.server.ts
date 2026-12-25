import { error, fail, redirect } from '@sveltejs/kit';
import { audit } from '#lib/server/db.ts';
import { localOn, settingUp } from '#lib/server/first.ts';
import { tryCode } from '#lib/server/local-login.ts';
import { createSession } from '#lib/server/sessions.ts';
import type { Actions, PageServerLoad } from './$types';

const guard = () => {
	if (!localOn()) error(404, 'Not found');
};

export const load: PageServerLoad = ({ url }) => {
	guard();
	return { first: settingUp(), origin: url.origin };
};

export const actions: Actions = {
	default: async ({ request, cookies, url }) => {
		guard();
		const code = String((await request.formData()).get('code') ?? '');
		if (!tryCode(code)) return fail(400, { message: 'That code isn’t right. Use the newest one in the container log.' });
		createSession(cookies, url.protocol === 'https:', { id: 'local', name: 'Local admin', email: '', role: 'admin', kind: 'local', groups: [] }, null);
		audit('Local admin', 'Signed in with a one-time code');
		redirect(303, settingUp() ? '/setup' : '/manage');
	}
};
