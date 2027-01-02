import { error } from '@sveltejs/kit';
import { calendarReady, FAR, month } from '#lib/server/services/calendar.ts';
import { newest, sectionsFor } from '#lib/server/services/media.ts';
import type { PageServerLoad } from './$types';

/** What is coming, and what was on, a month at a time. */
export const load: PageServerLoad = async ({ url, locals }) => {
	if (!calendarReady()) error(404, 'We couldn’t find that page.');
	const now = new Date();
	const [, y, m] = url.searchParams.get('month')?.match(/^(\d{4})-(\d{1,2})$/)?.map(Number) ?? [];
	const asked = m >= 1 && m <= 12 ? (y - now.getFullYear()) * 12 + m - 1 - now.getMonth() : 0;
	const offset = Math.min(FAR, Math.max(-FAR, asked));
	const { sections } = await sectionsFor(locals.user!);
	const at = (n: number) => new Date(now.getFullYear(), now.getMonth() + n, 1);
	const link = (n: number) => (Math.abs(n) > FAR ? null : { href: n ? `/calendar?month=${at(n).getFullYear()}-${at(n).getMonth() + 1}` : '/calendar', name: at(n).toLocaleDateString('en-US', { month: 'long' }) });
	return {
		...(await month(offset, sections, newest('movie', sections, 1).length > 0)),
		name: at(offset).toLocaleDateString('en-US', { month: 'long' }), year: at(offset).getFullYear(), offset, before: link(offset - 1), after: link(offset + 1)
	};
};
