import { json } from '@sveltejs/kit';
import { clearTask, stopTask, tasksFor } from '#lib/server/tasks.ts';
import type { RequestHandler } from './$types';

/** For the pages that show how far a task is. hooks.server.ts lets only library managers and admins through, and which ones are theirs is decided in tasks.ts. */
export const GET: RequestHandler = ({ locals }) => json({ tasks: tasksFor(locals) }, { headers: { 'cache-control': 'no-store' } });

export const POST: RequestHandler = async ({ request, locals }) => {
	// Another site can't send this type without asking first, and it is never allowed.
	const body = request.headers.get('content-type')?.startsWith('application/json') ? await request.json().catch(() => null) : null;
	const does = body?.do === 'stop' ? stopTask : body?.do === 'clear' ? clearTask : null;
	if (!does || !Number.isInteger(body.id)) return json({ message: 'That didn’t work. Reload the page and try again.' }, { status: 400 });
	// It may have ended just now. The list says how.
	does(locals, body.id);
	return json({ tasks: tasksFor(locals) });
};
