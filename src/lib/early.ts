import { onMount } from 'svelte';

/**
 * On a slow phone someone can type before the page's scripts run, and starting those puts back what the server sent.
 * This keeps what was typed. For the outermost layout, because it starts before everything in it.
 * The fields are remembered in app.html, so one that the browser filled again by itself doesn't count.
 */
export function keepEarly() {
	if (typeof window === 'undefined') return;
	const typed = [...(window.typedEarly ?? [])].filter((e) => !/^(checkbox|radio|file)$/.test(e.type)).map((field) => ({ field, value: field.value }));
	onMount(() => {
		delete window.typedEarly;
		for (const { field, value } of typed) {
			if (!field.isConnected || field.value === value) continue;
			field.value = value;
			field.dispatchEvent(new Event('input', { bubbles: true }));
		}
	});
}
