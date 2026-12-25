<script lang="ts">
	import type { Snippet } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	/** One row of a list, opened: beside the list on a computer, over the whole screen on a phone. */
	let { title, about = '', face, children, onleave }: { title: string; about?: string; face?: Snippet; children: Snippet; onleave?: () => void } = $props();

	// Opened from the list, so going back closes it without leaving a second list behind.
	let fromList = false;
	afterNavigate(({ from }) => {
		if (from && from.url.pathname === page.url.pathname && !from.url.search) fromList = true;
	});

	let dialog: HTMLDialogElement;
	function show(node: HTMLDialogElement) {
		dialog = node;
		node.removeAttribute('open');
		node.showModal();
	}
	function closed() {
		// Long enough for it to slide away.
		setTimeout(() => {
			onleave?.();
			if (fromList) history.back();
			else void goto(page.url.pathname, { replace: true, reset: false });
		}, 180);
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog open aria-labelledby="drawer" {@attach show} onclose={closed} onclick={(e) => e.target === dialog && dialog.close()}>
	<header>
		{@render face?.()}
		<div>
			<h2 id="drawer">{title}</h2>
			{#if about}<p class="soft">{about}</p>{/if}
		</div>
		<a href={page.url.pathname} aria-label="Close" onclick={(e) => { e.preventDefault(); dialog.close(); }}>
			<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
		</a>
	</header>
	{@render children()}
</dialog>

<style>
	dialog {
		position: fixed;
		z-index: 8;
		inset: 0 0 0 auto;
		width: 100%;
		max-width: 100%;
		height: 100dvh;
		max-height: 100dvh;
		margin: 0;
		padding: 0;
		border: 0;
		background: var(--card);
		color: var(--ink);
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: thin;
	}
	dialog[open] {
		display: flex;
		flex-direction: column;
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.6);
	}
	header {
		position: sticky;
		z-index: 2;
		top: 0;
		flex: none;
		display: flex;
		align-items: center;
		gap: 14px;
		padding: calc(16px + var(--top)) max(20px, var(--edge)) 14px;
		background: var(--card);
	}
	header div {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	h2 {
		font-size: 22px;
	}
	header p {
		margin-top: 3px;
		font-size: 15px;
		line-height: 1.35;
	}
	header a {
		align-self: start;
		flex: none;
		width: 44px;
		height: 44px;
		margin-right: -8px;
		display: grid;
		place-items: center;
		border-radius: 50%;
	}
	header a:hover {
		background: var(--card2);
	}
	/* What is inside: groups of settings, and buttons that stay in reach. */
	dialog :global(form.in) {
		flex: 1;
		display: flex;
		flex-direction: column;
	}
	dialog :global(.part) {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
		padding: 20px max(20px, var(--edge)) 24px;
		border-top: 1px solid var(--line);
		overflow-wrap: anywhere;
	}
	dialog :global(.part > h3) {
		font-size: 17px;
	}
	dialog :global(.foot) {
		position: sticky;
		z-index: 2;
		bottom: 0;
		margin-top: auto;
		display: grid;
		gap: 10px;
		padding: 14px max(20px, var(--edge)) calc(16px + env(safe-area-inset-bottom));
		border-top: 1px solid var(--line);
		background: var(--card);
		font-size: 15px;
	}
	@media (min-width: 700px) {
		dialog {
			width: 500px;
			border-radius: 20px 0 0 20px;
		}
		header {
			padding-inline: 28px 24px;
		}
		dialog :global(.part),
		dialog :global(.foot) {
			padding-inline: 28px;
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		dialog,
		dialog::backdrop {
			transition: translate 0.24s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.2s, display 0.24s allow-discrete, overlay 0.24s allow-discrete;
		}
		dialog:not([open]) {
			translate: 48px 0;
			opacity: 0;
		}
		dialog:not([open])::backdrop {
			opacity: 0;
		}
		@starting-style {
			dialog[open] {
				translate: 48px 0;
				opacity: 0;
			}
			dialog[open]::backdrop {
				opacity: 0;
			}
		}
	}
</style>
