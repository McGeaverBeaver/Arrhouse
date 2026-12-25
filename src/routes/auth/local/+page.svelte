<script lang="ts">
	import { onMount } from 'svelte';
	let { data, form } = $props();
	let elsewhere = $state(false);
	// The server only takes forms and sign-ins from the address in ORIGIN.
	onMount(() => (elsewhere = location.origin !== data.origin));
</script>

<svelte:head><title>{data.first ? 'Set up your site' : 'Local sign-in'}</title></svelte:head>
<main class="center">
	{#if data.first}
		<h1>Let’s set up your site</h1>
		<p class="soft">It takes a few minutes. First, show that this is your server: enter the code from the container’s log.</p>
	{:else}
		<h1>Local sign-in</h1>
		<p class="soft">Enter the one-time code from the container log.</p>
	{/if}
	{#if elsewhere}<p class="warn" role="alert">Open this site at <a class="txt" href={data.origin}>{data.origin}</a>. That is the address in ORIGIN, and signing in only works there. If it is wrong, change ORIGIN and restart the container.</p>{/if}
	<form method="POST" class="stack">
		<label class="field">Code<input name="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" required placeholder="XXXX-XXXX-XXXX-XXXX" /></label>
		{#if form?.message}<p class="warn" role="alert">{form.message}</p>{/if}
		<button class="btn pri">{data.first ? 'Start' : 'Sign in'}</button>
	</form>
	{#if data.first}<p class="soft">On Unraid, click the container’s icon and choose Logs. Anywhere else, run <code>docker logs</code> with the container’s name.</p>{/if}
</main>
