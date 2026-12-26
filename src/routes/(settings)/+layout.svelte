<script lang="ts">
	import { page } from '$app/state';
	import { entryAt, groups, VERSION } from '#lib/menus.ts';
	let { data, children } = $props();
	const path = $derived(page.url.pathname);
	const entry = $derived(entryAt(path));
	const name = $derived(entry?.name ?? 'Settings');
</script>

<svelte:head><title>{name} – {data.site.name}</title></svelte:head>

<!-- A phone shows the list or one page of it. A larger screen shows both. -->
<div class={['pad all', entry ? 'one' : 'index']}>
	{#if entry}
		<a class="back" href="/settings">
			<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>Settings
		</a>
	{/if}
	<h1 class={{ quiet: path === '/settings/test' }}>{name}</h1>
	<nav aria-label="Settings">
		{#each groups(data.manages, data.hasApps, data.hasAccount, data.requests, data.owner, data.server, data.test) as g (g.name)}
			<div>
				<h2 class={{ alone: !data.manages.length }}>{g.name}</h2>
				<ul>
					{#each g.links as l (l.href)}
						<li>
							<a href={l.href} data-sveltekit-reload={l.href === '/settings/test' ? '' : undefined} class={{ on: entry?.href === l.href }} aria-current={path === l.href ? 'page' : undefined}>
								<svg class="icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={l.icon} /></svg>
								<span><strong>{l.name}</strong><small>{l.about}</small></span>
								<svg class="next" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
							</a>
						</li>
					{/each}
				</ul>
			</div>
		{/each}
		{#if data.version}
			<a href={VERSION.href} class={['version', entry === VERSION && 'on']} aria-current={path === VERSION.href ? 'page' : undefined}>
				Version {data.version.is}{#if data.version.next}<b>Update available</b>{/if}
			</a>
		{/if}
	</nav>
	<main>{@render children()}</main>
</div>

<style>
	.all {
		padding-top: 24px;
	}
	.back {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 44px;
		margin: -14px 0 2px -5px;
		font-weight: 600;
		color: var(--soft);
	}
	h1 {
		margin-bottom: 22px;
	}
	nav {
		display: grid;
		gap: 26px;
		margin-bottom: 30px;
	}
	nav h2 {
		margin: 0 0 8px 4px;
		font-size: 15px;
		font-weight: 600;
		letter-spacing: 0;
		color: var(--soft);
	}
	.alone {
		display: none;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		border-radius: 14px;
		background: var(--card);
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	nav a {
		display: flex;
		align-items: center;
		gap: 14px;
		min-height: 66px;
		padding: 10px 14px;
		border-radius: 14px;
	}
	nav span {
		flex: 1;
		min-width: 0;
		line-height: 1.3;
	}
	strong {
		display: block;
		font-size: 17px;
		font-weight: 600;
	}
	small {
		font-size: 15px;
		color: var(--soft);
	}
	nav .version {
		flex-wrap: wrap;
		gap: 4px 10px;
		justify-self: start;
		min-height: 44px;
		margin-top: -14px;
		padding: 6px 14px;
		font-size: 15px;
		color: var(--soft);
	}
	.version b {
		padding: 3px 10px;
		border-radius: 99px;
		font-size: 14px;
		font-weight: 600;
		color: var(--bg);
		background: var(--acc);
	}
	.icon {
		flex: none;
	}
	.next {
		flex: none;
		color: var(--soft);
	}
	main {
		max-width: 980px;
		align-content: start;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}
	main > :global(h2) {
		margin: 28px 0 6px;
	}
	main :global(section h2 + p) {
		margin-top: 6px;
	}
	main > :global(p) {
		margin-bottom: 18px;
	}
	main :global(.panel) {
		margin-bottom: 16px;
		padding: 20px;
		border: 0;
		border-radius: 16px;
		background: var(--card);
	}
	main :global(.panel h2) {
		font-size: 20px;
	}
	@media (max-width: 899px) {
		.one nav {
			display: none;
		}
	}
	@media (min-width: 900px) {
		.all {
			display: grid;
			grid-template-columns: 232px minmax(0, 1fr);
			grid-template-rows: auto 1fr;
			column-gap: 56px;
		}
		.back,
		nav small,
		.next {
			display: none;
		}
		h1 {
			grid-column: 2;
		}
		/* That page starts with a picture and a title of its own. */
		.quiet {
			position: absolute;
			clip-path: inset(50%);
			width: 1px;
			height: 1px;
			overflow: hidden;
		}
		nav {
			grid-area: 1 / 1 / 3 / 2;
			align-self: start;
			margin: 0;
		}
		main {
			grid-column: 2;
		}
		nav h2 {
			margin-left: 12px;
		}
		ul {
			background: none;
		}
		li + li {
			border: 0;
			margin-top: 2px;
		}
		nav a {
			min-height: 46px;
			padding: 6px 12px;
			gap: 12px;
			border-radius: 10px;
			color: #d4d4d2;
		}
		nav strong {
			font-size: 16px;
		}
		nav .version {
			padding: 6px 12px;
			color: var(--soft);
		}
		nav a:hover {
			background: var(--card);
		}
		nav .on {
			background: var(--card2);
			color: var(--ink);
		}
		nav .on .icon {
			color: var(--acc);
		}
	}
</style>
