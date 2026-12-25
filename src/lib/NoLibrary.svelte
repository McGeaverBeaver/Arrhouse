<script lang="ts">
	import { page } from '$app/state';
	let { admin, connected, known, email }: { admin: boolean; connected: boolean; /** False while the server can't say who may see what. */ known: boolean; email: string } = $props();
</script>

<div class="panel stack">
	{#if !connected && page.data.manages.includes('connections')}
		<h2>Connect {page.data.server} to get started</h2>
		<p class="soft">Movies and shows appear here once {page.data.server} is connected.</p>
		<div><a class="btn pri" href="/manage">Connect {page.data.server}</a></div>
	{:else if connected && known && !admin}
		<h2>We couldn’t find your {page.data.server} account</h2>
		<p class="soft">
			Movies and shows appear here once your sign-in{email ? ` (${email})` : ''} is linked to the {page.data.server} account you watch with. Ask the person who runs this site to link it.{#if page.data.apps} Your apps still work.{/if}
		</p>
		{#if page.data.apps}<div><a class="btn sec" href="/apps">Go to Apps</a></div>{/if}
	{:else}
		<h2>Movies and shows aren’t ready yet</h2>
		<p class="soft">Please check back in a few minutes.</p>
	{/if}
</div>
