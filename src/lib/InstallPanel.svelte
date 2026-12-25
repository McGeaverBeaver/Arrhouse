<script lang="ts">
	import { page } from '$app/state';
	import { install, startInstall } from './install.svelte.js';
	const name = $derived(page.data.site?.name ?? 'this site');
	const here = $derived(install.way === 'open' || install.way === 'find');
</script>

{#if install.way}
	<section class="panel stack">
		<div>
			<h2>{here ? 'The app is on this phone' : 'Install the app'}</h2>
			<p class="soft">{here ? `You can use ${name} full screen.` : `Put ${name} on ${install.phone ? 'your Home Screen' : 'this computer'}. It opens full screen, like an app.`}</p>
		</div>
		<div>
			{#if install.way === 'button'}<button class="btn sec" onclick={startInstall}>Install</button>
			{:else}<button class="btn sec" onclick={() => (install.asking = true)}>{here ? 'Open the app' : 'Show me how'}</button>{/if}
		</div>
	</section>
{/if}
