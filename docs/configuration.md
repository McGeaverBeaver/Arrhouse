# Configuration

[← Back to the README](../README.md)

Almost everything is set in the app, under **Settings**. The container itself needs only a few things.

## Container settings

| Setting | Needed | What it does |
| :-- | :-- | :-- |
| `ORIGIN` | Yes | The exact address people open, such as `https://home.example.com`. Arrhouse doesn't start without it. |
| `TZ` | Recommended | Your time zone, such as `Europe/London`. It decides which day "Today" is. |
| `OWNER` | No | For authentik or another provider: the email address of the one admin who manages the site's settings. See [The owner](sign-in.md#the-owner). |
| `LOCAL_LOGIN` | No | `true` turns on [local login](sign-in.md#locked-out), for when signing in is broken. |
| `CERT_DIR` | No | A folder with your certificate. Turns on [HTTPS](#https-without-a-reverse-proxy). |
| `SELF_SIGNED` | No | `true` turns on [HTTPS](#https-without-a-reverse-proxy) with a certificate Arrhouse makes itself. |
| `PORT` | No | The port for HTTP inside the container. The default is `80`. |
| `HTTPS_PORT` | No | The port for HTTPS inside the container. The default is `443`. |
| `PICTURE_CACHE_MB` | No | How much room saved pictures may take in `/config/cache`. The default is `1000`. Pictures nobody looked at lately go first. |
| `APP_SECRET` | No | Encrypts saved keys, in place of the key file in `/config`. |

The site listens on port `80` inside the container, over plain HTTP, and expects a [reverse proxy](#reverse-proxy) in front. Up to version 1.0.4 that was port `3000`. It still answers there too, so nothing has to change after an update, unless you set `PORT` yourself.

With host networking, a container that doesn't run as root may not use ports below 1024. Arrhouse then uses port `3000` and says so in its log. Set `PORT` to choose another.

In the example for Docker Compose and in Bridge mode on Unraid, port `3010` on your server leads to that port `80`. A container with its own IP address has no such step: you open its port `80`.

The folder `/config` has to be writable for the container's user, which is `99:100` in the example.

## Backups

The easiest way is **Settings > Backup**, by hand or by itself. See [Backup and restore](backup.md).

Everything is kept in `/config`, so you can also back up that whole folder, with the container stopped. Without `secret.key` in it, the saved keys for your other apps can't be read. Keep it private, because it isn't locked with a password.

## Reverse proxy

For SWAG and for nginx, there's a [complete site file](../README.md#open-it-from-outside-your-home) in the README. With anything else:

- Pass everything to port `80`, and keep the original host.
- Don't put authentik's forward auth in front of it. Arrhouse signs people in itself.
- Pass on the visitor's address in `X-Real-IP`, and drop any `CF-Connecting-IP` that visitors send themselves. Arrhouse uses it to limit sign-ins. Behind Cloudflare, keep `CF-Connecting-IP`.
- Don't hold back answers until they're complete. Pages show at once, and slower rows follow.
- Let files of up to 25 MB through, so a backup can be restored.
- Turn on compression for text. Arrhouse sets its own cache headers.

If you also turned on HTTPS in Arrhouse, the proxy should say who it is, with `X-Forwarded-Proto` or `X-Real-IP`. Arrhouse sends everyone else from port `80` on to HTTPS. Point the proxy at port `80`, not `443`: on `443`, Arrhouse ignores what is said about the visitor's address, because visitors can make that up.

## Updates

The version is at the bottom of the menu in **Settings**, for people who manage the site. Once a day, Arrhouse asks GitHub which version is the newest, and says **Update available** when that is newer than yours. It sends nothing about your site. Click the version to see what's new, or to turn this off. Arrhouse can't update its own container: do that in Unraid or Docker.

Every Monday, the newest version is built again with the latest fixes in Node, Alpine and the packages it uses. The packages are tested first, and no update is less than three days old. The version number stays the same, so only Unraid or Docker shows this update.

## HTTPS without a reverse proxy

A reverse proxy such as SWAG is the better choice, because it gets and renews certificates by itself. Without one, Arrhouse can answer on port `443` with HTTPS:

- **With your own certificate:** mount its folder, for example `/path/to/certificates` as `/certs`, read-only, and set `CERT_DIR` to `/certs`. It finds the usual names, such as `fullchain.pem` with `privkey.pem`, `tls.crt` with `tls.key`, or `NAME.crt` with `NAME.key`. The container's user has to be able to read them. A renewed certificate is used within five minutes, without a restart.
- **With a self-signed one:** set `SELF_SIGNED` to `true`. Arrhouse makes a certificate for the address in `ORIGIN` and keeps it in `/config/tls`. Browsers warn about it, and phones don't get notifications or install the app until they trust it.

Then:

1. Map a port on your server to `443` in the container.
2. Change `ORIGIN` to the address with `https://`, including the port if it isn't `443`.

Your own certificate comes first when both are set. If it is missing or broken, the log says why and the site stays up over HTTP. Whoever opens the address with `http://` is sent on to `ORIGIN`.

Jellyfin accounts that may only be used at home can't sign in this way when `ORIGIN` is a public address, because Arrhouse can't be sure where someone is. They can behind a reverse proxy.

When `ORIGIN` is an address inside your home, such as `https://192.168.1.10`, don't open its port to the internet. Docker can hide where a visitor comes from, and then everyone counts as at home.

certbot's `live` folder only holds links to files in `archive`. Mount the folder above both, `/etc/letsencrypt`, and set `CERT_DIR` to `/certs/live/home.example.com`.
