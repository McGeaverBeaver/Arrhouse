<script lang="ts">
	import { tick } from 'svelte';
	import WithRemove from '#lib/WithRemove.svelte';
	import Drawer from '#lib/Drawer.svelte';
	import { clearAfter, keep } from '#lib/keep.ts';
	import { picked } from '#lib/picked.svelte.ts';
	import { mbps, RATINGS, SHOW } from '#lib/streaming.ts';
	import type { Results } from '#lib/server/tester.ts';
	let { data, form } = $props();
	const open = picked('service', () => (form?.id === 'new' ? null : form));
	const one = $derived(data.services.find((s) => String(s.id) === open.id));
	const auto = (e: Event & { currentTarget: HTMLInputElement }) => e.currentTarget.form?.requestSubmit();

	/** Another page of results, when somebody asked for one. Fetched apart, so the services aren't all checked again. */
	let turned = $state.raw<Results | null>(null);
	const results = $derived(turned ?? data.results);
	let lately = $state<HTMLElement>();
	let turning = $state(false);
	async function turn(show: number, page: number) {
		if (turning) return;
		turning = true;
		const answer = await fetch(`/manage/test/results?show=${show}&page=${page}`, { redirect: 'error' }).then((r) => (r.ok ? (r.json() as Promise<Results>) : null)).catch(() => null);
		turning = false;
		if (!answer) return;
		turned = answer;
		await tick();
		if (lately && lately.getBoundingClientRect().top < 0) lately.scrollIntoView();
	}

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

<p class="soft">What the <a class="link" href="/settings/test" data-sveltekit-reload>streaming test</a> checks.</p>
{#if open.said?.message && !one}<p class={['panel', open.said.ok ? 'good' : 'warn']} role="status">{open.said.message}</p>{/if}

<section class="panel">
	<header><h2>The test</h2></header>
	<form method="POST" action="?/turn" {@attach keep}>
		<label class="switch"><span>People can run the test</span><input type="checkbox" name="on" checked={data.on} onchange={auto} /></label>
		<noscript><button class="btn sec">Save</button></noscript>
	</form>
</section>

<section class="panel">
	<header><h2>Services to check</h2></header>
	<div>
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
		{:else}<p class="soft empty">Nothing yet. Connect {data.server} to check it too.</p>{/if}

	</div>
</section>

<section class="panel">
	<header><h2>Add another service</h2>{#if data.secure}<p>Needs an HTTPS address.</p>{/if}</header>
		<form method="POST" action="?/save" class="stack" bind:this={adding} {@attach clearAfter}>
			{#if data.apps.length}
				<label class="field">From the app list<select onchange={take}><option value="">Or fill it in yourself</option>{#each data.apps as a, i (i)}<option value={i}>{a.name}</option>{/each}</select></label>
			{/if}
			{@render fields('', '', '')}
			{@render said('new')}
			<div class="acts"><button class="btn pri">Check and add</button></div>
		</form>
</section>

<section class="panel lately" bind:this={lately}>
	<header><h2>Latest results</h2></header>
	<div>
		{#if results.total}
			<ul class="rows results">
				{#each results.list as r (r.id)}
					<li class="still">
						<span class="main"><strong>{r.who}</strong><span class="soft">{r.where}</span>{#if r.relay}<span class="warn">Plex only through its relay</span>{/if}{#if r.missing}<span class="warn">No answer from {r.missing}</span>{/if}</span>
						<span class="how"><strong style:color={RATINGS[r.level].color}>{RATINGS[r.level].name}</strong><span class="soft">{mbps(r.speed)}, {Math.round(r.idle)} ms</span></span>
						{#if r.facts.length}
							<details>
								<summary>What it can play<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></summary>
								<dl>{#each [{ name: 'Speed measured', value: r.plex ? 'From Plex' : 'Through this site' }, ...r.facts] as f (f.name)}<div><dt>{f.name}</dt><dd>{f.value}</dd></div>{/each}</dl>
							</details>
						{/if}
					</li>
				{/each}
			</ul>
			{#if results.total > SHOW[0]}
				{const first = $derived((results.page - 1) * results.show + 1)}
				<div class="pages">
					<label><span>Show</span><select aria-label="Results on a page" value={results.show} onchange={(e) => turn(Number(e.currentTarget.value), 1)}>{#each SHOW as n (n)}<option value={n}>{n}</option>{/each}</select></label>
					<div>
						<span class="soft" role="status">{first} to {first + results.list.length - 1} of {results.total}</span>
						<button type="button" class="btn sec" aria-label="Newer results" disabled={results.page === 1} onclick={() => turn(results.show, results.page - 1)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
						<button type="button" class="btn sec" aria-label="Older results" disabled={results.page * results.show >= results.total} onclick={() => turn(results.show, results.page + 1)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg></button>
					</div>
				</div>
			{/if}
		{:else}<p class="soft empty">Nobody has tested yet.</p>{/if}
	</div>
</section>

{#if one}
	{const s = $derived(one)}
	<Drawer title={s.name} about="{s.host}, port {s.port}" onleave={open.forget}>
		<form method="POST" action="?/save" class="in" {@attach keep}>
			<input type="hidden" name="id" value={s.id} />
			<div class="part">{@render fields(s.name, s.host, s.port)}</div>
			<div class="foot">
				{#if open.said?.message}<p class={open.said.ok ? 'good' : 'warn'} role="status">{open.said.message}</p>{/if}
				<WithRemove name={s.name} lost="The streaming test doesn’t check it anymore."><button class="btn pri">Save</button></WithRemove>
			</div>
		</form>
	</Drawer>
{/if}

<style>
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
	.empty {
		font-size: 15px;
	}
	.lately {
		scroll-margin-top: 100px;
	}
	.pages,
	.pages div,
	.pages label {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.pages {
		justify-content: space-between;
		padding-top: 14px;
		border-top: 1px solid var(--line);
		font-size: 15px;
	}
	.pages select {
		min-height: 44px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--card);
	}
	.pages .btn {
		width: 44px;
		min-height: 44px;
		padding: 0;
	}
	.pages .btn:disabled {
		opacity: 0.35;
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
	summary svg {
		color: var(--soft);
	}
	details[open] summary svg {
		rotate: 180deg;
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
