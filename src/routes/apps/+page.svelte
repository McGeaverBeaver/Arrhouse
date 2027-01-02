<script lang="ts">
	import AppArrange from '#lib/AppArrange.svelte';
	import AppIcon from '#lib/AppIcon.svelte';
	import { out } from '#lib/phone.svelte.ts';
	let { data, form } = $props();
</script>

<svelte:head><title>Apps – {data.site.name}</title></svelte:head>

<main class="pad">
	<div class="top">
		<h1>{data.arranging ? 'Arrange your apps' : 'Apps'}</h1>
		{#if data.arranging}{#if data.manages.includes('apps')}<a class="txt" href="/manage/apps/arrange">For everyone</a>{/if}
		{:else if data.personal}
			<div class="acts">
				{#if data.hidden}<a class="txt" href="/apps?arrange" aria-label="{data.hidden} hidden, see which">{data.hidden} hidden</a>{/if}
				<a class="txt" href="/apps?arrange">Arrange</a>
			</div>
		{/if}
	</div>
	{#if data.arranging}
		<div>
			<p class="soft">Hold and drag an app, or use the arrows. Only you see these changes. The order of your menu stays as it is, but an app you hide is gone from it too.</p>
			<AppArrange groups={data.groups} own={data.own} said={form?.message} />
		</div>
	{:else}
		{#each data.groups as g (g.name)}
			<section>
				{#if g.name}<h2>{g.name}</h2>{/if}
				<ul>
					{#each g.tiles as t (t.id)}
						<li>
							<a class="tile" {...out(t.native, t.url)}>
								<AppIcon app={t} />
								<span class="words"><strong>{t.name}</strong>{#if t.description}<span class="soft">{t.description}</span>{/if}</span>
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{:else}
			{#if data.personal}
				<p class="soft">You’ve hidden all your apps. <a class="txt" href="/apps?arrange">Bring some back</a></p>
			{:else if data.manages.includes('apps')}
				<div class="panel stack"><p>No apps yet. Add the ones people use, such as Photos, Cloud and Passwords.</p><div><a class="btn pri" href="/manage/apps">Add apps</a></div></div>
			{:else}
				<p class="soft">There are no apps here yet.</p>
			{/if}
		{/each}
	{/if}
</main>

<style>
	main {
		padding-top: 24px;
		display: flex;
		flex-direction: column;
		gap: 28px;
	}
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
	}
	.acts {
		gap: 4px 22px;
	}
	.top + div {
		display: grid;
		gap: 18px;
		max-width: 640px;
	}
	ul {
		list-style: none;
		margin: 14px 0 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
		gap: 12px;
	}
	.tile {
		display: flex;
		align-items: center;
		gap: 16px;
		height: 100%;
		min-height: 84px;
		padding: 14px 16px;
		border: 1px solid var(--line);
		border-radius: 10px;
	}
	.tile:hover {
		background: var(--card);
	}
	.words {
		min-width: 0;
		overflow-wrap: anywhere;
		line-height: 1.3;
	}
	.words strong {
		display: block;
		font-size: 17px;
	}
</style>
