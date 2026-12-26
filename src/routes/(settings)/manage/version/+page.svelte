<script lang="ts">
	import { keep } from '#lib/keep.ts';
	let { data, form } = $props();
	const auto = (e: Event & { currentTarget: HTMLInputElement }) => e.currentTarget.form!.requestSubmit();
	const next = $derived(data.version?.next);
</script>

<section class="panel stack">
	{#if next}
		<div>
			<h2>Version {next} is available</h2>
			<p class="soft">This site runs {data.version?.is}. A container can’t update itself, so do it where you run it:</p>
		</div>
		<ul>
			<li><strong>Unraid:</strong> on the Docker page, choose <b>Check for Updates</b>, then <b>apply update</b> next to Arrhouse.</li>
			<li><strong>Docker Compose:</strong> <code>docker compose pull && docker compose up -d</code></li>
			<li><strong>Built from the repository:</strong> <code>git pull && docker compose up -d --build</code></li>
		</ul>
		<div class="acts"><a class="btn pri" href={data.notes} target="_blank" rel="noopener noreferrer">What’s new in {next}</a></div>
	{:else}
		<div>
			<h2>Version {data.version?.is}</h2>
			{#if data.on && data.at}<p class="soft">No newer version was found. Last checked {data.at}.</p>{/if}
		</div>
		<div><a class="txt" href={data.notes} target="_blank" rel="noopener noreferrer">What’s new in this version</a></div>
	{/if}
</section>
{#if !data.demo}
	<section class="panel stack">
		<form method="POST" action="?/turn" {@attach keep}>
			<label class="switch"><span>Look for updates<small>Once a day this server asks GitHub for the newest version. It sends nothing about your site.</small></span><input type="checkbox" name="on" checked={data.on} onchange={auto} /></label>
		</form>
		{#if data.on}
			<form method="POST" action="?/check" class="acts" {@attach keep}><button class="btn sec">Check now</button></form>
		{/if}
		{#if form?.message}<p class={form.ok ? 'good' : 'warn'} role="status">{form.message}</p>{/if}
	</section>
{/if}

<style>
	h2 {
		margin: 0;
	}
	ul {
		display: grid;
		gap: 10px;
		margin: 0;
		padding-left: 20px;
	}
	code {
		overflow-wrap: anywhere;
	}
</style>
