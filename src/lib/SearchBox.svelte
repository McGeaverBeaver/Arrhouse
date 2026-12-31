<script lang="ts">
	import type { Suggestion } from './types.ts';
	import Photo from './Photo.svelte';
	import Poster from './Poster.svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';

	/** Long enough that a word isn't looked up letter by letter. */
	const PAUSE = 280;

	let q = $state('');
	let input = $state<HTMLInputElement>();
	let form = $state<HTMLFormElement>();
	let open = $state(false);
	let list = $state.raw<Suggestion[]>([]);
	/** What the list is about, and whether everything has arrived. */
	let about = $state('');
	let complete = $state(false);
	/** Which one the arrow keys are on. Kept by name, because more can arrive in between. */
	let on = $state('');
	let room = $state(0);

	const ALL = 'all';
	const text = $derived(q.trim());
	const shown = $derived(open && about !== '' && text !== '');
	const near = $derived(list.findIndex((s) => s.near));
	const keys = $derived([...list.map((s) => s.key), ALL]);
	const resultsOf = (words: string) => `/search?q=${encodeURIComponent(words)}`;

	let timer: ReturnType<typeof setTimeout> | undefined;
	let asked: AbortController | undefined;
	let typing = false;

	function stop() {
		clearTimeout(timer);
		asked?.abort();
	}
	function close() {
		stop();
		open = false;
		on = '';
	}

	/** Follows the address, such as with the Back button, but never over what someone is typing. */
	beforeNavigate(() => void (typing = false));
	afterNavigate(({ type }) => {
		if (typing) return;
		close();
		const wanted = page.url.pathname === '/search' ? (page.url.searchParams.get('q') ?? '') : '';
		// Somebody may have started before the page was ready.
		if (type === 'enter' && input?.value && !wanted) return void (q = input.value);
		q = wanted;
		if (page.url.pathname === '/search' && !wanted) input?.focus();
	});

	async function look(words: string) {
		asked?.abort();
		const mine = (asked = new AbortController());
		const ask = async (more: string): Promise<Suggestion[] | null> => {
			try {
				const answer = await fetch(`/search/suggest?q=${encodeURIComponent(words)}${more}`, { signal: mine.signal });
				return answer.ok && !answer.redirected ? await answer.json() : null;
			} catch {
				return null;
			}
		};
		const rest = ask('&more');
		const first = await ask('');
		// A newer question took over.
		if (mine.signal.aborted) return;
		if (first?.length) show(words, first, false);
		const all = [...(first ?? []), ...((await rest) ?? [])];
		if (mine.signal.aborted) return;
		const own = all.filter((s) => s.top);
		const once = [...new Map([...own, ...all].map((s) => [s.key, s])).values()].map((s) => own.find((o) => o.key === s.key) ?? s);
		const others = once.filter((s) => s.who && !s.top);
		const titles = once.filter((s) => !s.who && !s.top && !s.near);
		// There's always room for people, however many titles there are.
		show(words, [...own, ...titles.slice(0, Math.max(0, 8 - own.length - others.length)), ...others, ...(own.length ? [] : once.filter((s) => s.near))].slice(0, 8), true);
	}
	function show(words: string, found: Suggestion[], whole: boolean) {
		about = words;
		list = found;
		complete = whole;
		if (on && on !== ALL && !found.some((s) => s.key === on)) on = '';
	}
	function typed() {
		typing = true;
		stop();
		on = '';
		if (!text) {
			about = '';
			list = [];
			return;
		}
		open = true;
		timer = setTimeout(() => void look(text), PAUSE);
	}
	function go() {
		close();
		// On a phone the keyboard would cover what was found.
		if (matchMedia('(pointer: coarse)').matches) input?.blur();
		window.scrollTo(0, 0);
		void goto(text ? resultsOf(text) : '/search', { replace: page.url.pathname === '/search' && !page.url.searchParams.get('q'), reset: false });
	}
	function pressed(e: KeyboardEvent) {
		if (e.isComposing) return;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			if (!text || !about) return;
			e.preventDefault();
			if (!open) return void (open = true);
			const step = e.key === 'ArrowDown' ? 1 : -1;
			const at = keys.indexOf(on);
			// Past either end it is back in the box.
			on = (at < 0 ? keys.at(step > 0 ? 0 : -1) : keys[at + step]) ?? '';
			document.getElementById(`found-${on}`)?.scrollIntoView({ block: 'nearest' });
		} else if (e.key === 'Escape' && shown) {
			e.preventDefault();
			close();
		} else if (e.key === 'Enter' && shown && on && on !== ALL) {
			e.preventDefault();
			const to = list.find((s) => s.key === on)!.href;
			close();
			input?.blur();
			void goto(to);
		}
	}
	/** The keyboard of a phone covers the page without making it smaller, so the list ends above it. */
	function measure() {
		const view = window.visualViewport;
		if (form && view) room = Math.round(view.height + view.offsetTop - form.getBoundingClientRect().bottom - 20);
	}
	$effect(() => {
		if (!shown) return;
		measure();
		const view = window.visualViewport;
		view?.addEventListener('resize', measure);
		return () => view?.removeEventListener('resize', measure);
	});
