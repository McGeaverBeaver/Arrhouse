import { error } from '@sveltejs/kit';
import { background } from '#lib/server/logo.ts';
import { sendPicture } from '#lib/server/send.ts';

export const GET = () => {
	const bytes = background.read();
	if (!bytes) error(404, 'There is no background.');
	return sendPicture(bytes, 'image/webp');
};
