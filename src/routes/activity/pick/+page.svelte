<script lang="ts">
	import { goto } from '$app/navigation';
	import { keep } from '#lib/keep.ts';
	let { data, form } = $props();
	const kind = $derived(data.show ? 'show' : 'movie');
</script>

<section class="stack">
	<div>
		<h2>Pick the right {kind}</h2>
		{#if data.problem}<p class="warn">{data.problem}</p>
		{:else}<p class="soft">{data.name}. {data.reason}</p>{/if}
	</div>
	{#if data.problem}
		<div><a class="btn sec" href="/activity">Back to Activity</a></div>
	{:else}
		<form method="POST" class="stack" {@attach keep}>
			<input type="hidden" name="id" value={data.id} />
			<label class="field">{data.show ? 'Show' : 'Movie'}
				<select name="work" value={String(data.work)} onchange={(e) => data.show && goto(`?id=${data.id}&work=${e.currentTarget.value}`, { replace: true, reset: false })}>
					{#if !data.work}<option value="0">Pick one…</option>{/if}
					{#each data.works as w (w.id)}<option value={String(w.id)}>{w.name}</option>{/each}
				</select>
			</label>
			{#each data.files as f (f.path)}
				<input type="hidden" name="path" value={f.path} />
				{#if data.show}
					<label class="field"><span class="file">{f.name} <small>{f.size}</small></span>
						<select name="episodes" value={f.chosen}>
							<option value="">Don’t add this file</option>
							{#if f.chosen.includes(',')}<option value={f.chosen}>All {f.chosen.split(',').length} episodes in this file</option>{/if}
							{#each data.episodes as e (e.id)}<option value={e.id}>{e.name}</option>{/each}
						</select>
					</label>
				{:else}
					<p class="file">{f.name} <small class="soft">{f.size}</small></p>
				{/if}
			{/each}
			{#if form?.message}<p class="warn" role="status">{form.message}</p>{/if}
			<div class="acts">
				<button class="btn pri">Add to the library</button>
				<a class="btn sec" href="/activity">Back</a>
			</div>
		</form>
	{/if}
</section>

<style>
	section {
		gap: 24px;
		max-width: 640px;
	}
	.file {
		font-weight: 400;
		overflow-wrap: anywhere;
	}
</style>
