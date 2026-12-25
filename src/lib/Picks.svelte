<script lang="ts">
	let { name, options, picked }: { name: string; options: { value: string; label: string; note?: string }[]; picked: string[] } = $props();
</script>

<div class="picks">
	{#each options as o (o.value)}
		<label><input type="checkbox" {name} value={o.value} checked={picked.includes(o.value)} /><span>{o.label}{#if o.note}<small>{o.note}</small>{/if}</span></label>
	{/each}
</div>

<style>
	.picks {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	label {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 44px;
		max-width: 100%;
		padding: 6px 14px 6px 12px;
		border: 1px solid var(--line);
		border-radius: 8px;
		cursor: pointer;
	}
	label:has(:checked) {
		border-color: var(--ink);
		background: var(--card2);
	}
	input {
		flex: none;
		width: 20px;
		height: 20px;
		margin: 0;
		accent-color: var(--acc);
	}
	span {
		min-width: 0;
		font-size: 15px;
		font-weight: 500;
		line-height: 1.3;
		overflow-wrap: anywhere;
	}
	small {
		display: block;
		font-size: 13px;
		font-weight: 400;
		color: var(--soft);
	}
</style>
