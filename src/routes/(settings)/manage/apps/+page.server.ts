import { fail } from '@sveltejs/kit';
import { NATIVES } from '#lib/types.ts';
import { audit } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { forgetIcon, iconType, MAX_ICON, refreshIcon, refreshSeems, uploadIcon } from '#lib/server/icons.ts';
import { isRole, roleName, roles, split } from '#lib/server/roles.ts';
import { oidcOn } from '#lib/server/server-login.ts';
import { isServerOnly } from '#lib/server/roles.ts';
import { EVERYONE, SEEN } from '#lib/server/seen.ts';
import { groupsSeen, peopleSeen } from '#lib/server/sessions.ts';
import { allTiles, arrangeDefault, defaultOrder, removeTile, saveTile } from '#lib/server/tiles.ts';
import type { Actions, PageServerLoad } from './$types';

/** Someone picked by email becomes that person once they have signed in. */
function known(people: string[]): string[] {
	const byEmail = new Map(peopleSeen().filter((p) => p.email && !isServerOnly(p.id)).map((p) => [`email:${p.email.toLowerCase()}`, `id:${p.id}`]));
	return [...new Set(people.map((p) => byEmail.get(p) ?? p))];
}

export const load: PageServerLoad = () => {
	const tiles = allTiles().map((t) => ({ ...t, seenBy: known(t.seenBy) }));
	const picked = [...new Set(tiles.flatMap((t) => t.seenBy))];
	const people = peopleSeen().map((p) => ({ value: `id:${p.id}`, label: p.name, note: p.email }));
	const waiting = picked.filter((p) => p.startsWith('email:')).map((p) => ({ value: p, label: p.slice(6), note: 'Hasn’t signed in yet' }));
	const groups = [...new Set([...groupsSeen().map((g) => `group:${g}`), ...picked.filter((p) => /^(family-)?group:/.test(p))])];
	return {
		order: defaultOrder(), tiles, people: [...people, ...waiting], provider: oidcOn(),
		roles: roles().map((r) => ({ value: `role:${r.id}`, label: r.name })),
		groups: groups.map((value) => ({ value, label: value.slice(value.indexOf(':') + 1), note: value.startsWith('family-') ? `Only ${roleName('family')} in it` : 'Sign-in group' })).sort((a, b) => a.label.localeCompare(b.label))
	};
};

const all = (data: FormData, name: string) => data.getAll(name).filter((v) => typeof v === 'string');

const idOf = (data: FormData) => Number(text(data, 'id')) || 0;
const nameOf = (id: number) => allTiles().find((t) => t.id === id)?.name ?? 'an app';

/** Looks for the icon, but doesn't hold up the page for a slow site. It arrives by itself then. */
async function look(id: number, always = false): Promise<string> {
	const tile = allTiles().find((t) => t.id === id);
	if (!tile) return '';
	const found = refreshSeems(tile, true).then(() => refreshIcon(tile, always));
	return Promise.race([found, new Promise<string>((done) => setTimeout(() => done('Its icon is still being looked for.'), 8000).unref())]);
}

export const actions: Actions = {
	save: async ({ request, locals }) => {
		const data = await request.formData();
		const id = idOf(data);
		const no = (message: string) => fail(400, { id, ok: false, message });
		const name = text(data, 'name', 60);
		if (!name) return no('Enter a name.');
		const url = URL.parse(text(data, 'url', 1000));
		if (!url || !['http:', 'https:'].includes(url.protocol)) return no('Enter a full address that starts with https://');
		const who = text(data, 'who');
		if (who !== 'everyone' && who !== 'some') return no('Pick who can see it.');
		const emails = who === 'some' ? split(text(data, 'emails', 1000)) : [];
		const wrong = emails.find((e) => !/^[^\s@]+@[^\s@]+$/.test(e));
		if (wrong) return no(`“${wrong}” isn’t an email address.`);
		const some = known([...all(data, 'seen').filter((s) => s !== EVERYONE && SEEN.test(s) && s.length <= 600 && (!s.startsWith('role:') || isRole(s.slice(5)))), ...split(text(data, 'groups', 500)).map((g) => `group:${g}`), ...emails.map((e) => `email:${e.toLowerCase()}`)]);
		if (who === 'some' && !some.length) return no('Pick at least one group or person.');
		const seenBy = who === 'everyone' ? [EVERYONE] : some;
		const from = text(data, 'iconFrom', 1000);
		const iconFrom = from ? URL.parse(from) : null;
		if (from && !/^https?:$/.test(iconFrom?.protocol ?? '')) return no('Enter a full address for the icon, or leave it empty.');
		const file = data.get('icon');
		const picture = file instanceof File && file.size ? file : null;
		if (picture && picture.size > MAX_ICON) return no('That picture is over 1 MB. Pick a smaller one.');
		const bytes = picture && new Uint8Array(await picture.arrayBuffer());
		if (bytes && !iconType(bytes)) return no('Use a PNG, JPEG, WebP, SVG or ICO picture for the icon.');
		const native = [...NATIVES, 'web' as const].find((n) => n === text(data, 'native')) ?? '';
		const saved = saveTile({ id, name, iconFrom: iconFrom?.href ?? '', url: url.href, seenBy, description: text(data, 'description', 120), group: text(data, 'group', 40), hidden: data.has('hidden'), native });
		if (data.has('iconBack')) forgetIcon(saved);
		if (bytes) uploadIcon(saved, bytes);
		audit(locals.user!.name, `${id ? 'Changed' : 'Added'} the app ${name}`);
		return { id, ok: true, message: [id ? 'Saved.' : `Added ${name}.`, await look(saved)].filter(Boolean).join(' ') };
	},
	icon: async ({ request }) => {
		const id = idOf(await request.formData());
		return { id, ok: true, message: (await look(id, true)) || 'This is the app’s newest icon.' };
	},
	order: async ({ request }) => {
		arrangeDefault(text(await request.formData(), 'order', 20_000).split(',').map(Number));
	},
	remove: async ({ request, locals }) => {
		const id = idOf(await request.formData());
		audit(locals.user!.name, `Removed the app ${nameOf(id)}`);
		removeTile(id);
	}
};
