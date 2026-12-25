<script lang="ts">
	import Face from '#lib/Face.svelte';
	let { data } = $props();
	const older = $derived(`?${new URLSearchParams({ ...(data.q ? { q: data.q } : {}), before: String(data.older) })}`);
</script>

<form role="search">
	<input name="q" type="search" value={data.q} placeholder="Search by person or change" aria-label="Search by person or change" autocomplete="off" enterkeyhint="search" />
	<button class="btn sec">Search</button>
</form>
{#if data.q}<p class="soft found">{data.count === 1 ? '1 change' : `${data.count} changes`} with “{data.q}”. <a class="txt" href="/manage/changes">Show all</a></p>{/if}

{#each data.days as d (d.name)}
	<section>
		<h2>{d.name}</h2>
		<ul>
			{#each d.changes as c (c.id)}
				<li>
					<Face name={c.who} size={34} />
					<div>
						<p>{c.title}</p>
						{#if c.detail}<p class="soft">{c.detail}</p>{/if}
						<p class="soft">{c.who}</p>
						{#if c.times.length > 1}
							<details>
								<summary>{c.times.length} times</summary>
								<p class="soft">{c.times.join(', ')}</p>
							</details>
						{/if}
					</div>
					<span class="soft">{c.time}</span>
				</li>
			{/each}
		</ul>
	</section>
{:else}
	<p class="soft">{data.q ? 'Nothing fits that.' : 'Nothing has been changed yet.'}</p>
{/each}
{#if data.older || data.before}
	<div class="acts">
		{#if data.before}<a class="btn sec" href="/manage/changes{data.q ? `?q=${encodeURIComponent(data.q)}` : ''}">Newest</a>{/if}
		{#if data.older}<a class="btn sec" href={older}>Older changes</a>{/if}
	</div>
{/if}

<style>
	form {
		display: flex;
		gap: 10px;
		margin-bottom: 24px;
	}
	input {
		flex: 1;
		min-width: 0;
		max-width: 420px;
		min-height: 46px;
		padding: 0 18px;
		border: 0;
		border-radius: 99px;
		background: var(--card);
	}
	input::placeholder {
		color: var(--soft);
		opacity: 1;
	}
	.found {
		margin: -8px 0 16px;
	}
	.found a {
		margin-left: 6px;
	}
	section {
		margin-bottom: 26px;
	}
	h2 {
		margin: 0 0 10px 4px;
		font-size: 15px;
		letter-spacing: 0;
		color: var(--soft);
	}
	ul {
		margin: 0;
		padding: 0 18px;
		list-style: none;
		border-radius: 16px;
		background: var(--card);
	}
	li {
		display: flex;
		align-items: flex-start;
		gap: 14px;
		padding: 14px 0;
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	li div {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
		line-height: 1.4;
	}
	li div > p:first-child {
		font-weight: 600;
	}
	li .soft {
		font-size: 15px;
	}
	li > .soft {
		flex: none;
	}
	summary {
		display: inline-flex;
		align-items: center;
		min-height: 28px;
		margin-top: 6px;
		padding: 0 12px;
		border-radius: 99px;
		background: var(--card2);
		font-size: 14px;
		font-weight: 600;
		cursor: pointer;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	details p {
		margin-top: 6px;
	}
</style>
