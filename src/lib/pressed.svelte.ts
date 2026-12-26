import { SvelteSet } from 'svelte/reactivity';

/** Alerts that were just pressed here. They are gone at once, before the server has answered. */
export const pressed = new SvelteSet<string>();
