<script lang="ts">
	/** The logo of a channel or streaming service in a line of text, or its name as long as there is no logo that loads. */
	let { name, logo }: { name: string; logo: string } = $props();
	let broken = $state('');
	/** It can have failed before the page's scripts run. An `onerror` in the page itself isn't allowed here. */
	const failed = (img: HTMLImageElement) => {
		const fail = () => (broken = logo);
		if (img.complete && !img.naturalWidth) fail();
		img.addEventListener('error', fail);
		return () => img.removeEventListener('error', fail);
	};
</script>

{#if logo && broken !== logo}<img src={logo} alt={name} title={name} decoding="async" {@attach failed} />{:else}{name}{/if}

<style>
	img {
		display: inline-block;
		max-width: 76px;
		max-height: 20px;
		vertical-align: middle;
		object-fit: contain;
	}
</style>
