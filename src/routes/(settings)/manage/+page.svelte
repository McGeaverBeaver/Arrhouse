<script lang="ts">
	import Drawer from '#lib/Drawer.svelte';
	import { keep } from '#lib/keep.ts';
	import { arrived } from '#lib/live.svelte.ts';
	import { picked } from '#lib/picked.svelte.ts';
	import type { Around } from '#lib/types.ts';
	import WithRemove from '#lib/WithRemove.svelte';
	let { data, form } = $props();
	const jellyfin = $derived(data.kind === 'jellyfin');
	/** The media server, Plex or Jellyfin. */
	const main = $derived(data.connections.find((c) => c.id === data.kind)!);
	const seerr = $derived(data.connections.find((c) => c.id === 'seerr')!);
	const rest = $derived(data.connections.filter((c) => ['seerr', 'sonarr', 'radarr'].includes(c.id) && !c.hasKey));

	const open = picked('app', () => (form?.id.startsWith('quick') ? null : form));
	/** What Sonarr and Radarr know about the download app. */
	let around = $state.raw<Around>({});
	$effect(() => {
		void data.offered.then((found) => (around = found));
	});
	const chosen = $derived(data.connections.find((c) => c.id === open.id));
	/** Stays while a new one is on its way, so the box and what was typed in it do too. */
	const limit = arrived(() => data.limit, () => data.kind);
	/** Once everything important is connected, the first steps are only in the way. */
	const starting = $derived(!main.hasKey || rest.length > 0 || data.plex.servers.length > 0 || form?.id === 'quick-seerr');
</script>

{#snippet said(id: string)}
	{#if form?.id === id}<p class={form.ok ? 'good' : 'warn'} role="status">{form.message}</p>{/if}
{/snippet}
{#snippet buttons()}
	<button class="btn pri" formaction="?/save">Save</button>
	<button class="btn sec" formaction="?/test">Test</button>
{/snippet}
{#snippet change()}
	{const other = $derived(jellyfin ? 'Plex' : 'Jellyfin')}
	{#if data.owner}
		<details>
			<summary>I use {other} instead</summary>
			{#if data.mayChange}
				<form method="POST" action="?/media" class="stack" {@attach keep}>
					<p class="soft">{main.name} is turned off here{main.hasKey ? `, and everyone who signed in with ${main.name} is signed out` : ''}. You can switch back.</p>
					<div><button class="btn sec" name="to" value={other.toLowerCase()}>Change to {other}</button></div>
				</form>
			{:else}<p class="soft">You’re signed in with {main.name}. Sign in another way first.</p>{/if}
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
		<section class="panel">
			<header>
				<h2>1. {main.name}</h2>
				<p>{jellyfin ? 'Make an API key in Jellyfin under Dashboard > API Keys.' : 'Sign in with the account that owns your server.'}</p>
			</header>
			<div class="stack">
			{#if jellyfin}<div><a class="btn pri" href={open.link('jellyfin')} data-sveltekit-reset="false" onclick={open.forget}>Connect Jellyfin</a></div>
			{:else}{@render signIn()}{/if}
			{@render change()}
			</div>
		</section>
	{/if}
	{#if rest.length || form?.id === 'quick-seerr'}
		<form method="POST" action="?/fill" class="panel" {@attach keep}>
			<header>
				<h2>{main.hasKey ? '' : '2. '}Seerr, Sonarr and Radarr</h2>
				<p>{data.owner && !jellyfin ? 'Reads the rest from Seerr. Only its address is needed.' : 'Reads the rest from Seerr. Connect Seerr below first.'}</p>
			</header>
			<div class="stack">
			<label class="field">Seerr’s address on your network<input name="url" type="url" inputmode="url" value={seerr.url} placeholder={seerr.example} autocomplete="off" required /></label>
			{@render said('quick-seerr')}
			<div><button class={['btn', main.hasKey ? 'pri' : 'sec']}>Connect all three</button></div>
			</div>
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
			{#if data.byName.length}<p class="soft">{new Intl.ListFormat('en').format(data.byName)} {data.byName.length > 1 ? 'use' : 'uses'} a name. An IP address is more reliable.</p>{/if}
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
				<!-- Only the default, because it can come in while somebody types. -->
				<label class="field">Address<input name="url" type="url" inputmode="url" defaultValue={c.url || (around[c.id as keyof Around] ?? '')} placeholder={c.example} autocomplete="off" required /></label>
				<label class="field">{c.keyLabel}{#if c.keyHelp}<small>{c.keyHelp}</small>{/if}<input name="key" type={c.isLogin ? 'text' : 'password'} defaultValue={c.isLogin && !c.hasKey ? (around.user ?? '') : ''} placeholder={c.hasKey ? 'Saved. Leave empty to keep it' : ''} autocomplete="new-password" data-1p-ignore data-bwignore /></label>
				{#if c.secretLabel}<label class="field">{c.secretLabel}<input name="secret" type="password" placeholder={c.hasKey ? 'Saved. Leave empty to keep it' : ''} autocomplete="new-password" data-1p-ignore data-bwignore /></label>{/if}
				{#if c.id === 'opnsense'}
					{#if limit.value?.state === 'set'}<p class="limit">Upload limit for Plex<strong>{limit.value.mbps} Mbps</strong><small>From Plex’s settings</small></p>
					{:else if limit.value?.state === 'none'}<p class="limit">Upload limit for Plex<strong>Not set</strong><small>We suggest setting one in Plex, under Remote Access.</small></p>{/if}
					<label class="field">ISP upload bandwidth, in Mbps<small>The most your internet provider gives you.</small><input name="speed" inputmode="numeric" maxlength="6" defaultValue={data.internet.speed} placeholder="50" autocomplete="off" required /></label>
					{#if c.hasKey && data.internet.interfaces.length}
						<label class="field">Interface that goes to the internet
							<select name="way" value={data.internet.chosen}>
								{#if !data.internet.chosen}<option value="">Choose one</option>{/if}
								{#each data.internet.interfaces as i (i.id)}<option value={i.id}>{i.name}</option>{/each}
							</select>
						</label>
					{/if}
				{/if}
				{#if c.id === 'jellyfin'}
					<label class="field">Address that people open
						<small>For Play. Empty if it’s the same.</small>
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
				{#if c.hasKey}
					<WithRemove name={c.name} lost={c.id === data.kind && data.signIn ? `This site can’t use it, and nobody can sign in with ${c.name}, until you connect it again.${data.mine ? ' You’ll be signed out too, within about an hour.' : ''}` : 'This site can’t use it until you connect it again.'}>{@render buttons()}</WithRemove>
				{:else}<div class="acts">{@render buttons()}</div>{/if}
			</div>
		</form>
		{#if c.id === data.kind}<div class="part">{@render change()}</div>{/if}
	</Drawer>
{/if}

<style>
	.limit {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 2px 16px;
		font-weight: 600;
	}
	.limit small {
		grid-column: 1 / -1;
		font-size: 14px;
		font-weight: 400;
		color: var(--soft);
	}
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
