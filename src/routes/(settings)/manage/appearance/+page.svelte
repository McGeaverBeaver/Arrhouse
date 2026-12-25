<script lang="ts">
	import { keep } from '#lib/keep.ts';
	let { data, form } = $props();
</script>

<form method="POST" enctype="multipart/form-data" class="panel stack" {@attach keep}>
	<label class="field">Site name<input name="name" value={data.site.name} maxlength="40" placeholder={data.defaults.name} /></label>
	<div class="logo">
		<img src={data.site.logo} alt="Current logo" />
		<label class="field">Logo<small>PNG, JPEG, WebP or SVG, up to 2 MB</small><input name="logo" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" /></label>
	</div>
	<label class="field">Accent colour<input name="accent" type="color" value={data.site.accent} /></label>
	{#if form?.message}<p class={form.ok ? 'good' : 'warn'} role="status">{form.message}</p>{/if}
	<div class="acts">
		<button class="btn pri" formaction="?/save">Save</button>
		{#if data.site.logo !== data.defaults.logo}<button class="txt" formaction="?/restore">Use the original logo</button>{/if}
	</div>
</form>

<style>
	.logo {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 20px;
	}
	.logo .field {
		min-width: 0;
	}
	img {
		height: 96px;
		max-width: 200px;
		object-fit: contain;
	}
	input[type='color'] {
		width: 96px;
		height: 48px;
		padding: 4px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--bg);
	}
</style>
