import { fail, redirect } from '@sveltejs/kit';
import { text } from '#lib/server/form.ts';
import { rulesFor } from '#lib/server/rules.ts';
import { appPage, arrangeApps, forgetGroups, readGroups } from '#lib/server/tiles.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	const user = locals.user!;
	if (!rulesFor(user).apps) redirect(303, '/');
	const { groups, own } = appPage(user);
	// The emergency sign-in has no account to keep this for.
	const personal = user.kind !== 'local' && groups.length > 0;
	const arranging = personal && url.searchParams.has('arrange');
	return {
		personal, own, arranging,
		hidden: groups.flatMap((g) => g.tiles).filter((t) => t.away).length,
		groups: arranging ? groups : groups.map((g) => ({ ...g, tiles: g.tiles.filter((t) => !t.away) })).filter((g) => g.tiles.length)
	};
};

export const actions: Actions = {
	arrange: async ({ request, locals }) => {
		if (locals.user!.kind === 'local') return fail(400, { message: 'The emergency sign-in has no Apps page of its own.' });
		const data = await request.formData();
		const groups = readGroups(text(data, 'groups', 100_000));
		if (!groups) return fail(400, { message: 'That didn’t work. Reload the page and try again.' });
		arrangeApps(locals.user!, groups, text(data, 'away', 20_000).split(',').map(Number));
		redirect(303, '/apps');
	},
	reset: ({ locals }) => {
		forgetGroups(locals.user!);
		redirect(303, '/apps');
	}
};
