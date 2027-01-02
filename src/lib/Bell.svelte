<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { allowHere } from './device-push.svelte.ts';
	import { install } from './install.svelte.ts';
	/** Hears about a title, or stops that. `note` is what came of it, for the page to show where there is room. */
	let { title, name, on: was, small = false, note = $bindable('') }: { title: string; name: string; on: boolean; small?: boolean; note?: string } = $props();
	let on = $state(untrack(() => was));
	let busy = $state(false);
	let presses = 0;
	async function press() {
		if (busy) return;
		const next = !on;
		const mine = ++presses;
		[busy, note, on] = [true, '', next];
		// First, because browsers only ask right after a press. Nothing waits for the answer, which may never come.
		const asking = next && !page.data.demo ? allowHere() : null;
		try {
			const r = await fetch('/bell', { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title, on: next }) });
			const said = (await r.json()) as { ok: boolean; message: string };
			note = said.message;
			if (!said.ok) on = !next;
			else void asking?.then((here) => {
				if (mine !== presses || here === 'on') return;
				if (here === 'install') install.asking = true;
				else note = 'It’s on your list, but this device doesn’t show notifications.';
			});
		} catch {
			on = !next;
			note = 'That didn’t work. Please try again.';
		} finally {
			busy = false;
		}
	}
</script>

<button type="button" class={small ? 'bell' : 'btn sec big'} aria-pressed={on} aria-busy={busy} aria-label="Notify me about {name}" title={small ? (on ? 'Notifying you' : 'Notify me') : undefined} onclick={press}>
	<svg width="20" height="20" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.500 7 2.500 7h-17S6 15 6 9zM10 20a2.300 2.300 0 0 0 4 0" /></svg>{#if !small}{on ? 'Notifying you' : 'Notify me'}{/if}
</button>

<style>
	button {
		gap: 9px;
	}
	button[aria-pressed='true'] svg {
		color: var(--acc);
	}
	.bell {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border-radius: 50%;
		background: var(--card2);
	}
</style>
