<script lang="ts">
	import ArrangeForm from '#lib/ArrangeForm.svelte';
	import Toast from '#lib/Toast.svelte';
	let { data, form } = $props();
</script>

{#if !data.personal}<p class="soft">Sign in as yourself to arrange your Home.</p>
{:else}
<section class="panel">
	<header><h2>Rows</h2><p>Hold and drag to change the order.</p></header>
	<ArrangeForm order={data.order} off={data.off} favorites={data.favorites} own={data.ownOrder} />
</section>
{/if}
<Toast {form} />
