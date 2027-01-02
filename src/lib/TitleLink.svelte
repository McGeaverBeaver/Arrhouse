<script lang="ts">
	/** The name of a movie or show in a popup, which leads to its own page. */
	let { href, title }: { href: string; title: string } = $props();
</script>

<a {href} data-sveltekit-preload-data="off">{title}<svg width="0.72em" height="0.72em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 4 8 8-8 8" /></svg></a>

<style>
	svg {
		margin-left: 0.28em;
		color: var(--soft);
	}
	@media (hover: hover) {
		a:hover {
			text-decoration: underline;
			text-decoration-thickness: 2px;
			text-underline-offset: 6px;
		}
		a:hover svg {
			color: var(--ink);
		}
	}
</style>
