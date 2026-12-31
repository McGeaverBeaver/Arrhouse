import { fail } from '@sveltejs/kit';
import { usualHint } from '#lib/look.ts';
import { motionOf, USUAL, written } from '#lib/motion.ts';
import { audit, getSetting, setSetting } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { background, drawBackground, imageType, logo, MAX_LOGO } from '#lib/server/logo.ts';
import { canHavePosters, postersOn, signInPosters, turnPosters } from '#lib/server/posters.ts';
import { DEFAULT_ACCENT, DEFAULT_LOGO, DEFAULT_NAME, DEFAULT_TAGLINE, luminance, ownTagline } from '#lib/server/settings.ts';
import { oidcOn } from '#lib/server/server-login.ts';
import { mediaServer, serverName } from '#lib/server/services/connections.ts';
import type { Actions, PageServerLoad } from './$types';

const usual = () => usualHint(oidcOn(), serverName());

export const load: PageServerLoad = () => ({
	tagline: ownTagline(),
	hint: getSetting('hint') || usual(),
	/** With Jellyfin alone there is nothing to choose, so that page has no hint. */
	hints: oidcOn() || mediaServer() !== 'jellyfin',
	/** Null when there is nothing to get posters from. */
	posters: canHavePosters() ? { on: postersOn(), wall: signInPosters() } : null,
	defaults: { name: DEFAULT_NAME, accent: DEFAULT_ACCENT, logo: DEFAULT_LOGO, tagline: DEFAULT_TAGLINE, hint: usual() }
});

export const actions: Actions = {
	save: async ({ request, locals }) => {
		const data = await request.formData();
		const accent = text(data, 'accent').toLowerCase();
		if (!/^#[0-9a-f]{6}$/.test(accent)) return fail(400, { ok: false, message: 'Pick a colour.' });
		if ((luminance(accent) + 0.05) / (luminance('#111113') + 0.05) < 3)
			return fail(400, { ok: false, message: 'That colour is too dark to see on this background. Pick a lighter one.' });
		/** Only from the popup: how the posters lie and move, for the kind that is there now. */
		const of = data.has('wall') && (text(data, 'wall') === 'posters' ? 'posters' : 'drawn');
		const motion = of && motionOf(['angle', 'depth', 'speed'].map((name) => text(data, name)));
		if (of && !motion) return fail(400, { ok: false, message: 'That didn’t work. Reload the page and try again.' });
		const [picked, behind] = [data.get('logo'), data.get('background')];
		let drawn: Uint8Array | null = null;
		if (behind instanceof File && behind.size && !(drawn = await drawBackground(new Uint8Array(await behind.arrayBuffer()))))
			return fail(400, { ok: false, message: 'That background can’t be used. Pick a PNG, JPEG or WebP picture.' });
		let bytes: Uint8Array | null = null;
		if (picked instanceof File && picked.size) {
			if (picked.size > MAX_LOGO) return fail(400, { ok: false, message: 'That picture is over 2 MB. Pick a smaller one.' });
			bytes = new Uint8Array(await picked.arrayBuffer());
			if (!imageType(bytes)) return fail(400, { ok: false, message: 'Use a PNG, JPEG, WebP or SVG picture.' });
		}
		try {
			if (bytes) logo.save(bytes);
			if (drawn) background.save(drawn);
		} catch (error) {
			console.error('A picture could not be saved:', error instanceof Error ? error.message : error);
			return fail(500, { ok: false, message: 'The picture couldn’t be saved. Check that the config folder has room.' });
		}
		setSetting('site_name', text(data, 'name', 40));
		setSetting('accent', accent);
		if (of && motion) setSetting(`motion_${of}`, written(motion) === written(USUAL[of]) ? '' : written(motion));
		if (data.has('tagline')) {
			const tagline = text(data, 'tagline', 100).replace(/\s+/g, ' ');
			setSetting('tagline', tagline === DEFAULT_TAGLINE ? '' : tagline);
			setSetting('tagline_off', data.has('line') ? '' : '1');
			setSetting('welcome_off', data.has('welcome') ? '' : '1');
		}
		if (data.has('hint')) {
			const hint = text(data, 'hint', 160).replace(/\s+/g, ' ');
			setSetting('hint', hint === usual() ? '' : hint);
			setSetting('hint_off', data.has('hinted') ? '' : '1');
		}
		if (data.has('backdrop') && canHavePosters() && data.has('posters') !== postersOn()) turnPosters(data.has('posters'));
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
