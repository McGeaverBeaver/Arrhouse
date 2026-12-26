<script lang="ts">
	import AppArrange from '#lib/AppArrange.svelte';
	let { data, form } = $props();
</script>

<p class="soft">What new people start with on the Apps page.</p>
<AppArrange everyone groups={data.groups} said={form?.message} />

<style>
	p {
		max-width: 620px;
		margin-bottom: 18px;
	}
</style>
