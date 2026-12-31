<script lang="ts">
	import Drawer from '#lib/Drawer.svelte';
	import { clearAfter, keep } from '#lib/keep.ts';
	import { picked } from '#lib/picked.svelte.ts';
	import { RIGHT_NAMES } from '#lib/rights.ts';
	import WithRemove from '#lib/WithRemove.svelte';
	let { data, form } = $props();
	const open = picked('role', () => form);
	const role = $derived(open.id === 'new' ? { id: '', name: '', people: 0, may: false, apps: [], rights: [], does: '', to: [] } : data.roles.find((r) => r.id === open.id));
	const people = (n: number) => (n === 1 ? '1 person' : `${n || 'No'} people`);
</script>

{#snippet said()}{#if open.said?.message}<p class={open.said.ok ? 'good' : 'warn'} role="status">{open.said.message}</p>{/if}{/snippet}

<h2>Roles</h2>
<p class="top"><a class="btn pri" href={open.link('new')} data-sveltekit-reset="false" onclick={open.forget}>Add a role</a><a class="txt" href="/manage/people">Back to People</a></p>
{#if !role}{@render said()}{/if}
<ul class="rows">
	{#each data.roles as r (r.id)}
		<li>
			<a class="row" href={open.link(r.id)} data-sveltekit-reset="false" onclick={open.forget}>
				<span class="main"><strong>{r.name}</strong><span class="soft">{people(r.people)}{r.id === 'viewer' ? ' · New people start here' : ''}</span>{#if r.does}<span class="soft">Manages {r.does}</span>{/if}</span>
				<svg class="next" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
			</a>
		</li>
	{/each}
</ul>

{#if role}
	{const r = $derived(role)}
	<Drawer title={r.id ? r.name : 'Add a role'} about={r.id ? people(r.people) : ''} onleave={open.forget}>
		<form method="POST" action="?/save" class="in" {@attach r.id ? keep : clearAfter}>
			<input type="hidden" name="id" value={r.id} />
			<div class="part">
				<label class="field">Name<input name="name" value={r.name} placeholder="Kids" maxlength="30" required autocomplete="off" /></label>
				{#if r.id && r.id !== 'admin'}<div><h3>Apps</h3><p class="soft">{r.apps.join(', ') || 'None yet'}</p></div>{/if}
				{#if r.rights}
					<fieldset>
						<legend>May manage</legend>
						<input type="hidden" name="rights" value="1" />
						{#each RIGHT_NAMES as x (x.right)}
							<label class="switch"><span>{x.name}<small>{x.about}</small></span><input type="checkbox" name="right" value={x.right} checked={r.rights.includes(x.right)} disabled={!data.mine.includes(x.right)} /></label>
						{/each}
					</fieldset>
				{/if}
				{#if r.id && data.groups}<p><a class="txt" href="/manage/sign-in?edit=authentik">Sign-in groups for this role</a></p>{/if}
				{#if r.may}
					<label class="field">When it’s removed, its people become
						<select name="to">{#each r.to as o (o.id)}<option value={o.id}>{o.name}</option>{/each}</select>
					</label>
				{/if}
			</div>
			<div class="foot">
				{@render said()}
				{#if r.may}<WithRemove name={r.name} lost="Its people get the role you picked, without the apps that only this one had."><button class="btn pri">Save</button></WithRemove>
				{:else}<div><button class="btn pri">{r.id ? 'Save' : 'Add'}</button></div>{/if}
			</div>
		</form>
	</Drawer>
{/if}

<style>
	h2 {
		margin-bottom: 14px;
	}
	fieldset {
		display: grid;
		gap: 4px;
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0 0 8px;
		font-size: 17px;
		font-weight: 600;
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 18px;
		margin: 0 0 18px;
	}
</style>
