<script lang="ts">
	import About from '#lib/About.svelte';
	let { data, form, params } = $props();
	const all = $derived(`/browse/popular?${new URLSearchParams(params.id.startsWith('tv-') ? { kind: 'tv', channel: `${params.id.slice(3)}-${data.about.name}` } : { kind: 'movie', studio: `${params.id}-${data.about.name}` })}`);
</script>

<About about={data.about} later={data.like} join="from" {all} {form} />
