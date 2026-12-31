<script lang="ts">
	import AppIcon from '#lib/AppIcon.svelte';
	import Picks from '#lib/Picks.svelte';
	import { PHONE_APPS } from '#lib/phone.svelte.ts';
	import AppOrder from '#lib/AppOrder.svelte';
	import Drawer from '#lib/Drawer.svelte';
	import { clearAfter, keep } from '#lib/keep.ts';
	import { picked } from '#lib/picked.svelte.ts';
	import { page } from '$app/state';
	import type { Tile } from '#lib/types.ts';
	import WithRemove from '#lib/WithRemove.svelte';
	let { data, form } = $props();
	const blank: Tile = { id: 0, name: '', description: '', url: '', group: '', seenBy: ['everyone'], hidden: false, native: '', seems: '', icon: '', iconFrom: '', iconSet: false };
	const open = picked('app', () => form);
	const tile = $derived(open.id === '0' ? blank : data.tiles.find((t) => String(t.id) === open.id));
	const ordered = $derived(data.order.flatMap((id) => data.tiles.find((t) => t.id === id) ?? []).filter((t) => !t.hidden));
	const isEveryone = (t: Tile) => t.seenBy.includes('everyone');
	function seenBy(t: Tile): string {
		if (isEveryone(t)) return 'Everyone';
		const names = [...data.roles, ...data.groups, ...data.people].filter((o) => t.seenBy.includes(o.value)).map((o) => o.label);
		if (!names.length) return 'Nobody';
		return `Only ${names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ')}`;
	}
</script>

