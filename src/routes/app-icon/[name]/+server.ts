import { error } from '@sveltejs/kit';
import { appIcon } from '#lib/server/app-icons.ts';
import { sendPicture } from '#lib/server/send.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	const icon = await appIcon(params.name);
	if (!icon) error(404, 'Not Found');
	return sendPicture(icon, 'image/png');
};
