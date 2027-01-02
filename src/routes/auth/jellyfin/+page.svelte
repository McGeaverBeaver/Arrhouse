<script lang="ts">
	import { onMount } from 'svelte';
	import { deserialize } from '$app/forms';
	import { page } from '$app/state';
	import { endPush } from '#lib/push.ts';
	import SignInStage from '#lib/SignInStage.svelte';

	let { data, form } = $props();
	/** The buttons keep where someone was going, and what they came for. */
	const at = (action: string) => {
		const rest = new URLSearchParams([...page.url.searchParams].filter(([name]) => !name.startsWith('/') && name !== 'why'));
		return `?/${action}${rest.size ? `&${rest}` : ''}`;
	};
	let busy = $state('');
	let problem = $state('');
	let given = $state(false);
	const code = $derived(problem ? '' : (form?.code ?? ''));

	/** Only a welcome can be turned off. The others say what this is for. */
	const hush = $derived(!data.joining && !data.first && !data.out && !data.site.welcome);
	const how = 'Sign in with the name and password you use in Jellyfin.';
	const [title, lead] = $derived(
		data.joining ? ['Connect your Jellyfin account', `Sign in once with the account you watch with. After that you can use either one for ${data.site.name}.`]
		: data.first ? ['Sign in as yourself', 'Use your own Jellyfin account. You become the admin of this site.']
		: data.out ? ['You’re signed out', 'See you next time.']
		: data.back && !hush ? ['Welcome back', how]
		: [`${hush ? 'Sign in' : 'Welcome'} to ${data.site.name}`, `${data.site.tagline.replace(/[^.!?…]$/, '$&.')} ${how}`.trim()]
	);

	onMount(() => {
		if (data.out) void endPush();
	});
	/** Looks whether the code was typed, for as long as it shows. */
	$effect(() => {
		if (!code) return;
		let stopped = false;
		const timer = setInterval(async () => {
			if (given || document.hidden) return;
			try {
				const answer = await fetch(at('check'), { method: 'POST', headers: { 'x-sveltekit-action': 'true' }, body: new FormData() });
				const result = deserialize(await answer.text());
				if (stopped) return;
				if (result.type === 'redirect') {
					given = true;
					location.assign(result.location);
				} else if (result.type === 'failure') problem = String(result.data?.message ?? '');
			} catch {
				// The connection was gone for a moment. The next time it may work.
			}
		}, 3000);
		return () => {
			stopped = true;
			clearInterval(timer);
		};
	});
</script>

<svelte:window onpageshow={() => (busy = '')} />
<svelte:head><title>Sign in to {data.site.name}</title></svelte:head>

<SignInStage site={data.site} wall={data.wall} {title} {hush} {lead}>
	{#if code}
		<div class="code">
			<p>In Jellyfin, on a device where you’re signed in, open your profile and choose <strong>Quick Connect</strong>. Type this code there:</p>
			<p class="number" role="img" aria-label="Code {code.split('').join(' ')}">{code.slice(0, 3)} {code.slice(3)}</p>
			<p class="soft" role="status">{given ? 'That worked. One moment…' : 'This page goes on by itself once you did.'}</p>
		</div>
		<noscript><form method="POST" action={at('check')}><button class="btn pri big">I’ve typed it</button></form></noscript>
		<a class="txt" href={page.url.pathname + page.url.search.replace(/\?\/\w+&?/, '?')} data-sveltekit-reload>Use my password instead</a>
	{:else}
		<form method="POST" action={at('enter')} onsubmit={() => (busy = 'enter')}>
			<label class="field">Name<input name="name" defaultValue={form?.name ?? ''} autocomplete="username" autocapitalize="none" spellcheck="false" required /></label>
			<label class="field">Password<input name="password" type="password" autocomplete="current-password" /></label>
			{#if problem || form?.message}<p class="warn" role="alert">{problem || form?.message}</p>{/if}
			<button class="btn pri big" aria-busy={busy === 'enter'}>{busy === 'enter' ? 'One moment…' : data.joining ? 'Connect' : 'Sign in'}</button>
		</form>
		{#if data.quick || data.account}
			<div class="else">
				{#if data.quick}<form method="POST" action={at('quick')} onsubmit={() => (busy = 'quick')}><button class="btn sec" aria-busy={busy === 'quick'}>Use Quick Connect, without a password</button></form>{/if}
				{#if data.account}<a class="btn sec" href={data.account} data-sveltekit-reload>Use my {data.site.name} account</a>{/if}
			</div>
		{/if}
		{#if data.joining}<a class="txt" href="/settings/account">Not now</a>{/if}
	{/if}
</SignInStage>

<style>
	form {
		display: grid;
		gap: 16px;
		margin: 26px 0 0;
	}
	form .big {
		min-height: 56px;
		margin-top: 4px;
		font-size: 17px;
	}
	.else {
		display: grid;
		gap: 12px;
		margin: 14px 0 18px;
	}
	.else form {
		margin: 0;
	}
	.else .btn {
		width: 100%;
		min-height: 52px;
		white-space: normal;
		text-align: center;
		backdrop-filter: blur(14px);
	}
	.code {
		display: grid;
		gap: 14px;
		margin: 26px 0 22px;
	}
	.number {
		font-size: 46px;
		font-weight: 700;
		letter-spacing: 0.08em;
		font-variant-numeric: tabular-nums;
	}
	.txt {
		align-self: flex-start;
		margin-top: 14px;
	}
	@media (min-width: 900px) {
		form,
		.else,
		.code {
			max-width: 400px;
		}
	}
</style>
