<script lang="ts">
	import { onMount } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { appLink, install, mayAsk, notNow, startInstall, triedApp } from './install.svelte.js';
	let dialog = $state<HTMLDialogElement>();
	const name = $derived(page.data.site?.name ?? 'this site');
	const by = $derived(install.way);

	/** Asks by itself on a phone, but never over a popup, over what someone is typing, or while signing in. */
	function ask() {
		if (install.asking || !page.data.user || page.url.pathname.startsWith('/auth/') || !mayAsk()) return;
		if (document.querySelector('dialog[open]') || document.activeElement?.matches('input, select, textarea')) return;
		install.asking = true;
	}
	let ready = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const soon = () => {
		clearTimeout(timer);
		timer = setTimeout(ask, 900);
	};
	onMount(() => {
		ready = true;
		return () => clearTimeout(timer);
	});
	$effect(() => {
		if (ready && install.way) soon();
	});
	// It may have been a bad moment before.
	afterNavigate(soon);

	$effect(() => {
		if (install.asking) dialog?.showModal();
		else dialog?.close();
	});
	const close = () => install.asking && notNow();
</script>

{#snippet share()}<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 6.500 12 2.500l4 4M8 10H5v11h14V10h-3" /></svg>{/snippet}
{#snippet add()}<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.500" y="3.500" width="17" height="17" rx="4" /><path d="M12 8v8M8 12h8" /></svg>{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog bind:this={dialog} class="sheet" aria-labelledby="install" onclick={(e) => e.target === dialog && close()} onclose={close}>
	{#if install.asking}
		<div class="all">
			<div class="head">
				<img src="/app-icon/192.png?v={page.data.iconVersion}" alt="" width="64" height="64" />
				<div>
					<h2 id="install">{by === 'open' ? `Open ${name} in the app?` : by === 'find' ? `${name} is on your Home Screen` : `Install ${name}`}</h2>
					<p class="soft">{by === 'open' ? 'It’s already on this phone.' : by === 'find' ? 'This browser can’t open it for you. Tap its icon there.' : 'Opens full screen from your Home Screen, like an app.'}</p>
				</div>
			</div>
			{#if by === 'safari'}
				<p>This only works in Safari. Open <strong>{page.url.host}</strong> there.</p>
			{:else if by === 'iphone'}
				<ol>
					<li><span>Tap {@render share()} <b>Share</b><small>Don’t see it? Tap the three dots ••• first.</small></span></li>
					<li><span>Scroll down and tap {@render add()} <b>Add to Home Screen</b><small>If it’s not there, tap View More or Edit Actions.</small></span></li>
					<li><span>Tap <b>Add</b><small>If you see Open as Web App, leave it on. You may have to sign in once more in the app.</small></span></li>
				</ol>
			{:else if by === 'menu'}
				<ol>
					<li><span>Open your browser’s menu<small>Usually three dots ⋮ or three lines.</small></span></li>
					<li><span>Tap <b>Install app</b> or <b>Add to Home screen</b></span></li>
				</ol>
			{/if}
			<div class="buttons">
				{#if by === 'open'}
					<a class="btn pri big" href={appLink()} onclick={() => { triedApp(); notNow(); }}>Open the app</a>
					<button class="btn sec big" onclick={() => notNow()}>Stay here</button>
				{:else if by === 'button'}
					<button class="btn pri big" onclick={startInstall}>Install</button>
					<button class="btn sec big" onclick={() => notNow()}>Not now</button>
				{:else if by === 'iphone'}
					<button class="btn sec big" onclick={() => notNow()}>Not now</button>
					<button class="btn sec big" onclick={() => notNow(true)}>I already have it</button>
				{:else}
					<button class="btn pri big" onclick={() => notNow()}>OK</button>
				{/if}
			</div>
		</div>
	{/if}
</dialog>

<style>
	.all {
		display: flex;
		flex-direction: column;
		gap: 18px;
		padding: 28px 20px calc(24px + env(safe-area-inset-bottom));
	}
	.head {
		display: flex;
		align-items: center;
		gap: 16px;
	}
	.head img {
		border-radius: 14px;
	}
	.head p {
		margin-top: 4px;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
	}
	.buttons > * {
		flex: 1 1 140px;
	}
	ol {
		margin: 0;
		padding: 0;
		list-style: none;
		counter-reset: step;
	}
	li {
		counter-increment: step;
		display: flex;
		gap: 16px;
		padding: 14px 0;
		border-bottom: 1px solid var(--line);
		font-size: 17px;
	}
	li::before {
		content: counter(step);
		flex: none;
		width: 1ch;
		font-weight: 600;
		color: var(--acc);
	}
	small {
		display: block;
		font-size: 15px;
		color: var(--soft);
	}
	svg {
		vertical-align: -4px;
	}
</style>
