import { fail } from '@sveltejs/kit';
import { kindsOf } from '#lib/rights.ts';
import { audit } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { add, APP, EPISODES, libraryOn, look, readFilters, refuseKind } from '#lib/server/services/library.ts';
import { tasksFor } from '#lib/server/tasks.ts';
import { VIEWS, type LibraryView } from '#lib/types.ts';
import type { Actions, PageServerLoad } from './$types';

/** hooks.server.ts lets only library managers through. Which kind of titles they manage is checked here. */
export const load: PageServerLoad = async ({ url, locals, cookies }) => {
	const may = kindsOf(locals.rights);
	const there = libraryOn();
	const on = { movie: there.movie && may.includes('movie'), tv: there.tv && may.includes('tv') };
	const filters = readFilters(url, may);
	const said = cookies.get('library') ?? '';
	const view = Object.hasOwn(VIEWS, said) ? (said as LibraryView) : 'grid';
	const tasks = tasksFor(locals);
	const episodes = Object.entries(EPISODES).map(([id, name]) => ({ id, name }));
	try {
		return { on, filters, view, episodes, tasks, app: APP[filters.kind], problem: '', shown: on[filters.kind] ? await look(filters, view) : null };
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return { on, filters, view, episodes, tasks, app: APP[filters.kind], problem: `${APP[filters.kind]} can’t be read. ${error.message}`, shown: null };
	}
};

export const actions: Actions = {
	/** Each browser remembers its own, so a phone and a computer can differ. */
	view: async ({ request, cookies, url }) => {
		const view = text(await request.formData(), 'view');
		if (!Object.hasOwn(VIEWS, view)) return fail(400, { ok: false, message: 'That didn’t work. Reload the page and try again.' });
		cookies.set('library', view, { path: '/library', httpOnly: true, secure: url.protocol === 'https:', sameSite: 'lax', maxAge: 400 * 86_400 });
	},
	add: async ({ request, locals }) => {
		const data = await request.formData();
		const [kind, id, episodes] = [text(data, 'kind'), text(data, 'id'), text(data, 'episodes') || 'all'];
		if ((kind !== 'movie' && kind !== 'tv') || !/^[1-9]\d{0,8}$/.test(id) || !Object.hasOwn(EPISODES, episodes)) return fail(400, { ok: false, message: 'That didn’t work. Reload the page and try again.' });
		refuseKind(kindsOf(locals.rights), kind);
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
