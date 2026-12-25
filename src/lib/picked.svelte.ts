import { page } from '$app/state';

/**
 * Which row of a list is open in a Drawer. It is in the address, so Back closes it, it can be linked to, and it
 * works before the page's code has loaded. After sending a form without that code, the answer says which row it was.
 */
export function picked<F extends { id?: unknown }>(name: string, form: () => F | null | undefined) {
	let old = $state.raw<F | null | undefined>(null);
	const said = $derived(form() === old ? null : form());
	const id = $derived(page.url.searchParams.get(name) ?? (said?.id === undefined || said.id === null ? '' : String(said.id)));
	return {
		get id() { return id; },
		/** What the server answered since this row was opened. */
		get said() { return said; },
		link: (to: string | number) => `?${name}=${encodeURIComponent(to)}`,
		/** An answer about one row shouldn't still be there when it is opened again. */
		forget: () => void (old = form())
	};
}
