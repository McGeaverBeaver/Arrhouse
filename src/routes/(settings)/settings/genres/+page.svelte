<script lang="ts">
	import GenreDefaults from '#lib/GenreDefaults.svelte';
	import Toast from '#lib/Toast.svelte';
	let { data, form } = $props();
</script>

<section class="panel"><GenreDefaults form={data.defaults} /></section>
<Toast {form} />
