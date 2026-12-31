<script lang="ts">
	import type { Choices } from './browse.ts';
	import { initials } from './initials.ts';
	/** Streaming services with their logos. The best known come first, the rest after a press. */
	let { choices, picked = $bindable(), country }: { choices: Choices | null; picked: number[]; country: (code: string) => void } = $props();
	const FEW = 12;
	let all = $state(false);
	let q = $state('');
	const words = $derived(q.trim().toLowerCase());
	const shown = $derived.by(() => {
		const list = choices?.services ?? [];
		if (words) return list.filter((s) => s.name.toLowerCase().includes(words));
		return all ? list : list.filter((s, i) => i < FEW || picked.includes(s.id));
	});
	const flip = (id: number) => (picked = picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id]);
</script>

{#if choices}
	<div class="two">
		<div class="field"><label for="country">Country</label><select id="country" value={choices.country} onchange={(e) => country(e.currentTarget.value)}>{#each choices.countries as c (c.value)}<option value={c.value}>{c.label}</option>{/each}</select></div>
		<div class="field"><label for="find-service">Find a service</label><input id="find-service" type="search" bind:value={q} placeholder="Search" autocomplete="off" onkeydown={(e) => e.key === 'Enter' && e.preventDefault()} /></div>
	</div>
	<ul>
		{#each shown as s (s.id)}
			<li><button type="button" aria-pressed={picked.includes(s.id)} onclick={() => flip(s.id)}>
				<span class="logo">{#if s.logo}<img src={s.logo} alt="" width="60" height="60" loading="lazy" decoding="async" />{:else}{initials(s.name)}{/if}</span>
				<span class="name">{s.name}</span>
			</button></li>
		{:else}<li class="none soft">Nothing found.</li>
		{/each}
	</ul>
	{#if !words && !all && choices.services.length > FEW}<button type="button" class="btn sec" onclick={() => (all = true)}>Show all {choices.services.length}</button>{/if}
	<p class="from soft">Streaming data from JustWatch</p>
{:else}<p class="soft" role="status">Loading…</p>{/if}

<style>
	.two {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
		gap: 14px 8px;
	}
	.from {
		font-size: 14px;
	}
	.none {
		grid-column: 1 / -1;
	}
	li button {
		width: 100%;
		display: grid;
		justify-items: center;
		gap: 6px;
		border-radius: 12px;
	}
	.logo {
		width: 60px;
		height: 60px;
		display: grid;
		place-items: center;
		border-radius: 14px;
		background: var(--card2);
		color: var(--soft);
		font-weight: 600;
	}
	img {
		width: 60px;
		height: 60px;
		border-radius: 14px;
		object-fit: cover;
	}
	[aria-pressed='true'] .logo {
		outline: 3px solid var(--acc);
		outline-offset: 3px;
	}
	.name {
		padding-top: 2px;
		font-size: 13px;
		line-height: 1.25;
		text-align: center;
		color: var(--soft);
		overflow-wrap: anywhere;
	}
	[aria-pressed='true'] .name {
		color: var(--ink);
		font-weight: 600;
	}
</style>
