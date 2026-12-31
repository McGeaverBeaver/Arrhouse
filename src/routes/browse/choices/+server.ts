import { error, json } from '@sveltejs/kit';
import type { Choices } from '#lib/browse.ts';
import { countries, homeCountry, seerrReady, servicesIn, spokenLanguages } from '#lib/server/services/seerr.ts';
import type { RequestHandler } from './$types';

/** What the filters offer. Asked for once somebody opens them. */
export const GET: RequestHandler = async ({ url }) => {
	if (!seerrReady()) error(404, 'Not found');
	const kind = url.searchParams.get('kind') === 'tv' ? 'tv' : 'movie';
	const said = url.searchParams.get('country') ?? '';
	try {
		const all = await countries();
		const usual = await homeCountry();
		const country = all.find((c) => c.code === said)?.code ?? all.find((c) => c.code === usual)?.code ?? 'US';
		const [services, languages] = await Promise.all([servicesIn(kind, country), spokenLanguages()]);
		const options = (list: { code: string; name: string }[]) => list.map((x) => ({ value: x.code, label: x.name }));
		return json({ country, countries: options(all), services, languages: options(languages) } satisfies Choices);
	} catch {
		error(502, 'We can’t look that up right now.');
	}
};
