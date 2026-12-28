import { redirect } from '@sveltejs/kit';
import { imageType, logo } from '#lib/server/logo.ts';
import { sendPicture } from '#lib/server/send.ts';
import { DEFAULT_LOGO } from '#lib/server/settings.ts';

export const GET = () => {
	const bytes = logo.read();
	const type = bytes && imageType(bytes);
	if (!type) redirect(302, DEFAULT_LOGO);
	// An SVG can hold scripts. This stops them if someone opens the file directly.
	return sendPicture(bytes!, type, { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox" });
};
