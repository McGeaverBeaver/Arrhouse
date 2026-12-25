import { fail } from '@sveltejs/kit';
import { audit } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { add, APP, choices, EPISODES, findNew, libraryOn, readFilters } from '#lib/server/services/library.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const on = libraryOn();
	const { kind, q } = readFilters(url);
	const usual = { on, kind, q, app: APP[kind], episodes: Object.entries(EPISODES).map(([id, name]) => ({ id, name })), problem: '', titles: [], meant: [], choices: { profiles: [], folders: [] } };
	if (!on[kind]) return usual;
	try {
		const [found, chosen] = await Promise.all([q.length > 1 ? findNew(kind, q) : { titles: [], meant: [] }, choices(kind)]);
		return { ...usual, ...found, choices: chosen };
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return { ...usual, problem: `${APP[kind]} can’t look for new titles right now. ${error.message}` };
	}
};

export const actions: Actions = {
	add: async ({ request, locals }) => {
		const data = await request.formData();
		const [kind, id, episodes] = [text(data, 'kind'), text(data, 'id'), text(data, 'episodes') || 'all'];
		if ((kind !== 'movie' && kind !== 'tv') || !/^[1-9]\d{0,8}$/.test(id) || !Object.hasOwn(EPISODES, episodes)) return fail(400, { ok: false, message: 'That didn’t work. Reload the page and try again.' });
		try {
			const done = await add(kind, Number(id), { profile: Number(text(data, 'profile')), folder: text(data, 'folder'), episodes: episodes as keyof typeof EPISODES, search: data.has('search') });
			audit(locals.user!.name, done.log);
			return { ok: true, message: done.message };
		} catch (error) {
			if (!(error instanceof ServiceError)) throw error;
			return fail(400, { ok: false, message: error.message });
		}
	}
};
