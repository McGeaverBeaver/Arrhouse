<script lang="ts">
	import { onMount } from 'svelte';
	import { endPush } from '#lib/push.ts';
	onMount(() => void endPush());
</script>

<svelte:head><title>Signed out</title></svelte:head>
<main class="center">
	<h1>You’re signed out</h1>
	<a class="btn pri" href="/" data-sveltekit-reload>Sign in again</a>
</main>
