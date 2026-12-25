import { fail } from '@sveltejs/kit';
import { audit, setSetting } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { imageType, MAX_LOGO, removeLogo, saveLogo } from '#lib/server/logo.ts';
import { DEFAULT_ACCENT, DEFAULT_LOGO, DEFAULT_NAME, DEFAULT_TAGLINE, luminance, ownTagline } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	tagline: ownTagline(),
	defaults: { name: DEFAULT_NAME, accent: DEFAULT_ACCENT, logo: DEFAULT_LOGO, tagline: DEFAULT_TAGLINE }
});

export const actions: Actions = {
	save: async ({ request, locals }) => {
		const data = await request.formData();
		const accent = text(data, 'accent').toLowerCase();
		if (!/^#[0-9a-f]{6}$/.test(accent)) return fail(400, { ok: false, message: 'Pick a colour.' });
		if ((luminance(accent) + 0.05) / (luminance('#111113') + 0.05) < 3)
			return fail(400, { ok: false, message: 'That colour is too dark to see on this background. Pick a lighter one.' });
		const logo = data.get('logo');
		if (logo instanceof File && logo.size) {
			if (logo.size > MAX_LOGO) return fail(400, { ok: false, message: 'That picture is over 2 MB. Pick a smaller one.' });
			const bytes = new Uint8Array(await logo.arrayBuffer());
			if (!imageType(bytes)) return fail(400, { ok: false, message: 'Use a PNG, JPEG, WebP or SVG picture.' });
			saveLogo(bytes);
		}
		setSetting('site_name', text(data, 'name', 40));
		setSetting('accent', accent);
		if (data.has('tagline')) {
			const tagline = text(data, 'tagline', 100).replace(/\s+/g, ' ');
			setSetting('tagline', tagline === DEFAULT_TAGLINE ? '' : tagline);
			setSetting('tagline_off', data.has('welcome') ? '' : '1');
		}
		audit(locals.user!.name, 'Changed the appearance');
		return { ok: true, message: 'Saved.' };
	},
	restore: ({ locals }) => {
		removeLogo();
		audit(locals.user!.name, 'Went back to the original logo');
		return { ok: true, message: 'The original logo is back.' };
	}
};
