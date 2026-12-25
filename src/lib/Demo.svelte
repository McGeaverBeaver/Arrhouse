<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import Toast from './Toast.svelte';
	/** The mark on every page of the public demo. Nothing in a demo leads away from it, except the link here. */
	let { name, admin }: { name: string; admin: boolean } = $props();
	let dialog: HTMLDialogElement;
	let said = $state<{ ok: boolean; message: string } | null>(null);
	const inside = $derived(!page.route.id?.startsWith('/auth/'));

	onMount(() => {
		const stay = (e: MouseEvent) => {
			const a = (e.target as Element).closest?.('a[href]');
			if (!(a instanceof HTMLAnchorElement) || a.origin === location.origin || a.dataset.out !== undefined) return;
			e.preventDefault();
			e.stopPropagation();
			document.querySelector<HTMLDialogElement>('dialog.sheet[open]')?.close();
			said = { ok: true, message: a.origin.includes('plex') ? 'On your own site this opens Plex.' : 'On your own site this opens the app.' };
		};
		// The middle button opens a new tab without a click.
		const middle = (e: MouseEvent) => e.button === 1 && stay(e);
		addEventListener('click', stay, true);
		addEventListener('auxclick', middle, true);
		return () => {
			removeEventListener('click', stay, true);
			removeEventListener('auxclick', middle, true);
		};
	});
</script>

<button class={['mark', inside && 'inside']} type="button" onclick={() => dialog.showModal()} aria-haspopup="dialog">Demo</button>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog bind:this={dialog} class="sheet" aria-labelledby="demo" onclick={(e) => e.target === dialog && dialog.close()}>
	<div class="stack">
		<h2 id="demo">This is a demo of Arrhouse</h2>
		<p class="soft">Try anything: approve a request, pause a download, change a setting. The titles and people are made up, and what you change is only here for you. It’s gone a few minutes after you leave.</p>
		{#if inside}
			<form method="POST" class="ways">
				<button class={['way', admin && 'on']} formaction="/demo/admin" aria-current={admin || undefined}><b>The admin’s view</b><span class="soft">Activity, the library and all settings</span></button>
				<button class={['way', !admin && 'on']} formaction="/demo/person" aria-current={!admin || undefined}><b>A friend’s view</b><span class="soft">What family and friends see</span></button>
			</form>
			<p class="soft">You’re signed in as {name}.</p>
		{/if}
		<div class="acts">
			<a class="btn pri" href="https://github.com/McGeaverBeaver/Arrhouse" target="_blank" rel="noopener" data-out>Get Arrhouse on GitHub</a>
			<form method="POST" action="/demo/again"><button class="btn sec">Start over</button></form>
			<button class="btn sec" type="button" onclick={() => dialog.close()}>Close</button>
		</div>
	</div>
</dialog>
<Toast form={said} />

<style>
	.mark {
		position: fixed;
		z-index: 6;
		left: max(16px, var(--edge));
		bottom: calc(16px + env(safe-area-inset-bottom));
		min-height: 36px;
		padding: 0 16px;
		border: 1px solid rgb(255 255 255 / 0.16);
		border-radius: 18px;
		background: rgb(28 28 31 / 0.92);
		color: var(--ink);
		font-size: 14px;
		font-weight: 600;
		box-shadow: 0 6px 20px rgb(0 0 0 / 0.4);
	}
	.mark:hover {
		background: var(--card2);
	}
	.stack {
		display: grid;
		gap: 18px;
		padding: 28px 20px calc(28px + env(safe-area-inset-bottom));
	}
	.ways {
		display: grid;
		gap: 10px;
	}
	.way {
		display: grid;
		gap: 2px;
		padding: 14px 18px;
		border: 2px solid var(--line);
		border-radius: 12px;
		text-align: left;
	}
	.way:hover {
		background: var(--card2);
	}
	.way.on {
		border-color: var(--acc);
	}
	.way span {
		font-size: 15px;
	}
	@media (max-width: 899px) {
		/* Above the bar at the bottom. */
		.inside {
			bottom: calc(84px + env(safe-area-inset-bottom));
		}
	}
	@media (min-width: 700px) {
		.stack {
			padding: 32px;
		}
		.ways {
			grid-template-columns: 1fr 1fr;
		}
	}
</style>
