import { error } from '@sveltejs/kit';
import { PAGES, type PagedRow } from '#lib/home.ts';
import { browse, readBrowse } from '#lib/server/browse.ts';
import { askerFor, requestActions } from '#lib/server/requests.ts';
import { sectionsFor } from '#lib/server/services/media.ts';
import { seerrReady } from '#lib/server/services/seerr.ts';
import type { Actions, PageServerLoad } from './$types';

/** The full page behind a row on Home. */
export const load: PageServerLoad = async ({ params, url, locals }) => {
	const row = (Object.keys(PAGES) as PagedRow[]).find((id) => PAGES[id] === params.row) ?? error(404, 'We couldn’t find that page.');
	const user = locals.user!;
	const [{ sections }, asker] = await Promise.all([sectionsFor(user), askerFor(user)]);
	if ((row === 'popular' && !seerrReady()) || (row === 'forYou' && !asker.may.movie && !asker.may.tv)) error(404, 'We couldn’t find that page.');
	return { ...(await browse(row, readBrowse(url, row), user, asker, sections)), asks: asker.may.movie || asker.may.tv };
};

export const actions: Actions = { request: requestActions.request };
