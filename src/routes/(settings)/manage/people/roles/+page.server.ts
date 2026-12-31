import { error, fail } from '@sveltejs/kit';
import { audit } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { mayRoles } from '#lib/server/owner.ts';
import { addRole, countOf, isRole, MAX_NAME, mayRemove, removeRole, renameRole, roleName, roles } from '#lib/server/roles.ts';
import { oidcOn } from '#lib/server/server-login.ts';
import { allTiles, forgetRole } from '#lib/server/tiles.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (!mayRoles(locals)) error(403, 'This page is for admins.');
	const tiles = allTiles();
	return {
		groups: oidcOn() && locals.manages.includes('sign-in'),
		roles: roles().map((r) => ({ id: r.id, name: r.name, people: countOf(r.id), may: mayRemove(r.id), apps: tiles.filter((t) => t.seenBy.includes('everyone') || t.seenBy.includes(`role:${r.id}`)).map((t) => t.name) }))
	};
};

export const actions: Actions = {
	save: async ({ request, locals }) => {
		if (!mayRoles(locals)) error(403, 'This page is for admins.');
		const data = await request.formData();
		const [id, name] = [text(data, 'id'), text(data, 'name', MAX_NAME)];
		const no = (message: string) => fail(400, { id, ok: false, message });
		if (id && !isRole(id)) return no('This role is gone. Reload the page.');
		const was = id && roleName(id);
		const wrong = id ? renameRole(id, name) : addRole(name);
		if (wrong) return no(wrong);
		if (was !== name) audit(locals.user!.name, id ? `Renamed the role ${was} to ${name}` : `Added the role ${name}`);
		return { id, ok: true, message: id ? 'Saved.' : `Added ${name}.` };
	},
	remove: async ({ request, locals }) => {
		if (!mayRoles(locals)) error(403, 'This page is for admins.');
		const data = await request.formData();
		const [id, to] = [text(data, 'id'), text(data, 'to')];
		const was = roleName(id);
		const wrong = removeRole(id, to, forgetRole);
		if (wrong) return fail(400, { id, ok: false, message: wrong });
		audit(locals.user!.name, `Removed the role ${was}. Its people have the role ${roleName(to)} now`);
		return { id: '', ok: true, message: `Removed ${was}.` };
	}
};
