<script lang="ts">
	import { applyAction, deserialize } from '$app/forms';
	import { devicePush } from './device-push.svelte.ts';
	import { install } from './install.svelte.js';
	import { keep } from './keep.ts';
	import type { AlertKind, AlertRow, BellRow } from './types.ts';
	/** The notifications somebody gets: whether this device shows them, and which ones on all of their devices. */
	let { key, rows, bells }: { key: string; rows: AlertRow[]; /** What they follow. */ bells: BellRow[] } = $props();
	const push = devicePush(() => key);
	let open = $state(false);
	/** What was just pressed, until the page has it from the server. */
	let changed = $state<Partial<Record<AlertKind, boolean>>>({});
	let problem = $state('');
	async function turn(kind: AlertKind, on: boolean) {
		problem = '';
		changed[kind] = on;
		try {
			const body = new FormData();
			body.set('kind', kind);
			if (on) body.set('on', '1');
			const r = deserialize(await (await fetch('/settings?/alert', { method: 'POST', body, headers: { accept: 'application/json', 'x-sveltekit-action': 'true' } })).text());
			if (r.type === 'redirect') return void (await applyAction(r));
			if (r.type !== 'success') throw new Error('refused');
		} catch {
			if (changed[kind] === on) changed[kind] = !on;
			problem = 'That wasn’t saved. Please try again.';
		}
	}
	const groups = $derived([{ name: 'For you', rows: rows.filter((r) => !r.site) }, { name: 'Running the site', rows: rows.filter((r) => r.site) }].filter((g) => g.rows.length));
</script>

<section id="notifications" aria-labelledby="notifications-title">
	<h2 id="notifications-title">Notifications</h2>
	<div class="here">
		{#if push.phase === 'on' || push.phase === 'off' || push.phase === 'unknown'}
			<label class="switch"><span>On this device</span><input type="checkbox" role="switch" checked={push.phase === 'on'} disabled={push.busy || push.phase === 'unknown'} onclick={(e) => { e.preventDefault(); void push.turn(push.phase !== 'on'); }} /></label>
		{:else if push.phase === 'install'}
			<p>On an iPhone or iPad, they work once this site is on your Home Screen.</p>
			<button class="btn sec" onclick={() => (install.asking = true)}>Show me how</button>
		{:else if push.phase === 'blocked'}<p>This device blocks them. You can allow them in your browser’s settings.</p>
		{:else}<p class="soft">This browser can’t show them.</p>{/if}
		{#if push.problem}<p class="warn" role="alert">{push.problem}</p>{/if}
	</div>
	<button class="txt phone-only" aria-expanded={open} aria-controls="notification-kinds" onclick={() => (open = !open)}>Choose which ones</button>
	<div id="notification-kinds" class={['cols', open && 'open']}>
		{#each groups as g (g.name)}
			<div>
				<h3>{g.name}</h3>
				{#each g.rows as r (r.kind)}
					<label class="switch"><span>{r.name}</span><input type="checkbox" role="switch" checked={changed[r.kind] ?? r.on} onchange={(e) => void turn(r.kind, e.currentTarget.checked)} /></label>
				{/each}
			</div>
		{/each}
	</div>
	{#if problem}<p class="warn" role="alert">{problem}</p>{/if}
	{#if bells.length}
		<div class="bells">
			<h3>What I follow</h3>
			<ul>
				{#each bells as b (b.slug)}
					<li><a href="/title/{b.slug}" data-sveltekit-preload-data="off"><strong>{b.title}</strong><span class="soft">{b.what}</span></a><form method="POST" action="/settings?/stop" {@attach keep}><input type="hidden" name="title" value={b.slug} /><button class="txt" aria-label="Stop following {b.title}">Stop</button></form></li>
				{/each}
			</ul>
		</div>
	{/if}
</section>

<style>
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 6px;
		padding: 18px 0;
		border-bottom: 1px solid var(--line);
		scroll-margin-top: 90px;
	}
	.here {
		display: grid;
		justify-items: start;
		gap: 10px;
		max-width: 420px;
	}
	.here .switch {
		width: 100%;
	}
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
		gap: 20px 60px;
		margin-top: 8px;
	}
	h3 {
		margin-bottom: 4px;
		font-size: 15px;
		font-weight: 500;
		color: var(--soft);
	}
	.txt {
		justify-self: start;
	}
	.bells {
		max-width: 620px;
		margin-top: 18px;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		gap: 14px;
		border-top: 1px solid var(--line);
	}
	li a {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px 14px;
		min-height: 48px;
		padding: 8px 0;
		overflow-wrap: anywhere;
	}
	@media (max-width: 899px) {
		.cols:not(.open) {
			display: none;
		}
	}
</style>
