import { json } from '@sveltejs/kit';
import { attentionCount } from '#lib/server/attention.ts';
import { audit } from '#lib/server/db.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { stopStream, watching } from '#lib/server/services/streams.ts';
import type { RequestHandler } from './$types';

/** For the counts in the top menu. Only admins get here, like everything under /manage. */
export const GET: RequestHandler = async ({ locals }) => json({ ...(await watching(locals.user!)), attention: attentionCount() });

/** Stops one stream, with a message for the person who is watching. */
export const POST: RequestHandler = async ({ request, locals }) => {
	// Another site can't send this type without asking first, and it is never allowed.
	const body = request.headers.get('content-type')?.startsWith('application/json') ? await request.json().catch(() => null) : null;
	if (typeof body?.id !== 'string' || typeof body.message !== 'string') return json({ message: 'That didn’t work. Reload the page and try again.' }, { status: 400 });
	try {
		const done = await stopStream(body.id, body.message.replace(/\s+/g, ' ').trim().slice(0, 200));
		audit(locals.user!.name, done.log);
		return json({ message: done.message });
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return json({ message: error.message }, { status: 400 });
	}
};
