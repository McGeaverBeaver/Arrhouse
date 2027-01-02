<script lang="ts">
	import type { Waits } from './types.js';
	import { keep } from './keep.ts';
	/** Reminds those who approve requests of one that has waited for some days. */
	let { id, title, waits, to = '' }: { id: number; title: string; waits: Waits; /** The page that takes it, unless it's this one. */ to?: string } = $props();
</script>

{#if waits.remind}
	<form method="POST" action="{to}?/remind" {@attach keep}>
		<input type="hidden" name="id" value={id} />
		<button class="btn sec" aria-label="Remind the admins about {title}">Remind the admins</button>
	</form>
{:else}<span class="soft">{waits.sent}</span>{/if}
