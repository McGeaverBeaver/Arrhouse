<script lang="ts">
	import About from '#lib/About.svelte';
	let { data, form, params } = $props();
</script>

<About about={data.about} later={data.like} join="with" all={`/search?${new URLSearchParams({ q: data.about.name, person: params.id })}`} {form} />
