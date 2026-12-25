<script lang="ts">
	import { keep } from '#lib/keep.ts';
	let { data, form } = $props();
	let welcome = $derived(data.site.tagline !== '');
</script>

<form method="POST" enctype="multipart/form-data" class="panel stack" {@attach keep}>
	<label class="field">Site name<input name="name" value={data.site.name} maxlength="40" placeholder={data.defaults.name} /></label>
	<div>
		<label class="switch"><span>Line on the sign-in page<small>Under the welcome, for everyone who opens the site</small></span><input type="checkbox" name="welcome" bind:checked={welcome} /></label>
		<!-- What it said is kept while it is off. -->
		<div class="field" style:display={welcome ? null : 'none'}><input name="tagline" aria-label="What the line says" defaultValue={data.tagline} maxlength="100" placeholder={data.defaults.tagline} /></div>
	</div>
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
	.switch + .field {
		margin-top: 8px;
	}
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
