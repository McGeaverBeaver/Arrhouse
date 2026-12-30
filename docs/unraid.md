# Arrhouse on Unraid

[← Back to the README](../README.md)

You need one of these two:

- **Plex:** a Plex server, and the Plex account that owns it.
- **Jellyfin:** a Jellyfin server, version 10.10 or later, and an API key. You make one in Jellyfin under **Dashboard > API Keys**.

Seerr, Sonarr, Radarr, SABnzbd, NZBGet, PrunerrXT, OpenDVR and OPNsense are optional. So is Tautulli, which only works with Plex.

## Install

1. In the **Apps** tab, search for **Arrhouse** and select **Install**. This is its [page in the store](https://ca.unraid.net/apps/arrhouse-1qxsz3m0rir9o6).
2. Set **Site address** to the exact address you will open, without a slash at the end. [Which address and port](#which-address-and-port) shows what that is for you.
3. Select **Apply**.

The other settings can stay as they are. **Show more settings** has the ones few people need.

### Which address and port

Inside the container, Arrhouse listens on port `80`. The port you open depends on **Network Type**:

| Network Type | Address to open | Example |
| :-- | :-- | :-- |
| **Bridge**, the default | Your server's IP address and the **Web port**, which is `3010` unless you change it | `http://192.168.1.10:3010` |
| A network that gives the container **its own IP address**, such as `br0` | That IP address, without a port | `http://192.168.1.50` |

With its own IP address, **Web port** does nothing. Behind a reverse proxy, **Site address** is the address people open, such as `https://home.example.com`.

A container with its own IP address may not reach apps at your server's own address, such as Plex, Sonarr or a reverse proxy in **Bridge** mode, and they may not reach it. If so, set **Host access to custom networks** to **Enabled** in Unraid, under **Settings > Docker**. Docker has to be stopped to change it.

## Set it up

1. On the **Docker** tab, select the Arrhouse icon, then **Logs**. Copy the one-time code.
2. Open your site address and enter the code. It proves that this is your server.
3. Connect your media server.
   - **Plex:** sign in with the account that owns the server.
   - **Jellyfin:** select **I use Jellyfin instead**. Enter its address, the API key, and the address people open Jellyfin at.
4. Connect the apps the site finds. Seerr brings Sonarr and Radarr along, and has to use the same Plex or Jellyfin server. Tautulli and SABnzbd need their API key, NZBGet its username and password. Skip what you don't have.
5. Choose how people sign in: with Plex or Jellyfin, or with authentik or another OpenID Connect provider. [Signing in](sign-in.md) explains both.

The first person to sign in at the end is the admin. The code stops working then.

## Open it from outside your home

Notifications and installing the site as an app on phones need HTTPS, so put a reverse proxy in front. We recommend SWAG, which is in the **Apps** tab too.

1. Send your domain to the address from the [table above](#which-address-and-port): `http://YOUR-SERVER-IP:3010` with **Bridge**, or port `80` of the container's own IP address. When SWAG and Arrhouse share a Docker network that you made yourself, it's `http://arrhouse:80`. For SWAG or plain nginx, the README has a [complete site file](../README.md#open-it-from-outside-your-home). For anything else, see [Reverse proxy](configuration.md#reverse-proxy).
2. Change **Site address** to the new address, such as `https://home.example.com`, and select **Apply**. The old address can't be used to sign in after this.
3. If you use authentik or another provider, add `https://home.example.com/auth/callback` to its redirect addresses.

Don't put another sign-in page in front of it. The app signs people in itself.

### HTTPS without a reverse proxy

Under **Show more settings**, set **Self-signed HTTPS** to `true`, or choose your **Certificate folder** and set **Certificate folder in the container** to `/certs`. Then change **Site address** to `https://YOUR-SERVER-IP:3443`, or to `https://` and the container's own IP address, without a port. [Configuration](configuration.md#https-without-a-reverse-proxy) has the details.

## Back up and update

- **Back up** in the site itself, under **Settings > Backup**. It makes one file, locked with a password, and can send it to Nextcloud by itself. See [Backup and restore](backup.md). You can also copy the whole `appdata/arrhouse` folder with the container stopped. That copy isn't locked and holds your saved keys, so keep it private.
- **Update** from the Docker tab, like any other container. Settings are kept. When a new version is out, **Settings** says **Update available** at the bottom of the menu.

## When something is wrong

| What you see | What to do |
| --- | --- |
| The container stops right away | Look at its log. If it starts with `ORIGIN is`, fill in **Site address** with `http://` or `https://` in front. |
| An app is connected by a container name, and stops answering | Open **Settings > Connections**, then **Use IP addresses instead of names**. |
| Signing in fails or goes to the wrong address | **Site address** has to match the browser's address exactly, port included. |
| `Can't write to /config` in the log | The appdata folder has to belong to Unraid's usual user: `chown -R 99:100 /mnt/user/appdata/arrhouse` |
| The browser says the connection isn't private | That is normal with **Self-signed HTTPS**. For an address without the warning, use a reverse proxy. |
| Nobody can sign in | Set **Local login** to `true`, open `/auth/local` on your site and enter the code from the log. Set it back to `false` afterwards. |

Still stuck? [Open an issue](https://github.com/McGeaverBeaver/Arrhouse/issues). Leave out keys, addresses and names you want to keep private.
