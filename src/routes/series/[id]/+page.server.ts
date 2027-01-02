import { error, fail } from '@sveltejs/kit';
import { mayManage } from '#lib/rights.ts';
import { follow, followOf } from '#lib/server/follow.ts';
import { askerFor, requestActions, wholeSeries } from '#lib/server/requests.ts';
import type { Actions, PageServerLoad } from './$types';

const numberOf = (id: string) => (/^[1-9]\d{0,8}$/.test(id) ? Number(id) : error(404, 'We couldn’t find that series.'));

export const load: PageServerLoad = async ({ params, locals }) => {
	const id = numberOf(params.id);
	const { titles, ...page } = await wholeSeries(id, await askerFor(locals.user!)).catch(() => error(502, 'We can’t look that up right now.'));
	return { ...page, follow: mayManage(locals.rights, 'movie') ? followOf(id, titles) : null };
};

export const actions: Actions = {
	request: requestActions.request,
	follow: async ({ request, params, locals }) => {
		if (!mayManage(locals.rights, 'movie')) error(403, 'You can’t manage movies.');
		const said = await follow(locals.user!, numberOf(params.id), (await request.formData()).has('on'));
		return said.ok ? said : fail(503, said);
	}
};
