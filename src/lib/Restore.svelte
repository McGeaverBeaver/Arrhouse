<script lang="ts">
	import { keep } from '#lib/keep.ts';
	import type { Summary } from '#lib/server/backup.ts';
	/** Restoring a backup: pick the file, see what is in it, and only then replace things. */
	let { found, said, at, isNew = false }: { found: Summary | null; said: { ok: boolean; message: string } | null; /** Where the forms go, up to the name of the action. */ at: string; isNew?: boolean } = $props();
	const count = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
	let going = $state(false);
</script>

{#if found}
	<div class="found">
		<h3>Backup of {found.site}</h3>
		<dl>
			<div><dt>Made</dt><dd>{found.made}</dd></div>
			<div><dt>People</dt><dd>{count(found.people, 'person', 'people')}</dd></div>
			<div><dt>Admins</dt><dd>{found.admins.join(', ') || 'None yet'}</dd></div>
			<div><dt>Apps</dt><dd>{count(found.apps, 'app', 'apps')}</dd></div>
			<div><dt>Connections</dt><dd>{found.connections.join(', ') || 'None'}</dd></div>
			<div><dt>Signing in</dt><dd>{found.signIn.join(' and ') || 'Not set up'}</dd></div>
		</dl>
		<p>{#if isNew}This site becomes what it was when the backup was made.{:else}This replaces everything on this site: settings, connections, people, apps and history. What is here now is saved first, in <code>backups</code> in the config folder and with the same password.{/if} Everyone has to sign in again, including you.</p>
		{#if said?.message}<p class="warn" role="alert">{said.message}</p>{/if}
		<!-- A whole new page comes after this one, because everything on it changes. -->
		<form method="POST" class="acts" onsubmit={() => (going = true)}>
			<button class="btn pri" formaction="{at}restore" aria-disabled={going}>{going ? 'Restoring…' : isNew ? 'Restore this backup' : 'Replace everything'}</button>
			<button class="btn sec" formaction="{at}forget">Cancel</button>
		</form>
	</div>
{:else}
	<form method="POST" action="{at}check" enctype="multipart/form-data" class="stack" {@attach keep}>
		<label class="field">Backup file<small>It ends with .arrhouse</small><input name="file" type="file" required /></label>
		<label class="field">Password of the backup<input name="password" type="password" autocomplete="off" data-1p-ignore data-bwignore required /></label>
		{#if said?.message}<p class="warn" role="alert">{said.message}</p>{/if}
		<div><button class={['btn', isNew ? 'pri' : 'sec']}>Look inside</button></div>
		<p class="soft">Nothing changes yet. You see what is in it first.</p>
	</form>
{/if}

<style>
	.found {
		display: grid;
		gap: 16px;
	}
	h3 {
		font-size: 19px;
	}
	dl {
		margin: 0;
		border-top: 1px solid var(--line);
	}
	dl div {
		display: grid;
		grid-template-columns: 122px minmax(0, 1fr);
		gap: 12px;
		padding: 10px 0;
		border-bottom: 1px solid var(--line);
	}
	dt {
		color: var(--soft);
	}
	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}
</style>
