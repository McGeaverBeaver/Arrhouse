import { error } from '@sveltejs/kit';
import { guideImage, pictureResponse } from '#lib/server/images.ts';
import { tvFor } from '#lib/server/rows.ts';
import { tvPicture } from '#lib/server/services/opendvr.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	const url = tvFor(locals.user!).some((c) => c.key === params.id) && tvPicture(params.id);
	if (!url) error(404, 'Not found');
	return pictureResponse(await guideImage(url).catch(() => null));
};
