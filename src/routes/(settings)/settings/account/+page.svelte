<script lang="ts">
	import { keep } from '#lib/keep.ts';
	let { data, form } = $props();
</script>

<section class="panel stack">
	<h2>Ways to sign in</h2>
	{#if data.kind === 'local'}
		<p class="soft">You’re signed in with the emergency code, which isn’t anyone’s account.</p>
	{:else}
		<p>You’re signed in with {data.kind === 'plex' || data.kind === 'jellyfin' ? data.server : `your ${data.site.name} account`}{data.email && ` as ${data.email}`}.</p>
		{#if data.linked && data.authentik}
			<p class="soft">Your {data.site.name} account and your {data.server} account both open the same account here. Some apps may only show when you use your {data.site.name} account.</p>
			{#if data.kind === 'oidc'}<form method="POST" action="?/part" {@attach keep}><button class="btn sec">Disconnect {data.server}</button></form>{/if}
		{:else if data.both && data.authentik}
			<p class="soft">Connect the {data.server} account you watch with, and you can sign in with either one.</p>
			<div><a class="btn pri" href="/auth/login?with={data.server.toLowerCase()}&join" data-sveltekit-reload>Connect {data.server}</a></div>
		{:else if data.both}
			<p class="soft">If you also have a {data.site.name} account, sign in with it once to connect the two. You keep one set of apps and settings.</p>
			<div><a class="btn sec" href="/auth/login?with=authentik&join&next=/settings/account" data-sveltekit-reload>Connect a {data.site.name} account</a></div>
		{/if}
	{/if}
	{#if form?.message}<p class={form.ok ? 'good' : 'warn'} role="status">{form.message}</p>{/if}
</section>
