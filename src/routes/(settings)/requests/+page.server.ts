import { publicKey } from '#lib/server/push.ts';
import { activeCards, askerFor, blockedCards, cards, isActive, own, requestActions } from '#lib/server/requests.ts';
import { isLanding } from '#lib/server/landing.ts';
import { sectionsFor } from '#lib/server/services/media.ts';
import { allRequests, isPending, isReady, requestsStatus } from '#lib/server/services/seerr.ts';
import type { Actions, PageServerLoad } from './$types';

const MOST = 40;

export const load: PageServerLoad = async ({ locals, url }) => {
	const user = locals.user!;
	const decides = locals.rights.includes('requests');
	const asked = url.searchParams.get('show');
	const show = asked === 'mine' ? 'mine' : asked === 'blocked' && decides ? 'blocked' : 'all';
	const [asker, { sections }] = await Promise.all([askerFor(user), sectionsFor(user)]);
	const mine = own(asker);
	const make = (list: typeof mine) => cards(list.slice(0, MOST), asker, sections, decides);
	const all = show === 'all';
	const [waiting, active, done, yours, blocked] = await Promise.all([
		decides && all ? make(allRequests().filter(isPending)) : [],
		all ? activeCards(asker, sections, decides, url.searchParams.has('every') ? Infinity : MOST) : { list: [], total: 0 },
		all ? cards(allRequests().filter((r) => !isLanding(r) && (decides ? !isActive(r) : isReady(r))).slice(0, 12), asker, sections, decides) : [],
		show === 'mine' ? make(mine) : [],
		// Null when Seerr doesn't answer.
		show === 'blocked' && asker.problem !== 'off' ? blockedCards(asker).catch(() => null) : { list: [], total: 0 }
	]);
	const { error, at } = requestsStatus();
	return {
		problem: asker.problem,
		late: error !== '' || at === 0,
		show, decides, blocked, waiting, active: active.list, activeCount: active.total, done, mine: yours,
		pushKey: asker.account ? publicKey() : ''
	};
};

export const actions: Actions = { cancel: requestActions.cancel, decide: requestActions.decide, end: requestActions.end, allow: requestActions.allow };
