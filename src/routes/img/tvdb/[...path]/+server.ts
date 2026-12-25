import { error } from '@sveltejs/kit';
import { pictureResponse, tvdbImage } from '#lib/server/images.ts';
import type { RequestHandler } from './$types';

/** Posters of shows that can be added. They come through here so browsers only talk to this site. */
export const GET: RequestHandler = async ({ params }) => {
	if (!/^[\w-]+(\/[\w.-]+)*\.(jpg|png)$/.test(params.path) || params.path.includes('..')) error(404, 'Not found');
	return pictureResponse(await tvdbImage(params.path).catch(() => null));
};
