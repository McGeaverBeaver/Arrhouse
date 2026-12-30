<script lang="ts">
	import { onMount } from 'svelte';
	import Copy from '#lib/Copy.svelte';
	import { keep } from '#lib/keep.ts';
	import Restore from '#lib/Restore.svelte';
	let { data, form } = $props();

	const jellyfin = $derived(data.kind === 'jellyfin');
	const STEPS = $derived([['plex', data.server], ['apps', 'Your apps'], ['people', 'Signing in']] as const);
	const at = $derived(STEPS.findIndex(([id]) => id === data.step));
	/** Where each app shows its key, and the page of it that is closest. */
	const KEYS = {
		seerr: { where: 'Settings > General', path: '/settings/main' },
		sonarr: { where: 'Settings > General', path: '/settings/general' },
		radarr: { where: 'Settings > General', path: '/settings/general' },
		tautulli: { where: 'Settings > Web Interface, near the bottom', path: '/settings' },
		sabnzbd: { where: 'Config > General', path: '/config/general/' },
		nzbget: { where: 'Settings > Security', path: '/' }
	} as const;
	type Id = keyof typeof KEYS;

	const restoring = $derived(form && 'restore' in form ? form : null);
	const answer = $derived(form && 'id' in form ? form : null);
	const saved = (id: string) => (answer?.id === id ? answer : null);
	/** Seerr didn't take the Plex sign-in, so its key is needed after all. */
	const seerrKey = $derived(form !== null && 'byHand' in form);
	const has = (id: Id) => data.apps.find((a) => a.id === id)!.hasKey;
	let openid = $derived(data.openid.on || answer?.id === 'openid');
	let scripts = $state(false);
	onMount(() => (scripts = true));
</script>

<svelte:head><title>Set up your site</title></svelte:head>

