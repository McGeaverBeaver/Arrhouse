<script lang="ts">
	import Invite from '#lib/Invite.svelte';
	import Watched from '#lib/Watched.svelte';
	import Drawer from '#lib/Drawer.svelte';
	import Face from '#lib/Face.svelte';
	import RuleFields from '#lib/RuleFields.svelte';
	import { PART_NAMES } from '#lib/menus.ts';
	import { keep } from '#lib/keep.ts';
	import { picked } from '#lib/picked.svelte.ts';
	let { data, form } = $props();
	type Person = (typeof data.people)[number];

	const open = picked('who', () => form);
	const person = $derived(data.people.find((p) => p.id === open.id));
	/** Picked, but not saved yet. */
	let own = $state<boolean>();
	const start = () => {
		own = undefined;
		open.forget();
	};

	const ABOUT = {
		people: 'Links accounts and sets limits, but not for themselves or the owner. Also sees Recent changes',
		apps: 'Adds and changes apps, and sees all of them',
		connections: 'Connects the media server, Seerr and the other services',
		'sign-in': 'Picks which group gets which role, but not who is an admin',
		appearance: 'Name, logo and colour'
	};
	const roleName = (id: string) => data.roles.find((r) => r.id === id)?.name ?? 'No role';
	const does = (id: string) => data.roles.find((r) => r.id === id)?.does ?? '';
	const manages = (p: Person) => (p.owns ? '' : [...(p.library && p.role !== 'admin' ? ['Library'] : []), ...(does(p.role) ? [does(p.role)] : []), ...PART_NAMES.filter((x) => p.parts.includes(x.part)).map((x) => x.name)].join(', '));
	const troubles = (p: Person) => [
		...(p.role !== 'admin' && !p.matched ? [`No ${data.server} match`] : []),
		...(p.asks ? [] : ['No Seerr match']),
		...(p.above ? ['Not limited by the rules here'] : [])
	];

	let q = $state('');
	let only = $state('all');
	const KINDS: [string, string, (p: Person) => boolean][] = $derived([
		['all', 'All', () => true],
		...data.roles.toReversed().map((r): [string, string, (p: Person) => boolean] => [`role-${r.id}`, r.name, (p) => p.role === r.id]),
		['own', 'Own limits', (p) => p.short !== ''],
		['look', 'Needs a look', (p) => troubles(p).length > 0]
	]);
	const kinds = $derived(KINDS.map(([id, name, fits]) => ({ id, name, n: data.people.filter(fits).length })).filter((k) => k.n));
	const shown = $derived.by(() => {
		const fits = (KINDS.find((k) => k[0] === only) ?? KINDS[0])[2];
		const words = q.toLowerCase().split(/\s+/).filter(Boolean);
		return data.people.filter((p) => fits(p) && words.every((w) => `${p.name} ${p.email}`.toLowerCase().includes(w)));
	});
</script>

