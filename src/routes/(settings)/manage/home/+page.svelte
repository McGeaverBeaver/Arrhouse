<script lang="ts">
	import ArrangeForm from '#lib/ArrangeForm.svelte';
	import Toast from '#lib/Toast.svelte';
	let { data, form } = $props();
</script>

<section class="panel">
	<header><h2>Rows</h2><p>People who chose their own order keep it.</p></header>
	<ArrangeForm order={data.order} off={data.off} />
</section>
<Toast {form} />