{#snippet said(id: string)}
	{const s = $derived(saved(id))}
	{#if s?.message}<p class={s.ok ? 'good' : 'warn'} role="status">{s.message}</p>{/if}
{/snippet}

<main>
	{#if data.step !== 'ready' && data.step !== 'restore'}
		<ol aria-label="Steps">
			{#each STEPS as [id, name], i (id)}
				<li class={{ done: i < at, now: i === at }} aria-current={i === at ? 'step' : undefined}>
					<span class="dot" aria-hidden="true">{i < at ? '✓' : i + 1}</span>{#if i < at}<a href="/setup?step={id}">{name}</a>{:else}{name}{/if}
				</li>
			{/each}
		</ol>
	{/if}

	{#if data.step === 'restore'}
		<h1>Restore a backup</h1>
		<p class="soft lead">Everything comes back as it was: settings, connections, people and apps.</p>
		<section class="card"><Restore found={data.backup} said={restoring} at="?step=restore&/" isNew /></section>
		<div><a class="txt" href="/setup">Set up a new site instead</a></div>
	{:else if data.step === 'plex'}
		<h1>Connect your {data.server} server</h1>
		<p class="soft lead">{jellyfin ? 'It takes an address and an API key. Most of the rest can be found from here.' : 'Sign in with the account that owns the server. There is no token to look up, and most of the rest can be found from here.'}</p>
		{#if data.main.message && !form}<p class={data.main.ok ? 'good' : 'warn'} role="status">{data.main.message}</p>{/if}
		{#if answer?.id === 'plex'}{@render said('plex')}{/if}
		{#if data.servers.length}
			<form method="POST" action="?step={data.step}&/server" class="card" {@attach keep}>
				<h2>Which server should this site use?</h2>
				<div class="acts">{#each data.servers as s (s.id)}<button class="btn sec" name="server" value={s.id}>{s.name}</button>{/each}</div>
			</form>
		{:else if jellyfin}
			<form method="POST" action="?step={data.step}&/connect" class="card" {@attach keep}>
				<input type="hidden" name="id" value="jellyfin" />
				{@render said('jellyfin')}
				<label class="field">Address on your network<input name="url" type="url" inputmode="url" value={data.main.url} placeholder={data.main.example} autocomplete="off" required /></label>
				<label class="field">API key<small>In Jellyfin, open Dashboard > API Keys as an admin, and add one for this site</small><input name="key" type="password" autocomplete="new-password" data-1p-ignore data-bwignore required /></label>
				<label class="field">Address that people open<small>Where Play goes, also away from home. Leave it empty when it’s the same one</small><input name="public" type="url" inputmode="url" value={data.publicUrl} placeholder="https://jellyfin.example.com" autocomplete="off" /></label>
				<div><button class="btn pri">Connect Jellyfin</button></div>
			</form>
			<form method="POST" action="?step={data.step}&/media"><div><button class="txt" name="to" value="plex">I use Plex instead</button></div></form>
			<div><a class="txt" href="/setup?step=restore">I have a backup to restore</a></div>
		{:else}
			<div><a class="btn pri big" href="/auth/plex" data-sveltekit-reload>Sign in with Plex</a></div>
			<details open={answer?.id === 'plex' || data.main.message.includes('its address')}>
				<summary>Enter the address and token instead</summary>
				<form method="POST" action="?step={data.step}&/connect" class="card" {@attach keep}>
					<input type="hidden" name="id" value="plex" />
					<label class="field">Address<input name="url" type="url" inputmode="url" value={data.main.url} placeholder={data.main.example} autocomplete="off" required /></label>
					<label class="field">Plex token<input name="key" type="password" autocomplete="new-password" data-1p-ignore data-bwignore required /></label>
					<div><button class="btn sec">Connect</button></div>
				</form>
			</details>
			<form method="POST" action="?step={data.step}&/media"><div><button class="txt" name="to" value="jellyfin">I use Jellyfin instead</button></div></form>
			<div><a class="txt" href="/setup?step=restore">I have a backup to restore</a></div>
		{/if}
	{:else if data.step === 'apps'}
		<h1>Your other apps</h1>
		<p class="soft lead">Connect what you have and skip the rest. You can add or change all of this later in Settings.</p>
		{#await data.found}
			<p class="wait" role="status"><span class="spin" aria-hidden="true"></span>Looking for them on your server…</p>
		{:then found}
			<ul>
				{#each data.apps as a (a.id)}
					{const url = $derived(found?.[a.id])}
					{const key = $derived(KEYS[a.id])}
					{const quick = $derived(a.id === 'seerr' && !seerrKey && !jellyfin)}
					{const later = $derived((a.id === 'sonarr' || a.id === 'radarr') && Boolean(found?.seerr) && !has('seerr'))}
					<li class="card">
						<div class="top">
							<div><h2>{a.name}</h2><p class="soft">{a.use}</p></div>
							{#if a.hasKey}<span class="tag good">Connected</span>{:else if url}<span class="tag">Found</span>{/if}
						</div>
						{@render said(a.id)}
						{#if !a.hasKey}
							{#if later}<p class="soft">Connect Seerr first. It usually brings {a.name} along.</p>{/if}
							{#snippet fields()}
								<form method="POST" action="?step={data.step}&/connect" {@attach keep}>
									<input type="hidden" name="id" value={a.id} />
									<label class="field">Address on your network<input name="url" type="url" inputmode="url" value={url ?? ''} placeholder={a.example} autocomplete="off" required /></label>
									{#if quick}<p class="soft">No key needed. Your Plex sign-in is used, and Sonarr and Radarr are read from it.</p>
									{:else if a.isLogin}
										<label class="field">Username
											<small>In {a.name}: {key.where}{#if url}. <a class="txt" href={url + key.path} target="_blank" rel="noreferrer">Open {a.name}</a>{/if}</small>
											<input name="key" value={found?.user ?? ''} autocomplete="off" data-1p-ignore data-bwignore />
										</label>
										<label class="field">Password<input name="secret" type="password" autocomplete="new-password" data-1p-ignore data-bwignore /></label>
									{:else}
										<label class="field">API key
											<small>In {a.name}: {key.where}{#if url}. <a class="txt" href={url + key.path} target="_blank" rel="noreferrer">Open {a.name}</a>{/if}</small>
											<input name="key" type="password" autocomplete="new-password" data-1p-ignore data-bwignore required />
										</label>
									{/if}
									<div><button class={['btn', url ? 'pri' : 'sec']}>{quick ? 'Connect Seerr, Sonarr and Radarr' : `Connect ${a.name}`}</button></div>
								</form>
							{/snippet}
							<!-- What was found is ready to go. The rest waits behind one line. -->
							{#if !later && (url !== undefined || saved(a.id) !== null)}{@render fields()}
							{:else}
								<details>
									<summary>{later ? `Connect ${a.name} by itself` : `I have ${a.name}`}</summary>
									{@render fields()}
								</details>
							{/if}
						{/if}
					</li>
				{/each}
			</ul>
			<div><a class={['btn big', data.apps.some((a) => a.hasKey) ? 'pri' : 'sec']} href="/setup?step=people">{data.apps.some((a) => a.hasKey) ? 'Continue' : 'Skip for now'}</a></div>
		{/await}
	{:else if data.step === 'people'}
		<h1>How will people sign in?</h1>
		<p class="soft lead">You go first, and become the admin. You can add the other way later in Settings.</p>
		{@render said('people')}
		<form method="POST" action="?step={data.step}&/theirs" class="card" {@attach keep}>
			<div class="top"><div><h2>With {data.server}</h2><p class="soft">{jellyfin ? 'Everyone with an account on your Jellyfin server can sign in, with the same name and password. There is nothing to set up.' : 'The people you share your Plex library with can sign in, and nobody else. There is nothing to set up.'}</p></div><span class="tag good">Easiest</span></div>
			<div><button class="btn pri">Use {data.server}, and sign in</button></div>
		</form>
		<section class="card">
			<div><h2>With your own accounts</h2><p class="soft">For authentik or another OpenID Connect provider that sends each person’s groups.</p></div>
			{#if !openid}
				<div>{#if scripts}<button class="btn sec" onclick={() => (openid = true)}>Set it up</button>{:else}<a class="btn sec" href="/setup?step=people&with=openid">Set it up</a>{/if}</div>
			{:else}
				<form method="POST" action="?step={data.step}&/openid" {@attach keep}>
					<div class="part">
						<h3>1. In your provider</h3>
						<p>Make an application of the type <strong>OAuth2/OpenID</strong> with a client secret. Give it this redirect address:</p>
						<Copy text={data.openid.redirectUri} />
						<p class="soft">Allow the scopes openid, email, profile and offline_access. If it has one called groups, allow that too.</p>
					</div>
					<div class="part">
						<h3>2. Copy what it gives you</h3>
						<label class="field">Issuer address<input name="issuer" type="url" value={data.openid.issuer} placeholder="https://auth.example.com/application/o/home/" autocomplete="off" required /></label>
						<label class="field">Client ID<input name="clientId" value={data.openid.clientId} autocomplete="off" required /></label>
						<label class="field">Client secret<input name="secret" type="password" placeholder={data.openid.ready ? 'Saved. Leave empty to keep it' : ''} autocomplete="new-password" data-1p-ignore data-bwignore /></label>
					</div>
					<div class="part">
						<h3>3. Who gets in</h3>
						<label class="field">Admins<small>The name of a group that you are in</small><input name="adminGroups" required autocomplete="off" /></label>
						<label class="field">Family<small>A group that also sees family apps. Optional</small><input name="familyGroups" autocomplete="off" /></label>
						<label class="field">Everyone else<small>A group that sees movies, shows and requests. Optional</small><input name="viewerGroups" autocomplete="off" /></label>
					</div>
					{@render said('openid')}
					<div><button class="btn pri">Save and test</button></div>
				</form>
			{/if}
		</section>
	{:else}
		<h1>{data.site.name} is ready</h1>
		<p class="soft lead">You’re its admin. {data.withServer ? jellyfin ? 'Everyone with an account on your Jellyfin server can sign in now. Send them this address:' : 'Everyone you share your Plex library with can sign in now. Send them this address:' : 'Everyone in the groups you entered can sign in now. Send them this address:'}</p>
		<Copy text={data.origin} />
		<h2 class="next">When you have a moment</h2>
		<ul class="rows">
			{#each [['/manage/appearance', 'Name and logo', 'Make it yours'], ['/manage/apps', 'App list', 'Links to your other apps, and who sees them'], ['/manage/people', 'People', 'Who has access, and how much they can request'], ['/manage/sign-in', 'Sign-in', 'Add another way to sign in']] as [href, name, about] (href)}
				<li><a class="row" {href}><span class="main"><strong>{name}</strong><span class="soft">{about}</span></span><svg class="next" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg></a></li>
			{/each}
		</ul>
		<div><a class="btn pri big" href="/">Open {data.site.name}</a></div>
	{/if}
</main>

<style>
	main {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 18px;
		/* Not --side: that grows with the window, and would leave no room for the words on a wide one. */
		width: min(584px, 100% - 2 * max(20px, var(--edge)));
		margin: 28px auto 0;
	}
	.lead {
		margin-top: -8px;
		font-size: 18px;
	}
	ol {
		display: flex;
		gap: 10px 24px;
		flex-wrap: wrap;
		margin: 0 0 14px;
		padding: 0;
		list-style: none;
		color: var(--soft);
	}
	ol li {
		display: flex;
		align-items: center;
		gap: 9px;
		min-height: 32px;
	}
	.now {
		color: var(--ink);
		font-weight: 600;
	}
	.dot {
		width: 28px;
		height: 28px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: var(--card2);
		font-size: 15px;
		font-weight: 600;
	}
	.now .dot {
		background: var(--acc);
		color: var(--on-acc);
	}
	ul:not(.rows) {
		display: grid;
		gap: 12px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card,
	form:not(.card) {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
	}
	.card {
		padding: 20px;
		border-radius: 16px;
		background: var(--card);
	}
	.top {
		display: flex;
		justify-content: space-between;
		align-items: start;
		gap: 14px;
	}
	h2 {
		font-size: 20px;
	}
	h2.next {
		margin-top: 18px;
	}
	.part {
		display: grid;
		gap: 14px;
		padding-top: 18px;
		border-top: 1px solid var(--line);
	}
	summary {
		display: flex;
		align-items: center;
		min-height: 44px;
		font-weight: 600;
		color: var(--soft);
		cursor: pointer;
	}
	details[open] > summary {
		margin-bottom: 8px;
	}
	.wait {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 80px;
		color: var(--soft);
	}
	.spin {
		flex: none;
		width: 20px;
		height: 20px;
		border: 3px solid var(--line);
		border-top-color: var(--ink);
		border-radius: 50%;
	}
	@media (prefers-reduced-motion: no-preference) {
		.spin {
			animation: turn 0.9s linear infinite;
		}
		@keyframes turn {
			to {
				transform: rotate(1turn);
			}
		}
	}
</style>
