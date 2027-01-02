<script lang="ts">
	import Columns from '#lib/Columns.svelte';
	import Poster from '#lib/Poster.svelte';
	import type { Shown } from '#lib/server/analytics.ts';
	let { data } = $props();
	const plays = (n: number) => `${n} ${n === 1 ? 'play' : 'plays'}`;
</script>

<svelte:head><title>Analytics – {data.site.name}</title></svelte:head>

{#snippet wait()}<p role="status" class="soft">Loading…</p>{/snippet}
{#snippet row(t: Shown, size = '', out = '')}
	<svelte:element this={t.href ? 'a' : 'div'} class="row" href={t.href || undefined}>
		<span class="poster"><Poster src={t.poster} title={t.title} /></span>
		<span class="words"><strong>{t.title}</strong><span class="soft">{t.note}</span>{#if out}<span class="soft narrow">Released {out}</span>{/if}</span>
		{#if out}<span class="out soft">{out}</span>{/if}
		{#if size}<span class="size">{size}</span>{/if}
	</svelte:element>
{/snippet}
{#snippet titles(name: string, list: Shown[])}
	{#if list.length}<div><h3>{name}</h3>{#each list as t, i (i)}{@render row(t)}{/each}</div>{/if}
{/snippet}

{#if !data.storage && !data.watching}
	<p class="soft">Nothing is connected yet.</p>
{/if}

{#if data.storage}
	<section>
		<h2>Storage</h2>
		{#await data.storage}{@render wait()}{:then s}
			{#each s.disks as d, i (i)}
				<div class="disk">
					{#if d.name}<h3>{d.name}</h3>{/if}
					<p class="big">{d.free} <span class="soft">free{d.total && ` of ${d.total}`}</span></p>
					{#if d.parts.length}
						<div class="bar" aria-hidden="true">{#each d.parts as p (p.name)}<span class={p.name.split(' ')[0]} style:width="{p.share}%" title="{p.name}: {p.size}"></span>{/each}</div>
						<ul class="key">{#each d.parts as p (p.name)}<li><i class={p.name.split(' ')[0]}></i>{p.name} <span class="soft">{p.size}</span></li>{/each}</ul>
					{/if}
					{#if d.text}<p class={d.soon ? 'warn' : 'soft'}>{d.text}</p>{/if}
				</div>
			{/each}
			{#if s.error}<p class="warn">{s.error}</p>{/if}
		{/await}
	</section>
{/if}

{#if data.watching}
	{#await data.watching}
		<section><h2>Watching</h2>{@render wait()}</section>
	{:then { value: w, error }}
		<section>
			<h2>Watching</h2>
			{#if !w}<p class="warn">{error}</p>
			{:else}
				<div class="two">
					<div>
						<p class="big">{w.week} <span class="soft">{w.week === 1 ? 'play' : 'plays'} this week</span></p>
						<p class="soft key"><span><i class="now"></i>Last 7 days</span><span><i></i>The week before: {w.before}</span></p>
						<Columns label="Plays per day" of={w.days} unit={plays} />
					</div>
					{#if w.busiest}
						<div>
							<p class="big">{w.busiest} <span class="soft">is the busiest hour</span></p>
							<p class="soft">Last 30 days</p>
							<Columns label="Plays per hour of the day" of={w.hours} unit={plays} />
						</div>
					{/if}
				</div>
				{#if w.people.length || w.movies.length || w.shows.length}
					<h2 class="next">Most watched <span class="soft">Last 30 days</span></h2>
					<div class="three">
						{#if w.people.length}
							<div>
								<h3>Most active</h3>
								{#each w.people as p, i (i)}
									<div class="person"><p><strong>{p.name}</strong><span class="soft">{p.time}</span></p><div class="track" aria-hidden="true"><span style:width="{p.share}%"></span></div></div>
								{/each}
							</div>
						{/if}
						{@render titles('Movies', w.movies)}
						{@render titles('TV shows', w.shows)}
					</div>
				{/if}
			{/if}
		</section>
		{#if w?.load}
			<section>
				<h2>Server load <span class="soft">Last 30 days</span></h2>
				<dl>
					<div><dt>Most streams at once</dt><dd>{w.load.most}</dd>{#if w.load.at}<dd class="soft">{w.load.at}</dd>{/if}</div>
					<div><dt>Most converted at once</dt><dd>{w.load.converted}</dd></div>
					<div><dt>Plays that were converted</dt><dd>{w.load.share}%</dd></div>
				</dl>
			</section>
		{/if}
	{/await}
{/if}

{#if data.cleanUp}
	<section>
		<h2>Not watched in six months</h2>
		{#await data.cleanUp}{@render wait()}{:then { value: c, error }}
			{#if !c}<p class="warn">{error}</p>
			{:else if !c.ready}<p class="soft">Shows here once there are six months of history.</p>
			{:else if !c.any}<p class="soft">There are no movies or shows you can see yet.</p>
			{:else if !c.count}<p class="soft">Nothing. Everything here gets watched.</p>
			{:else}
				<p class="big">{c.size} <span class="soft">in {c.count} {c.count === 1 ? 'title' : 'titles'}</span></p>
				{#if c.count > c.list.length}<h3>The biggest</h3>{/if}
				<div class="list">
					<p class="row soft" aria-hidden="true"><span class="words">Title</span><span class="out">Released</span><span class="size">Size</span></p>
					{#each c.list as t (t.href)}{@render row(t, t.size, t.out)}{/each}
				</div>
			{/if}
		{/await}
	</section>
{/if}

<style>
	section {
		display: grid;
		gap: 18px;
		padding: 28px 0 32px;
		border-top: 1px solid var(--line);
	}
	section:first-of-type {
		padding-top: 0;
		border: 0;
	}
	section > :global(*) {
		min-width: 0;
	}
	.disk {
		display: grid;
		gap: 12px;
	}
	.disk + .disk {
		margin-top: 14px;
	}
	.big {
		font-size: 32px;
		font-weight: 600;
		letter-spacing: -0.02em;
		line-height: 1.2;
	}
	.big .soft {
		font-size: 17px;
		font-weight: 400;
		letter-spacing: 0;
	}
	.bar {
		display: flex;
		gap: 2px;
		height: 14px;
		overflow: hidden;
		border-radius: 7px;
		background: #3a3a40;
	}
	.bar span {
		min-width: 2px;
	}
	.key {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 20px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	i {
		display: inline-block;
		width: 10px;
		height: 10px;
		margin-right: 8px;
		border-radius: 3px;
		background: #5a5a62;
	}
	.Movies {
		background: #3987e5;
	}
	.TV {
		background: #199e70;
	}
	.Other {
		background: #8a8a92;
	}
	.Used,
	.now {
		background: var(--acc);
	}
	.two,
	.three {
		display: grid;
		gap: 36px 56px;
	}
	.two p + :global(.chart) {
		margin-top: 18px;
	}
	.three h3 {
		margin-bottom: 8px;
	}
	h2 .soft {
		margin-left: 6px;
		font-size: 15px;
		font-weight: 400;
		letter-spacing: 0;
	}
	.next {
		margin-top: 18px;
	}
	.person {
		padding: 9px 0;
	}
	.person p {
		display: flex;
		justify-content: space-between;
		gap: 12px;
	}
	.person strong {
		overflow: hidden;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.person .soft {
		flex: none;
	}
	.track {
		margin-top: 6px;
	}
	.track span {
		display: block;
		min-width: 4px;
		height: 6px;
		border-radius: 0 3px 3px 0;
		background: var(--acc);
	}
	.row {
		display: flex;
		align-items: center;
		gap: 14px;
		min-width: 0;
		padding: 7px 0;
	}
	.poster {
		flex: none;
		width: 40px;
	}
	.poster :global(*) {
		border-radius: 5px;
		font-size: 17px;
	}
	.words {
		display: grid;
		flex: 1;
		min-width: 0;
	}
	.words strong {
		overflow: hidden;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.words .soft {
		font-size: 15px;
	}
	.size {
		flex: none;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.list {
		max-width: 860px;
	}
	.list .size {
		width: 76px;
		text-align: right;
	}
	.list p {
		font-size: 15px;
	}
	.list p .size {
		font-weight: 400;
	}
	.out {
		display: none;
		flex: none;
		width: 124px;
		font-size: 15px;
	}
	dl {
		display: grid;
		gap: 18px 40px;
		margin: 0;
	}
	dt {
		color: var(--soft);
	}
	dd {
		margin: 0;
		font-size: 32px;
		font-weight: 600;
		letter-spacing: -0.02em;
		line-height: 1.25;
	}
	dd.soft {
		font-size: 15px;
		font-weight: 400;
		letter-spacing: 0;
	}
	@media (hover: hover) {
		a.row:hover strong {
			text-decoration: underline;
			text-underline-offset: 3px;
		}
	}
	@media (min-width: 760px) {
		.out {
			display: block;
		}
		.words .narrow {
			display: none;
		}
		.two {
			grid-template-columns: 1fr 1fr;
		}
		.three,
		dl {
			grid-template-columns: repeat(3, 1fr);
		}
	}
</style>
