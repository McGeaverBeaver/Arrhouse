<script lang="ts">
	import AppArrange from '#lib/AppArrange.svelte';
	let { data, form } = $props();
</script>

<p class="soft">The groups and order people start with on the Apps page. People who arranged their own keep it. Everyone only sees the apps they may open.</p>
<AppArrange everyone groups={data.groups} said={form?.message} />

<style>
	p {
		max-width: 620px;
		margin-bottom: 18px;
	}
</style>
