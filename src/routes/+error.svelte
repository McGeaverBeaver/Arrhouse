<script lang="ts">
	import { page } from '$app/state';
</script>

<main class="center">
	<h1>{page.status === 404 ? 'That page isn’t here' : page.status === 403 ? 'This page isn’t for your account' : 'Something went wrong'}</h1>
	<p class="soft">{page.status >= 500 || !page.error?.message || page.error.message === 'Not Found' ? 'Please go back to Home and try again.' : page.error.message}</p>
	<a class="btn pri" href="/">Go to Home</a>
</main>
