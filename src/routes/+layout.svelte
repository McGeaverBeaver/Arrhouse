<script lang="ts">
	import '@fontsource-variable/hanken-grotesk';
	import '../app.css';
	import AppIcon from '#lib/AppIcon.svelte';
	import AskPhone from '#lib/AskPhone.svelte';
	import Demo from '#lib/Demo.svelte';
	import { lookAtPhone, out } from '#lib/phone.svelte.ts';
	import SearchBox from '#lib/SearchBox.svelte';
	import { pressed } from '#lib/pressed.svelte.ts';
	import Streams from '#lib/Streams.svelte';
	import { fit } from '#lib/fits.svelte.ts';
	import { resumePush } from '#lib/push.ts';
	import { lookAtInstall } from '#lib/install.svelte.ts';
	import Install from '#lib/Install.svelte';
	import { launchName, SCREENS } from '#lib/launch.ts';
	import { stayCurrent } from '#lib/current.ts';
	import { keepEarly } from '#lib/early.ts';
	import { onMount } from 'svelte';
	import { onNavigate } from '$app/navigation';
	import { page } from '$app/state';

	const PULSE = 'M3 12h4l3-8 4 16 3-8h4';
	const GEAR = 'M9.9 5.3L10.2 2.6L13.8 2.6L14.1 5.3L15.3 5.8L17.4 4.1L19.9 6.6L18.2 8.7L18.7 9.9L21.4 10.2L21.4 13.8L18.7 14.1L18.2 15.3L19.9 17.4L17.4 19.9L15.3 18.2L14.1 18.7L13.8 21.4L10.2 21.4L9.9 18.7L8.7 18.2L6.6 19.9L4.1 17.4L5.8 15.3L5.3 14.1L2.6 13.8L2.6 10.2L5.3 9.9L5.8 8.7L4.1 6.6L6.6 4.1L8.7 5.8zM15 12a3 3 0 1 1-6 0a3 3 0 0 1 6 0';
	let { data, children } = $props();
	keepEarly();
	$effect(lookAtPhone);
	// The demo isn't something to install, or to be notified by.
	onMount(() => (data.demo ? undefined : lookAtInstall()));
	onMount(() => void (data.user && !data.demo && resumePush()));
	stayCurrent(() => (data.demo ? null : data.iconVersion));

	const path = $derived(page.url.pathname);
	const plain = $derived(!data.user || path.startsWith('/auth/') || path === '/setup');
	/** The sign-in page fills the screen and has its own logo. */
	const preview = $derived(page.route.id === '/manage/appearance/preview');
	const bare = $derived(preview || page.route.id === '/auth/choose' || (data.demo && !data.user && path === '/'));
	/** These have a Back button instead of the menu on a phone. */
	const onTitle = $derived(/^\/(title|person|studio|browse|series)\//.test(path));
	const tabs = $derived([
		{ href: '/', label: 'Home', icon: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' },
		...(data.shelves ? [{ href: '/library', label: 'Library', icon: 'M4 4h4v16H4zM10 4h4v16h-4zM16.500 5l3.500-1 3 15-3.500 1z' }] : []),
		...(data.apps ? [{ href: '/apps', label: 'Apps', icon: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z' }] : [])
	]);
	/** The site says it with every page, and the look at the streams keeps it current in between. */
	let counted = $derived(data.attention);
	const attention = $derived(Math.max(0, counted - pressed.size));
	const isOn = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(href + '/'));
	/** Someone who only looks after the recordings goes right there. */
	const activity = $derived(data.activity ? '/activity' : data.tv ? '/activity/tv' : data.analytics ? '/activity/analytics' : '');
	const inSettings = $derived(isOn('/settings') || isOn('/manage') || isOn('/requests'));

	// Pages fade into each other.
	onNavigate((navigation) => {
		if (!document.startViewTransition || navigation.to?.url.pathname === navigation.from?.url.pathname) return;
		return new Promise((resolve) => {
			document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
		});
	});

	/** How far the bar at the top has come up, from 0 to 1. It follows the first bit of scrolling instead of jumping in. */
	let bar = $state(0);
	const lift = () => (bar = Math.min(1, Math.max(0, window.scrollY / 40)));
	onMount(lift);
</script>

<svelte:head>
	<title>{data.site.name}</title>
	<link rel="icon" href={data.site.tabIcon} />
	<link rel="apple-touch-icon" href="/app-icon/apple.png?v={data.iconVersion}" />
	<meta name="apple-mobile-web-app-title" content={data.site.name} />
	{#each SCREENS as s (launchName(s))}
		<link rel="apple-touch-startup-image" media="screen and (device-width: {s[0]}px) and (device-height: {s[1]}px) and (-webkit-device-pixel-ratio: {s[2]}) and (orientation: portrait)" href="/app-icon/{launchName(s)}?v={data.iconVersion}" />
	{/each}
</svelte:head>

<svelte:window onscroll={lift} />

<div class={['app', plain && !bare && 'plain']} style="--acc: {data.site.accent}; --on-acc: {data.site.onAccent}">
	{#if bare}
		<!-- No header. -->
	{:else if plain}
		<header class="alone"><img class="logo" src={data.site.logo} alt={data.site.name} /></header>
	{:else}
		<a class="skip btn pri" href="#main">Skip to content</a>
		<header class={{ title: onTitle }} style:--bar={bar}>
			<a class="brand" href="/" aria-label="{data.site.name}, go to Home"><img class="logo" src={data.site.logo} alt="" /></a>
			<div class="find"><SearchBox /></div>
			<nav class="tabs" aria-label="Main">
				{#each tabs as t (t.href)}
					<a class={['tab', isOn(t.href) && 'on']} href={t.href} aria-current={isOn(t.href) ? 'page' : undefined}>
						<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={t.icon} /></svg>
						<span>{t.label}</span>
					</a>
				{/each}
				{#if activity}
					<a class={['tab wide-only', isOn('/activity') && 'on']} href={activity} aria-current={isOn('/activity') ? 'page' : undefined}>Activity{#if attention}<span class="need" aria-label="{attention} need attention">{attention}</span>{/if}</a>
				{/if}
				{#if data.menu.length}
					<div class="apps" {@attach fit(() => data.phoneRoom)}>
						{#each data.menu as m, i (m.id)}
							<a class={['tab mine', i >= data.phoneRoom && 'extra']} {...out(m.native, m.url)} aria-label="{m.name}, opens in a new tab">
								<span class={['mark', !m.icon && 'phone-only']}><AppIcon app={m} /></span>
								<span class="name">{m.name}</span>
							</a>
						{/each}
					</div>
				{/if}
				<a class={['tab phone-only', inSettings && 'on']} href="/settings" aria-current={inSettings ? 'page' : undefined}>
					<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={GEAR} /></svg>
					<span>Settings</span>
				</a>
			</nav>
			{#if data.streams}<Streams onlook={(n) => (counted = n)} />{/if}
			{#if activity}
				<a class={['pulse glass phone-only', isOn('/activity') && 'on']} href={activity} aria-label="Activity{attention ? `, ${attention} need attention` : ''}" aria-current={isOn('/activity') ? 'page' : undefined}>
					<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={PULSE} /></svg>
					{#if attention}<span class="need">{attention}</span>{/if}
				</a>
			{/if}
			<a class={['gear', inSettings && 'on']} href="/settings" aria-label="Settings" title="Settings" aria-current={inSettings ? 'page' : undefined}>
				<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={GEAR} /></svg>
			</a>
		</header>
		{#if data.settingUp && !onTitle}
			<p class="notice">This site isn’t set up yet. <a class="txt" href="/setup">Continue the setup</a></p>
		{:else if data.localLogin && !onTitle}
			<p class="notice">Local login is on. Once signing in works, set <code>LOCAL_LOGIN</code> to <code>false</code> and restart.{#if data.manages.includes('sign-in')} <a class="txt" href="/manage/sign-in">Check sign-in</a>{/if}</p>
		{/if}
	{/if}
	<div id="main" tabindex="-1">{@render children()}</div>
</div>
{#if preview}
	<!-- Only the page itself. -->
{:else if data.demo}
	<Demo name={data.user?.name ?? ''} admin={data.admin} />
{:else}
	<AskPhone />
	<Install />
{/if}

<style>
	.app {
		position: relative;
		min-height: 100vh;
		overflow-x: clip;
		padding-bottom: calc(104px + env(safe-area-inset-bottom));
	}
	.plain {
		padding-bottom: 40px;
	}
	#main {
		outline: 0;
	}
	.skip {
		position: absolute;
		z-index: 9;
		left: 12px;
		top: -80px;
	}
	.skip:focus {
		top: calc(12px + var(--top));
	}
	header {
		position: sticky;
		z-index: 5;
		top: 0;
		display: flex;
		align-items: center;
		gap: 10px;
		height: var(--head);
		padding: var(--top) var(--side) 0;
	}
	header::before {
		content: '';
		position: absolute;
		z-index: -1;
		/* Dark behind the menu, and then it fades out below, where the page can still be pressed. */
		--fade: 52px;
		inset: 0 0 calc(10px - var(--fade));
		pointer-events: none;
		background: linear-gradient(
			rgb(17 17 19 / 1) calc(100% - var(--fade) * 1),
			rgb(17 17 19 / 0.995) calc(100% - var(--fade) * 0.917),
			rgb(17 17 19 / 0.965) calc(100% - var(--fade) * 0.833),
			rgb(17 17 19 / 0.896) calc(100% - var(--fade) * 0.75),
			rgb(17 17 19 / 0.79) calc(100% - var(--fade) * 0.667),
			rgb(17 17 19 / 0.653) calc(100% - var(--fade) * 0.583),
			rgb(17 17 19 / 0.5) calc(100% - var(--fade) * 0.5),
			rgb(17 17 19 / 0.347) calc(100% - var(--fade) * 0.417),
			rgb(17 17 19 / 0.21) calc(100% - var(--fade) * 0.333),
			rgb(17 17 19 / 0.104) calc(100% - var(--fade) * 0.25),
			rgb(17 17 19 / 0.035) calc(100% - var(--fade) * 0.167),
			rgb(17 17 19 / 0.005) calc(100% - var(--fade) * 0.083),
			transparent 100%
		);
		opacity: var(--bar, 0);
	}
	.alone {
		position: static;
		justify-content: center;
		height: auto;
		padding-top: calc(40px + var(--top));
	}
	.brand {
		flex: none;
	}
	.logo {
		height: 56px;
		width: auto;
		max-width: 150px;
		object-fit: contain;
	}
	.alone .logo {
		height: 84px;
	}
	.find {
		flex: 1;
		min-width: 0;
	}
	.gear {
		flex: none;
		width: 44px;
		height: 44px;
		margin: 0 -8px;
		display: grid;
		place-items: center;
	}
	.pulse {
		position: relative;
		flex: none;
		width: 44px;
		height: 44px;
		border-radius: 50%;
		display: grid;
		place-items: center;
	}
	.need {
		min-width: 20px;
		padding: 0 6px;
		border-radius: 10px;
		background: var(--acc);
		color: var(--on-acc);
		font-size: 13px;
		font-weight: 700;
		line-height: 20px;
		text-align: center;
	}
	.pulse .need {
		position: absolute;
		top: -4px;
		right: -4px;
	}
	.title .brand,
	.title .find,
	.title .pulse,
	.title .gear,
	.title :global(.count) {
		display: none;
	}
	.title:not(.alone) {
		height: 0;
		padding-top: 0;
	}
	.title:not(.alone)::before {
		display: none;
	}
	.tabs {
		position: fixed;
		z-index: 6;
		inset: auto 0 0;
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		background: #161618;
		border-top: 1px solid var(--line);
		padding: 4px max(8px, var(--edge)) calc(6px + env(safe-area-inset-bottom));
	}
	.tab {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 3px;
		padding: 8px 0;
		font-size: 13px;
		font-weight: 500;
		color: var(--soft);
	}
	.on {
		color: var(--ink);
	}
	.on svg {
		color: var(--acc);
	}
	/* On a phone the apps are places in the bar like the others. */
	.apps {
		display: contents;
	}
	.mark {
		--icon: 24px;
	}
	.name {
		max-width: 100%;
		padding: 0 2px;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	@media (max-width: 899px) {
		/* Search needs the room, and Home is in the bar below. */
		.brand {
			display: none;
		}
		/* The bar has room for six, and Settings is the last one. The rest are on the Apps page. */
		.tab.wide-only,
		.extra {
			display: none;
		}
		.tab {
			min-width: 0;
		}
		.gear {
			display: none;
		}
	}
	.notice {
		position: relative;
		z-index: 2;
		margin: 8px var(--side) 0;
		padding: 8px 18px;
		border-radius: 10px;
		background: #3d3215;
	}
	@media (min-width: 900px) {
		.app {
			padding-bottom: 64px;
		}
		header:not(.alone),
		.title:not(.alone) {
			gap: 36px;
			height: var(--head);
			padding-top: var(--top);
		}
		header:not(.alone)::before,
		.title:not(.alone)::before {
			--fade: 72px;
			display: block;
		}
		.tab svg,
		.tab.phone-only,
		.pulse {
			display: none;
		}
		.title .brand,
		.title :global(.count) {
			display: flex;
		}
		.title .find {
			display: block;
		}
		.title .gear {
			display: grid;
		}
		.gear {
			order: 5;
			margin-left: -20px;
		}
		.find {
			order: 3;
			flex: 0 0 clamp(200px, 19vw, 340px);
			margin-left: auto;
		}
		.tabs {
			position: static;
			order: 2;
			flex: 1;
			min-width: 0;
			display: flex;
			gap: 28px;
			padding: 0;
			border: 0;
			background: none;
		}
		.tab {
			justify-content: center;
			flex-direction: row;
			gap: 8px;
			min-width: 44px;
			min-height: 44px;
			padding: 0;
			font-size: 16px;
			color: #ececea;
		}
		.tab {
			flex: none;
		}
		/* As many apps as fit. The others wrap onto the next line, which is far enough down not to show. */
		.apps {
			flex: 1;
			min-width: 0;
			display: flex;
			flex-wrap: wrap;
			gap: 40px 28px;
			height: 44px;
			overflow: clip;
			overflow-clip-margin: 6px;
		}
		.mine {
			max-width: 164px;
		}
		.mine:first-child {
			padding-left: 28px;
			border-image: linear-gradient(transparent 30%, var(--line) 30% 70%, transparent 70%) 1;
			border-left: 1px solid;
			max-width: 192px;
		}
		.on {
			color: var(--ink);
			box-shadow: inset 0 -2px var(--acc);
		}
		.gear.on {
			box-shadow: none;
		}
	}
	/* Installed on a computer, the window has the logo and the name in its title bar. A tablet has no such bar. */
	@media (display-mode: standalone) and (hover: hover) and (pointer: fine) {
		.brand,
		.title .brand {
			display: none;
		}
	}
</style>
