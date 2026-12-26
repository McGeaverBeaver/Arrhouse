<script lang="ts">
	import Drawer from '#lib/Drawer.svelte';
	import { clearAfter, keep } from '#lib/keep.ts';
	import { picked } from '#lib/picked.svelte.ts';
	import { mbps, RATINGS } from '#lib/streaming.ts';
	let { data, form } = $props();
	const open = picked('service', () => (form?.id === 'new' ? null : form));
	const one = $derived(data.services.find((s) => String(s.id) === open.id));
	const auto = (e: Event & { currentTarget: HTMLInputElement }) => e.currentTarget.form?.requestSubmit();

	let adding = $state<HTMLFormElement>();
	/** Fills in what the app list knows. */
	function take(e: Event & { currentTarget: HTMLSelectElement }) {
		const app = data.apps[Number(e.currentTarget.value)];
		e.currentTarget.value = '';
		if (!app || !adding) return;
		for (const name of ['name', 'host', 'port'] as const) (adding.elements.namedItem(name) as HTMLInputElement).value = app[name];
	}
</script>

{#snippet said(id: string)}{#if form?.id === id && form.message}<p class={form.ok ? 'good' : 'warn'} role="status">{form.message}</p>{/if}{/snippet}
{#snippet fields(name: string, host: string, port: string)}
	<div class="fields">
		<label class="field name">Name people see<input name="name" defaultValue={name} maxlength="40" placeholder="Photos" autocomplete="off" required /></label>
		<label class="field host">Address<input name="host" defaultValue={host} inputmode="url" placeholder="photos.{data.example}" autocomplete="off" autocapitalize="none" spellcheck="false" required /></label>
		<label class="field port">Port<input name="port" defaultValue={port} inputmode="numeric" maxlength="5" placeholder="443" autocomplete="off" /></label>
	</div>
{/snippet}

<p class="soft">Choose what the <a class="link" href="/settings/test" data-sveltekit-reload>streaming test</a> checks from each person’s own device.</p>
{#if open.said?.message && !one}<p class={['panel', open.said.ok ? 'good' : 'warn']} role="status">{open.said.message}</p>{/if}

<div class="sides">
	<div>
		<h2>Services to check</h2>
		{#if data.own || data.services.length}
			<ul class="rows">
				{#if data.own}
					{const own = $derived(data.own)}
					<li class="service still">
						<span class="main">
							<strong>{own.name}</strong>
							{#await own.how}<span class="soft">Looking up its addresses…</span>{:then how}<span class={how.ok ? 'good' : 'warn'}>{how.text}</span>{/await}
						</span>
						<form method="POST" action="?/own" {@attach keep}>
							<label class="switch"><input type="checkbox" name="on" aria-label="Check {own.name} in the test" checked={own.on} onchange={auto} /></label>
							<noscript><button class="btn sec">Save</button></noscript>
						</form>
					</li>
				{/if}
				{#each data.services as s (s.id)}
					<li class="service">
						<a class="row" href={open.link(s.id)} data-sveltekit-reset="false" onclick={open.forget}>
							<span class="main">
								<strong>{s.name}</strong><span class="soft">{s.host}, port {s.port}</span>
								{#await s.ok}<span class="soft">Checking…</span>{:then wrong}<span class={wrong ? 'warn' : 'good'}>{wrong ?? 'Answers'}</span>{/await}
							</span>
						</a>
						<form method="POST" action="?/check" {@attach keep}>
							<input type="hidden" name="id" value={s.id} />
							<label class="switch"><input type="checkbox" name="on" aria-label="Check {s.name} in the test" checked={s.on} onchange={auto} /></label>
							<noscript><button class="btn sec">Save</button></noscript>
						</form>
					</li>
				{/each}
			</ul>
			{#if data.own}<p class="soft empty">{data.own.name} is already connected, so there’s nothing to fill in. If people reach it at an address of your own too, add a service called {data.own.name} with that address. The test then tries both.</p>{/if}
		{:else}<p class="soft empty">Nothing yet, so the test only measures the connection. Connect {data.server} to also check that people can reach it.</p>{/if}

		<form method="POST" action="?/save" class="panel stack" bind:this={adding} {@attach clearAfter}>
			<h2>Add another service</h2>
			{#if data.apps.length}
				<label class="field">From the app list<select onchange={take}><option value="">Or fill it in yourself</option>{#each data.apps as a, i (i)}<option value={i}>{a.name}</option>{/each}</select></label>
			{/if}
			{@render fields('', '', '')}
			<p class="soft">People see only the name. Use the address that their own devices use.{data.secure ? ' It has to work with HTTPS, because this site does, and browsers block anything else from it.' : ''}</p>
			{@render said('new')}
			<div class="acts"><button class="btn pri">Check and add</button></div>
		</form>
	</div>

	<div>
		<h2>The test</h2>
		<div class="panel stack">
			<form method="POST" action="?/turn" {@attach keep}>
				<label class="switch"><span>People can run the test<small>They find it in Settings, and when they report a problem</small></span><input type="checkbox" name="on" checked={data.on} onchange={auto} /></label>
				<noscript><button class="btn sec">Save</button></noscript>
			</form>
			<p class="soft limits">{data.server === 'Plex' ? 'The speed is measured straight from Plex, the way movies come in, also when this site is behind Cloudflare. There’s nothing to set up. A device that can’t reach Plex directly is tested through this site instead.' : 'The speed is measured through this site. When movies take another way, their speed can differ.'}</p>
			<p class="soft limits">Only people who are signed in can run the test. Two can run it at the same time, and a third person waits until one is done. A test takes about 20 seconds and uses up to 200 MB.</p>
		</div>

		<h2>Latest results</h2>
		{#if data.results.length}
			<ul class="rows results">
				{#each data.results as r (r.id)}
					<li class="still">
						<span class="main"><strong>{r.who}</strong><span class="soft">{r.where}</span>{#if r.relay}<span class="warn">Plex only through its relay</span>{/if}{#if r.missing}<span class="warn">No answer from {r.missing}</span>{/if}</span>
						<span class="how"><strong style:color={RATINGS[r.level].color}>{RATINGS[r.level].name}</strong><span class="soft">{mbps(r.speed)}, {Math.round(r.idle)} ms</span></span>
						{#if r.facts.length}
							<details>
								<summary>What it can play<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></summary>
								<dl>{#each [{ name: 'Speed measured', value: r.plex ? 'Straight from Plex' : 'Through this site' }, ...r.facts] as f (f.name)}<div><dt>{f.name}</dt><dd>{f.value}</dd></div>{/each}</dl>
								<p class="soft">This is what the browser said. Apps on the same device can often play more.</p>
							</details>
						{/if}
					</li>
				{/each}
			</ul>
		{:else}<p class="soft empty">Nobody has tested yet.</p>{/if}
	</div>
</div>

{#if one}
	{const s = $derived(one)}
	<Drawer title={s.name} about="{s.host}, port {s.port}" onleave={open.forget}>
		<form method="POST" action="?/save" class="in" {@attach keep}>
			<input type="hidden" name="id" value={s.id} />
			<div class="part">{@render fields(s.name, s.host, s.port)}</div>
			<div class="foot">
				{#if open.said?.message}<p class={open.said.ok ? 'good' : 'warn'} role="status">{open.said.message}</p>{/if}
				<div class="acts"><button class="btn pri">Save</button><button class="txt" formaction="?/remove" formnovalidate>Remove</button></div>
			</div>
		</form>
	</Drawer>
{/if}

<style>
	.sides {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
		gap: 12px 32px;
		align-items: start;
	}
	.sides > div {
		min-width: 0;
	}
	.sides h2 {
		margin: 14px 0 12px;
		font-size: 20px;
	}
	.panel h2 {
		margin: 0;
	}
	.link {
		text-decoration: underline;
		text-underline-offset: 4px;
	}
	.service {
		display: flex;
		align-items: center;
	}
	.service .row {
		flex: 1;
		min-width: 0;
	}
	.service form {
		flex: none;
		padding-right: 18px;
	}
	.service.still form {
		padding-right: 0;
	}
	.service .good,
	.service .warn {
		font-size: 15px;
	}
	.fields {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 100px;
		gap: 14px;
	}
	.name {
		grid-column: 1 / -1;
	}
	.panel .soft,
	.empty {
		font-size: 15px;
	}
	.empty {
		margin-bottom: 18px;
	}
	.results li {
		flex-wrap: wrap;
		align-items: flex-start;
	}
	/* Beside the rating, also when there's more in it than fits. */
	.results .main {
		flex: 1 0 0;
	}
	.results details {
		flex: 1 0 100%;
	}
	summary {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		list-style: none;
		cursor: pointer;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	dl {
		margin: 0 0 10px;
	}
	dl div {
		display: flex;
		justify-content: space-between;
		gap: 14px;
		padding: 6px 0;
		border-top: 1px solid var(--line);
		font-size: 15px;
	}
	dt {
		flex: none;
		color: var(--soft);
	}
	dd {
		margin: 0;
		text-align: right;
	}
	details p {
		font-size: 14px;
	}
	summary svg {
		color: var(--soft);
	}
	details[open] summary svg {
		rotate: 180deg;
	}
	.limits {
		border-top: 1px solid var(--line);
		padding-top: 12px;
	}
	.how {
		flex: none;
		display: grid;
		text-align: right;
		line-height: 1.4;
	}
	.how strong {
		font-weight: 600;
	}
</style>
