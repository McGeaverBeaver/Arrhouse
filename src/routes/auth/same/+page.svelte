<script lang="ts">
	let { data } = $props();
</script>

<svelte:head><title>Is this you?</title></svelte:head>
<main class="center">
	<h1>Do you already have an account here?</h1>
	<p>Someone with the address <strong>{data.email}</strong> already uses {data.site.name}, with a {data.site.name} account.</p>
	<p class="soft">If that’s you, sign in with that account once. After that you can use either one, with the same apps and settings.</p>
	<div class="acts">
		<a class="btn pri big" href="/auth/login?with=authentik&join&next={encodeURIComponent(data.next)}" data-sveltekit-reload>Yes, that’s me</a>
		<form method="POST"><button class="btn sec big">No, continue with {data.name}</button></form>
	</div>
</main>

<style>
	.acts form {
		width: auto;
	}
</style>
