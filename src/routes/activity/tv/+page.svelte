<script lang="ts">
	import { keep } from '#lib/keep.ts';
	import Remove from '#lib/Remove.svelte';
	import Toast from '#lib/Toast.svelte';
	let { data, form } = $props();
	const plan = $derived(data.plan?.value);
</script>

{#if !data.connected}
	<section><h2>TV recordings</h2><p>Record shows from here once OpenDVR is connected.</p>{#if data.manages.includes('connections')}<div><a class="btn pri" href="/manage">Connect OpenDVR</a></div>{/if}</section>
{:else}
	{#if data.waiting && !data.activity}
		<section>
			<h2>Requests</h2>
			<div class="asks"><p><strong>{data.waiting === 1 ? '1 request waits' : `${data.waiting} requests wait`} for approval</strong></p><a class="btn pri" href="/requests">Look at {data.waiting === 1 ? 'it' : 'them'}</a></div>
		</section>
	{/if}
	<section>
		<h2>Record something</h2>
		<form class="find" role="search">
			<label class="field">Name of a show, movie or game<input name="q" type="search" value={data.q} enterkeyhint="search" autocomplete="off" /></label>
			<button class="btn pri">Look in the TV guide</button>
		</form>
		{#if data.found}
			{#await data.found}
				<p role="status" class="soft">Looking through the TV guide. This can take a minute.</p>
			{:then found}
				{#if found.error}<p class="warn">{found.error}</p>{/if}
				<div>
					{#each found.value?.list ?? [] as a (a.channel + a.airing)}
						<article>
							<div class="words"><h3>{a.title}</h3><p class="soft">{a.line}</p>{#if a.text}<p class="text">{a.text}</p>{/if}</div>
							<div class="acts">
								{#if a.planned}<span class="good">Will be recorded</span>
								{:else}
									<form method="POST" action="?/record&q={encodeURIComponent(data.q)}" {@attach keep}>
										<input type="hidden" name="channel" value={a.channel} /><input type="hidden" name="airing" value={a.airing} />
										<button class="btn pri" aria-label="Record {a.title}, {a.line}">Record</button>
									</form>
								{/if}
								<form method="POST" action="?/series&q={encodeURIComponent(data.q)}" {@attach keep}>
									<input type="hidden" name="title" value={a.title} /><input type="hidden" name="series" value={a.series} />
									<button class="btn sec" aria-label="Record every new episode of {a.title}">Every new episode</button>
								</form>
							</div>
						</article>
					{:else}{#if !found.error}<p class="soft">Nothing called “{data.q}” is in the TV guide right now. OpenDVR usually looks one day ahead.</p>{/if}{/each}
				</div>
				{#if found.value?.more}<p class="soft">There is more. Add another word to narrow it down.</p>{/if}
			{/await}
		{/if}
	</section>
	{#if data.plan?.error}<p class="warn">{data.plan.error}</p>{/if}
	{#if plan}
		<section>
			<h2>Coming up</h2>
			<div>
				{#each plan.planned as r (r.id)}
					<article>
						<div class="words"><h3>{r.title}</h3><p class="soft">{r.line}</p>{#if r.warn}<p class="warn">{r.warn}</p>{/if}</div>
						{#if r.canCancel}
							<form method="POST" action="?/cancel" {@attach keep}><input type="hidden" name="id" value={r.id} /><Remove title={r.title} what={r.now ? 'Stop and delete' : 'Cancel recording'} words /></form>
						{:else}<span class="soft">Part of a series</span>{/if}
					</article>
				{:else}<p class="soft">Nothing is waiting to be recorded.</p>{/each}
			</div>
		</section>
		{#if plan.series.length}
			<section>
				<h2>Series</h2>
				<div>
					{#each plan.series as s (s.id)}
						<article>
							<div class="words"><h3>{s.title}</h3><p class="soft">{s.note}</p></div>
							<form method="POST" action="?/stop" {@attach keep}><input type="hidden" name="id" value={s.id} /><Remove title={s.title} what="Stop recording" words /></form>
						</article>
					{/each}
				</div>
				<p class="soft">Stopping a series keeps what was already recorded. One episode of a series can’t be skipped, because OpenDVR would put it back.</p>
			</section>
		{/if}
	{/if}
{/if}
<Toast {form} />

<style>
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
		margin-bottom: 48px;
	}
	.find {
		display: grid;
		gap: 12px;
		justify-items: start;
	}
	.find .field {
		width: 100%;
	}
	.asks {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 16px 0;
		border-top: 1px solid var(--line);
	}
	article {
		display: grid;
		gap: 12px 24px;
		padding: 16px 0;
		border-top: 1px solid var(--line);
	}
	.words {
		min-width: 0;
		display: grid;
		gap: 4px;
		overflow-wrap: anywhere;
	}
	h3 {
		font-size: 18px;
	}
	.text {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}
	.acts {
		align-items: center;
	}
	@media (min-width: 700px) {
		.find {
			grid-template-columns: minmax(0, 1fr) auto;
			align-items: end;
		}
		article {
			grid-template-columns: minmax(0, 1fr) auto;
			align-items: center;
		}
	}
</style>
