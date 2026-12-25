# Configuration

[← Back to the README](../README.md)

Almost everything is set in the app, under **Settings**. The container itself needs only a few things.

## Container settings

| Setting | Needed | What it does |
| :-- | :-- | :-- |
| `ORIGIN` | Yes | The exact address people open, such as `https://home.example.com`. Arrhouse doesn't start without it. |
| `TZ` | Recommended | Your time zone, such as `Europe/London`. It decides which day "Today" is. |
| `OWNER` | No | The email address of the one admin who manages the site's settings. See [The owner](sign-in.md#the-owner). |
| `LOCAL_LOGIN` | No | `true` turns on the [emergency sign-in](sign-in.md#locked-out). |
| `PICTURE_CACHE_MB` | No | How much room saved pictures may take in `/config/cache`. The default is `1000`. Pictures nobody looked at lately go first. |
| `APP_SECRET` | No | Encrypts saved keys, in place of the key file in `/config`. |

The site listens on port `3000`. The folder `/config` has to be writable for the container's user, which is `99:100` in the example.

## Backups

The easiest way is **Settings > Backup**, by hand or by itself. See [Backup and restore](backup.md).

Everything is kept in `/config`, so you can also back up that whole folder, with the container stopped. Without `secret.key` in it, the saved keys for your other apps can't be read. Keep it private, because it isn't locked with a password.

## Reverse proxy

For nginx, there's a [complete site file](../README.md#open-it-from-outside-your-home) in the README. With anything else:

- Pass everything to port `3000`, and keep the original host.
- Don't put authentik's forward auth in front of it. Arrhouse signs people in itself.
- Pass on the visitor's address in `X-Real-IP`, and drop any `CF-Connecting-IP` that visitors send themselves. Arrhouse uses it to limit sign-ins. Behind Cloudflare, keep `CF-Connecting-IP`.
- Don't hold back answers until they're complete. Pages show at once, and slower rows follow.
- Let files of up to 25 MB through, so a backup can be restored.
- Turn on compression for text. Arrhouse sets its own cache headers.
