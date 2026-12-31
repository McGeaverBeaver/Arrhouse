import { error } from '@sveltejs/kit';
import { libraryImage, pictureResponse } from '#lib/server/images.ts';
import { kindsOf } from '#lib/rights.ts';
import { ARR, keptTitle, refuseKind } from '#lib/server/services/library.ts';
import type { RequestHandler } from './$types';

/** Posters for the Library. hooks.server.ts lets only library managers through. */
export const GET: RequestHandler = async ({ params, locals }) => {
	const { kind } = params;
	if ((kind !== 'movie' && kind !== 'tv') || !/^\d{1,9}$/.test(params.id)) error(404, 'Not found');
	refuseKind(kindsOf(locals.rights), kind);
	const id = Number(params.id);
	const title = await keptTitle(kind, id).catch(() => undefined);
	if (!title?.picture) error(404, 'Not found');
	return pictureResponse(await libraryImage(ARR[kind], id, title.picture).catch(() => null));
};
