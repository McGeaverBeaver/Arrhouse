<script lang="ts">
	import Drawer from '#lib/Drawer.svelte';
	import { keep } from '#lib/keep.ts';
	import { picked } from '#lib/picked.svelte.ts';
	let { data, form } = $props();
	/** "server" is an account on Plex or Jellyfin, whichever this site uses. */
	const WAYS = $derived([
		{ way: 'authentik', other: 'server', name: 'authentik', about: 'Your own accounts. Groups decide who gets what.', off: 'Everyone who signed in with authentik is signed out, and can only come back another way.' },
		{ way: 'server', other: 'authentik', name: data.server, about: data.server === 'Plex' ? 'Only people your Plex server is shared with. They start as viewers.' : 'Everyone with an account on your Jellyfin server, with the same name and password. They start as viewers.', off: `Everyone who signed in with ${data.server} is signed out. People without an authentik account can’t come back.` }
	] as const);
	/** Turning a way off signs people out, so that is asked first. */
	let asking = $state('');
	const switched = $derived(form && 'way' in form ? form : null);
	const open = picked('edit', () => (form && 'way' in form ? null : form));
</script>

{#snippet next()}<svg class="next" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>{/snippet}

{#if data.owner}
	<ul class="rows">
		{#each WAYS as w (w.way)}
			{const on = $derived(data.ways[w.way])}
			{const can = $derived(on || (w.way === 'server' ? data.serverReady : data.ready))}
			<li>
				<form method="POST" action="?/ways" class="still" {@attach keep}>
					<input type="hidden" name="way" value={w.way} />
					<input type="hidden" name="on" value={on ? '0' : '1'} />
					<div class="main"><strong>{w.name}</strong><span class="soft">{w.about}</span></div>
					{#if can}<button class="toggle" role="switch" aria-checked={on} aria-label="Sign in with {w.name}" onclick={(e) => { if (on) e.preventDefault(); asking = on && asking !== w.way ? w.way : ''; }}></button>
					{:else}<span class="soft">{w.way === 'server' ? `Connect ${data.server} first` : 'Set it up first'}</span>{/if}
				</form>
				{#if asking === w.way && on && !data.ways[w.other]}
					<div class="sure"><p>This is the only way to sign in, so it has to stay on.</p></div>
				{:else if asking === w.way && on && data.using === w.way}
					{const other = $derived(w.way === 'server' ? 'authentik' : data.server)}
					<div class="sure">
						<p>You’re signed in with {w.name} yourself. {data.canSwap ? `Sign in with ${other} first, so you know that works for you. Then you can turn ${w.name} off here.` : `Connect your ${other} account first, so you can still get in. Then sign in with it and turn ${w.name} off here.`}</p>
						<div class="acts">
							<a class="btn pri" href={data.canSwap ? `/auth/login?with=${w.other === 'server' ? data.server.toLowerCase() : w.other}&${w.way === 'server' ? 'join' : 'fresh'}&next=/manage/sign-in` : '/settings/account'} data-sveltekit-reload>{data.canSwap ? `Sign in with ${other}` : `Connect ${other}`}</a>
							<button type="button" class="btn sec" onclick={() => (asking = '')}>Keep it on</button>
						</div>
					</div>
				{:else if asking === w.way && on}
					<!-- It stays until the answer is there. A form that is taken away while it is being sent isn't sent. -->
					<form method="POST" action="?/ways" class="sure" {@attach keep}>
						<input type="hidden" name="way" value={w.way} /><input type="hidden" name="on" value="0" />
						<p>{w.off}</p>
						<div class="acts"><button class="btn pri">Turn {w.name} off</button><button type="button" class="btn sec" onclick={() => (asking = '')}>Keep it on</button></div>
					</form>
				{/if}
			</li>
		{/each}
	</ul>
	{#if data.moved}<p class="panel warn" role="status">{data.server === 'Plex' ? 'Connections has another Plex server now' : 'The address or key of Jellyfin was changed'}, so nobody can sign in with {data.server}. If that’s right, turn {data.server} off and on again here to use the new one.</p>{/if}
	{#if switched}<p class={['panel', switched.ok ? 'good' : 'warn']} role="status">{switched.message}</p>{/if}
{/if}

<ul class="rows">
	<li>
		<a class="row" href={open.link('authentik')} data-sveltekit-reset="false" onclick={open.forget}>
			<span class="main"><strong>{data.owner ? 'authentik settings' : 'authentik groups'}</strong><span class="soft">{data.owner ? 'The connection, and which group gets what' : 'Which groups are viewers and family'}</span></span>
			{@render next()}
		</a>
	</li>
	{#if data.ready}
		<li>
			<a class="row" href="/auth/login?test" data-sveltekit-reload>
				<span class="main"><strong>Test sign-in</strong><span class="soft">Shows what authentik sends, without changing anything</span></span>{@render next()}
			</a>
		</li>
	{/if}
	<li class="still">
		<div class="main">
			<strong>Emergency code</strong>
			<span class="soft">
				{#if data.localLogin}When signing in works, remove <code>LOCAL_LOGIN</code> from the container and restart it.
				{:else}If signing in ever breaks, start the container with <code>LOCAL_LOGIN=true</code>, open <code>/auth/local</code> and use the code in its log.{/if}
			</span>
		</div>
		<span class={data.localLogin ? 'tag warn' : 'soft'}>{data.localLogin ? 'On' : 'Off'}</span>
	</li>
</ul>

{#if open.id === 'authentik'}
	<Drawer title="authentik" about={data.owner ? '' : 'Only the owner can change where sign-ins come from and who is an admin.'} onleave={open.forget}>
		<form method="POST" action="?/save" class="in" {@attach keep}>
			{#if data.owner}
				<div class="part">
					<h3>Connection</h3>
					<p class="soft">In authentik, create an OAuth2/OpenID provider with the <code>offline_access</code> scope and this redirect address:<br /><code>{data.redirectUri}</code></p>
					<label class="field">Issuer<input name="issuer" type="url" value={data.oidc.issuer} placeholder="https://auth.{data.example}/application/o/home/" required autocomplete="off" /></label>
					<label class="field">Client ID<input name="clientId" value={data.oidc.clientId} required autocomplete="off" /></label>
					<label class="field">Client secret<input name="secret" type="password" placeholder={data.hasSecret ? 'Saved. Leave empty to keep it' : ''} autocomplete="new-password" data-1p-ignore data-bwignore /></label>
				</div>
			{/if}
			<div class="part">
				<div>
					<h3>Who gets what</h3>
					<p class="soft">Names of authentik groups, separated by commas.</p>
				</div>
				<label class="field">Viewers<small>Movies, shows and viewer apps</small><input name="viewerGroups" value={data.oidc.viewerGroups} /></label>
				<label class="field">Family<small>The same, plus family apps</small><input name="familyGroups" value={data.oidc.familyGroups} /></label>
				{#if data.owner}<label class="field">Admins<small>Everything, including Activity</small><input name="adminGroups" value={data.oidc.adminGroups} /></label>{/if}
			</div>
			<div class="foot">
				{#if open.said?.message}<p class={open.said.ok ? 'good' : 'warn'} role="status">{open.said.message}</p>{/if}
				<div class="acts">
					<button class="btn pri">Save</button>
					{#if data.ready}<a class="btn sec" href="/auth/login?test" data-sveltekit-reload>Test sign-in</a>{/if}
				</div>
			</div>
		</form>
	</Drawer>
{/if}

<style>
	.sure {
		display: grid;
		gap: 14px;
		padding: 4px 18px 18px;
	}
</style>
