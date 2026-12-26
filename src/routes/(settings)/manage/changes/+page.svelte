<script lang="ts">
	import Face from '#lib/Face.svelte';
	let { data } = $props();
	/** The same page with something else picked. What is empty stays out of the address. */
	const at = (change: { kind?: string; before?: string } = {}) => {
		const all = Object.entries({ q: data.q, kind: data.kind, ...change }).filter(([, v]) => v) as [string, string][];
		return all.length ? `?${new URLSearchParams(all)}` : '/manage/changes';
	};
</script>

<div class="tools">
	<form role="search">
		{#if data.kind}<input type="hidden" name="kind" value={data.kind} />{/if}
		<button aria-label="Search"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M17 10.500a6.500 6.500 0 1 1-13 0 6.500 6.500 0 0 1 13 0M15.500 15.500L21 21" /></svg></button>
		<input name="q" type="search" value={data.q} placeholder="Search" aria-label="Search by person or change" autocomplete="off" enterkeyhint="search" />
	</form>
	<nav aria-label="Show">
		{#each ['', ...data.kinds] as k (k)}<a href={at({ kind: k })} aria-current={data.kind === k ? 'page' : undefined} data-sveltekit-noscroll>{k || 'All'}</a>{/each}
	</nav>
</div>
{#if data.q}<p class="soft found">{data.count === 1 ? '1 change' : `${data.count} changes`} with “{data.q}”. <a class="txt" href="/manage/changes">Show all</a></p>{/if}

{#each data.days as d (d.date)}
	<section>
		<h2>{d.name}<small>{d.date}</small></h2>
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
					<span class="end"><span class={['kind', c.kind]}>{c.kind}</span><span class="time">{c.time}</span></span>
				</li>
			{/each}
		</ul>
	</section>
{:else}
	<p class="soft none">{data.q || data.kind ? 'Nothing fits that.' : 'Nothing has been changed yet.'}</p>
{/each}
{#if data.older || data.before}
	<div class="acts">
		{#if data.before}<a class="btn sec" href={at()}>Newest</a>{/if}
		{#if data.older}<a class="btn sec" href={at({ before: String(data.older) })}>Older changes</a>{/if}
	</div>
{/if}

<style>
	.tools {
		display: grid;
		gap: 12px;
		margin-bottom: 18px;
	}
	form {
		display: flex;
		align-items: center;
		border-radius: 99px;
		background: var(--card);
	}
	form:focus-within {
		outline: 3px solid var(--ink);
	}
	form button {
		flex: none;
		display: grid;
		place-items: center;
		width: 46px;
		height: 46px;
		color: var(--soft);
	}
	input[type='search'] {
		flex: 1;
		min-width: 0;
		height: 46px;
		padding: 0 16px 0 0;
		border: 0;
		outline: 0;
		background: none;
	}
	input::placeholder {
		color: var(--soft);
		opacity: 1;
	}
	nav {
		display: flex;
		gap: 4px;
		margin-inline: calc(var(--side) * -1);
		padding-inline: var(--side);
		overflow-x: auto;
		scrollbar-width: none;
	}
	nav a {
		flex: none;
		display: flex;
		align-items: center;
		min-height: 44px;
		padding: 0 15px;
		border-radius: 99px;
		font-size: 15px;
		font-weight: 600;
		color: var(--soft);
	}
	nav a:hover {
		color: var(--ink);
	}
	nav a:focus-visible {
		outline-offset: -3px;
	}
	nav [aria-current] {
		background: var(--ink);
		color: var(--bg);
	}
	nav [aria-current]:hover {
		color: var(--bg);
	}
	.found a {
		margin-left: 6px;
	}
	.none {
		padding-top: 20px;
		border-top: 1px solid var(--line);
	}
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 8px;
		padding: 22px 0 14px;
		border-top: 1px solid var(--line);
	}
	h2 {
		font-size: 19px;
	}
	h2 small {
		display: block;
		margin-top: 4px;
		font-size: 15px;
		font-weight: 400;
		letter-spacing: 0;
		color: var(--soft);
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: flex-start;
		gap: 14px;
		padding: 9px 0;
	}
	li div {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
		line-height: 1.35;
	}
	li div > p:first-child {
		font-weight: 600;
	}
	li .soft {
		font-size: 15px;
	}
	.end {
		flex: none;
		display: flex;
		flex-direction: column-reverse;
		align-items: flex-end;
		gap: 2px;
		font-size: 15px;
		color: var(--soft);
	}
	.time {
		font-variant-numeric: tabular-nums;
	}
	.kind {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		font-size: 14px;
		font-weight: 600;
		color: #c9c9c7;
	}
	.kind::before {
		content: '';
		width: 8px;
		height: 8px;
		border-radius: 2px;
		background: #9a9aa0;
	}
	.Requests::before {
		background: #ff8b66;
	}
	.Library::before {
		background: #e0b354;
	}
	.People::before {
		background: #8fb8e8;
	}
	.Apps::before {
		background: #b79be0;
	}
	.Connections::before {
		background: #7fc7a6;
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
	.acts {
		padding-top: 22px;
		border-top: 1px solid var(--line);
	}
	@media (min-width: 900px) {
		.tools {
			display: flex;
			flex-wrap: wrap;
			gap: 12px 16px;
		}
		form {
			width: 300px;
		}
		nav {
			margin: 0;
			padding: 0;
		}
		.end {
			flex-direction: row;
			align-items: baseline;
			gap: 18px;
		}
		.time {
			min-width: 66px;
			text-align: right;
		}
	}
	@media (min-width: 1100px) {
		section {
			grid-template-columns: 264px minmax(0, 1fr);
			column-gap: 56px;
		}
	}
</style>
