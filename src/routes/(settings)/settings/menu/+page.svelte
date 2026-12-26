<script lang="ts">
	import AppOrder from '#lib/AppOrder.svelte';
	import { menu } from '#lib/fits.svelte.ts';
	import { keep } from '#lib/keep.ts';
	import Toast from '#lib/Toast.svelte';
	let { data, form } = $props();
</script>

{#if !data.personal}<p class="soft">Sign in as yourself to arrange your apps.</p>
{:else if data.tiles.length}
	<section class="panel">
		<p class="soft">Drag to change the order. The first ones are in your menu.</p>
		<AppOrder apps={data.tiles} action="?/save" fits={menu.fits} />
		{#if data.own}<form method="POST" action="?/reset" {@attach keep}><button class="txt">Use the default order</button></form>{/if}
	</section>
{:else}<p class="soft">There are no apps to choose from yet.</p>{/if}
<Toast {form} />

<style>
	section {
		max-width: 620px;
		display: grid;
		gap: 12px;
	}
</style>
