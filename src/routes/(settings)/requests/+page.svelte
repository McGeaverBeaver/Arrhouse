<script lang="ts">
	import { keep } from '#lib/keep.ts';
	import { live } from '#lib/live.svelte.ts';
	import Notify from '#lib/Notify.svelte';
	import Poster from '#lib/Poster.svelte';
	import RequestRow from '#lib/RequestRow.svelte';
	import TvRow from '#lib/TvRow.svelte';
	import Toast from '#lib/Toast.svelte';
	let { data, form } = $props();
	live(() => true);
	const nothing = $derived(!data.tv.waiting.length && !data.tv.active.length && !data.tv.done.length && !data.tv.mine.length && !data.waiting.length && !data.active.length && !data.done.length && !data.mine.length && data.show !== 'blocked');
</script>

<div class="all">
	{#if data.problem !== 'off'}
		<nav aria-label="Whose requests">
			<a href="/requests" aria-current={data.show === 'all' ? 'page' : undefined}>Everyone’s</a>
			<a href="/requests?show=mine" aria-current={data.show === 'mine' ? 'page' : undefined}>Yours</a>
			{#if data.decides}<a href="/requests?show=blocked" aria-current={data.show === 'blocked' ? 'page' : undefined}>Blocked</a>{/if}
		</nav>
	{/if}
	{#if data.problem === 'off'}
		<div class="panel stack">
			{#if data.manages.includes('connections')}<p>Connect Seerr to let people ask for movies and shows.</p><div><a class="btn pri" href="/manage">Connect Seerr</a></div>
			{:else}<p>Requests aren’t ready yet. Please check back later.</p>{/if}
		</div>
	{:else}
		{#if data.problem === 'unmatched'}
			<div class="panel stack">
				{#if data.admin}<p>Link your Seerr account to make requests.</p>{#if data.manages.includes('people')}<div><a class="btn sec" href="/manage/people">Link accounts</a></div>{/if}
				{:else}<p>Requests aren’t set up for you yet. Ask the person who runs this site.</p>{/if}
			</div>
		{/if}
		{#if data.late || data.problem === 'down'}<p class="warn">This may be a little behind.</p>{/if}
		{#if data.show === 'blocked'}
			{#if !data.blocked}<p class="warn">The list can’t be shown right now. Please try again in a few minutes.</p>
			{:else if data.blocked.list.length}
				<section>
					{#each data.blocked.list as b (b.slug)}
						<form class="one" method="POST" action="?/allow&show=blocked" {@attach keep}>
							<input type="hidden" name="title" value={b.slug} />
							<a href="/title/{b.slug}"><span><Poster src={b.poster} title={b.title} /></span><span><strong>{b.title}</strong><span class="soft">{b.line}</span></span></a>
							<button class="btn sec" aria-label="Allow {b.title} again">Allow again</button>
						</form>
					{/each}
				</section>
				{#if data.blocked.total > data.blocked.list.length}<p class="soft">These are the newest {data.blocked.list.length}.</p>{/if}
			{:else}<p class="soft big-text">Nothing is blocked.</p>{/if}
		{/if}
		{#if data.waiting.length || data.tv.waiting.length}
			<section><h2>Waiting for you</h2>{#each data.tv.waiting as r (r.id)}<TvRow {r} who />{/each}{#each data.waiting as r (r.id)}<RequestRow {r} who actions />{/each}</section>
		{/if}
		{#if data.active.length || data.tv.active.length}
			<section>
				<h2>Not here yet <span class="soft">{data.activeCount + data.tv.active.length}</span></h2>
				{#each data.tv.active as r (r.id)}<TvRow {r} who />{/each}
				{#each data.active as r (r.id)}<RequestRow {r} who actions />{/each}
				{#if data.active.length < data.activeCount}<div><a class="btn sec" href="/requests?every" data-sveltekit-noscroll>Show all {data.activeCount + data.tv.active.length}</a></div>{/if}
			</section>
		{/if}
		{#if data.mine.length || data.tv.mine.length}
			<section>{#each data.tv.mine as r (r.id)}<TvRow {r} />{/each}{#each data.mine as r (r.id)}<RequestRow {r} actions />{/each}</section>
		{/if}
		{#if data.done.length || data.tv.done.length}
			<section><h2>Finished lately</h2>{#each data.tv.done as r (r.id)}<TvRow {r} who />{/each}{#each data.done as r (r.id)}<RequestRow {r} who actions />{/each}</section>
		{/if}
		{#if nothing && !data.problem && !data.late}
			<p class="soft big-text">{data.show === 'all' ? 'Nobody has asked for anything yet.' : 'You haven’t asked for anything yet.'}</p>
		{/if}
		{#if data.pushKey}<Notify key={data.pushKey} />{/if}
	{/if}
</div>
<Toast {form} />

<style>
	.all {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
	.all > :global(*) {
		max-width: 860px;
	}
	nav {
		display: flex;
		gap: 24px;
	}
	nav a {
		min-height: 44px;
		display: flex;
		align-items: center;
		font-weight: 600;
		color: var(--soft);
		border-bottom: 2px solid transparent;
	}
	nav [aria-current] {
		color: var(--ink);
		border-color: var(--acc);
	}
	h2 .soft {
		font-weight: 500;
	}
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
	}
	.one {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 4px 0 14px;
		border-bottom: 1px solid var(--line);
	}
	.one a {
		flex: 1;
		min-width: 0;
		display: grid;
		grid-template-columns: 52px minmax(0, 1fr);
		gap: 14px;
		align-items: center;
		overflow-wrap: anywhere;
	}
	.one strong {
		display: block;
		font-size: 17px;
	}
	.one .soft {
		font-size: 15px;
	}
	.one .btn {
		flex: none;
	}
	.big-text {
		font-size: 18px;
	}
</style>
