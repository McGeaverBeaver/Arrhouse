import { db } from '#lib/server/db.ts';

export const GET = () => {
	db.prepare('SELECT 1').get();
	return new Response('ok');
};
