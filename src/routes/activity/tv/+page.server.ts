import { fail, type RequestEvent } from '@sveltejs/kit';
import { audit } from '#lib/server/db.ts';
import { exact, text } from '#lib/server/form.ts';
import type { SessionUser } from '#lib/types.ts';
import type { Done } from '#lib/server/services/activity.ts';
import { connection } from '#lib/server/services/connections.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { findOnTv, LONGEST, tvPlan } from '#lib/server/services/tv.ts';
import { recordFor, stopTv, waitingTv } from '#lib/server/tv-requests.ts';
import type { Actions, PageServerLoad } from './$types';

const or = <T>(work: Promise<T>) =>
	work.then((value) => ({ value, error: '' }), (error) => {
		if (!(error instanceof ServiceError)) throw error;
		return { value: null, error: error.message };
	});

export const load: PageServerLoad = async ({ url }) => {
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	const connected = connection('opendvr') !== null;
	return {
		q, connected, waiting: waitingTv(),
		plan: connected ? await or(tvPlan()) : null,
		// Can take a while, so the rest of the page doesn't wait for it.
		found: connected && q.length > 1 ? or(findOnTv(q)) : null
	};
};

const act = (work: (data: FormData, user: SessionUser) => Promise<Done | { ok: boolean; message: string }> | null) => async ({ request, locals }: RequestEvent) => {
	const done = work(await request.formData(), locals.user!);
	if (!done) return fail(400, { ok: false, message: 'That didn’t work. Reload the page and try again.' });
	try {
		const said = await done;
		if ('log' in said) audit(locals.user!.name, said.log);
		return { ok: true, message: said.message };
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return fail(400, { ok: false, message: error.message });
	}
};

export const actions: Actions = {
	record: act((d, user) => {
		const [channel, airing] = [text(d, 'channel'), Number(text(d, 'airing'))];
		return /^[\w.-]{1,20}$/.test(channel) && Number.isInteger(airing) && airing > 0 ? recordFor(user, { title: '', series: '', channel, airing }) : null;
	}),
	series: act((d, user) => {
		const [title, series] = [exact(d, 'title', LONGEST), exact(d, 'series', 100)];
		return title.trim() ? recordFor(user, { title, series, channel: '', airing: 0 }) : null;
	}),
	cancel: act((d, user) => (text(d, 'id') ? stopTv(user, 'one', text(d, 'id')) : null)),
	stop: act((d, user) => (text(d, 'id') ? stopTv(user, 'series', text(d, 'id')) : null))
};
