<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import DemoFront from '#lib/DemoFront.svelte';
	import { usualHint } from '#lib/look.ts';
	import { endPush } from '#lib/push.ts';
	import SignInStage from '#lib/SignInStage.svelte';

	let { data } = $props();
	/** Nothing shows while authentik is asked. Without an answer the page appears by itself, also without scripts. */
	// svelte-ignore state_referenced_locally
	let asking = $state(data.ask);
	// svelte-ignore state_referenced_locally
	let show = $state(!data.ask);
	// svelte-ignore state_referenced_locally
	let why = $state(data.why);
	let frame = $state<HTMLIFrameElement>();
	let going = $state('');

	/** Where the question ended. Only a page of this site can be read, and authentik stays on its own when it refuses someone. */
	function look() {
		if (!asking || !frame) return;
		let at: Location | undefined;
		try {
			at = frame.contentWindow?.location;
			if (!at || at.href === 'about:blank') return;
		} catch {
			at = undefined;
		}
		const answer = !at ? 'blocked' : at.pathname === '/auth/checked' ? at.search.slice(1) : 'down';
		if (answer === 'in') return location.replace(data.next);
		if (answer === 'blocked' || answer === 'down') why = answer;
		show = true;
		// A refusal can still turn into a sign-in, when authentik has a page of its own to pass first.
		if (answer !== 'blocked') asking = false;
	}
	onMount(() => {
		look();
		if (data.why === 'out') void endPush();
	});
	function leave(way: string) {
		going = way;
		asking = false;
	}

	/** The front page of the public demo, which shows this at / too. In Appearance it is only a preview. */
	const front = $derived(data.demo && page.route.id !== '/manage/appearance/preview');
	const serverFirst = $derived(!data.both || data.last !== 'oidc' || why === 'blocked' || why === 'down');
	/** Only a welcome can be turned off. The others say what happened. */
	const hush = $derived(!why && !data.site.welcome);
	const hint = $derived(data.site.hint ?? usualHint(data.both, data.name));
	const [title, body] = $derived(
		why === 'blocked' ? [`Use ${data.name} to come in`, `You’re signed in to your ${data.site.name} account, but it didn’t open this site. Sign in with the ${data.name} account you watch with instead.`]
		: why === 'down' ? [`Use ${data.name} for now`, `${data.site.name} accounts aren’t answering at the moment. Signing in with ${data.name} still works.`]
		: why === 'out' ? ['You’re signed out', 'See you next time.']
		: hush ? [`Sign in to ${data.site.name}`, data.site.tagline]
		: data.demo ? [`Welcome to the ${data.site.name} demo`, data.site.tagline]
		: data.last ? ['Welcome back', 'Sign in to pick up where you left off.']
		: [`Welcome to ${data.site.name}`, data.site.tagline]
	);
</script>

<!-- Coming back with the Back button shows the page as it was left. -->
<svelte:window onpageshow={() => (going = '')} />
<svelte:head>{#if !front}<title>Sign in to {data.site.name}</title>{/if}</svelte:head>

{#snippet server(first: boolean)}
	<a class={['btn big', first ? 'pri' : 'sec']} href={data.way} data-sveltekit-reload onclick={() => leave('server')} aria-busy={going === 'server'}>
		<svg class="chevron" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={data.name === 'Plex' ? 'M5 2h7.500L19 12l-6.500 10H5l6.500-10z' : 'M6 3v18l15-9z'} /></svg>
		{going === 'server' ? data.name === 'Plex' ? 'Opening Plex…' : 'One moment…' : `Continue with ${data.name}`}
	</a>
{/snippet}
{#snippet account(first: boolean)}
	<a class={['btn big', first ? 'pri' : 'sec']} href="{data.account}{data.other || why === 'blocked' ? '&fresh' : ''}" data-sveltekit-reload onclick={() => leave('account')} aria-busy={going === 'account'}>
		<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4.500 20.500c1-4 4-6 7.500-6s6.500 2 7.500 6" /></svg>
		{going === 'account' ? 'One moment…' : why === 'blocked' ? `Use another ${data.site.name} account` : `Use my ${data.site.name} account`}
	</a>
{/snippet}

{#if asking}
	<iframe bind:this={frame} src="/auth/login?with=authentik&quiet" onload={look} title="Sign-in" hidden sandbox="allow-same-origin allow-scripts allow-forms"></iframe>
{/if}
<SignInStage site={data.site} wall={data.wall} {title} {hush} lead={body} {show} more={front ? 'What is Arrhouse?' : ''}>
	<div class="ways">
		{@render server(serverFirst)}
		{#if data.both}{@render account(!serverFirst)}{/if}
	</div>
	{#if hint}<p class="soft hint">{hint}</p>{/if}
</SignInStage>
{#if front}<DemoFront />{/if}

<style>
	.ways {
		margin: 26px 0 18px;
		display: grid;
		gap: 12px;
	}
	.ways a {
		min-height: 56px;
		font-size: 17px;
		white-space: normal;
		text-align: center;
	}
	.ways .sec {
		backdrop-filter: blur(14px);
	}
	.hint {
		overflow-wrap: anywhere;
	}
	.chevron {
		color: #c77f00;
	}
	.sec .chevron {
		color: #ebaf00;
	}
	@media (min-width: 900px) {
		.ways {
			max-width: 400px;
			margin: 34px 0 20px;
		}
	}
</style>
