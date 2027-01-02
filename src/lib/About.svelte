<script lang="ts">
	import { page } from '$app/state';
	import type { Found } from '#lib/types.ts';
	import Back from './Back.svelte';
	import { fromFound } from './found.ts';
	import { initials } from './initials.ts';
	import { arrived } from './live.svelte.ts';
	import Preview from './Preview.svelte';
	import Row from './Row.svelte';
	import Toast from './Toast.svelte';
	import ToAsk from './ToAsk.svelte';
	/** A person or a studio, with what the server has of them and what else there is. */
	let { about: a, later, join, all, form }: { about: { name: string; line: string; bio: string; photo: string; ready: Found[]; popular: Found[] }; later: Promise<Found[]>; join: 'with' | 'from'; /** A page with every title, to filter. */ all: string; form: { ok: boolean; message: string } | null } = $props();
	const like = arrived(() => later, () => page.url.pathname);
	let pickedKey = $state('');
	const picked = $derived([...a.ready, ...a.popular, ...(like.value ?? [])].find((c) => c.key === pickedKey));
	const studio = $derived(join === 'from');

	/** The words are cut after some lines when there are more. */
	let bio = $state<HTMLElement>();
	let whole = $state(false);
	let cut = $state(false);
	const measure = () => {
		if (bio && !whole) cut = bio.scrollHeight > bio.clientHeight + 2;
	};
	$effect(() => {
		void a.name;
		whole = false;
		measure();
	});
</script>

<svelte:head><title>{a.name} – {page.data.site.name}</title></svelte:head>
<svelte:window onresize={measure} />

<main>
	<Back />
	<div class={['pad top', studio && 'studio', a.bio && 'told']}>
		<span class={['photo', studio && a.photo && 'logo']} aria-hidden="true">
			{#if !studio || !a.photo}{initials(a.name)}{/if}
			{#if a.photo}<span style:background-image="url({a.photo})"></span>{/if}
		</span>
		<div class="name">
			<h1>{a.name}</h1>
			<p>{a.line}</p>
		</div>
		{#if a.bio}
			<div class="bio">
				<p bind:this={bio} class={{ whole }}>{a.bio}</p>
				{#if cut}<button class="txt" aria-expanded={whole} onclick={() => (whole = !whole)}>{whole ? 'Show less' : 'Read more'}</button>{/if}
			</div>
		{/if}
		<div class="all"><a class="btn pri" href={all} data-sveltekit-preload-data="off">{page.params.id?.startsWith('tv-') ? 'See all shows' : studio ? 'See all movies' : 'See all movies and shows'}</a></div>
	</div>
	<div class="shelves">
		{#if a.ready.length}<section><Row title="Ready to watch" cards={a.ready} mixed dated pick={(c) => (pickedKey = c.key)} /></section>{/if}
		{#if a.popular.length}<section><ToAsk title="Popular {join} {a.name}" cards={a.popular} mixed dated pick={(key) => (pickedKey = key)} /></section>{/if}
		{#if !like.value || like.value.length}<section><ToAsk title="You may also like" cards={like.value} mixed dated pick={(key) => (pickedKey = key)} /></section>{/if}
	</div>
</main>

<Preview bind:peek={() => (picked ? fromFound(picked) : null), () => (pickedKey = '')} />
<Toast {form} />

<style>
	.top {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 16px 18px;
		align-items: end;
		padding-top: 84px;
	}
	.studio {
		align-items: center;
	}
	.photo {
		position: relative;
		width: 120px;
		aspect-ratio: 3 / 4;
		display: grid;
		place-items: center;
		border-radius: 10px;
		overflow: hidden;
		background: var(--card2);
		color: var(--soft);
		font-size: 34px;
		font-weight: 600;
	}
	.photo span {
		position: absolute;
		inset: 0;
		background: 50% 20% / cover no-repeat;
	}
	.studio .photo {
		width: 96px;
		aspect-ratio: 1;
	}
	.logo {
		background: #e8eeee;
	}
	.logo span {
		inset: 14%;
		background-position: center;
		background-size: contain;
	}
	h1 {
		font-size: clamp(32px, 5vw, 60px);
		line-height: 1.05;
		overflow-wrap: anywhere;
	}
	.name p {
		margin-top: 8px;
		font-size: 15px;
		font-weight: 500;
	}
	.bio, .all {
		grid-column: 1 / -1;
	}
	.bio p {
		max-width: 68ch;
		color: #d9d9d6;
		white-space: pre-line;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 4;
		line-clamp: 4;
		overflow: hidden;
	}
	.bio .whole {
		display: block;
	}
	.shelves {
		display: flex;
		flex-direction: column;
		gap: 30px;
		margin-top: 28px;
	}
	@media (min-width: 900px) {
		.top {
			gap: 14px 40px;
			padding-top: 24px;
			align-items: center;
		}
		.photo {
			width: 240px;
			font-size: 64px;
		}
		.photo {
			grid-row: 1 / 3;
		}
		.told .photo {
			grid-row: 1 / 4;
		}
		.name {
			align-self: end;
		}
		.bio {
			grid-column: 2;
			font-size: 18px;
		}
		.all {
			grid-column: 2;
			align-self: start;
		}
		.studio .photo {
			width: 150px;
			font-size: 44px;
		}
		.name p {
			margin-top: 14px;
			font-size: 16px;
		}
		.shelves {
			gap: 44px;
			margin-top: 48px;
		}
	}
</style>
