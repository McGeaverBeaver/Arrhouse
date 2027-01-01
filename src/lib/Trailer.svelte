<script lang="ts">
	import { PLAYERS } from './trailer.ts';
	/** A button that plays a trailer in a popup. Nothing is asked of YouTube before somebody presses it. */
	let { keys, title, label = 'Trailer', big = false }: { /** The likeliest first. */ keys: string[]; title: string; label?: string; big?: boolean } = $props();
	let dialog = $state<HTMLDialogElement>();
	let frame = $state<HTMLIFrameElement>();
	let screen = $state<HTMLDivElement>();
	let on = $state(false);
	/** Which trailer, and which player. */
	let at = $state(0);
	let player = $state(0);
	let blocked = $state(false);
	let full = $state(false);
	const src = $derived(`${PLAYERS[player]}/embed/${keys[at]}?${new URLSearchParams({ autoplay: '1', playsinline: '1', rel: '0', enablejsapi: '1' })}`);
	const id = $props.id();

	function open() {
		[at, player, blocked] = [0, 0, false];
		on = true;
		dialog?.showModal();
	}
	/** The owner of a video can keep it from playing on other sites. Another trailer may still do. */
	function next() {
		if (at + 1 < keys.length) at++;
		else blocked = true;
	}

	// The player tells how it goes, once it's asked. That needs no script of YouTube's in this page.
	$effect(() => {
		if (!on || blocked) return;
		const [origin, to] = [PLAYERS[player], frame];
		const key = keys[at];
		// A proxy can send a header that keeps YouTube from filling the screen. Then the page does that itself.
		const policy = (to as (HTMLIFrameElement & { featurePolicy?: { allowsFeature(name: string, origin: string): boolean } }) | undefined)?.featurePolicy;
		full = policy !== undefined && document.fullscreenEnabled && !policy.allowsFeature('fullscreen', origin);
		const ask = setInterval(() => to?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id, channel: 'widget' }), origin), 300);
		const quiet = setTimeout(() => clearInterval(ask), 15_000);
		const heard = (e: MessageEvent) => {
			if (e.origin !== origin || e.source !== to?.contentWindow || typeof e.data !== 'string') return;
			let said: { event?: string } | null = null;
			try {
				said = JSON.parse(e.data);
			} catch {
				return;
			}
			clearInterval(ask);
			if (said?.event === 'onError' && key === keys[at]) next();
		};
		/** The browser wasn't allowed to show the player. */
		const refused = (e: SecurityPolicyViolationEvent) => {
			if (!e.blockedURI.startsWith(origin) || e.disposition !== 'enforce' || origin !== PLAYERS[player]) return;
			if (player + 1 < PLAYERS.length) player++;
			else blocked = true;
		};
		addEventListener('message', heard);
		document.addEventListener('securitypolicyviolation', refused);
		return () => {
			clearInterval(ask);
			clearTimeout(quiet);
			removeEventListener('message', heard);
			document.removeEventListener('securitypolicyviolation', refused);
		};
	});
</script>

<button type="button" class={['btn sec', big && 'big']} aria-haspopup="dialog" aria-label="{label}: {title}" onclick={open}>
	<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM10 9.200v5.600l4.800-2.800z" /></svg>{label}
</button>

<!-- A click on the dimmed page around the dialog lands on the dialog itself. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby={id} onclose={() => (on = false)} onclick={(e) => e.target === dialog && dialog?.close()}>
	{#if on}
		<div class="top">
			<h2 {id}>{title}</h2>
			<button type="button" class="close" aria-label="Close" onclick={() => dialog?.close()}>
				<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
			</button>
		</div>
		<div class="screen" bind:this={screen}>
			{#if blocked}<p role="alert">This trailer only plays on YouTube.</p>
			{:else}
				{#key src}
					<!-- YouTube refuses to play without the name of the site. Only that is sent, not the page. -->
					<iframe bind:this={frame} {src} title="Trailer: {title}" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
				{/key}
			{/if}
		</div>
		<div class="end">
			<a class="txt" href="https://www.youtube.com/watch?v={keys[at]}" target="_blank" rel="noreferrer">Open on YouTube</a>
			{#if full && !blocked}<button type="button" class="txt" onclick={() => screen?.requestFullscreen()}>Full screen</button>{/if}
		</div>
	{/if}
</dialog>

<style>
	.top,
	.end {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 10px 12px 10px 20px;
	}
	h2 {
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: 19px;
	}
	.close {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 50%;
	}
	.screen {
		display: grid;
		place-items: center;
		aspect-ratio: 16 / 9;
		background: #000;
	}
	.screen:fullscreen {
		aspect-ratio: auto;
	}
	iframe {
		display: block;
		width: 100%;
		height: 100%;
		border: 0;
	}
	.screen p {
		padding: 20px;
		text-align: center;
	}
	.end {
		padding: 8px 20px calc(8px + env(safe-area-inset-bottom));
	}
	/* The picture never gets higher than what fits, also on a phone on its side. */
	dialog {
		width: min(100%, calc((100dvh - 210px) * 16 / 9));
		min-width: min(100%, 320px);
		margin-inline: auto;
	}
	@media (min-width: 700px) {
		dialog {
			width: min(1120px, 94vw, calc((100dvh - 210px) * 16 / 9));
		}
	}
</style>
