<script lang="ts">
	import ArrangeForm from '#lib/ArrangeForm.svelte';
	import Toast from '#lib/Toast.svelte';
	let { data, form } = $props();
</script>

<section class="panel">
	<ArrangeForm order={data.order} off={data.off} own={data.ownOrder} admin={data.admin} personal={data.personal} />
</section>
<Toast {form} />

<style>
	section {
		max-width: 620px;
	}
</style>
