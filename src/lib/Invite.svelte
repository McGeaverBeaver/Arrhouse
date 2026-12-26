<script lang="ts">
	import { onMount } from 'svelte';
	import Copy from './Copy.svelte';
	import { clearAfter } from './keep.js';

	let { server, said, account }: { server: string; said?: { ok: boolean; message: string } | null; account?: { name: string; password: string } } = $props();
	let list = $state.raw<{ id: string; name: string }[]>();
	let message = $state('');

	// Asked for only when this is open.
	onMount(() => {
		const leaving = new AbortController();
		fetch('/manage/people/libraries', { signal: leaving.signal, redirect: 'error' })
			.then(async (r) => {
				const answer = await r.json();
				if (r.ok) list = answer.list;
				else message = answer.message;
			})
			.catch(() => void (leaving.signal.aborted || (message = 'This could not be loaded right now.')));
		return () => leaving.abort();
	});
</script>

{#if account}
	<div class="part" role="status">
		<h3>{account.name} can sign in now</h3>
		<p class="soft">Pass this password on. It’s shown only once, and they can change it in Jellyfin.</p>
		<Copy text={account.password} />
	</div>
{/if}
<form method="POST" class="in" autocomplete="off" {@attach clearAfter}>
	<input type="hidden" name="id" value="invite" />
	<div class="part">
		<label class="field">{server === 'Plex' ? 'Email or Plex username' : 'Username'}
			<input name="who" required maxlength="100" autocomplete="off" autocapitalize="off" spellcheck="false" />
		</label>
	</div>
	<fieldset class="part">
		<legend>Libraries</legend>
		{#each list ?? [] as l (l.id)}
			<label class="switch"><span>{l.name}</span><input type="checkbox" name="library" value={l.id} /></label>
		{:else}<p class="soft" role="status">{message || (list ? `${server} has no libraries yet.` : 'One moment…')}</p>{/each}
	</fieldset>
	<div class="foot">
		{#if said?.message}<p class={said.ok ? 'good' : 'warn'} role="status">{said.message}</p>{/if}
		<div><button class="btn pri" disabled={!list?.length}>{server === 'Plex' ? 'Send invite' : 'Create account'}</button></div>
	</div>
</form>

<style>
	fieldset {
		margin: 0;
		border: 0;
	}
	legend {
		float: left;
		padding: 0;
		font-size: 17px;
		font-weight: 600;
	}
</style>
