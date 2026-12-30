<script lang="ts">
	/** Below the sign-in page of the public demo: what Arrhouse is, for people and for search engines. Files under /front/ come from demo/front.ts. */
	const TITLE = 'Arrhouse: Plex, Seerr, Sonarr and Radarr on one page';
	const ABOUT = 'One home page for your Plex or Jellyfin media server, with Seerr, Sonarr and Radarr. Free, open source and self-hosted. Try the demo.';
	const SITE = 'https://arrhouse.app/';
	const PICTURE = `${SITE}front/share.jpg`;
	const UNRAID = 'https://ca.unraid.net/apps/arrhouse-1qxsz3m0rir9o6';
	const GITHUB = 'https://github.com/McGeaverBeaver/Arrhouse';
	const facts = {
		'@context': 'https://schema.org',
		'@graph': [
			{ '@type': 'WebSite', name: 'Arrhouse', url: SITE },
			{ '@type': 'SoftwareApplication', name: 'Arrhouse', url: SITE, description: ABOUT, image: PICTURE, applicationCategory: 'MultimediaApplication', operatingSystem: 'Docker, Unraid', offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' }, sameAs: [GITHUB, UNRAID] }
		]
	};
	const parts = [
		{ picture: 'home', alt: 'Home in Arrhouse, with a request that is downloading and a TV guide for the week', name: 'What’s new and what’s next', text: 'New movies and episodes, and a TV guide for the week from Sonarr and Radarr.' },
		{ picture: 'search', alt: 'Search results, some ready to play in Plex and some with a button to request them', name: 'Request movies and shows', text: 'One search for all of it. Requests go to Seerr, and nobody has to learn it.' },
		{ picture: 'activity', alt: 'Two Plex streams, with their quality, device and connection', name: 'Everything on your media server', text: 'Streams, downloads and problems, without opening five other apps.' }
	];
	const apps = ['Plex', 'Jellyfin', 'Seerr', 'Sonarr', 'Radarr', 'Tautulli', 'SABnzbd', 'NZBGet', 'authentik', 'OPNsense'];
</script>

<svelte:head>
	<title>{TITLE}</title>
	<meta name="description" content={ABOUT} />
	<link rel="canonical" href={SITE} />
	<!-- Next to the drawn one, for search engines that want a picture. -->
	<link rel="icon" type="image/png" sizes="192x192" href="/front/icon.png" />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Arrhouse" />
	<meta property="og:title" content={TITLE} />
	<meta property="og:description" content={ABOUT} />
	<meta property="og:url" content={SITE} />
	<meta property="og:image" content={PICTURE} />
	<meta property="og:image:type" content="image/jpeg" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content="Arrhouse. One home page for your media server, for Plex or Jellyfin, with Seerr, Sonarr, Radarr and more." />
	<meta name="twitter:card" content="summary_large_image" />
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html `<script type="application/ld+json">${JSON.stringify(facts)}</` + 'script>'}
</svelte:head>

<section id="about">
	<div>
		<h2>One home page for your Plex or Jellyfin server</h2>
		<p>Arrhouse is a free, open source app for your home lab. Family and friends see what’s new, search, and ask for what’s missing. You see requests, downloads and who’s watching.</p>
		<div class="get">
			<a class="btn pri" href={UNRAID} target="_blank" rel="noopener" data-out>Get it on Unraid</a>
			<a class="btn sec" href="{GITHUB}#install" target="_blank" rel="noopener" data-out>Install with Docker</a>
		</div>
	</div>
	<div class="parts">
		{#each parts as p (p.picture)}
			<div>
				<picture>
					<source media="(max-width: 899px)" srcset="/front/{p.picture}-phone.webp" width="1040" height="780" />
					<img src="/front/{p.picture}.webp" alt={p.alt} width="1200" height="750" loading="lazy" />
				</picture>
				<h3>{p.name}</h3>
				<p>{p.text}</p>
			</div>
		{/each}
	</div>
	<div class="with">
		<h3>Works with</h3>
		<ul>{#each apps as app (app)}<li>{app}</li>{/each}</ul>
	</div>
</section>

<style>
	section {
		position: relative;
		display: grid;
		gap: 44px;
		padding: 56px max(var(--side), calc(50% - 220px)) calc(56px + env(safe-area-inset-bottom, 0px));
		background: var(--bg);
	}
	h2 {
		max-width: 24ch;
		font-size: 32px;
		line-height: 1.08;
		letter-spacing: -0.03em;
	}
	h2 + p {
		max-width: 60ch;
		margin-top: 18px;
		font-size: 17px;
		line-height: 1.5;
		color: #d6d6d4;
	}
	.get {
		display: grid;
		gap: 12px;
		margin-top: 28px;
	}
	.parts {
		display: grid;
		gap: 36px;
	}
	img {
		display: block;
		width: 100%;
		height: auto;
		border: 1px solid var(--line);
		border-radius: 10px;
	}
	h3 {
		margin-top: 18px;
		font-size: 20px;
	}
	.parts p {
		margin-top: 6px;
		line-height: 1.45;
		color: var(--soft);
	}
	.with h3 {
		margin: 0;
	}
	ul {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		margin: 18px 0 0;
		padding: 0;
		list-style: none;
	}
	li {
		padding: 9px 16px;
		border-radius: 999px;
		background: var(--card2);
		font-weight: 600;
	}
	@media (min-width: 900px) {
		/* In line with the words on the sign-in page above. */
		section {
			gap: 64px;
			padding: 88px calc(max(0px, 50vw - 808px) + max(48px, 5vw)) 72px;
		}
		h2 {
			font-size: 42px;
		}
		h2 + p {
			font-size: 19px;
		}
		.get {
			display: flex;
		}
		.parts {
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: 28px;
		}
	}
</style>
