<script lang="ts">
	import { failed } from './failed.ts';
	/** The logo of a channel or streaming service in a line of text, or its name as long as there is no logo that loads. */
	let { name, logo }: { name: string; logo: string } = $props();
	let broken = $state('');
</script>

{#if logo && broken !== logo}<img src={logo} alt={name} title={name} decoding="async" {@attach failed(() => (broken = logo))} />{:else}{name}{/if}

<style>
	img {
		display: inline-block;
		max-width: 76px;
		max-height: 20px;
		vertical-align: middle;
		object-fit: contain;
	}
</style>
