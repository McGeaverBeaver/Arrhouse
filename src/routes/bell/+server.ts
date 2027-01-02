import { error, json } from '@sveltejs/kit';
import { ring } from '#lib/server/bells.ts';
import { parseSlug } from '#lib/server/requests.ts';
import type { RequestHandler } from './$types';

/** Starts or stops hearing about a title. */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Send JSON.');
	const body = (await request.json().catch(() => null)) as { title?: unknown; on?: unknown } | null;
	const slug = typeof body?.title === 'string' ? parseSlug(body.title) : null;
	if (!slug || typeof body?.on !== 'boolean') error(400, 'That didn’t work. Reload the page and try again.');
	const said = await ring(locals.user!, slug.kind, slug.id, body.on);
	return json(said, { status: said.ok ? 200 : 400 });
};
