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
	{#if entry?.art}
		<header>
			<img src="/settings/{entry.art}.webp" alt="" width="880" height="367" fetchpriority="high" />
			<div><h1>{name}</h1>{#if entry.lead}<p>{entry.lead}</p>{/if}</div>
		</header>
	{:else}<h1 class={{ quiet: path === '/settings/test' }}>{name}</h1>{/if}
	<nav aria-label="Settings">
		{#each groups(data.manages, data.hasApps, data.hasAccount, data.requests, data.owner, data.server, data.test, data.personal) as g (g.name)}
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
	/* Each page starts with a picture that fades into it. */
	header {
		position: relative;
		display: flex;
		align-items: flex-end;
		height: 200px;
		margin: 0 calc(var(--side) * -1) 22px;
		padding: 0 var(--side) 14px;
		overflow: hidden;
	}
	header img {
		position: absolute;
		inset: 0 0 auto auto;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: 90% 50%;
		mask-image: linear-gradient(to right, transparent, #000 40%);
	}
	header::after {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(to top, var(--bg) 0, rgb(17 17 19 / 0.6) 34%, transparent 72%);
	}
	header div {
		position: relative;
		z-index: 1;
	}
	header h1 {
		margin: 0;
		font-size: 38px;
		letter-spacing: -0.03em;
	}
	header p {
		margin-top: 8px;
		font-size: 17px;
		line-height: 1.4;
		color: #d9d9d6;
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
		max-width: 1120px;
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
	/* Lines between the parts of a page, not boxes. What it is on the left, and what to do about it on the right. */
	main :global(.panel) {
		padding: 28px 0;
		border-top: 1px solid var(--line);
	}
	main > :global(.panel:first-child) {
		padding-top: 6px;
		border-top: 0;
	}
	main :global(p.panel) {
		margin: 0;
		padding: 16px 0;
		border: 0;
	}
	main :global(.panel h2) {
		font-size: 21px;
	}
	main :global(.panel > header) {
		margin-bottom: 18px;
	}
	main :global(.panel > header p) {
		margin-top: 6px;
		line-height: 1.45;
		color: var(--soft);
	}
	main :global(.panel .panel) {
		padding: 0;
		border: 0;
	}
	main :global(.rows) {
		margin-inline: -14px;
		border-radius: 0;
		background: none;
	}
	main :global(.rows > li) {
		position: relative;
	}
	main :global(.rows > li + li) {
		border: 0;
	}
	main :global(.rows > li + li::before) {
		content: '';
		position: absolute;
		inset: 0 14px auto;
		border-top: 1px solid var(--line);
	}
	main :global(.rows :is(a.row, .still)),
	main :global(.rows > .still) {
		padding-inline: 14px;
	}
	main :global(.rows a.row:hover) {
		border-radius: 12px;
		background: var(--card);
	}
	@media (min-width: 1100px) {
		main :global(.panel:has(> header)) {
			display: grid;
			grid-template-columns: 264px minmax(0, 1fr);
			column-gap: 56px;
		}
		main :global(.panel > header) {
			margin: 0;
		}
	}
	@media (max-width: 899px) {
		.one nav {
			display: none;
		}
		/* Who is signed in and what they have left come before the list. */
		.index {
			display: flex;
			flex-direction: column;
		}
		.index nav {
			order: 1;
			margin-top: 26px;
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
		h1,
		header {
			grid-column: 2;
		}
		header {
			height: 226px;
			margin: -24px calc(var(--side) * -1) 26px 0;
			padding: 0 var(--side) 18px 0;
		}
		header img {
			width: auto;
			height: 258px;
			mask-image: linear-gradient(to right, transparent, #000 45%);
		}
		header::after {
			background: linear-gradient(to top, var(--bg) 0, transparent 40%);
		}
		header h1 {
			font-size: 44px;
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
