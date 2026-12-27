import { fail } from '@sveltejs/kit';
import { audit, setSetting } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { background, drawBackground, imageType, logo, MAX_LOGO } from '#lib/server/logo.ts';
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
		const [picked, behind] = [data.get('logo'), data.get('background')];
		let drawn: Uint8Array | null = null;
		if (behind instanceof File && behind.size && !(drawn = await drawBackground(new Uint8Array(await behind.arrayBuffer()))))
			return fail(400, { ok: false, message: 'That background can’t be used. Pick a PNG, JPEG or WebP picture.' });
		if (picked instanceof File && picked.size) {
			if (picked.size > MAX_LOGO) return fail(400, { ok: false, message: 'That picture is over 2 MB. Pick a smaller one.' });
			const bytes = new Uint8Array(await picked.arrayBuffer());
			if (!imageType(bytes)) return fail(400, { ok: false, message: 'Use a PNG, JPEG, WebP or SVG picture.' });
			logo.save(bytes);
		}
		if (drawn) background.save(drawn);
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
	restore: async ({ request, locals }) => {
		const what = text(await request.formData(), 'what') === 'background' ? 'background' : 'logo';
		({ logo, background })[what].remove();
		audit(locals.user!.name, `Went back to the original ${what}`);
		return { ok: true, message: `The original ${what} is back.` };
	}
};
