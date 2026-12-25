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
	let { data, form } = $props();
	const blank: Tile = { id: 0, name: '', description: '', url: '', group: '', minRole: 'viewer', only: [], people: [], hidden: false, native: '', seems: '', icon: '', iconFrom: '', iconSet: false };
	const who = { viewer: 'Everyone', family: 'Family and admins', admin: 'Admins only' };
	const nameOf = (person: string) => data.people.find((p) => p.value === person)?.label ?? 'Someone';
	const open = picked('app', () => form);
	const tile = $derived(open.id === '0' ? blank : data.tiles.find((t) => String(t.id) === open.id));
	const ordered = $derived(data.order.flatMap((id) => data.tiles.find((t) => t.id === id) ?? []).filter((t) => !t.hidden));
	function seenBy(t: Tile): string {
		if (t.people.length) return `Only ${t.people.length > 3 ? `${t.people.length} people` : t.people.map(nameOf).join(', ')}`;
		return t.only.length && t.minRole !== 'admin' ? t.only.join(', ') : who[t.minRole];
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
{:else}<p class="soft">No apps yet. Add the ones people use, such as Photos, Cloud and Passwords.</p>{/if}

{#if ordered.length > 1}
	<section class="panel">
		<h2>The order in the menu</h2>
		<p class="soft">What people start with. They get the first ones they may open, as many as fit on their screen, and can change it for themselves.</p>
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
					<select name="minRole" value={t.people.length ? 'people' : t.minRole}>{#each Object.entries(who) as [v, label] (v)}<option value={v}>{label}</option>{/each}<option value="people">Only people I pick</option></select>
				</label>
				<!-- After saving, these start again from what was saved, so a typed name isn't added twice. -->
				{#key `${t.people} ${t.only}`}
					<fieldset class="people">
						<legend>Who can see it</legend>
						<p class="soft">Nobody else sees it, not even other admins. Admins can still find and change it on this page.</p>
						<Picks name="people" options={data.people.filter((p) => p.value.startsWith('id:') || t.people.includes(p.value))} picked={t.people} />
						<label class="field">Someone who hasn’t signed in yet<small>Their authentik email address. Separate more than one with commas.</small><input name="emails" inputmode="email" maxlength="1000" placeholder="name@{data.example}" autocomplete="off" autocapitalize="none" spellcheck="false" /></label>
					</fieldset>
					<details class="groups" open={t.only.length > 0}>
						<summary>Only some authentik groups<span class="soft">{t.only.length ? t.only.join(', ') : 'No limit'}</span></summary>
						<div class="stack">
							<Picks name="only" options={data.groups.map((g) => ({ value: g, label: g }))} picked={t.only} />
							<label class="field">Another group<small>Separate more than one with commas. Admins always see the app.</small><input name="onlyMore" maxlength="500" autocomplete="off" autocapitalize="none" spellcheck="false" /></label>
						</div>
					</details>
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
						{#if t.id && !t.iconSet}<div><button class="btn sec" formaction="?/icon" formnovalidate>Get the icon again</button></div>{/if}
					</div>
				</details>
				{#if t.id}
					<div class="acts">
						<button class="txt" formaction="?/remove" formnovalidate>Remove</button>
					</div>
				{/if}
			</div>
			<div class="foot">
				{#if open.said?.message}<p class={open.said.ok ? 'good' : 'warn'} role="status">{open.said.message}</p>{/if}
				<div><button class="btn pri">{t.id ? 'Save' : 'Add'}</button></div>
			</div>
		</form>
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
	section {
		max-width: 620px;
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
	.people,
	.groups {
		min-width: 0;
	}
	.people {
		display: none;
		gap: 14px;
		margin: 0;
		padding: 0;
		border: 0;
	}
	.who:has(option[value='people']:checked) .people {
		display: grid;
	}
	.who:has(option:is([value='people'], [value='admin']):checked) .groups {
		display: none;
	}
	legend {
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
