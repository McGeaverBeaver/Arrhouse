<script lang="ts">
	import Drawer from '#lib/Drawer.svelte';
	import { keep } from '#lib/keep.ts';
	import { picked } from '#lib/picked.svelte.ts';
	let { data, form } = $props();
	const jellyfin = $derived(data.kind === 'jellyfin');
	/** The media server, Plex or Jellyfin. */
	const main = $derived(data.connections.find((c) => c.id === data.kind)!);
	const seerr = $derived(data.connections.find((c) => c.id === 'seerr')!);
	const rest = $derived(data.connections.filter((c) => ['seerr', 'sonarr', 'radarr'].includes(c.id) && !c.hasKey));

	const open = picked('app', () => (form?.id.startsWith('quick') ? null : form));
	const chosen = $derived(data.connections.find((c) => c.id === open.id));
	/** Once everything important is connected, the first steps are only in the way. */
	const starting = $derived(!main.hasKey || rest.length > 0 || data.plex.servers.length > 0 || form?.id === 'quick-seerr');
</script>

{#snippet said(id: string)}
	{#if form?.id === id}<p class={form.ok ? 'good' : 'warn'} role="status">{form.message}</p>{/if}
{/snippet}
{#snippet change()}
	{const other = $derived(jellyfin ? 'Plex' : 'Jellyfin')}
	{#if data.owner}
		<details>
			<summary>I use {other} instead</summary>
			{#if data.mayChange}
				<form method="POST" action="?/media" class="stack" {@attach keep}>
					<p class="soft">This site is about one media server. With {other}, everything about {main.name} is put away{main.hasKey ? `, and everyone who signed in with ${main.name} is signed out. People, requests and settings stay, and you can come back` : ''}.</p>
					<div><button class="btn sec" name="to" value={other.toLowerCase()}>Change to {other}</button></div>
				</form>
			{:else}<p class="soft">You’re signed in with {main.name} now, and that stops working then. First sign in with another account, or with the code from the container’s log (LOCAL_LOGIN).</p>{/if}
		</details>
	{/if}
{/snippet}
{#snippet signIn()}
	{#if data.plex.servers.length}
		<form method="POST" action="?/server" class="stack" {@attach keep}>
			<p>Which server should this site use?</p>
			<div class="acts">
				{#each data.plex.servers as s (s.id)}<button class="btn sec" name="server" value={s.id}>{s.name}</button>{/each}
			</div>
		</form>
	{:else}
		<div><a class={['btn', main.hasKey ? 'sec' : 'pri']} href="/auth/plex" data-sveltekit-reload>{main.hasKey ? 'Sign in with Plex again' : 'Sign in with Plex'}</a></div>
	{/if}
{/snippet}

{#if data.plex.message && !form}<p class={['panel', data.plex.ok ? 'good' : 'warn']} role="status">{data.plex.message}</p>{/if}
{@render said('quick-plex')}
{@render said('quick-media')}
{#if starting}
	{#if !main.hasKey || data.plex.servers.length}
		<section class="panel stack">
			<div>
				<h2>1. {main.name}</h2>
				<p class="soft">{jellyfin ? 'Its address on your network, and an API key. In Jellyfin, open Dashboard > API Keys and add one for this site.' : 'Sign in with the account that owns your server. There’s no token to look up.'}</p>
			</div>
			{#if jellyfin}<div><a class="btn pri" href={open.link('jellyfin')} data-sveltekit-reset="false" onclick={open.forget}>Connect Jellyfin</a></div>
			{:else}{@render signIn()}{/if}
			{@render change()}
		</section>
	{/if}
	{#if rest.length || form?.id === 'quick-seerr'}
		<form method="POST" action="?/fill" class="panel stack" {@attach keep}>
			<div>
				<h2>{main.hasKey ? '' : '2. '}Seerr, Sonarr and Radarr</h2>
				<p class="soft">{data.owner && !jellyfin ? 'Only Seerr’s address is needed. The rest is read from Seerr with your Plex sign-in.' : 'Save Seerr’s address and API key under Seerr below first. Then this reads the rest from Seerr.'}</p>
			</div>
			<label class="field">Seerr’s address on your network<input name="url" type="url" inputmode="url" value={seerr.url} placeholder={seerr.example} autocomplete="off" required /></label>
			{@render said('quick-seerr')}
			<div><button class={['btn', main.hasKey ? 'pri' : 'sec']}>Connect all three</button></div>
		</form>
	{/if}
{/if}

<ul class="rows">
	{#each data.connections as c (c.id)}
		<li>
			<a class="row" href={open.link(c.id)} data-sveltekit-reset="false" onclick={open.forget}>
				<span class="main">
					<strong>{c.name}</strong><span class="soft">{c.use}</span>
					{#if c.hasKey}{#await data.health[c.id] then h}{#if h && !h.ok}<span class="warn">{h.message}</span>{/if}{/await}{/if}
				</span>
				{#if !c.hasKey}<span class="soft">Not set up</span>
				{:else}
					{#await data.health[c.id]}<span class="soft">Checking…</span>
					{:then h}<span class={['tag', h?.ok ? 'good' : 'warn']}>{h?.ok ? 'Connected' : 'Problem'}</span>{/await}
				{/if}
				<svg class="next" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
			</a>
		</li>
	{/each}
</ul>

{#if data.byName.length || form?.id === 'quick-numbers'}
	<details class="panel" open={form?.id === 'quick-numbers'}>
		<summary>Use IP addresses instead of names</summary>
		<form method="POST" action="?/numbers" class="stack" {@attach keep}>
			{#if data.byName.length}<p class="soft">{new Intl.ListFormat('en').format(data.byName)} {data.byName.length > 1 ? 'are' : 'is'} connected by name. An IP address on your network keeps working when names or Docker networks change. Each one is tested before it’s saved, and the name stays if the app doesn’t answer there.</p>{/if}
			{@render said('quick-numbers')}
			{#if data.byName.length}<div><button class="btn sec">Switch to IP addresses</button></div>{/if}
		</form>
	</details>
{/if}

{#if chosen}
	{const c = $derived(chosen)}
	<Drawer title={c.name} about={c.use} onleave={open.forget}>
		{#if c.id === data.kind}
			<div class="part">
				{#if main.hasKey && data.library.error}<p class="warn">Last library update failed. {data.library.error}</p>
				{:else if main.hasKey}<p class="soft">{data.library.at ? `Library last updated at ${data.library.at}` : 'Reading your library for the first time…'}</p>{/if}
				{#if !jellyfin}{@render signIn()}{/if}
				{#if main.hasKey && !jellyfin}
					<form method="POST" action="?/phone" class="stack" {@attach keep}>
						<label class="switch"><span>Play opens the Plex app on phones<small>When off, it always opens Plex’s website</small></span><input type="checkbox" name="plexApp" checked={data.plexApp} onchange={(e) => e.currentTarget.form?.requestSubmit()} /></label>
						<noscript><button class="btn sec">Save</button></noscript>
						{@render said('quick-phone')}
					</form>
				{/if}
			</div>
		{/if}
		<form method="POST" class="in" {@attach keep}>
			<input type="hidden" name="id" value={c.id} />
			<div class="part">
				{#if c.id === 'plex'}<h3>By hand</h3>{/if}
				<label class="field">Address<input name="url" type="url" inputmode="url" value={c.url} placeholder={c.example} autocomplete="off" required /></label>
				<label class="field">{c.keyLabel}{#if c.keyHelp}<small>{c.keyHelp}</small>{/if}<input name="key" type="password" placeholder={c.hasKey ? 'Saved. Leave empty to keep it' : ''} autocomplete="new-password" data-1p-ignore data-bwignore /></label>
				{#if c.id === 'jellyfin'}
					<label class="field">Address that people open
						<small>Where Play goes, also away from home. Leave it empty when it’s the same one.</small>
						<input name="public" type="url" inputmode="url" value={data.publicUrl} placeholder="https://jellyfin.{data.example}" autocomplete="off" />
					</label>
				{/if}
				{#if c.row}
					<label class="field">Which app in the App list is this?
						<small>The same people see “{c.row}” on Home, and it opens the app.</small>
						<select name="app" value={String(c.app || (data.apps.find((a) => a.name.toLowerCase().includes(c.name.toLowerCase()))?.id ?? 0))}>
							<option value="0">None yet, so nobody sees the row</option>
							{#each data.apps as a (a.id)}<option value={String(a.id)}>{a.name}</option>{/each}
						</select>
					</label>
				{/if}
			</div>
			<div class="foot">
				{#if open.said?.message}<p class={open.said.ok ? 'good' : 'warn'} role="status">{open.said.message}</p>{/if}
				<div class="acts">
					<button class="btn pri" formaction="?/save">Save</button>
					<button class="btn sec" formaction="?/test">Test</button>
					{#if c.hasKey}<button class="txt" formaction="?/remove" formnovalidate>Remove</button>{/if}
				</div>
			</div>
		</form>
		{#if c.id === data.kind}<div class="part">{@render change()}</div>{/if}
	</Drawer>
{/if}

<style>
	summary {
		display: flex;
		align-items: center;
		min-height: 44px;
		font-weight: 600;
		color: var(--soft);
		cursor: pointer;
	}
	ul:not(.rows) {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	ul:not(.rows) li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 52px;
		border-bottom: 1px solid var(--line);
		overflow-wrap: anywhere;
	}
</style>
