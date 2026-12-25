<script lang="ts">
	import { page } from '$app/state';
	import { out } from './phone.svelte.js';
	let { href, kind = 'pri', big = false }: { href: string; kind?: 'pri' | 'sec'; big?: boolean } = $props();
</script>

<a class={['btn', kind, big && 'big']} {...out(page.data.plexApp ? 'plex' : '', href)}>
	<svg width="16" height="18" viewBox="0 0 16 18" aria-hidden="true"><path d="M1 1v16l14-8Z" fill="currentColor" /></svg>Play in {page.data.server}
</a>
