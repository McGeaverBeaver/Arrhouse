<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { fromAction, type Attachment } from 'svelte/attachments';
	import ActivityRow from '#lib/ActivityRow.svelte';
	import { keep } from '#lib/keep.ts';
	import { live } from '#lib/live.svelte.ts';
	import { pressed } from '#lib/pressed.svelte.ts';
	import { mayManage } from '#lib/rights.ts';
	import Manage from '#lib/Manage.svelte';
	import Remove from '#lib/Remove.svelte';
	import Fuel from '#lib/Fuel.svelte';
	import StreamRow from '#lib/StreamRow.svelte';
	import Tasks from '#lib/Tasks.svelte';
	import Toast from '#lib/Toast.svelte';
	import type { LeavingSoon } from '#lib/types.ts';
	import Why from '#lib/Why.svelte';
	let { data, form } = $props();
	const a = $derived(data.activity);
	// Only downloads that move need a quick look.
	live(() => true, () => (a.downloads.some((d) => !d.paused) && !a.paused ? 10 : 30));
	const problems = $derived(a.problems.filter((p) => !pressed.has(p.id)));

	/** The alert is gone at once. If the press fails, it is back with the reason, and otherwise the server leaves it out. */
	const dealt: Attachment<HTMLFormElement> = fromAction(enhance, () => ({ formData }: Parameters<SubmitFunction>[0]) => {
		const id = String(formData.get('id'));
		pressed.add(id);
		return async ({ result, update }) => {
			try {
				await update({ reset: false });
				// The page may have been read while the press was on its way, and then it doesn't have the alert.
				if (result.type !== 'success') await refreshAll();
			} finally {
				pressed.delete(id);
			}
		};
	});
	const FIRST = 6;
	const added = { ok: true, message: 'It is being imported into the library.' };
	const stuck = $derived(problems.filter((p) => !p.waiting).length);
	const nothing = $derived(data.admin && !a.connected.downloads && !a.connected.watching && !a.connected.cleanup);
</script>

