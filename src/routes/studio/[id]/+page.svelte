<script lang="ts">
	import About from '#lib/About.svelte';
	let { data, form } = $props();
</script>

<About about={data.about} join="from" {form} />
