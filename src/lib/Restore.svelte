<script lang="ts">
	import { keep } from '#lib/keep.ts';
	import type { Summary } from '#lib/server/backup.ts';
	/** Restoring a backup: pick the file, see what is in it, and only then replace things. */
	let { found, said, at, isNew = false }: { found: Summary | null; said: { ok: boolean; message: string } | null; /** Where the forms go, up to the name of the action. */ at: string; isNew?: boolean } = $props();
	const count = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
	let going = $state(false);
	let file = $state('');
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
		<label class="file">
			<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4M7.500 8.500L12 4l4.500 4.500M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" /></svg>
			<span><strong>{file || 'Choose a backup'}</strong><small>{file ? 'Press to pick another' : 'It ends with .arrhouse'}</small></span>
			<!-- It covers the frame, so a file can be dropped anywhere on it. -->
			<input name="file" type="file" aria-label="Backup file" required onchange={(e) => (file = e.currentTarget.files?.[0]?.name ?? '')} />
		</label>
		<label class="field">Password of the backup<input name="password" type="password" autocomplete="off" data-1p-ignore data-bwignore required /></label>
		{#if said?.message}<p class="warn" role="alert">{said.message}</p>{/if}
		<div><button class={['btn', isNew ? 'pri' : 'sec']}>Look inside</button></div>
		{#if isNew}<p class="soft">Nothing changes yet. You see what is in it first.</p>{/if}
	</form>
{/if}

<style>
	.found {
		display: grid;
		gap: 16px;
	}
	/* The frame of the logo. */
	.file {
		position: relative;
		display: flex;
		align-items: center;
		gap: 18px;
		min-height: 104px;
		padding: 18px 28px;
		line-height: 1.4;
	}
	.file::before,
	.file::after {
		content: '';
		position: absolute;
		inset-block: 0;
		width: 26px;
		border: 3px solid #77777d;
	}
	.file::before {
		left: 0;
		border-right: 0;
	}
	.file::after {
		right: 0;
		border-left: 0;
	}
	.file:hover::before,
	.file:hover::after,
	.file:has(:focus-visible)::before,
	.file:has(:focus-visible)::after {
		border-color: var(--ink);
	}
	.file svg {
		flex: none;
		color: var(--acc);
	}
	.file strong {
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.file small {
		display: block;
		font-size: 15px;
		color: var(--soft);
	}
	.file input {
		position: absolute;
		inset: 0;
		z-index: 1;
		width: 100%;
		height: 100%;
		opacity: 0;
		cursor: pointer;
	}
	/* Only the browser's own words name the file then. */
	@media (scripting: none) {
		.file {
			flex-wrap: wrap;
		}
		.file input {
			position: static;
			width: auto;
			height: auto;
			opacity: 1;
		}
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