<div class="top">
	<a class="btn pri" href={open.link(0)} data-sveltekit-reset="false" onclick={open.forget}>Add an app</a>
	{#if data.tiles.length > 1}<a class="btn sec" href="/manage/apps/arrange">Arrange the Apps page</a>{/if}
</div>
{#if page.url.searchParams.has('arranged')}<p class="panel good" role="status">Saved. People start with these groups and this order.</p>{/if}
{#if open.said?.message && !tile}<p class={['panel', open.said.ok ? 'good' : 'warn']} role="status">{open.said.message}</p>{/if}
{#if data.tiles.length}
	<ul class="rows">
		{#each data.tiles as t (t.id)}
			<li>
				<a class={['row', t.hidden && 'off']} href={open.link(t.id)} data-sveltekit-reset="false" onclick={open.forget}>
					<AppIcon app={t} />
					<span class="main"><strong>{t.name}</strong><span class="soft">{seenBy(t)}</span></span>
					{#if t.hidden}<span class="tag">Hidden</span>{/if}
					<svg class="next" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
				</a>
			</li>
		{/each}
	</ul>
{:else}<p class="soft">No apps yet.</p>{/if}

{#if ordered.length > 1}
	<section class="panel">
		<header><h2>The order in the menu</h2><p>What new people start with.</p></header>
		<AppOrder apps={ordered} action="?/order" everyone />
	</section>
{/if}

{#if tile}
	{const t = $derived(tile)}
	<Drawer title={t.id ? t.name : 'Add an app'} about={t.id ? seenBy(t) : ''} onleave={open.forget}>
		{#snippet face()}{#if t.id}<span class="face"><AppIcon app={t} /></span>{/if}{/snippet}
		<form method="POST" action="?/save" enctype="multipart/form-data" class="in" {@attach t.id ? keep : clearAfter}>
			<input type="hidden" name="id" value={t.id} />
			<div class="part">
				<label class="field">Name<input name="name" value={t.name} placeholder="Photos" maxlength="60" required /></label>
				<label class="field">Address<input name="url" type="url" value={t.url} placeholder="https://photos.{data.example}" required /></label>
				<label class="field">Description<input name="description" value={t.description} placeholder="Family albums" maxlength="120" /></label>
				<label class="field">Group<small>On the Apps page</small><input name="group" value={t.group} placeholder="Everyday" maxlength="40" list="groups" /></label>
			</div>
			<div class="part who">
				<label class="field">Who sees it
					<select name="who" value={isEveryone(t) ? 'everyone' : 'some'}><option value="everyone">Everyone</option><option value="some">Only who I pick</option></select>
				</label>
				<!-- After saving, these start again from what was saved, so a typed name isn't added twice. -->
				{#key `${t.seenBy}`}
					{const start = $derived(isEveryone(t) ? ['role:admin'] : t.seenBy)}
					<div class="some">
						<fieldset><legend>Roles and groups</legend><Picks name="seen" options={[...data.roles, ...data.groups]} picked={start} /></fieldset>
						{#if data.provider}<label class="field">Another sign-in group<small>With commas between</small><input name="groups" maxlength="500" autocomplete="off" autocapitalize="none" spellcheck="false" /></label>{/if}
						<fieldset><legend>People</legend><Picks name="seen" options={data.people.filter((p) => p.value.startsWith('id:') || t.seenBy.includes(p.value))} picked={start} /></fieldset>
						{#if data.provider}<label class="field">Someone who hasn’t signed in yet<small>Email addresses, with commas between</small><input name="emails" inputmode="email" maxlength="1000" placeholder="name@{data.example}" autocomplete="off" autocapitalize="none" spellcheck="false" /></label>{/if}
					</div>
				{/key}
				<label class="switch"><span>Hide it for now</span><input type="checkbox" name="hidden" checked={t.hidden} /></label>
			</div>
			<div class="part">
				<label class="field">On a phone, open
					<select name="native" value={t.native}><option value="">{t.seems ? `The ${PHONE_APPS[t.seems].name} app, picked by itself` : 'Pick by itself'}</option><option value="web">Always the website</option>{#each Object.entries(PHONE_APPS) as [v, app] (v)}<option value={v}>The {app.name} app{app.android ? '' : ' (iPhone only)'}</option>{/each}</select>
				</label>
				<details class="groups" open={t.iconSet || t.iconFrom !== ''}>
					<summary>Another icon<span class="soft">{t.iconSet ? 'Your own picture' : 'From the app itself'}</span></summary>
					<div class="stack">
						<label class="field">Picture<small>Up to 1 MB</small><input name="icon" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,.ico" /></label>
						<label class="field">Or get it from another address<small>For apps behind a sign-in page: a picture, or the app’s address inside your network.</small><input name="iconFrom" type="url" value={t.iconFrom} placeholder="http://192.168.1.10:2283" maxlength="1000" autocomplete="off" /></label>
						{#if t.iconSet}<label class="check"><input type="checkbox" name="iconBack" /> Go back to the app’s own icon</label>{/if}
						{#if t.id && !t.iconSet}<div><button class="btn sec" form="other" formaction="?/icon">Get the icon again</button></div>{/if}
					</div>
				</details>
			</div>
			<div class="foot">
				{#if open.said?.message}<p class={open.said.ok ? 'good' : 'warn'} role="status">{open.said.message}</p>{/if}
				{#if t.id}<WithRemove name={t.name} lost="It leaves everyone’s menu and Apps page. The app itself doesn’t change." form="other"><button class="btn pri">Save</button></WithRemove>
				{:else}<div><button class="btn pri">Add</button></div>{/if}
			</div>
		</form>
		<!-- A form of its own, because Enter in a field presses the first button of its form. -->
		<form id="other" method="POST" hidden {@attach keep}><input type="hidden" name="id" value={t.id} /></form>
	</Drawer>
{/if}

<datalist id="groups">{#each new Set(data.tiles.map((t) => t.group).filter(Boolean)) as g (g)}<option value={g}></option>{/each}</datalist>

<style>
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 18px;
		margin-bottom: 18px;
	}
	.rows {
		--icon: 38px;
	}
	.face {
		--icon: 46px;
	}
	.off > :global(:not(.tag)) {
		opacity: 0.6;
	}
	summary {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 44px;
		cursor: pointer;
		border-radius: 8px;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	.groups,
	fieldset {
		min-width: 0;
	}
	fieldset {
		margin: 0;
		padding: 0;
		border: 0;
	}
	.some {
		display: none;
		gap: 18px;
		min-width: 0;
	}
	.who:has(option[value='some']:checked) .some {
		display: grid;
	}
	legend {
		margin-bottom: 8px;
		padding: 0;
		font-weight: 600;
	}
	.groups summary {
		justify-content: flex-start;
		font-weight: 600;
	}
	.groups summary .soft {
		min-width: 0;
		overflow: hidden;
		font-weight: 400;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.groups summary::before {
		content: '';
		flex: none;
		width: 8px;
		height: 8px;
		margin: 0 4px 0 3px;
		border: solid currentColor;
		border-width: 0 2px 2px 0;
		transform: rotate(-45deg);
	}
	.groups[open] summary::before {
		transform: rotate(45deg);
	}
	.groups .stack {
		padding-top: 10px;
	}
</style>
