<script lang="ts">
	import { page } from '$app/state';
	let { data, children } = $props();
	const tabs = $derived([...(data.activity ? [['/activity', 'Now']] : []), ...(data.tv ? [['/activity/tv', 'TV recordings']] : []), ...(data.analytics ? [['/activity/analytics', 'Analytics']] : [])]);
</script>

<svelte:head><title>Activity – {data.site.name}</title></svelte:head>

<main class="pad">
	<div class="top">
		<h1>Activity</h1>
		{#if tabs.length > 1}
			<nav aria-label="Activity">
				{#each tabs as [href, label] (href)}<a {href} aria-current={page.url.pathname === href ? 'page' : undefined}>{label}</a>{/each}
			</nav>
		{/if}
	</div>
	{@render children()}
</main>

<style>
	main {
		padding-top: 24px;
	}
	main > :global(*) {
		max-width: 1080px;
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 16px 28px;
		margin-bottom: 30px;
	}
	nav {
		display: flex;
		padding: 4px;
		border-radius: 12px;
		background: var(--card);
	}
	a {
		display: flex;
		align-items: center;
		min-height: 44px;
		padding: 0 18px;
		border-radius: 9px;
		font-weight: 600;
		color: var(--soft);
	}
	/* Three of them fit on the narrowest phones too. */
	@media (max-width: 359px) {
		a {
			padding: 0 11px;
			font-size: 15px;
		}
	}
	a:hover,
	[aria-current] {
		color: var(--ink);
	}
	[aria-current] {
		background: var(--card2);
	}
</style>
