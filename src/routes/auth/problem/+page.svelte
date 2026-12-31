<script lang="ts">
	let { data } = $props();
	const text: Record<string, [string, string]> = {
		'no-access': ['This account can’t open this site', 'Ask the person who runs the site to give this account access, or sign in with a different one.'],
		refused: ['Sign-in was refused', 'This account isn’t allowed to open this site. You can try a different one.'],
		unavailable: ['Sign-in isn’t working right now', 'The sign-in service didn’t answer. Please try again in a few minutes.'],
		failed: ['Sign-in didn’t finish', 'Something went wrong on the way back from the sign-in page. Please try again.'],
		'no-plex': ['This Plex account can’t open this site', 'Only people the Plex library is shared with can sign in. Ask the person who runs the site to share it with this account, or use a different one.'],
		cancelled: ['You didn’t finish signing in with Plex', 'Nothing has changed. You can try again.'],
		taken: ['Those accounts can’t be connected', 'One of them is already connected to another account. You can keep signing in the way you did before.'],
		busy: ['Too many sign-ins at once', 'Please wait a few minutes, then try again.'],
		expired: ['That sign-in took too long', 'Please start again.']
	};
	const [title, body] = $derived(text[data.why] ?? text.failed);
</script>

<svelte:head><title>Sign in</title></svelte:head>
<main class="center">
	{#if data.why === 'test'}
		<h1>{data.role ? 'The test sign-in worked' : 'Signed in, but with no access'}</h1>
		<p><strong>{data.account}</strong> {data.role ? `would sign in as: ${data.roleName}.` : 'isn’t in any of the groups you entered.'}</p>
		<p class="soft">Groups it sent: {data.groups.length ? data.groups.join(', ') : 'none. Check that the profile scope is selected for the provider.'}</p>
		{#if !data.renewable}
			<p class="warn">The provider didn’t send a refresh token, so people would have to sign in again every 15 minutes. Add the offline_access scope there.</p>
		{/if}
		{#if data.setup}
			{#if data.role === 'admin'}
				<a class="btn pri" href="/auth/login?with=authentik&next=%2Fsetup" data-sveltekit-reload>Sign in and finish</a>
			{:else}
				<p>The first person to sign in has to be an admin. Enter one of these groups under Admins.</p>
				<a class="btn pri" href="/setup?step=people&with=openid">Back to the setup</a>
			{/if}
		{:else}<a class="btn pri" href="/manage/sign-in">Back to Settings</a>{/if}
	{:else}
		<h1>{title}</h1>
		{#if data.account}<p>You’re signed in as <strong>{data.account}</strong>.</p>{/if}
		<p class="soft">{body}</p>
		<div class="acts">
			{#if data.setup}
				<a class="btn pri" href="/setup?step=people{data.test ? '&with=openid' : ''}">Back to the setup</a>
			{:else if data.test}
				<a class="btn pri" href="/manage/sign-in">Back to Settings</a>
			{:else if data.why === 'taken'}
				<a class="btn pri" href="/" data-sveltekit-reload>Continue</a>
			{:else if ['no-access', 'no-plex', 'refused'].includes(data.why)}
				<a class="btn pri" href="/auth/login?fresh" data-sveltekit-reload>Try another account</a>
			{:else}
				<a class="btn pri" href="/auth/login" data-sveltekit-reload>Try again</a>
			{/if}
		</div>
	{/if}
</main>
