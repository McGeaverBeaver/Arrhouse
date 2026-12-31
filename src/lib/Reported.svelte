<script lang="ts">
	import { keep } from './keep.ts';
	import { mayManage } from './rights.ts';
	import type { Report } from './types.js';
	import { page } from '$app/state';
	import Manage from './Manage.svelte';
	/** For whoever looks after them, at the top of Home: what people reported since it was last put aside. Newest first. */
	let { reports, total }: { reports: Report[]; /** Every open one, also those that were put aside. */ total: number } = $props();
	/** A phone has room for one. */
	const FEW = 2;
	const newest = $derived(reports[0]?.id ?? 0);
</script>

<section aria-label="Reported problems">
	<div class="top">
		<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4M5 4h13l-3 4.500 3 4.500H5" /></svg>
		<h2>{reports.length === 1 ? 'Someone reported a problem' : `${reports.length} problems reported`}</h2>
		<form method="POST" action="?/aside" {@attach keep}>
			<input type="hidden" name="id" value={newest} />
			<button class="close" aria-label="Put aside. They stay in Activity" title="Put aside"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
		</form>
	</div>
	{#each reports.slice(0, FEW) as r (r.id)}
		<article>
			<div class="words">
				<h3>{#if r.href}<a href={r.href}>{r.title}</a>{:else}{r.title}{/if}</h3>
				<p class="why">{r.reason}</p>
				<p class="soft">{r.note}</p>
			</div>
			<form method="POST" action="?/fixed" {@attach keep}>
				<input type="hidden" name="id" value={r.id} />
				{#if r.key && mayManage(page.data.rights, r.kind)}<Manage at={r.key} title={r.title} label="Fix it" start={{ season: r.season, episode: r.episode }} />{/if}
				<button class="btn sec" aria-label="{r.title} is fixed">It’s fixed</button>
			</form>
		</article>
	{/each}
	{#if total > 1}<a class={['txt', total === Math.min(FEW, reports.length) && 'phone']} href="/activity">See all {total} in Activity</a>{/if}
</section>

<style>
	section {
		padding: 6px 16px 14px;
		border: 1px solid #5b4a20;
		border-radius: 14px;
		background: rgb(36 31 20 / 0.94);
	}
	.top {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.top svg {
		flex: none;
		color: var(--warn);
	}
	h2 {
		flex: 1;
		font-size: 17px;
		letter-spacing: 0;
	}
	.close {
		width: 44px;
		height: 44px;
		margin-right: -12px;
		display: grid;
		place-items: center;
	}
	.close svg {
		color: inherit;
	}
	article {
		display: grid;
		gap: 10px 24px;
		padding: 10px 0;
	}
	article + article {
		border-top: 1px solid #4a3e22;
	}
	.words {
		min-width: 0;
		font-size: 15px;
		line-height: 1.4;
		overflow-wrap: anywhere;
	}
	h3 a:hover {
		text-decoration: underline;
		text-underline-offset: 4px;
	}
	/* What someone typed can be long. All of it is in Activity. */
	.why {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}
	article form {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	article :global(.btn) {
		min-height: 44px;
		padding: 0 16px;
		font-size: 15px;
	}
	.txt {
		font-size: 15px;
		color: var(--ink);
	}
	@media (max-width: 699px) {
		article + article {
			display: none;
		}
	}
	@media (min-width: 700px) {
		.phone {
			display: none;
		}
		article {
			grid-template-columns: minmax(0, 1fr) auto;
			align-items: center;
		}
	}
</style>
