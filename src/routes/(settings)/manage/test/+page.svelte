<script lang="ts">
	import WithRemove from '#lib/WithRemove.svelte';
	import Drawer from '#lib/Drawer.svelte';
	import Results from '#lib/Results.svelte';
	import { clearAfter, keep } from '#lib/keep.ts';
	import { picked } from '#lib/picked.svelte.ts';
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

<section class="panel">
	<header><h2>Latest results</h2></header>
	<div>
		{#if data.results.total}
			<Results first={data.results} from="/manage/test/results" />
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
</style>
