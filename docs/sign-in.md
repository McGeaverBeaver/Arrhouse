# Signing in

[← Back to the README](../README.md)

People can sign in with Plex or Jellyfin, whichever your site uses, with your own accounts, or with either. You choose one during the setup and can add the other later in **Settings > Sign-in**.

![The sign-in page with both ways turned on](images/sign-in.webp)

| | Plex | Jellyfin | authentik, or another OpenID Connect provider |
| :-- | :-- | :-- | :-- |
| **Who gets in** | You, and the people your server is shared with | Everyone with an account on your server | Whoever is in one of your groups |
| **What to set up** | Nothing | Nothing | A provider and an application |
| **Who decides roles** | You, in **Settings > People** | You, in **Settings > People** | Your groups |

## Roles

| Role | Default group | Sees |
| :-- | :-- | :-- |
| Viewer | `arrhouse-users` | Movies, shows, and the apps for everyone or for viewers |
| Family | `arrhouse-family` | The same, plus the apps you give to family |
| Admin | `arrhouse-admins` | Everything, including Activity and the site settings |

The groups are for authentik. Use these names, or enter your own in **Settings > Sign-in > authentik settings**. An app can also be shared with groups in **Settings > App list**.

### Your own roles

Admins can add, rename and remove roles in **Settings > People > Roles**.

- **Everyone has one role.** A role decides which apps someone sees, and what they may manage. Only admins, and people the owner picks, get into the site settings.
- **Viewer and Admin always stay.** New people start as viewers, and somebody has to be an admin. You can rename both.
- **With authentik,** enter the groups for a role in **Settings > Sign-in > authentik settings**. Someone in the groups of more than one role gets the one furthest down that list, where Admin is last. To share an app with someone for more than one reason, tick the groups or the person on the app itself.
- **Removing a role** gives its people the role you pick, with the apps that role sees. Apps that were shared with the removed role aren't shared with the other one, so whoever had that role before gets nothing new. If only that role saw an app, nobody sees it until you share it again.
- **Only the owner makes admins.** Admins who manage People can give the other roles. Someone else who manages People can give Viewer and the role they have themselves. Nobody but the owner can give a role that lets people do more than they may do themselves. For the same reason, only the owner can take authentik groups away from a role when an earlier role in the list may do more.

#### What a role may manage

Every role starts with nothing. Viewer stays that way, because new people start there, and Admin always has everything.

| Right | What it gives |
| --- | --- |
| Movies | The Library for movies, Quick manage, and the Manage button on their pages: add, search, pick a download, change settings and files, delete. This is what Arrhouse does with Radarr. See [Managing a movie or show](features.md#managing-a-movie-or-show). |
| TV shows | The same for shows, with Sonarr. |
| Downloads | The downloads and stuck downloads in Activity, only for movies or shows the role also manages. Pausing everything at once stays with admins. |
| Requests | Approving and declining what people ask for, their own requests too, and a notification when one waits. |
| Reported problems | What people report about a title, and who did, with a notification. |
| TV recordings | Recording and cancelling with OpenDVR, and answering when somebody asks for a recording. |
| Analytics | The Analytics page: free space, what was watched and by whom, and big titles nobody watches. They only see titles from libraries that are shared with them. |

None of these opens the site settings, or shows who is watching. The owner can still make one person a library manager in **Settings > People**. That covers movies and shows, whatever their role is. When you remove a role, its people can only go to a role that lets them do the same or less.

## Plex

Plex has to be connected with the account that owns the server.

- **Who gets in** is checked at every sign-in and every 15 minutes, by Plex account number. If plex.tv is down, people who are signed in stay for up to an hour, and nobody new gets in.
- **New people** start as viewers. You can make them family in **Settings > People**, and the owner can make them an admin. authentik groups don't exist for them, so share an app with their role or with them.
- **The Plex token** someone signs in with is used once and not stored.
- **Another server:** signing in belongs to the server that was connected when you turned it on. After connecting another one, turn it off and on again.

> [!IMPORTANT]
> Tell people to approve only Plex sign-ins they started themselves. Someone who approves a link that a stranger sent lets that stranger in as them.

## Jellyfin

People use the name and password they already have in Jellyfin. That also works for accounts that Jellyfin gets from LDAP.

![The sign-in page of a site with Jellyfin](images/sign-in-jellyfin.webp)

- **The password** goes to Jellyfin once, to check it. Arrhouse doesn't store it or write it in a log.
- **Quick Connect** is there too, if it's on in Jellyfin. People type a code in a Jellyfin app where they're already signed in. That is also the way in for accounts without a password, such as those made by a single sign-on plugin.
- **Who gets in** is checked at every sign-in and every 15 minutes. An account that is turned off in Jellyfin doesn't get in here either. An account that isn't allowed remote access only gets in from your own network.
- **New people** start as viewers, like with Plex.
- **Another address or key:** signing in belongs to the server that was connected when you turned it on. If someone else than the owner changes the connection, turn it off and on again.

> [!IMPORTANT]
> Anyone who can open your site can try a password. Arrhouse stops them after 10 tries in 5 minutes, but good passwords in Jellyfin still matter.

## authentik

Create an OAuth2/OpenID provider and an application for it, with these settings:

| Setting | Value |
| :-- | :-- |
| Client type | Confidential |
| Redirect URI | Strict, your address followed by `/auth/callback` |
| Signing key | Any, so tokens use RS256 |
| Scopes | `openid`, `email`, `profile` and `offline_access` |

Then enter the *OpenID Configuration Issuer* from the provider's page, the client ID and the secret in Arrhouse. **Test sign-in** shows what authentik sends before anyone depends on it.

- **Without `offline_access`,** people pass through authentik again every 15 minutes.
- **Groups** are checked again every 15 minutes. If authentik is down, people who are signed in stay for another hour.
- **Email addresses** match people to Plex and Seerr. Jellyfin has no email addresses, so there people connect their account once, in **Settings > My account**. Don't let people change their own address in authentik without checking it. You can also link an account by hand in **Settings > People**.
- **Another provider** works too, if it sends each person's groups in a claim named `groups`.

## Both at once

- Someone who is already signed in to authentik goes straight in. Everyone else gets a page with both ways.
- To find out, Arrhouse asks authentik in a hidden frame, for at most 1.5 seconds. This needs authentik on the same domain as Arrhouse. Elsewhere, browsers may hold back its cookies, and people press a button instead.
- Accounts are never joined by email address. Someone who uses both connects them by signing in to both, on their first visit or in **Settings > My account**.
- One way always stays on, and you can't turn off the one you're using.

## The owner

Without an owner, every admin manages everything. Set `OWNER` to an admin's email address in authentik, and only they manage the site's settings. They can give parts of that, and the Library, to others in **Settings > People**. Where these guides say *the owner*, any admin can do it on a site without one. Only giving away parts needs an owner.

The first admin who signs in with that address is remembered by their account. To choose again, start the container once without `OWNER`.

## Locked out

If signing in ever breaks, use local login:

1. Start the container with `LOCAL_LOGIN=true`.
2. Copy the one-time code from its log.
3. Open `/auth/local` on your site and enter the code.
4. Fix the problem in **Settings > Sign-in**, then set `LOCAL_LOGIN` back to `false`. That also ends the session with local login. **Settings > Sign-in** shows whether local login is on.
