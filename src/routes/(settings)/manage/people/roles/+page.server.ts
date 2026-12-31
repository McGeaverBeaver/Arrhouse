import { error, fail } from '@sveltejs/kit';
import { audit } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { mayRoles } from '#lib/server/owner.ts';
import { inWords } from '#lib/rights.ts';
import { RIGHTS } from '#lib/types.ts';
import { addRole, countOf, isRole, MAX_NAME, mayBecome, mayHaveRights, mayRemove, removeRole, renameRole, rightsIn, roleName, roles, setRights } from '#lib/server/roles.ts';
import { oidcOn } from '#lib/server/server-login.ts';
import { allTiles, forgetRole } from '#lib/server/tiles.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (!mayRoles(locals)) error(403, 'This page is for admins.');
	const tiles = allTiles();
	return {
		/** Nobody gives a role more than they may do themselves. */
		mine: locals.rights,
		groups: oidcOn() && locals.manages.includes('sign-in'),
		roles: roles().map((r) => ({ id: r.id, name: r.name, people: countOf(r.id), may: mayRemove(r.id), rights: mayHaveRights(r.id) ? rightsIn(r.id) : null, does: mayHaveRights(r.id) ? inWords(rightsIn(r.id)) : '', to: mayBecome(r.id).map(({ id, name }) => ({ id, name })), apps: tiles.filter((t) => t.seenBy.includes('everyone') || t.seenBy.includes(`role:${r.id}`)).map((t) => t.name) }))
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
		const had = id ? rightsIn(id) : [];
		const wanted = data.getAll('right');
		// What someone may not do themselves, they can't give or take away either.
		const rights = RIGHTS.filter((r) => (data.has('rights') && locals.rights.includes(r) ? wanted.includes(r) : had.includes(r)));
		if (id && !mayHaveRights(id) && data.has('rights')) return no('This role always has the same rights.');
		if (rights.includes('downloads') && !rights.includes('movies') && !rights.includes('shows')) return no('Downloads needs movies or TV shows too.');
		const wrong = id ? renameRole(id, name) : addRole(name, rights);
		if (wrong) return no(wrong);
		if (rights.join() !== had.join()) {
			if (id) setRights(id, rights);
			audit(locals.user!.name, `The role ${name} ${rights.length ? `manages ${inWords(rights)}` : 'manages nothing'} now`);
		}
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
