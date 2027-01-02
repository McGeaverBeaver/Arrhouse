import { fail } from '@sveltejs/kit';
import { text } from '#lib/server/form.ts';
import { VIEWS, type LibraryView } from '#lib/types.ts';
import { find, genreTitle } from '#lib/server/find.ts';
import { ROLE_ORDER } from '#lib/server/people.ts';
import { fromLibrary, requestActions } from '#lib/server/requests.ts';
import { askTv, recordTv } from '#lib/server/tv-requests.ts';
import { connection } from '#lib/server/services/connections.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { newest, sharesKnown } from '#lib/server/services/media.ts';
import { seerrReady } from '#lib/server/services/seerr.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals, cookies }) => {
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	/** From a person's page: only what that person worked on. */
	const person = q ? Number(url.searchParams.get('person')?.match(/^[1-9]\d{0,8}$/)?.[0] ?? 0) : 0;
	const { sections, matched, results, near, outside, genres, facts } = await find(locals.user!, q, false, 6000, person);
	const said = cookies.get('search') ?? '';
	const all = (name: string) => url.searchParams.getAll(name).filter(Boolean).slice(0, 30);
	return {
		facts, view: Object.hasOwn(VIEWS, said) ? (said as LibraryView) : 'grid',
		f: { kind: all('kind')[0] ?? 'all', genre: all('genre'), year: all('year'), where: all('where'), role: all('role'), language: all('language'), sort: all('sort')[0] ?? '' },
		person, roles: ROLE_ORDER,
		genres: person ? [] : genres.filter((g) => g.exact).map((g) => ({ title: genreTitle(g), href: g.href, tone: g.href.match(/genre=(\d+)/)![1] })),
		q, matched, results, near,
		connected: connection('plex') !== null, known: sharesKnown(),
		requests: seerrReady(), tv: connection('opendvr') !== null,
		fresh: results.length && q ? [] : [...newest('movie', sections, 4), ...newest('show', sections, 4)].map(fromLibrary),
		outside: outside()
	};
};

export const actions: Actions = {
	request: requestActions.request,
	/** Records something from the TV guide, or asks for it. */
	tv: async ({ request, locals }) => {
		const data = await request.formData();
		try {
			const said = await (locals.rights.includes('tv') ? recordTv(locals.user!, data) : askTv(locals.user!, data));
			return said.ok ? { slug: '', ...said } : fail(400, { slug: '', ...said });
		} catch (error) {
			if (!(error instanceof ServiceError)) throw error;
			return fail(400, { slug: '', ok: false, message: locals.rights.includes('tv') ? error.message : 'That didn’t work. Please try again in a few minutes.' });
		}
	},
	/** Each browser remembers its own, as in the Library. */
	view: async ({ request, cookies, url }) => {
		const view = text(await request.formData(), 'view');
		if (!Object.hasOwn(VIEWS, view)) return fail(400, { slug: '', ok: false, message: 'That didn’t work. Reload the page and try again.' });
		cookies.set('search', view, { path: '/search', httpOnly: true, secure: url.protocol === 'https:', sameSite: 'lax', maxAge: 400 * 86_400 });
	}
};
