<script lang="ts">
	import Back from '#lib/Back.svelte';
	import { fromFound } from '#lib/found.ts';
	import { keep } from '#lib/keep.ts';
	import Mark from '#lib/Mark.svelte';
	import { plain } from '#lib/plain.ts';
	import Poster from '#lib/Poster.svelte';
	import Preview from '#lib/Preview.svelte';
	import Series from '#lib/Series.svelte';
	import Toast from '#lib/Toast.svelte';
	/** A movie series: all of its movies, in the order they came out. */
	let { data, form } = $props();
	const here = $derived(data.cards.filter((c) => c.play).length);
	let pickedKey = $state('');
	let follows = $state<HTMLInputElement>();
	// The browser has changed it already, so it goes back when that was refused.
	$effect(() => {
		if (form && !form.ok && follows && data.follow) follows.checked = data.follow.on;
	});
	const picked = $derived(data.cards.find((c) => c.key === pickedKey));
</script>

<svelte:head><title>{data.name} – {data.site.name}</title></svelte:head>

{#if data.backdrop}<div class="art" aria-hidden="true"><img src={data.backdrop} alt="" fetchpriority="high" /><div></div></div>{/if}
<main>
	<Back />
	<div class={['pad about', data.backdrop && 'low']}>
		<h1>{data.name}</h1>
		<p class="meta">{data.cards.length} movies · {here === data.cards.length ? 'All' : here || 'None'} in the library</p>
		{#if data.text}<p class="text">{data.text}</p>{/if}
		{#if data.cards.some((c) => c.request)}<Series of={{ id: data.id, name: data.name }} kind="pri" big />{/if}
		{#if data.follow}<form class="follow" method="POST" action="?/follow" {@attach keep}>
			<label class="switch"><span>Add new movies by itself<small>{data.follow.next} Movies you removed don’t come back.</small></span><input bind:this={follows} type="checkbox" role="switch" name="on" checked={data.follow.on} onchange={(e) => e.currentTarget.form?.requestSubmit()} /></label>
			{#if data.follow.problem}<p class="warn">It didn’t work last time: {data.follow.problem}</p>{/if}
			<noscript><button class="btn sec">Save</button></noscript>
		</form>{/if}
	</div>
	<ul class="pad">
		{#each data.cards as c (c.key)}
			<li>
				<a href={c.href} aria-haspopup="dialog" data-sveltekit-preload-data="off" onclick={(e) => plain(e) && (pickedKey = c.key)}>
					<Poster src={c.poster} title={c.title} />
					<span class="title"><h2>{c.title}</h2><Mark of={c} /></span>
					<span class="soft">{c.meta.split(' · ')[1] ?? ''}</span>
				</a>
			</li>
		{/each}
	</ul>
</main>
<Preview bind:peek={() => (picked ? fromFound(picked) : null), () => (pickedKey = '')} />
<Toast {form} />

<style>
	.art {
		position: absolute;
		inset: 0 0 auto;
		height: 430px;
	}
	.art img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: 50% 25%;
	}
	.art div {
		position: absolute;
		inset: 0 0 -2px;
		background: linear-gradient(to top, #111113 4%, rgba(17, 17, 19, 0.8) 26%, rgba(17, 17, 19, 0) 58%);
	}
	.about {
		position: relative;
		display: grid;
		justify-items: start;
		gap: 12px;
		padding-top: 84px;
	}
	.low {
		padding-top: 230px;
	}
	h1 {
		font-size: clamp(36px, 4.6vw, 64px);
		line-height: 1.02;
		overflow-wrap: anywhere;
	}
	.follow {
		width: min(100%, 560px);
		padding: 12px 16px;
		border-radius: 12px;
		background: rgb(40 40 44 / 0.8);
	}
	.text {
		max-width: 62ch;
		color: #d9d9d6;
	}
	ul {
		position: relative;
		margin: 30px 0 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 18px 12px;
	}
	a {
		display: block;
		font-size: 14px;
	}
	.title {
		display: flex;
		align-items: start;
		justify-content: space-between;
		gap: 8px;
		margin-top: 8px;
	}
	h2 {
		min-width: 0;
		font-size: 15px;
		line-height: 1.3;
		overflow-wrap: anywhere;
	}
	@media (min-width: 700px) {
		ul {
			grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
			gap: 28px 20px;
		}
		h2 {
			font-size: 16px;
		}
	}
	@media (min-width: 900px) {
		.art {
			height: 560px;
		}
		.art div {
			background:
				linear-gradient(to top, #111113 0, rgba(17, 17, 19, 0) 50%), var(--under-menu),
				linear-gradient(to right, rgba(17, 17, 19, 0.92) 0, rgba(17, 17, 19, 0.72) 36%, rgba(17, 17, 19, 0) 64%);
		}
	}
</style>
