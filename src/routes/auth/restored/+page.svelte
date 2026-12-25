<script lang="ts">
	import Copy from '#lib/Copy.svelte';
	let { data } = $props();
</script>

<svelte:head><title>Restored – {data.site.name}</title></svelte:head>
<main class="center">
	<h1>The backup is restored</h1>
	{#if data.ways}
		<p class="soft">Sign in the way you always did. Everyone else has to sign in again too.</p>
		{#if data.callback}
			<p class="soft">Does this site have a new address? If you use authentik or another provider, add this redirect address there first:</p>
			<Copy text={data.callback} />
		{/if}
		<div class="acts"><a class="btn pri" href="/auth/login?next={data.local ? '/setup' : '/'}" data-sveltekit-reload>Sign in</a></div>
	{/if}
	{#if data.local}
		<p class="soft">{data.ways ? 'Doesn’t it work?' : 'The backup has no way to sign in yet.'} <a class="txt" href="/setup?step=people">Set up signing in</a></p>
	{:else}
		<p class="soft">Doesn’t it work? There is a one-time code in the container’s log. <a class="txt" href="/auth/local">Use the code</a></p>
	{/if}
</main>
