<script lang="ts">
	import AppOrder from '#lib/AppOrder.svelte';
	import { menu } from '#lib/fits.svelte.ts';
	import { keep } from '#lib/keep.ts';
	import Toast from '#lib/Toast.svelte';
	let { data, form } = $props();
</script>

{#if !data.personal}<p class="soft">The emergency sign-in has no apps of its own. Sign in as yourself to arrange them.</p>
{:else if data.tiles.length}
	<section class="panel">
		<p class="soft">Drag a row, or use the arrows. The menu shows the first ones, as many as fit on the screen you’re using. Turn off the ones you don’t need, and they’re gone from the <a class="txt" href="/apps">Apps page</a> too.</p>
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
	p .txt {
		min-height: 0;
	}
</style>
