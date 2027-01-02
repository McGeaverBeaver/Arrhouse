# Backup and restore

[← Back to the README](../README.md)

**Settings > Backup** makes one file with everything Arrhouse knows, locked with a password. With it you can bring your site back, or move it to another server. Only the [owner](sign-in.md#the-owner) can use this page. On a site without an owner, every admin can.

![The Backup page in Settings](images/settings-backup.webp)

- [What's in it](#whats-in-it)
- [Automatic backups](#automatic-backups)
- [Restoring](#restoring)
- [Moving to another server](#moving-to-another-server)

## What's in it

| In the backup | Not in it |
| :-- | :-- |
| All settings, with your name, logo, colour and sign-in background | Movies, shows and posters. They come from Plex or Jellyfin again. |
| Connections and their keys | Who is signed in where. Everyone signs in again. |
| People, their roles and limits, and what they chose, such as their Home page, favorites and the shows they follow | Which devices get notifications. On a new server, people turn them on again. |
| Apps, with the icons you added | Icons Arrhouse found by itself. It finds them again. |
| Problem reports, the movie series you follow, and the list of recent changes | Requests in Seerr. What Seerr can't keep is in the backup: single episodes and TV recordings. |

The file holds the keys to your other apps. That's why it's always locked, with a password of at least 10 characters. Nobody can open it without that password, and nobody can look the password up. Keep it somewhere safe.

## Automatic backups

Pick a place, when they are made and how many to keep. The first backup is made right away, so you know that it works.

- **How often:** every day, week or month, or every so many. For weeks you pick the weekdays, for months the date. In a month that is too short for that date, it's the last day.
- **Time:** 4 AM unless you pick another. It's in the time zone of the server, which you set with [`TZ`](configuration.md).
- **Starting on:** nothing is made before this day, and "every 2 weeks" is counted from it.

The form shows the next three dates before you save. A backup that was missed because the server was off is made once, as soon as it's back.

| Place | What you need |
| :-- | :-- |
| **Nextcloud** | Its address, your username, and an app password from **Settings > Security** in Nextcloud. The folder is made for you. |
| **Another WebDAV folder** | The address of the folder, a username and a password |
| **The config folder** | Nothing. They go in `/config/backups`, on the same disk as the site itself, so copy them somewhere else too. |

Arrhouse only removes its own older backups, and only after the new one has arrived. When a backup fails, it tries again every hour. Admins get a notification, and see it in **Activity** until it works again.

## Restoring

1. Pick the file under **Restore a backup** and enter its password. Nothing changes yet.
2. Check what's in it: when it was made, how many people, who the admins are, and which connections.
3. Select **Replace everything**.

What was on the site is saved first, as `before-restore-…` in `/config/backups`, with the same password. If anything goes wrong, nothing changes.

Afterwards everyone signs in again. If that doesn't work, there is a one-time code in the container's log. Open `/auth/local` on your site and enter it. The code works until an admin has signed in.

A backup from an older version works in a newer one. The other way around, update Arrhouse first.

## Moving to another server

1. Install Arrhouse on the new server and open it.
2. Enter the code from the log, and select **I have a backup to restore**.
3. If the address of the site changed and you use authentik or another provider, add the new redirect address there. Arrhouse shows it after restoring.
4. Sign in.

Turn automatic backups off on the old server, or stop it. Two sites can share a folder, because each only removes its own files.
