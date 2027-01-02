<script lang="ts">
	import ArrangeForm from '#lib/ArrangeForm.svelte';
	import Toast from '#lib/Toast.svelte';
	let { data, form } = $props();
</script>

<section class="panel">
	<header><h2>Rows</h2><p>Drag to change the order.</p></header>
	<ArrangeForm order={data.order} off={data.off} favorites={data.favorites} own={data.ownOrder} admin={data.admin} personal={data.personal} />
</section>
<Toast {form} />