</script>

{#snippet option(s: Suggestion)}
	<a id="found-{s.key}" role="option" aria-selected={on === s.key} tabindex="-1" class={['one', on === s.key && 'at']} href={s.href} data-sveltekit-preload-data={s.who ? 'off' : undefined} onpointermove={() => (on = s.key)}>
		{#if s.who}<Photo name={s.title} photo={s.poster} studio={s.who === 'studio'} small />{:else}<span class="pic"><Poster src={s.poster} title="" /></span>{/if}
		<span class="what">
			<strong>{s.title}</strong>
			<span class="soft">{s.line}</span>
			{#if s.status}<span class={['state', s.state]}>{s.status}</span>{/if}
		</span>
	</a>
{/snippet}

<form
	bind:this={form}
	class="sbox glass"
	role="search"
	action="/search"
	onsubmit={(e) => (e.preventDefault(), go())}
	onfocusout={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close(); }}
>
	<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.500 15.500 5 5" /></svg>
	<input
		bind:this={input}
		bind:value={q}
		oninput={typed}
		onkeydown={pressed}
		onclick={() => { if (about === text) open = true; }}
		name="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Find a movie, show or person" aria-label="Find a movie, show or person"
		role="combobox" aria-expanded={shown} aria-controls="suggestions" aria-autocomplete="list" aria-activedescendant={shown && on ? `found-${on}` : undefined}
	/>
	{#if q}
		<button type="button" class="clear" aria-label="Clear search" onclick={() => { q = ''; typed(); input?.focus(); }}>
			<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
		</button>
	{/if}
	{#if shown}
		<!-- Pressing something in the list keeps the cursor in the box, or the list would close first. -->
		<!-- svelte-ignore a11y_interactive_supports_focus -->
		<div id="suggestions" role="listbox" aria-label="Suggestions" style:max-height="{room}px" onmousedown={(e) => e.preventDefault()}>
			{#each list as s, i (s.key)}
				{#if i === near}<p class="soft" role="presentation">Did you mean</p>{/if}
				{@render option(s)}
			{:else}
				<p class="soft" role="presentation">{complete ? `Nothing found for “${about}”` : 'Looking…'}</p>
			{/each}
			<a id="found-{ALL}" role="option" aria-selected={on === ALL} tabindex="-1" class={['all', on === ALL && 'at']} href={resultsOf(text)} onclick={(e) => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); go(); } }} onpointermove={() => (on = ALL)}>See all results for “{text}”</a>
		</div>
	{/if}
</form>
<p class="said" role="status">{shown && complete ? `${list.length} ${list.length === 1 ? 'suggestion' : 'suggestions'}` : ''}</p>

<style>
	.sbox {
		position: relative;
		display: flex;
		align-items: center;
		gap: 10px;
		height: 46px;
		padding: 0 2px 0 14px;
		border-radius: 23px;
	}
	.sbox:focus-within {
		outline: 2px solid var(--ink);
	}
	svg {
		flex: none;
	}
	input {
		flex: 1;
		min-width: 0;
		height: 100%;
		border: 0;
		outline: 0;
		background: none;
		font-size: 16px;
	}
	input:placeholder-shown {
		text-overflow: ellipsis;
	}
	input::placeholder {
		color: #e2e2e0;
		opacity: 1;
	}
	input::-webkit-search-cancel-button {
		display: none;
	}
	.clear {
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
	}
	#suggestions {
		position: absolute;
		z-index: 8;
		top: calc(100% + 10px);
		left: 0;
		right: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 8px;
		border-radius: 18px;
		background: #232327;
		box-shadow: 0 18px 50px rgb(0 0 0 / 0.6);
	}
	.one {
		display: grid;
		grid-template-columns: 44px minmax(0, 1fr);
		align-items: center;
		gap: 14px;
		padding: 7px 10px;
		border-radius: 12px;
	}
	.at {
		background: rgb(255 255 255 / 0.1);
	}
	.what {
		display: grid;
		line-height: 1.35;
		font-size: 15px;
	}
	strong {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: 17px;
		font-weight: 600;
	}
	.state {
		color: var(--soft);
	}
	.ready,
	.partial {
		color: var(--good);
	}
	p {
		padding: 10px 10px 6px;
		font-size: 15px;
	}
	.all {
		display: flex;
		align-items: center;
		min-height: 48px;
		padding: 6px 10px;
		border-radius: 12px;
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.said {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	@media (max-width: 899px) {
		#suggestions {
			position: fixed;
			top: calc(var(--head) + 4px);
			left: 10px;
			right: 10px;
		}
	}
	@media (min-width: 900px) {
		#suggestions {
			left: auto;
			width: max(100%, 420px);
		}
	}
</style>
