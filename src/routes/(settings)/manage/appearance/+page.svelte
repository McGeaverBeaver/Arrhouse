<script lang="ts">
	import { keep } from '#lib/keep.ts';
	let { data, form } = $props();
	let welcome = $derived(data.site.tagline !== '');
</script>

<form method="POST" enctype="multipart/form-data" {@attach keep}>
	<div class="panel">
		<header><h2>Name</h2></header>
		<div class="field"><input name="name" aria-label="Site name" value={data.site.name} maxlength="40" placeholder={data.defaults.name} /></div>
	</div>
	<div class="panel">
		<header><h2>Line on the sign-in page</h2></header>
		<div class="line">
			<label class="switch"><input type="checkbox" name="welcome" aria-label="Line on the sign-in page" bind:checked={welcome} /></label>
			<!-- What it said is kept while it is off. -->
			<div class="field" style:display={welcome ? null : 'none'}><input name="tagline" aria-label="What the line says" defaultValue={data.tagline} maxlength="100" placeholder={data.defaults.tagline} /></div>
		</div>
	</div>
	<div class="panel">
		<header><h2>Logo</h2><p>PNG, JPEG, WebP or SVG, up to 2 MB.</p></header>
		<div class="logo">
			<img src={data.site.logo} alt="Current logo" />
			<input name="logo" type="file" aria-label="Logo" accept="image/png,image/jpeg,image/webp,image/svg+xml" />
			{#if data.site.logo !== data.defaults.logo}<button class="txt" form="restore">Use the original logo</button>{/if}
		</div>
	</div>
	<div class="panel">
		<header><h2>Accent colour</h2></header>
		<div><input name="accent" type="color" aria-label="Accent colour" value={data.site.accent} /></div>
	</div>
	<div class="panel stack">
		{#if form?.message}<p class={form.ok ? 'good' : 'warn'} role="status">{form.message}</p>{/if}
		<div><button class="btn pri" formaction="?/save">Save</button></div>
	</div>
</form>
<!-- A form of its own, because Enter in a field presses the first button of its form. -->
<form id="restore" method="POST" action="?/restore" hidden {@attach keep}></form>

<style>
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px 16px;
	}
	.line .field {
		flex: 1 1 260px;
	}
	.logo {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 20px;
	}
	img {
		height: 96px;
		max-width: 200px;
		object-fit: contain;
	}
	/* Beside its heading, not under it. */
	.panel:first-child {
		padding-top: 6px;
		border-top: 0;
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