{#snippet next()}<svg class="next" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>{/snippet}
{#snippet said()}{#if open.said?.message}<p class={open.said.ok ? 'good' : 'warn'} role="status">{open.said.message}</p>{/if}{/snippet}

{#if data.mayInvite}<p class="invite"><a class="btn sec" href={open.link('invite')} data-sveltekit-reset="false" onclick={start}>Invite to {data.server}</a></p>{/if}
{#if data.people.length > 5}
	<div class="find">
		<input type="search" bind:value={q} placeholder="Find someone" aria-label="Find someone" autocomplete="off" />
		<div class="kinds" role="group" aria-label="Show">
			{#each kinds as k (k.id)}<button aria-pressed={only === k.id} onclick={() => (only = k.id)}>{k.name} <span>{k.n}</span></button>{/each}
		</div>
	</div>
{/if}

<ul class="rows">
	{#each shown as p (p.id)}
		<li>
			<a class="row" href={open.link(p.id)} data-sveltekit-reset="false" onclick={start}>
				<Face name={p.name} />
				<span class="main">
					<strong>{p.name}</strong>
					<span class="soft mail wide-only">{p.email}</span>
					<span class="soft phone-only">{p.seen === 'just now' ? 'Here now' : p.seen}</span>
					{#if p.short}<span class="soft phone-only">{p.short}</span>{/if}
					{#if manages(p)}<span class="soft">Manages {manages(p)}</span>{/if}
					{#if !p.library && p.role === 'admin'}<span class="soft">Not a library manager</span>{/if}
					{#if troubles(p).length}<span class="warn">{troubles(p).join(' · ')}</span>{/if}
				</span>
				<span class="soft limits wide-only">{p.short}</span>
				<span class="soft seen wide-only">{p.seen === 'just now' ? 'Here now' : p.seen}</span>
				<span class="role"><span class={['tag', p.owns && 'owner', !p.owns && p.role === 'viewer' && 'plain']}>{p.owns ? 'Owner' : roleName(p.role)}</span></span>
				{@render next()}
			</a>
		</li>
	{:else}
		<li class="still soft">{data.people.length ? 'Nobody fits that.' : 'Nobody has signed in yet.'}</li>
	{/each}
</ul>

<ul class="rows">
	{#if data.mayRoles}
		<li>
			<a class="row" href="/manage/people/roles">
				<span class="main"><strong>Roles</strong><span class="soft">{data.roles.map((r) => r.name).join(', ')}</span></span>{@render next()}
			</a>
		</li>
	{/if}
	{#if data.mayEveryone}
		<li>
			<a class="row" href={open.link('everyone')} data-sveltekit-reset="false" onclick={start}>
				<span class="main"><strong>Limits for everyone</strong><span class="soft">{data.everyoneWords}</span></span>{@render next()}
			</a>
		</li>
	{/if}
	{#if data.strangers.length}
		<li>
			<a class="row" href={open.link('waiting')} data-sveltekit-reset="false" onclick={start}>
				<span class="main"><strong>Not here yet</strong><span class="soft">{data.strangers.length === 1 ? '1 person' : `${data.strangers.length} people`} in Seerr who never signed in</span></span>{@render next()}
			</a>
		</li>
	{/if}
</ul>

{#if open.id === 'invite' && data.mayInvite}
	<Drawer title="Invite to {data.server}" about={data.byEmail ? 'Plex sends the invite. They accept it with their Plex account.' : 'Makes them a Jellyfin account.'} onleave={start}>
		<Invite server={data.server} said={open.said} account={open.said && 'account' in open.said ? open.said.account : undefined} />
	</Drawer>
{:else if open.id === 'everyone' && data.mayEveryone}
	<Drawer title="Limits for everyone" about="For everyone without their own limits" onleave={start}>
		<form method="POST" class="in" {@attach keep}>
			<input type="hidden" name="id" value="everyone" />
			<div class="part"><RuleFields rules={data.everyone} seerr={data.seerr !== null} />{#if data.seerr}<input type="hidden" name="accounts" value="0" /><label class="switch"><span>Make a Seerr account for new people</span><input type="checkbox" name="accounts" value="1" checked={data.givingAccounts} /></label>{/if}</div>
			<div class="foot">
				{#if data.seerr}<p class="soft">Saving also changes these people’s permissions in Seerr. “As set in Seerr” gives them back what they had.</p>{/if}
				{@render said()}
				<div><button class="btn pri">Save for everyone</button></div>
			</div>
		</form>
	</Drawer>
{:else if open.id === 'waiting' && data.strangers.length}
	<Drawer title="Not here yet" about="They appear under People once they sign in." onleave={start}>
		<ul class="part names">
			{#each data.strangers as name, i (i)}<li><Face {name} size={34} />{name}</li>{/each}
		</ul>
	</Drawer>
{:else if person}
	{const p = $derived(person)}
	<Drawer title={p.name} about={p.email} onleave={start}>
		{#snippet face()}<Face name={p.name} size={52} />{/snippet}
		<dl class="part">
			<div><dt>Role</dt><dd>{p.owns ? 'Owner' : roleName(p.role)}</dd></div>
			<div><dt>Last here</dt><dd>{p.seen}</dd></div>
			{#if p.signedIn}<div><dt>Signed in</dt><dd>{p.signedIn}</dd></div>{/if}
			<div><dt>Signs in with</dt><dd>{p.serverOnly ? p.by : p.withServer ? `authentik or ${data.server}` : 'authentik'}</dd></div>
		</dl>
		{#if data.history}{#key p.id}<Watched who={p.id} />{/key}{/if}
		{#if p.locked}
			<p class="part soft">{p.owns ? 'Only the owner can change this account.' : 'You can’t change your own account here.'}</p>
		{:else}
			<form method="POST" class="in" {@attach keep}>
				<input type="hidden" name="id" value={p.id} />
				{#if (p.withServer && !p.owns) || p.role !== 'admin' || data.seerr}
					<div class="part">
						<h3>Accounts</h3>
						{#if p.withServer && !p.owns}
							<label class="field">Role{p.serverOnly ? '' : ` when signing in with ${data.server}`}
								{#if !p.serverOnly}<small>With authentik, their groups decide</small>{/if}
								<select name="serverRole" value={p.serverRole} disabled={!data.serverRoles.includes(p.serverRole)}>
									{#each new Set([...data.serverRoles, p.serverRole]) as r (r)}<option value={r}>{roleName(r)}</option>{/each}
								</select>
							</label>
						{/if}
						{#if p.role !== 'admin'}
							<label class="field">{data.server}
								{#if !p.matched}<small class="warn">No match, so they see no movies or shows.</small>{/if}
								<select name="account" value={p.picked}>
									<option value="">{p.withServer ? 'The one they sign in with' : data.byEmail ? 'Match by email' : 'None yet'}</option>
									{#each data.accounts as a (a.id)}<option value={a.id}>{a.name}</option>{/each}{#if p.picked && !data.accounts.some((a) => a.id === p.picked)}<option value={p.picked}>{data.byEmail ? p.picked : 'An account that is gone'}</option>{/if}
								</select>
							</label>
						{/if}
						{#if data.seerr}
							<label class="field">Seerr
								{#if !p.asks}<small class="warn">No match, so they can’t request. Not in the list? Import them in Seerr, under Users.</small>{/if}
								<select name="seerr" value={String(p.seerr)}>
									<option value="0">Match by {data.byEmail ? `${p.withServer ? 'Plex account or ' : ''}email` : 'Jellyfin account or email'}</option>
									{#each data.seerr as a (a.id)}<option value={String(a.id)}>{a.name}</option>{/each}
								</select>
							</label>
						{/if}
					</div>
				{/if}
				{#if p.role !== 'admin'}
					<div class="part">
						<h3>Limits</h3>
						<div class="pair">
							<label><input type="radio" name="rules" value="same" checked={!(own ?? p.own)} onchange={() => (own = false)} />Same as everyone</label>
							<label><input type="radio" name="rules" value="own" checked={own ?? p.own} onchange={() => (own = true)} />Their own</label>
						</div>
						{#if own ?? p.own}<RuleFields rules={p.rules} seerr={data.seerr !== null} />{:else}<p class="soft">{data.everyoneWords}</p>{/if}
						{#if p.used}<p class="soft">{p.used}.</p>{/if}
						{#if p.above}<p class="warn">They manage requests in Seerr, so these limits don’t count for them.</p>{/if}
					</div>
				{/if}
				{#if data.giving && !p.owns}
					<fieldset class="part">
						<legend>May manage</legend>
						{#if does(p.role)}<p class="soft">By their role: {does(p.role)}</p>{/if}
						<input type="hidden" name="giving" value="1" />
						<input type="hidden" name="givingLibrary" value="1" />
						<label class="switch"><span>Library<small>Library manager: adds, changes and deletes movies and shows{p.role === 'admin' ? '. Admins can unless you turn this off' : ''}</small></span><input type="checkbox" name="library" checked={p.library} /></label>
						{#each data.giving as g (g.part)}
							<label class="switch"><span>{g.name}<small>{ABOUT[g.part]}</small></span><input type="checkbox" name="part" value={g.part} checked={p.parts.includes(g.part)} /></label>
						{/each}
					</fieldset>
				{/if}
				<p class="part"><a class="txt" href="/manage/changes?q={encodeURIComponent(p.name)}">Recent changes with {p.name}</a></p>
				{#if data.seerr || p.role !== 'admin' || p.withServer || (data.giving && !p.owns)}
					<div class="foot">
						{#if data.seerr && p.role !== 'admin'}<p class="soft">New limits also change their permissions in Seerr.</p>{/if}
						{@render said()}
						<div><button class="btn pri">Save</button></div>
					</div>
				{/if}
			</form>
		{/if}
	</Drawer>
{/if}

<style>
	.invite {
		margin: 0 0 20px;
	}
	.find {
		display: grid;
		gap: 12px;
		margin-bottom: 16px;
	}
	.find input {
		width: 100%;
		max-width: 420px;
		min-height: 46px;
		padding: 0 18px;
		border: 0;
		border-radius: 99px;
		background: var(--card);
	}
	.find input::placeholder {
		color: var(--soft);
		opacity: 1;
	}
	.kinds {
		display: flex;
		gap: 8px;
		margin-inline: calc(-1 * var(--side));
		padding-inline: var(--side);
		overflow-x: auto;
		scrollbar-width: none;
	}
	.kinds button {
		flex: none;
		min-height: 40px;
		padding: 0 14px;
		border-radius: 99px;
		background: var(--card);
		font-size: 15px;
		font-weight: 600;
	}
	.kinds span {
		margin-left: 3px;
		font-weight: 500;
		color: var(--soft);
	}
	.kinds [aria-pressed='true'],
	.kinds [aria-pressed='true'] span {
		background: var(--ink);
		color: var(--bg);
	}
	.mail {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.tag.owner {
		background: var(--acc);
		color: var(--on-acc);
	}
	.tag.plain {
		background: none;
		color: var(--soft);
	}
	.limits,
	.seen {
		flex: none;
		width: 200px;
		font-size: 15px;
		line-height: 1.35;
	}
	.seen {
		width: 120px;
	}
	.row > .role {
		align-self: center;
	}
	@media (min-width: 900px) {
		.kinds {
			margin-inline: 0;
			padding-inline: 0;
			flex-wrap: wrap;
		}
		.role {
			width: 110px;
			flex: none;
		}
	}
	@media (max-width: 1099px) {
		.limits {
			display: none;
		}
	}
	dl {
		margin: 0;
	}
	dl.part {
		grid-template-columns: 1fr 1fr;
	}
	dt {
		font-size: 14px;
		color: var(--soft);
	}
	dd {
		margin: 0;
		font-weight: 600;
	}
	.names {
		margin: 0;
		list-style: none;
	}
	.names li {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	fieldset {
		min-width: 0;
		margin: 0;
		border: 0;
	}
	legend {
		float: left;
		padding: 0;
		font-size: 17px;
		font-weight: 600;
	}
	small.warn {
		color: var(--warn);
	}
	.pair {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 4px;
		padding: 4px;
		border-radius: 12px;
		background: var(--bg);
	}
	.pair label {
		position: relative;
		display: grid;
		place-items: center;
		min-height: 44px;
		border-radius: 9px;
		font-weight: 600;
		color: var(--soft);
		cursor: pointer;
	}
	.pair label:has(:checked) {
		background: var(--card2);
		color: var(--ink);
	}
	.pair label:has(:focus-visible) {
		outline: 3px solid var(--ink);
	}
	.pair input {
		position: absolute;
		opacity: 0;
	}
</style>
