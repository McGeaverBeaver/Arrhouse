<p align="center">
  <img src="docs/images/banner.webp" alt="Arrhouse on a computer and a phone. One home page for everyone on your Plex or Jellyfin server.">
</p>

<p align="center">
  <a href="#a-look-around">A look around</a> &nbsp;·&nbsp;
  <a href="#install">Install</a> &nbsp;·&nbsp;
  <a href="#guides">Guides</a> &nbsp;·&nbsp;
  <a href="#development">Development</a>
</p>

# Arrhouse

Arrhouse gives your family and friends one simple place for everything on your server. They see what's new, search, ask for what's missing, and open the household's other apps. Movies and shows play in Plex or Jellyfin.

It feels like a streaming app, not a dashboard. You run it yourself, in one container.

- **For the people you share with:** new movies and episodes, search that forgives typing mistakes, and requests with their progress. Nobody has to learn Seerr.
- **For you:** downloads, problems, approvals and who's watching, without opening five other apps.
- **Easy to start:** connect Plex or Jellyfin, and Arrhouse finds most of your other apps by itself.
- **Easy to keep:** one locked [backup](docs/backup.md) file brings everything back, also on another server. It can go to Nextcloud by itself.
- **Will it play well?** Anyone who is signed in can run the [streaming test](docs/features.md#streaming-test) on their own device. It measures the connection straight from Plex, and says whether Plex itself is healthy.
- **Private by design:** keys stay on your server, and people only see the libraries you share with them.

## A look around

### At home

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/home-week.webp" alt="A TV guide for the coming week"><br><b>Home</b><br>What's new, what's on this week and what's popular. Everyone can arrange it their own way.</td>
    <td width="50%" valign="top"><img src="docs/images/search-results.webp" alt="Search results, some ready to watch and some with a button to request them"><br><b>Search and request</b><br>One search for what you have and what you don't. Missing something? Request it right there.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/title.webp" alt="The page of a show, with its seasons and cast"><br><b>Every title</b><br>Play it, watch the trailer, ask for more seasons or report a problem.</td>
    <td width="50%" valign="top"><img src="docs/images/apps.webp" alt="The Apps page, with apps in groups"><br><b>Apps</b><br>Photos, recipes, files: links to everything else you host, for the people who may see them.</td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img width="80%" src="docs/images/streaming-test.webp" alt="The result of a streaming test: Good, with what should play and that Plex is healthy"><br><b>Streaming test</b><br>Twenty seconds, and you know how well movies play on this device.</td>
  </tr>
</table>

### On a phone

<p align="center">
  <img src="docs/images/phones.webp" alt="Three phones showing the sign-in page, Home and the Apps page">
</p>

Arrhouse installs like an app on Android and iPhone, and can send notifications, such as when a request is approved or ready.

### For admins

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/activity.webp" alt="Two streams, with their quality, device and connection"><br><b>Activity</b><br>Who's watching and how it plays, downloads, and what needs your attention.</td>
    <td width="50%" valign="top"><img src="docs/images/library.webp" alt="A grid of movies with search, filters and sorting"><br><b>Library</b><br>Everything in Radarr and Sonarr. Search, filter, add, and change many titles at once.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/settings-people.webp" alt="A list of people with their roles"><br><b>People</b><br>Who has access, what they see, and how much they can request.</td>
    <td width="50%" valign="top"><img src="docs/images/settings-appearance.webp" alt="Settings for the logo, colour and sign-in page, with a preview"><br><b>Make it yours</b><br>Your own name, logo, colour and sign-in page. Almost every setting is in the app itself.</td>
  </tr>
</table>

<sub>The titles, people and addresses in these pictures are made up, and the artwork was made for this project, most of it with Google Gemini.</sub>

## Works with

You need Plex or Jellyfin, one of the two. Connect what else you have, and skip the rest.

| App | What it adds |
| :-- | :-- |
| **Plex** | Your library, who may see which part of it, and a way to sign in |
| **Jellyfin** 10.10 or later | The same, and also what's popular and better suggestions |
| **Seerr** or Jellyseerr 2.7 | Finding and requesting new titles |
| **Sonarr** and **Radarr** | The coming week, downloads, and the Library page |
| **Tautulli** 2.18 or later | With Plex: what's popular, better suggestions, and Analytics |
| **SABnzbd** or **NZBGet** | Pausing, moving and removing downloads |
| **authentik**, or another OpenID Connect provider | Signing in with your own accounts and groups |
| **PrunerrXT** | What leaves the library soon |
| **OpenDVR** | TV recordings |
| **OPNsense** | Counts all traffic at home in the [capacity gauge](docs/features.md#capacity) |

## Install

You need Docker, and a Plex or Jellyfin server. On Unraid, get it from the [app store](https://ca.unraid.net/apps/arrhouse-1qxsz3m0rir9o6) and follow the [Unraid guide](docs/unraid.md) instead.

**1. Get the files ready.** In a new folder:

```sh
curl -o compose.yaml https://raw.githubusercontent.com/McGeaverBeaver/Arrhouse/main/compose.example.yaml
mkdir config && sudo chown 99:100 config
```

**2. Set your address.** In `compose.yaml`, change `ORIGIN` to the exact address people will open, such as `https://home.example.com`. Without a reverse proxy, that's your server and port `3010`, such as `http://192.168.1.10:3010`.

**3. Start it,** and copy the one-time code from the log:

```sh
docker compose up -d
docker logs arrhouse
```

**4. Open the site.** It takes you through the rest in a few minutes. If you have a [backup](docs/backup.md), you can restore it here instead.

The image is for 64-bit Intel and AMD processors (amd64). On anything else, build it from a copy of this repository. `compose.yaml` says how.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/setup-1-code.webp" alt="A field for the one-time code"><br><b>Enter the code</b><br>It proves the server is yours, so nobody else can set it up first.</td>
    <td width="50%" valign="top"><img src="docs/images/setup-2-plex.webp" alt="A button to sign in with Plex"><br><b>Connect Plex or Jellyfin</b><br>Sign in with the account that owns the server. There's no token to look up. For Jellyfin, enter its address and an API key.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/setup-3-apps.webp" alt="Seerr, Sonarr and Radarr connected, and Tautulli found"><br><b>Add your other apps</b><br>Arrhouse looks for them. Seerr brings Sonarr and Radarr along.</td>
    <td width="50%" valign="top"><img src="docs/images/setup-4-people.webp" alt="A choice between Plex and your own accounts"><br><b>Choose how people sign in</b><br>With Plex or Jellyfin, there's nothing more to do. The first to sign in is the admin.</td>
  </tr>
</table>

### Open it from outside your home

Put Arrhouse behind a reverse proxy with HTTPS. We recommend [SWAG](https://github.com/linuxserver/docker-swag), which also gets and renews the certificate. Arrhouse itself speaks plain HTTP on port `80`, and the proxy takes care of the rest.

`ORIGIN` has to match the public address exactly, including `https://`, or signing in fails.

<details>
<summary><b>SWAG: a complete site file to paste</b></summary>

<br>

Save it as `nginx/proxy-confs/home.subdomain.conf` in SWAG's config folder, and change the lines marked `CHANGE`:

```nginx
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name home.*;                       # CHANGE: the name before your domain

    include /config/nginx/ssl.conf;

    # Room for a logo, or for a backup you restore.
    client_max_body_size 25m;

    gzip on;
    gzip_proxied any;
    gzip_types text/css text/javascript application/javascript application/json application/manifest+json image/svg+xml;

    location / {
        include /config/nginx/proxy.conf;
        include /config/nginx/resolver.conf;
        set $upstream_app arrhouse;           # CHANGE: the container's name, or its IP address
        set $upstream_port 80;                # CHANGE: with an IP address, the port on your server
        set $upstream_proto http;
        proxy_pass $upstream_proto://$upstream_app:$upstream_port;

        # Pages show at once, and slower rows follow. Their headers are larger than nginx expects.
        proxy_buffering   off;
        proxy_buffer_size 16k;
    }
}
```

The container's name only works when both containers are in the same Docker network that you made yourself. Otherwise, use the server's IP address and the port you gave Arrhouse, such as `3010`.

Make sure `home` is one of SWAG's `SUBDOMAINS`, then restart SWAG.

</details>

<details>
<summary><b>nginx: a complete site file to paste</b></summary>

<br>

Save it as `/etc/nginx/conf.d/arrhouse.conf`, and change the lines marked `CHANGE`:

```nginx
# Send plain HTTP to HTTPS.
server {
    listen 80;
    listen [::]:80;
    server_name home.example.com;                                       # CHANGE
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name home.example.com;                                       # CHANGE

    ssl_certificate     /etc/letsencrypt/live/home.example.com/fullchain.pem;  # CHANGE
    ssl_certificate_key /etc/letsencrypt/live/home.example.com/privkey.pem;    # CHANGE
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_session_cache   shared:arrhouse:10m;

    # Room for a logo, or for a backup you restore.
    client_max_body_size 25m;

    gzip on;
    gzip_proxied any;
    gzip_types text/css text/javascript application/javascript application/json application/manifest+json image/svg+xml;

    location / {
        proxy_pass http://127.0.0.1:3010;                               # CHANGE: where Arrhouse runs

        proxy_http_version 1.1;
        proxy_set_header Connection        "";
        proxy_set_header Host              $host;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Who is visiting, for the limit on sign-ins. A visitor could make up the last one,
        # so it is emptied. Only remove that line if all traffic comes through Cloudflare.
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $remote_addr;
        proxy_set_header CF-Connecting-IP  "";

        # Pages show at once, and slower rows follow. Their headers are larger than nginx expects.
        proxy_buffering    off;
        proxy_buffer_size  16k;
        proxy_buffers      8 16k;
        proxy_read_timeout 120s;
    }
}
```

Check it and load it:

```sh
sudo nginx -t && sudo systemctl reload nginx
```

If nginx says `Address family not supported`, your server has no IPv6: remove the two lines with `[::]`. Newer versions of nginx warn that `listen ... http2` is deprecated. It still works, and older versions need it.

</details>

Using something else? See [what every reverse proxy needs](docs/configuration.md#reverse-proxy).

No reverse proxy? Arrhouse can [do HTTPS itself](docs/configuration.md#https-without-a-reverse-proxy), with your own certificate or a self-signed one.

## Guides

| Guide | What's in it |
| :-- | :-- |
| [Unraid](docs/unraid.md) | Installing it on Unraid |
| [Configuration](docs/configuration.md) | Container settings and the reverse proxy |
| [Backup and restore](docs/backup.md) | Saving everything, by hand or by itself, and moving to another server |
| [Signing in](docs/sign-in.md) | Plex, Jellyfin, authentik, roles and groups, and what to do when you're locked out |
| [Features in detail](docs/features.md) | How requests, suggestions, notifications and the rest behave |

## Development

You need Node 24 or newer.

```sh
npm install
ORIGIN=http://localhost:5173 npm run dev
```

| Command | What it does |
| :-- | :-- |
| `npm run check` | Checks the types |
| `npm run build && npm test` | Runs the built app against stand-ins for Plex, Jellyfin and every other app, never real ones |

Some tests need Chrome, and are skipped without it. While you develop, data is kept in `./config`.

## License

Arrhouse is free software under the [GPL-3.0 or later](LICENSE).

It's an independent project, not made or endorsed by Plex, Jellyfin or any other app named here. Those names belong to their owners. It comes without any movies or shows. Details and artwork of titles that aren't on your server come from TMDB, through Seerr, and Arrhouse isn't endorsed or certified by TMDB. Which streaming service has a title comes from [JustWatch](https://www.justwatch.com), through TMDB.