{#snippet troubles(list: string[])}
	{#each list as message (message)}<p class="warn">{message}{#if data.manages.includes('connections')} <a class="txt" href="/manage">Connections</a>{/if}</p>{/each}
{/snippet}
{#snippet leaves(l: LeavingSoon)}
	<ActivityRow line={l} note={l.note}>
		<form method="POST" action="?/keep" {@attach keep}>
			<input type="hidden" name="id" value={l.id} />
			<button class="btn sec" aria-label="Keep {l.title}">Keep it</button>
		</form>
	</ActivityRow>
{/snippet}

{#if nothing}
	<section>
		<p>Downloads, problems, who’s watching and library cleanup show up here once their services are connected.</p>
		{#if data.manages.includes('connections')}<div><a class="btn pri" href="/manage">Connect them</a></div>{/if}
	</section>
{/if}

<div class="tasks"><Tasks start={data.tasks} heading onend={() => void refreshAll()} /></div>

{#if !data.admin && !a.connected.downloads && !data.tasks.length && !data.waiting && !data.reports.length}<p class="soft none">Nothing needs you right now.</p>{/if}

{#if data.waiting}
	<section>
		<h2>Requests</h2>
		<div class="asks"><p><strong>{data.waiting === 1 ? '1 request waits' : `${data.waiting} requests wait`} for approval</strong></p><a class="btn pri" href="/requests">Look at {data.waiting === 1 ? 'it' : 'them'}</a></div>
	</section>
{/if}

{#if data.backup}
	<section>
		<h2>Backup</h2>
		<div class="asks"><p><strong>The last backup didn’t work</strong><br /><span class="soft">{data.backup.why} It tries again every hour.</span></p>{#if data.backup.mine}<a class="btn pri" href="/manage/backup">Look at it</a>{/if}</div>
	</section>
{/if}

{#if data.reports.length}
	<section>
		<h2>Reported by people</h2>
		<div>
			{#each data.reports as r (r.id)}
				<ActivityRow line={{ ...r, id: String(r.id) }} note={r.note} warn={r.reason}>
					<form method="POST" action="?/report" {@attach keep}>
						<input type="hidden" name="id" value={r.id} />
						{#if r.key && mayManage(data.rights, r.kind)}<Manage at={r.key} title={r.title} label="Fix it" start={{ season: r.season, episode: r.episode }} />{/if}
						<button class="btn sec" name="do" value="fixed" aria-label="{r.title} is fixed">It’s fixed</button>
						<Remove title="the report about {r.title}" />
					</form>
				</ActivityRow>
			{/each}
		</div>
	</section>
{/if}

{#if problems.length || a.space}
	<section>
		<div class="top">
			<h2>Needs attention</h2>
			{#if stuck > 1}
				<form method="POST" action="?/stuck" {@attach keep}><Remove title="{stuck} stuck downloads" what="Clear all stuck" words /></form>
			{/if}
		</div>
		<div>
			{#each problems as p (p.id)}
				<ActivityRow line={p} note={p.note} warn={[p.back, p.likely ? '' : p.reason].filter(Boolean).join(' ')} good={p.likely ? p.reason : ''}>
					{#snippet more()}<Why problem={p} />{/snippet}
					<form method="POST" action="?/fix" {@attach dealt}>
						<input type="hidden" name="id" value={p.id} />
						{#if p.waiting}
							<button class={['btn', p.likely ? 'pri' : 'sec']} name="do" value="import" aria-label="Complete import of {p.title}">Complete import</button>
							<a class="btn sec" href="/activity/pick?id={p.id}">Pick the right {p.id.startsWith('sonarr') ? 'show' : 'movie'}</a>
							{#if p.canRetry}<Remove title={p.title} what="Get another release" ask="Delete it and get another" value="again" words />{/if}
							<Remove title={p.title} what="Delete download" words />
						{:else}
							{#if p.canRetry}<button class="btn sec" name="do" value="again" aria-label="Get another release of {p.title}">Get another release</button>{/if}
							<Remove title={p.title} words />
						{/if}
					</form>
				</ActivityRow>
			{/each}
			{#if a.space}
				<div class="space">
					<div><h3>{a.space.title}</h3><p class="soft">{a.space.note}</p></div>
					{#if a.leaving.length}<a class="btn sec" href="#cleanup">See what can go</a>{/if}
				</div>
			{/if}
		</div>
	</section>
{/if}

{#if a.connected.downloads}
	<section>
		<div class="top">
			<h2>Downloads</h2>
			{#if a.connected.control && (a.downloads.length || a.paused)}
				<form method="POST" action="?/all" {@attach keep}>
					{#if a.speed}<span class="soft">{a.speed}</span>{/if}
					<button class="btn sec" name="do" value={a.paused ? 'resume' : 'pause'}>{a.paused ? 'Resume all' : 'Pause all'}</button>
				</form>
			{/if}
		</div>
		{@render troubles(a.errors.downloads)}
		<div>
			{#each a.downloads as d (d.id)}
				<ActivityRow line={d} note={d.note} percent={d.percent}>
					<form method="POST" action="?/download" {@attach keep}>
						<input type="hidden" name="id" value={d.id} />
						{#if d.canMove}<button class="btn sec" name="do" value="up" aria-label="Move up {d.title}">Move up</button>{/if}
						{#if d.canPause}
							<button class="btn sec icon" name="do" value={d.paused ? 'resume' : 'pause'} aria-label="{d.paused ? 'Resume' : 'Pause'} {d.title}">
								<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={d.paused ? 'M7 4.500v15l12-7.500z' : 'M7 5h3.500v14H7zM13.500 5H17v14h-3.500z'} /></svg>
							</button>
						{/if}
						{#if d.canRetry}<Remove title={d.title} what="Another copy" value="again" words />{/if}
						<Remove title={d.title} />
					</form>
				</ActivityRow>
			{:else}
				{#if !a.errors.downloads.length}<p class="soft none">Nothing is downloading.</p>{/if}
			{/each}
		</div>
		{#if data.manages.includes('connections') && !a.connected.control && !a.errors.downloads.length}<p class="soft">Connect SABnzbd or NZBGet in <a class="txt" href="/manage">Connections</a> to pause downloads and change their order.</p>{/if}
	</section>
{/if}

{#if a.connected.watching}
	<section>
		<h2>Watching now</h2>
		{@render troubles(a.errors.watching)}
		{#if a.capacity}<Fuel of={a.capacity} />{/if}
		<div>
			{#each a.watching as w (w.id)}
				<StreamRow stream={w} left={a.capacity?.left} />
			{:else}
				{#if !a.errors.watching.length}<p class="soft none">Nobody is watching right now.</p>{/if}
			{/each}
		</div>
	</section>
{/if}

{#if a.connected.cleanup}
	<section id="cleanup">
		<h2>Library cleanup</h2>
		{@render troubles(a.errors.cleanup)}
		<div>
			{#each a.leaving.slice(0, FIRST) as l (l.id)}
				{@render leaves(l)}
			{:else}
				{#if !a.errors.cleanup.length}<p class="soft none">Nothing is about to leave the library.</p>{/if}
			{/each}
			{#if a.leaving.length > FIRST}
				<details>
					<summary class="txt">Show {a.leaving.length - FIRST} more</summary>
					{#each a.leaving.slice(FIRST) as l (l.id)}{@render leaves(l)}{/each}
				</details>
			{/if}
		</div>
		{#if a.moreLeaving}<p class="soft">And {a.moreLeaving} more in PrunerrXT.</p>{/if}
	</section>
{/if}
<Toast form={form ?? (data.added ? added : null)} />

<style>
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
		margin-bottom: 48px;
		scroll-margin-top: calc(var(--head) + 12px);
	}
	.tasks:not(:empty) {
		margin-bottom: 48px;
	}
	.asks,
	.top,
	.top form,
	.space {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.top {
		flex-wrap: wrap;
		min-height: 44px;
	}
	.top .btn,
	.space .btn {
		min-height: 44px;
		padding: 0 16px;
		font-size: 15px;
	}
	.space {
		flex-wrap: wrap;
		padding: 16px 0;
		border-top: 1px solid var(--line);
	}
	.asks {
		flex-wrap: wrap;
		padding: 16px 0;
		border-top: 1px solid var(--line);
	}
	.space h3 {
		font-size: 17px;
	}
	.none {
		padding: 16px 0;
		border-top: 1px solid var(--line);
	}
	summary {
		cursor: pointer;
	}
	.warn .txt {
		min-height: 0;
	}
</style>
