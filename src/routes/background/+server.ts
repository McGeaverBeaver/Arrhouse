import { error } from '@sveltejs/kit';
import { background } from '#lib/server/logo.ts';

export const GET = () => {
	const bytes = background.read();
	if (!bytes) error(404, 'There is no background.');
	return new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/webp', 'cache-control': 'public, max-age=31536000, immutable' } });
};
