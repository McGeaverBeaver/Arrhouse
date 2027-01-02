# Features in detail

[← Back to the README](../README.md)

How things behave, for when you want to know exactly.

- [Plex or Jellyfin](#plex-or-jellyfin)
- [Inviting people](#inviting-people)
- [Requests](#requests)
- [People and studios](#people-and-studios)
- [Trailers](#trailers)
- [Ratings, and stars in the cast](#ratings-and-stars-in-the-cast)
- [Suggestions and what's popular](#suggestions-and-whats-popular)
- [Apps and the menu](#apps-and-the-menu)
- [On a phone](#on-a-phone)
- [Notifications](#notifications)
- [Activity](#activity)
- [Analytics](#analytics)
- [Capacity](#capacity)
- [The Library](#the-library)
- [Tasks](#tasks)
- [Managing a movie or show](#managing-a-movie-or-show)
- [Streaming test](#streaming-test)
- [What admins can see](#what-admins-can-see)

## Plex or Jellyfin

A site uses one of the two. You choose it in the setup, and the owner can change it later in **Settings > Connections**. People, roles and settings stay, but anyone who signs in with the old one has to sign in another way.

Most things work the same with both. These differ:

| | Plex | Jellyfin |
| :-- | :-- | :-- |
| **What you connect** | Your Plex account | An address, and an API key from **Dashboard > API Keys** |
| **What people see** | The libraries you share with them | Exactly what Jellyfin shows them, with its age limits and blocked tags |
| **What was watched** | From Tautulli | From Jellyfin, which only keeps the last time for each title |
| **Stopping a stream** | With a message | With a message, when the app they watch with allows it |
| **Play** | Opens the Plex app or website | Opens Jellyfin's website, at the address you enter for people |
| **Seerr** | Set up with Plex | Set up with the same Jellyfin server |

Jellyfin has to be version 10.10 or later. If people also watch away from home, enter the address they use there under **Address that people open**.

## Inviting people

Admins can invite someone in **Settings > People**. They pick the libraries that person gets, and nothing is picked beforehand.

- **Plex:** enter an email address or a Plex username. Plex sends the invite, and the person accepts it with their own Plex account. Until then it waits in Plex under **Manage Library Access**.
- **Jellyfin:** it has no invites, so Arrhouse makes the account. It shows a first password once, for you to pass on, and doesn't keep it. The person can change it in Jellyfin.

To change someone's libraries later, or to remove them, use Plex or Jellyfin itself. **Recent changes** shows who invited whom.

## Requests

![Searching, with suggestions while typing](images/search.webp)

- Requests go through Seerr with one key, kept on the server. Nobody signs in to Seerr.
- Each request is made as the person's own Seerr account, so Seerr's limits and approval rules apply. You can set other limits per person in **Settings > People**. Arrhouse then also changes that person's permissions in Seerr to match.
- Accounts are matched by email, or by Jellyfin account. You can also pick one by hand. Someone without a Seerr account can't request. Arrhouse never uses the owner's account instead.
- **Only the first seasons of a show are approved by themselves.** When somebody who doesn't need your approval asks for a show with five seasons, seasons 1 and 2 are approved right away, and the others wait for you. Under **Settings > People > Limits for everyone**, **Seasons, one show** sets how many, and empty is no limit. It counts for each person and show, over the days you set there, so asking for one season at a time doesn't get around it. When the days are over, the next ones are approved by themselves again. Admins, and people who manage requests in Seerr, have no limit.
- **Movies** and **Seasons, all shows** limit what one person gets without your approval in total. What is over a limit waits, and the lowest seasons go first. People with **Their own** limits have the same fields.
- The limits also count with **As set in Seerr**: Seerr then says who is approved automatically, and the numbers say how much. Seerr itself can't approve only a part, so Arrhouse turns off automatic approval in Seerr for the people a limit is for, and approves their requests itself. What somebody asks for in Seerr, or through Plex's watchlist, then waits as a whole. Without a limit they get back what they had in Seerr. To hold back somebody's shows completely, pick **Needs your approval** here. Before you remove Arrhouse or disconnect Seerr, empty all three limits and save, so that everyone gets it back.

![Limits for everyone, with seasons of one show set to 2](images/settings-limits.webp)

- **New people get their Seerr account by themselves** when they first sign in. Arrhouse asks Seerr to add that one person from Plex or Jellyfin, with Seerr's default permissions and limits, and then sets the limits from **Settings > People**. Seerr only finds people who can use your Plex or Jellyfin server. An account you delete in Seerr stays deleted, also one that was there before. Only an account that you deleted before you updated to 1.0.78 is made again, because Arrhouse can't know about it. For the same reason, people who had an account get no new one by themselves after you set up Seerr anew or go from Plex to Jellyfin. Import those in Seerr. People who can't request anything get none. Seerr's import also refreshes the names and emails of everyone it knows from Plex, and turns a local Seerr account with the same email into a Plex one. To turn this off, use **Settings > People > Limits for everyone > Make a Seerr account for new people**.
- **Without a poster:** when TMDB has none for a show, Sonarr is asked where TheTVDB has one, one show at a time and only once a page shows it. Arrhouse keeps it, and asks again after a week when there was none. Otherwise the title stands where the poster would be.
- **Under a poster** is one icon. The one of Plex or Jellyfin means you can watch it there. A **clock** means it was asked for or added and isn't there yet, a **plus** that you can request it, and a **lock** that it's in a library that isn't shared with you. Press the poster to read where it stands, such as how far the download is, or to request it.
- **Where a title really stands** is checked with Sonarr and Radarr, when they are connected. Seerr calls every season that is marked in Sonarr requested, also when nobody looks for it. Arrhouse only says **Looking for episodes** when the show, the season and an episode that has aired are monitored and missing. When only a season that isn't out yet is monitored, you see when it comes out, and the older ones can be requested. An approved request that nothing looks for anymore says so. This uses the list Arrhouse already keeps, which is at most a few minutes old, and the last one while Sonarr or Radarr is away.
- **Downloaded, but not in Plex yet** means that Seerr knows of a copy and Plex or Jellyfin doesn't show it. Often it only has to look at its folders again. When it took a movie for another one, for instance one with the same name, Arrhouse knows it by the file Radarr put there, and shows it as ready to watch. Plex still has the wrong description then. **Fix Match** in Plex puts that right. This goes by Radarr, so a file that Radarr has under the wrong movie is that movie here too.
- That icon is read from your own Plex or Jellyfin server and kept in memory. Until it's there, you see a plain play mark.
- A request is **Ready to watch** once the title is in Plex or Jellyfin, and for a show once every episode of the seasons that were asked for is. When Plex and Sonarr don't count the episodes alike, a season is taken as complete once nothing was added for an hour. Before that it says "Downloaded, but not in Plex yet", and the library is read more often for 20 minutes, every two minutes at most. The notification goes out when it can be watched. After a day without finding it, for example because Plex matched it with another title, the person who asked hears that it's downloaded, but not in Plex yet.
- **Your requests** on Home shows how far each one is. It has the three that were asked for last, finished or not, and **See all** has the rest.
- **Requesting a show asks what you'd like to watch:** start with seasons 1 and 2, the latest season, or **Choose seasons or episodes**. When you have the first ones already, it offers the next two. It also says what is approved right away and what waits.

![What would you like to watch? The first seasons, the latest one, or choose](images/ask-show.webp)

- **In that list you pick** whole seasons, or open a season and pick single episodes. That works for a show that isn't here yet, and for the episodes that are missing from a season. An episode that isn't out yet can't be picked. Specials can't either.
- **Single episodes need Sonarr** in **Settings > Connections**, because Seerr only takes whole seasons. So Arrhouse keeps these requests itself and tells Sonarr once they are approved. They're in the same lists here, but not in Seerr. A new show is added with the quality and folder that Seerr uses for shows, and only those episodes are monitored.
- **Limits hold for episodes too.** The first episode of a season counts as one season, and more episodes of it are free for that person. Seerr can't count them, so for somebody with a show limit in Seerr an admin approves each one.
- **Request full series** is on the page of a movie series, and on the page of each of its movies that isn't here yet. **Go to the series** in the popup of a movie opens that page. It lists all of its movies in the order they came out. The ones that are missing are ticked, except those that aren't out yet, and you see how many of your requests it takes when you have a limit. Without a movie that you can still ask for, the button isn't there. They are requested one after the other until your limit is reached.
- **Add new movies by itself** is a switch on the page of a series, for admins and whoever manages movies. About once a day Arrhouse looks for movies that joined the series. Each one with a release date goes to Radarr once, in the quality and folder that Seerr uses for movies, and Radarr gets it when it's released. Movies that were out before you turned it on are never added, and one that was in Radarr and was removed, by you or by a cleanup, doesn't come back. After restoring a backup, this counts from that day. When Radarr or Seerr doesn't answer, it's tried again the next day.
- **Settings** shows how many requests you made in total and this month, and how many movies and seasons you can still request. ∞ means there is no limit in Seerr. With a limit for automatic approval you also see how many are left without waiting for an admin.
- **Press Enter in the search box** for everything that was found, as posters, a list or an overview with the Request buttons. Each browser remembers which. There are tabs for movies and TV shows, and filters for genre, year, language and whether it's in the library. They cover the first 60 titles that Seerr finds. Streaming service, age rating and length can't be filtered there, because Seerr doesn't combine them with a name.
- **Search** keeps the movies of a series together, in the order they came out, with no other title in between, unless you choose another order. On the search page, a series with more than one movie among the results shows all of its movies, also the ones the search didn't find. First comes a title that is called exactly what was typed, then each series in a box, and then the rest under **Other titles**. Another order than the usual one has no such groups. Seerr's search doesn't say which series a movie is in, so Arrhouse asks about each movie it hasn't seen since it started, four at a time at most, and remembers it for everyone. Titles that nobody knows the year of come last. **Did you mean** only shows when nothing is called what you typed.
- **More like this** is at the bottom of every title's page.
- Everyone can see the full list in **Settings > Requests**. Only admins approve, decline or retry.

![Requests that wait for approval](images/requests.webp)

- **Only some seasons:** when somebody asks for several seasons, **Choose seasons** approves just the ones you pick. Whoever asked hears which. The others aren't declined: they are free again, can be asked for later, and don't count for a limit.
- **Remind the admins:** when your request has waited for more than three days, this button sends a notification to everyone who approves requests. It's on the title's page and in **Settings > Requests > Yours**, and you can use it again after another three days. Admins also see **Reminded you today** in their list.
- You can **cancel your own request**, on the title's page or in **Settings > Requests > Yours**. One that was approved already is stopped first: Sonarr or Radarr no longer looks for it, and its download ends. The title stays there, not monitored. Files that are there already are never deleted, and seasons that somebody else also asked for go on. Something you get approved automatically still counts against your limit after you cancel it. What is there already, or is being added right now, can't be cancelled anymore. With a limit in Seerr that goes for a show as soon as a part of it is there.
- **Admins, and roles that approve requests, can cancel one of somebody else** in **Settings > Requests**. It's cancelled for everyone who asked for that title: what was approved is stopped as above, and what still waits is declined. Files that are there already stay. Whoever asked hears about it when they turned notifications on. If the download can't be stopped, the request stays.
- **Block this title too** keeps everyone from requesting it. **Decline and block** does both for a request that waits. The list is in **Settings > Requests > Blocked**, where **Allow again** takes a title off it. It's Seerr's own block list, so it counts in Seerr as well. Titles that Seerr blocks by keyword aren't in the list here. When you allow a title again, Seerr also forgets its older requests, and those no longer count against anyone's limit. So with a limit of your own in Seerr, you can't block what you requested yourself a short while ago.
- **When a title is deleted**, its request goes too, so it can be requested again. That holds for a movie, a whole show, and a season that has no files left. Requests that still wait for approval stay. A season can take until Seerr has looked at the library again, about ten minutes later.
- A title that was deleted in Sonarr or Radarr itself is noticed after 10 to 20 minutes. Arrhouse only takes a request away when it's sure: Sonarr or Radarr has to answer, be the one that Seerr sent the request to, and miss the title twice. An older backup of Sonarr misses titles too, so after a restart it waits until something newer was added there. Until then you can press **Cancel request**. What Seerr sends to a second Sonarr or Radarr can't be cancelled or reset from here.

## People and studios

With Seerr connected, the page of a title also says who made it: the director and producer of a movie, or the creator, producer and network of a show, and the studio. Press anyone there or in the cast to open their page. The cast shows eight people at first, and a button shows all of them. The genres under the title lead to everything in that genre. The page of a person or studio has:

- **About them:** what they do, when they were born, and their story, from TMDB. Studios have a name, a logo and a place, but rarely a story, so none is shown.
- **Ready to watch:** everything on your server with or by them, newest first. For a studio, that goes by the studio that Plex or Jellyfin names, and by TMDB's list of its 60 most popular titles.
- **See all movies and shows:** everything they were in or worked on, on one page with filters. Choose what they did there under **Role**, such as actor, voice, director, producer, writer or stunts. It offers only what TMDB lists for that person, and when they weren't in a title, their job is under it. Small guest parts come last. Talk shows and shows they were in as themselves are only there when your server has them. TMDB doesn't tell Arrhouse who had a leading part, so that's no filter. For a studio, the button shows its movies, and for a network its shows.
- **Popular with** them: what the server doesn't have yet, to ask for. Talk shows and single guest appearances are left out.
- **You may also like:** what TMDB suggests to people who like their best known titles, in the languages you watch.

**Search** finds them by name as well. Half a name shows everyone who fits, below the titles. With a whole name, that person or studio comes first, with their titles: everything they were in or worked on, and then what only has the name in it. People whom TMDB lists in other letters, such as Chinese or Korean ones, are found by their other names too, up to three for each page of a search. TMDB has many people and small companies that nobody looks for, so only those with a photo or a logo are shown. The network of a show can't be searched, only opened from the show.

Titles in a library that isn't shared with someone never show up there. Someone in the cast that TMDB doesn't know by the same name has no page. The answers are kept for an hour, so opening a page again asks Seerr nothing.

## Trailers

With Seerr connected, the preview of a movie or show has a **Trailer** button, and so does its own page. The trailer plays in a popup. Pressing **More about it** at the top of Home, or a poster on Home, on a full page or on the page of a person or studio opens that preview. For a title that isn't in the library, the preview has Request, and for a show you pick the seasons or episodes there. **Go to the movie** or **Go to the show** opens the title's own page.

- The video comes from YouTube, in YouTube's own player. Nothing is asked of YouTube before somebody presses the button. Then YouTube sees that person's IP address and the address of your site, which it requires. Arrhouse uses the player that YouTube calls privacy-enhanced (`youtube-nocookie.com`).
- Seerr says which trailers there are. Without one, **Find a trailer** looks for it on YouTube.
- Some owners only let a trailer play on YouTube itself. Arrhouse then tries up to two others, and after that it says so. **Open on YouTube** is always there.
- **A proxy with its own security header** has to allow the player in `frame-src`. With only `https://*.youtube.com` in there, Arrhouse uses YouTube's normal player. When neither is allowed, the trailer only opens on YouTube.

## Ratings, and stars in the cast

Under a title are its ratings, as far as they are known:

- **IMDb**, from the [file it publishes](https://developer.imdb.com/non-commercial-datasets) for personal and non-commercial use. If people pay you for your server, that isn't covered, and you need a license from IMDb. Arrhouse downloads it every three days, about 9 MB. Titles with fewer than 50 votes are left out. Information courtesy of IMDb (https://www.imdb.com). Used with permission.
- **Rotten Tomatoes**, critics and audience, through Seerr. It's looked up by name and year, so some titles don't have it.

Two marks can be on someone's photo:

- **A gold star** for the 1,000 people who get the most attention on TMDB, now and a month ago taken together.
- **A green arrow** for someone who climbed fast in the last month. That can be a newcomer, and also someone older whose movie is on TV again.

They come from the [file of people](https://developer.themoviedb.org/docs/daily-id-exports) that TMDB publishes, about 80 MB once a week, and a few times more in the first month. Only about 3 MB of both files is kept. The marks need Seerr, which says who is who, so without it that file isn't downloaded. Nothing about your site is sent along.

## Suggestions and what's popular

- **For you** suggests titles your server doesn't have, newest first, from what that person watched and asked for. It's kept in memory only, and never shown to anyone else.
- **Shows that are over** aren't suggested on Home, in neither of those two rows. Their full pages have them, and there each show says whether it's **Running**, **Ended** or **Cancelled**. The preview of a show and its own page say the same. It comes from TMDB through Seerr, and is kept for 4 days for a running show and for a month for one that is over. A show that nobody could look up yet isn't suggested on Home, and has no mark. Without Seerr, Sonarr says it for shows in the library, and it doesn't tell a cancelled show from one that has ended.
- **The arrow beside For you and Popular right now** shows others, for you only. It goes through what Arrhouse has already fetched, so it asks no other app and has no limit. After half a day without a press, the row starts at the top again.
- **Languages:** both rows only have titles made in a language that person watches, going by their last half year in Tautulli or Jellyfin. A language counts after two titles, when it's at least a tenth of what they watched. What others on the server watch doesn't matter. Someone with little or no history gets the main language of your library. It goes by the language a title was made in, so a German movie dubbed in English counts as German.
- **Genres** is a row with a card for each genre, for movies or for TV shows. It's the last row, and **Settings > Home page** moves it or turns it off. The genres also show when you press the empty search box, and typing one, such as "comedy", leads to it.
- **Genre defaults** are what every genre shows somebody first: an order, nothing older than so many years, a score, genres to leave out, and only some studios or one channel. Each person has their own, for movies and for shows, under **Genre defaults** on the page of a genre or in **Settings > Genre defaults**. The page says when they are on, and **Show everything** leaves them out once. They don't change favorites, and they are in the backup.
- **Home page** in **Settings** is only your own. **Default home page**, under Site, is what everyone else starts with, and whoever may change the appearance can set it. People who made an order of their own keep it, until they press **Use the default order**.
- **Leaving soon** is a row on Home with the titles that PrunerrXT is about to remove. Only people who manage movies or shows have it, and only for the kind they manage. Those titles also say **Leaves in 5 days** on their own page. Press either one to keep the title, protect it for good, manage it or delete it now. Single episodes and titles on hold aren't in the row. Others don't see that a title is leaving. A title on PrunerrXT's list shows within five minutes.
- **Favorites as rows:** filters that someone saved on one of the full pages can be rows on their own Home, under the name of the favorite. They turn them on in **Settings > Home page**, as many as they like, and choose movies, TV shows or both for each.
  - A row has the order that was saved with the favorite, and movies and shows are mixed in that order. Change or rename the favorite and its row follows. Remove it and the row is gone. A row with nothing in it isn't shown.
  - Some filters only work for one kind: age ratings, studios and a few genres for movies, a status and a few genres for shows. The other box can't be ticked then.
  - Favorites belong to one person, so they are never in the default home page.
  - Each row under Popular right now takes one question to Seerr for movies and one for shows. Answers are kept for an hour for everyone, and at most four are asked for at the same time.

![Popular right now, with its filters](images/genre.webp)

- **Press the name of a row**, such as New movies or Popular right now, for its full page. There you can find a title, filter and sort, and request what isn't there yet:
  - **Popular right now** and the genres start with the row on Home and go on with everything Seerr can find, for movies and for TV shows. The filters are Seerr's: genre, year, streaming service, release date, age rating (movies), status (shows, in a menu of its own), length, score, votes, original language, studio (movies) and keywords. Seerr finds a title by name or by filters, not both at once.
  - It shows the languages that person watches, until they choose another one.
  - **Any or all genres:** with more than one genre picked, **More filters** has **All of them**, for movies that are both a romance and a comedy. Typing "romcom" in the search box leads there too.
  - **Actor or director** takes up to four people and shows what all of them worked on, together with the genre and the other filters. Seerr has no such filter, so Arrhouse starts from the titles Seerr lists for those people. Streaming service, age rating, length, studio, channel, status and keywords aren't in that list and don't show then.
  - **Hide what I've watched** is under **Show**, with Jellyfin or with Plex and Tautulli. A movie counts once it was watched to the end, and a show once every episode that is here was. It goes by your own history in Tautulli or Jellyfin, which nobody else sees. When that can't be read, nothing is hidden.
  - **Not in the library** leaves out what you have. What was only requested stays, with its clock. Seerr can't leave out what you have, so Arrhouse goes through its list, about 40 pages at most, until there's enough to show. That's why there's no total.
  - **Save favorite** keeps the filters and the order that are on, under a name. **Favorites** puts them back on. After a change, the same button saves over the favorite or as a new one, and the pencil in the list changes the name or removes it. A favorite stays on when you go from Movies to TV shows, and the page has its name. What only works for the other kind, such as an age rating, is left out there. Each person has their own, up to 30 for each of these pages, and they are in the backup.
  - **Streaming on** starts with the country set in Seerr. Logos come through your own server. Which title is on which service comes from [JustWatch](https://www.justwatch.com), by way of TMDB.
  - Highest rated leaves out titles with fewer than 200 votes, and Newest first leaves out what isn't out yet and what almost nobody voted for. Your own choice of votes or dates goes first.
  - **New movies, New episodes, Popular here and For you** are lists of Arrhouse's own, so they have only a genre, a year, a status for shows (running, ended or cancelled) and an order. Genres there are the ones your media server names in its list, and Plex may name only the main ones.
- **A small icon on the cover** says whether it's a movie or a TV show, wherever both can be.
- **Popular here** shows what at least two people watched in the last 30 days, without who or how many.
- With Plex, these need Tautulli to know what was watched. Jellyfin keeps that itself.
- **Upcoming movies** and **Upcoming TV shows** on Home are what most people are waiting for and isn't out yet, in the order it comes out, with the date under the title. They go by the languages of each person, like the other suggestions. Shows are only new ones, because TMDB knows the first date of a show. A new season of a show you have is in the Calendar. Turn them off or move them in **Settings > Home page**.
- **Streaming on** is on a title's page when it's in the subscription of a service in your country, which is the streaming region set in Seerr. The data is from JustWatch, through TMDB and Seerr. Renting and buying are left out.

![A month in the calendar](images/calendar.webp)

- The **Calendar** on Home shows a week, from Sonarr and Radarr. Press it for the whole month, and go up to two years back or ahead. Arrhouse keeps each month for ten minutes, so turning pages doesn't ask Sonarr and Radarr every time. **Ready to watch** means that Plex or Jellyfin has it already. It can take a few minutes to show up. An episode that isn't on yet gets it only when Sonarr has the episode too. The logos of channels come from TMDB through Seerr. Arrhouse draws them in white once and keeps them, and letters on a coloured tile are cut out of it, so they can be read. Without Seerr, without a logo, or when nothing could be recognized in white, the name of the channel is there.

## Apps and the menu

![Choosing and ordering apps](images/settings-my-apps.webp)

- **Apps** shows every app someone may open, in groups. With **Arrange**, they make their own groups and order. It is in the menu once there is an app for them.
- **Settings > My apps** decides the menu. It shows as many apps as fit on the screen.
- **To change an order,** drag a row or use the arrows. On a phone, hold the row for a moment first. The rows of Home and the Apps page work the same way.
- You choose what everyone starts with, and who may see which app, in **Settings > App list**. That can be everyone, or any mix of roles, sign-in groups and single people. When only some may see an app, an admin who isn't one of them doesn't get it in their menu, but still finds it in the App list.

## Your own look

Under **Settings > Appearance**, you choose the name, the logo, the accent colour and what the sign-in page looks like. The welcome, the line under it and the hint under the buttons can each be turned off, and the line and the hint can say something else. The preview there shows the sign-in page on a computer and on a phone, also before you save.

The background of the sign-in page can be any PNG, JPEG or WebP picture. Arrhouse makes it smaller, darkens it and lets it fade out behind the words, so they stay easy to read on a bright picture too. On a computer, the picture fills the right side of the screen; on a phone, the top. Anyone who opens your site can see it, without signing in. What a camera writes in a photo, such as where it was taken, is removed.

With **Library posters on the sign-in page**, posters from Radarr and Sonarr move by behind it instead. It's off until you turn it on, and your own background comes back when you turn it off.

- **Anyone who opens your site can see them, without signing in.** Every movie and show you have files for can come by, also from libraries you don't share with everyone. The page holds only the pictures: no titles in its text and no numbers.
- Each visit draws 64 posters at random. Within ten seconds, everyone gets the same ones.
- Arrhouse keeps a small copy of every poster in `/config/posters`, about 30 MB for each 1,000 titles. The first ones are there in seconds, and the rest follow at a few per second. After that it looks for new titles every hour. A visitor never makes Radarr or Sonarr do anything.
- It needs at least 12 titles with files. It stops copying while less than 100 MB is free. For people whose device asks for less motion, the posters stand still.

**Moving posters > Angle and speed** changes how the posters lie and how fast they go, with a preview. The drawn posters and the ones from your library each keep their own settings, and **Reset** brings back the usual ones. Your own background picture stands still, so there it isn't shown.

## On a phone

- Arrhouse can be installed from the browser on Android and iPhone. On an iPhone it shows the steps, because a page there can't install an app.
- Links can open an installed app, such as Plex, instead of its website. You can change that per app in **Settings > App list**. Jellyfin always opens as a website, because its app can't open a chosen title.
- Without a connection, it shows a page kept on the phone. No personal page is ever kept.

## Notifications

- **For the person who asked:** when a request is approved or declined, and when it's ready to watch.
- **For admins:** when a request waits for approval or somebody reminds you of one, when someone reports a problem, and when a backup fails. A role with one of those rights gets that one too.
- **Everyone chooses which ones they get**, on the first page of **Settings**. It only lists what that person can get, and counts for all of their devices. At first all of them are on.
- **For the person who reported a problem:** when it's fixed.
- It doesn't matter whether a request was approved here or in Seerr. Nobody is told twice, or about what they just did themselves, and a request that is approved right away stays quiet.
- **Notify me**, the bell on a show, tells you about new episodes once they are in Plex or Jellyfin. Several at once are one message. Episodes that were there already, better copies of them, and gaps that are filled later aren't news. A title that somebody else asked for has the bell too, for when it's ready. You only hear about what you may see yourself. **What I follow** in **Settings** lists them, with Stop.
- **New this week** comes on Friday afternoon, with the movies and shows that arrived in the last seven days. It's off until you turn it on.
- **For whoever runs the site:** a download that has been stuck for an hour, for admins and whoever looks after downloads, a recording that failed, for whoever may record, and a disk that is almost full, for admins. The limit for disks is the same as in Activity. Each of them is told once, for as long as it lasts.
- Everyone turns them on for each device, on the first page of **Settings** or in **Settings > Requests**. They need HTTPS. On an iPhone, the site has to be on the Home Screen first.

## Activity

- It's for admins. It shows downloads, problems, who's watching and what leaves the library soon.
- A download that needs you says why, with what came next to what was expected, and what Sonarr or Radarr said about it. When only the name is unusual, it says that it looks like the right one. You can complete the import, pick the right title, delete it, or delete it and get another release. That last one never uses the same release again.
- After you press a button, the alert is gone for every admin. If it didn't work, it comes back by itself and says why.
- With SABnzbd or NZBGet connected, you can pause downloads, change their order, and see the speed. Sonarr and Radarr tell the site where that app is, but keep its key or password to themselves, so that part is typed once. If NZBGet asks for no login, leave its username and password empty.
- NZBGet downloads what has a higher priority first. Moving a download above one of those gives it the same priority.
- Removing a download only removes what was still on its way.
- Each app is asked once for everyone who is looking: Sonarr and Radarr twice a minute, SABnzbd or NZBGet every ten seconds while something downloads. With nobody here, only a few background checks go on.
- **Keep it** protects a title in PrunerrXT.
- **On TV** in the search shows what OpenDVR's TV guide has with that name, one line per show, after the movies and shows. Channels that can't be recorded are left out. It comes a little later than the rest, and is left out while OpenDVR doesn't answer. Answers are kept for ten minutes.
- **Who may record** has Record and Record series there. Everyone else who may ask for shows has **Request recording** and **Request series**. Arrhouse keeps these requests itself, and whoever may record gets them in **Settings > Requests**. Approving one does the same as recording it yourself, and says so when no tuner is free.
- A recording nobody answered ends when the program does, and a series after 30 days. Whoever asked hears when it's approved, declined, recorded, not recorded, cancelled or not answered in time. Asking needs Seerr to be connected, because its rules for shows count here too.
- TV recordings from OpenDVR have their own tab. On Home, their row follows one of your apps: the same people see it.

## Analytics

A tab in **Activity**, for admins and for roles with that right (see [What a role may manage](sign-in.md#what-a-role-may-manage)). It gives an overview; Tautulli, Sonarr and Radarr have the details. A part whose app isn't connected isn't there.

![How full each disk is](images/analytics.webp)

- **Storage** comes from Sonarr and Radarr, so it works on Unraid and anywhere else, and Arrhouse needs no access to your media folders. A disk they share counts once, and disks without movies or shows are left out. **Other** is everything else on that disk.
- **How fast it fills up** comes from one reading a day that Arrhouse saves itself. It starts after a week, and looks back up to three months.
- **Plays** come from Tautulli. The number of plays and the busiest hour leave music out; the people and the server load include it. Jellyfin only keeps the last time for each person and title, so watching a movie twice counts once.
- **Server load** needs Tautulli. **Converted** is what Plex calls transcoding: the server makes another version while someone watches, which is hard work for it. Streams that are only repackaged don't count.
- **Not watched in six months** has titles that were added more than six months ago and that nobody has started since, with the month each came out. Plex sometimes takes that date for the day a title was added, so what Sonarr or Radarr got in the last six months stays out of the list too. The sizes come from Sonarr and Radarr. Tautulli only knows what happened since it was installed, so this starts once it has six months of history. A title that Plex has no TMDB or TVDB number for is found by its name and year. Nothing is deleted from here; press a title to manage it.
- Tautulli and Jellyfin are only asked while someone has the page open: every half hour at most, and twice a day for the titles nobody watches.

## Capacity

**Internet capacity** is a fuel gauge in **Watching now**, in **Activity** and at the end of the streaming test. The number above the pump is what's left. It's full when nothing at home is using your upload, and it empties as more goes out. It never changes the rating of the streaming test. Press it to check again. That works once in ten seconds, for everybody together.

- **The size of the tank** is the **Internet upload speed** under **Remote Access** in Plex's own settings, or your ISP upload bandwidth when that is less.
- **What Plex uses** is what it sets aside for each stream away from home that isn't paused. That stays the same during a movie, so the gauge doesn't jump. Streams at home don't count, because they don't use the internet. For admins, the speed of a stream that counts has the colour of the gauge.
- Everyone sees how much Plex uses and how much is available to it. Without a limit in Plex, **used** is everything at home. This can show that somebody is watching away from home. Who that is, and from where, is only for admins.
- Without the upload speed in Plex, and without OPNsense, there's no gauge.

### Count everything at home, with OPNsense

Plex only knows about Plex. With OPNsense, a big upload somewhere else at home makes the gauge go down too. What's available is what Plex can really still use: the rest of its own limit, or the rest of your line when that's less. With a limit of 800 in Plex and a line of 3000 that already sends 2300, that's 700. OPNsense counts Plex's traffic as well, so the two aren't added up. This also works with Jellyfin, in **Watching now** and **Activity**.

1. In OPNsense, open **System > Access > Users** and add a user for Arrhouse. Give it one privilege: **Reporting: Traffic**. It can then see traffic, and can't change anything.
2. Make an API key for that user. OPNsense gives you a small file with the key and the secret, once.
3. In Arrhouse, open **Settings > Connections > OPNsense**. Fill in the address, the key and the secret. For **ISP upload bandwidth**, fill in the most your internet provider gives you, in Mbps. The upload limit for Plex is only shown, because it comes from Plex. If there is none, we suggest setting one in Plex under **Settings > Remote Access > Internet upload speed**. Without it, and with Jellyfin, the gauge goes by your ISP upload bandwidth alone.
4. After saving, check that the right interface is chosen. That's the one that goes to the internet, usually WAN.

- Arrhouse asks for one thing only, the counters behind OPNsense's own traffic graph. It does so every 30 seconds, while somebody has a gauge open, and once for everybody who looks. Nothing runs in the background and nothing is kept.
- The higher of the last two readings counts, so a short pause doesn't look like free room.
- OPNsense usually has a certificate it made itself. Arrhouse remembers it when you type the key and save, and sends the saved key to no other. After you renew the certificate, type the key and secret again and save.
- OPNsense can't tell which traffic is Plex's. When your line is the tight part, **available** can be too high by what Plex set aside for a stream but isn't sending at that moment.
- When OPNsense doesn't answer, the gauge goes by Plex alone, and admins see why.

## The Library

- It lists every movie in Radarr and every show in Sonarr. You can change several at once, rename files and see the history.
- Long jobs run on the server, as [tasks](#tasks).
- The search looks in the library first. Below that come movies and shows with that name that you can add, whichever of the two you're looking at. Before a title is added, you choose its quality, its folder and, for a show, which episodes. The filters and **Select** are only for what's in the library.
- Three icons switch between posters, a **list** with one line for each title, and an **overview** with the summary. Each browser remembers its own. In the list on a computer, press **Title**, **Year** or **Size** to sort by it.
- **Select** several titles by pressing them. To take a whole stretch, press the first one, hold **Shift** and press the last one. It goes by the order and the filters you see.
- **Change them** sets everything for what is selected in one step: what is monitored, quality, type, folder, tags, and the library cleanup when PrunerrXT is connected. What stays on **No change** isn't touched. A new folder moves the files too, unless you turn that off. PrunerrXT never removes something right away: you choose how many days, and until then it can be taken off the list. When Sonarr, Radarr or PrunerrXT stops answering halfway, the task and **Recent changes** say what was changed already.
- The filters take more than one choice. **Missing** and **Not monitored** together show titles that are both. Several qualities, genres or years show any of them. You can sort by title, date, year and file size.
- Admins have it, and the [owner](sign-in.md#the-owner) can give it to anyone else in **Settings > People**.
- Deleting files is possible here and on a title's own page. It always asks first.

## Tasks

Changing many titles, searching for them or removing them can take long. That runs on your server, so you can close the window, go somewhere else or turn off your phone.

- You see how far each one is in **Activity**, and at the top of the Library. Searches, and deleting more than five files, from the page of a show are there too.
- **Stop** works at any time. What is being done at that moment is still finished, which is ten titles at most when removing. What is removed doesn't come back.
- Tasks for Radarr wait for each other, and so do tasks for Sonarr. A search goes on with the next titles when the last ones were looked up, so your indexers don't get everything at once.
- **After a restart** a task doesn't go on by itself. It says how far it got, and whether a few more may be done, and you can select the rest again.
- A task stops when the person who started it may no longer manage those titles. Signing out doesn't stop it.
- People who manage movies see the tasks for movies, and the same for shows. Admins see all of them, and who started each one.

## Managing a movie or show

For admins, and for roles that manage movies or shows. Press **Manage movie** or **Manage show** on a title's own page, and the page changes into a place to work on it. **Done** brings the normal page back.

![A show in manage mode](images/manage.webp)

- **Seasons** open to their episodes, with names, dates, and what is there, missing or downloading. The bookmark turns Monitored on or off for a season or an episode. Open an episode for its file and everything else you can do with it.
- **Monitor** sets what is monitored in one step: all, future or missing episodes, the latest season, or nothing.
- **Select** works on several episodes at once: search, monitor or delete their files. **Shift** takes everything in between, within a season. A search takes 50 episodes at most, because Sonarr asks every indexer for each one.
- **Search for missing** looks for everything that is monitored and out but not there.
- **Fix a bad copy** deletes the file, rules that download out, and looks for another one. When a file holds two episodes, the other one is named before anything is deleted, here and with **Delete files**.
- **Quality and language** corrects what Sonarr or Radarr thinks a file is. The file itself stays the same.
- **Add files** finds files in the title's folder that Sonarr or Radarr doesn't know yet. You choose which episode each one is.
- **Settings** has the quality, the folder and the tags of this title. Shows also have their type, season folders and what happens with new seasons. Movies have when to start looking for them. Changing the folder moves the files along, unless you turn that off.
- With PrunerrXT connected, **Library cleanup** protects a title or lets it go after a waiting time.

**Quick manage** is the small version, in the preview of a title and in the Library. It has Monitored, the quality, a search and Remove, and a button that opens the rest. Below that you see what is there: the file of a movie, or the seasons of a show with their episodes.

Indexers, download apps and quality profiles are set up in Sonarr and Radarr themselves.

## Streaming test

Anyone who is signed in can open **Settings > Streaming test** to see how well movies should play on the device in their hand. Nothing has to be installed.

- For about 15 seconds the browser downloads data, first as fast as it can and then at the pace of a big 4K movie. From that it works out how long a movie takes to start and how often it would stop.
- The answer is one of five words: Potato, Shaky, Okay, Good or Superb. The numbers are under **Nerd stats**.
- **What this device can reach.** When Plex is connected, the test also tries to reach it from the device, and says how that worked: over the home network (or a VPN into it), over the internet, or only through Plex's slow relay. There is nothing to fill in. The addresses come from Plex, so they stay right when your internet address changes. For Jellyfin, it's the address in **Settings > Connections**.
- If the device can't reach it, the test says whether Plex itself is running.
- **Is Plex itself healthy?** At the end the test says **Healthy** or **Not healthy** for the Plex server. It's healthy when it answers Arrhouse and Plex reports no problem with its remote access, the same check as on Plex's own **Remote Access** page. Remote access that you turned off counts as healthy. Admins see what's wrong under **Nerd stats**. When Plex doesn't say, nothing is shown. Jellyfin has no such check.
- All of that is optional. Without it, the test only measures the connection. In **Settings > Test setup**, admins can turn it off and add other services by name, address and port. A service called Plex, or Jellyfin, is one more address for that server. People only see the names on the page, but the browser of anyone who is signed in and opens the test gets the addresses, because it has to try them. For Plex that includes the public IP address of your home. On a site without HTTPS it also includes the address of Plex in **Settings > Connections**, which helps at home.
- **What it measures:** with Plex, the connection between the device and Plex itself, the way movies come in. So it's right when Arrhouse is behind Cloudflare too, and there's nothing to set up. The browser times how long it takes to download files of Plex's own web app, which Plex gives to anyone. No Plex token is sent, and nothing from Plex runs in the page.
- **When it can't,** the test measures through Arrhouse instead, and **Test run from** says **This website**. That happens with Jellyfin, through Plex's relay, or when the device can't reach Plex. Admins see the reason under **Nerd stats**, and it's in the container's log. At an address you added for Plex, a proxy that keeps pictures, whatever comes after the `?`, would make the speed look too high. The test doesn't test how fast Plex can convert a movie.
- **What the device can play:** under **Nerd stats** are the formats that the browser says it can play, such as H.264, HEVC, AV1, HDR and Dolby Digital, up to which resolution, and the size of the screen. An app on the same device can often play more. Admins see the same with each result in **Test setup**. It doesn't change the rating.
- **A proxy with its own security header:** some proxies add a `Content-Security-Policy` to every site. Arrhouse sends its own, and a browser follows both, so a strict one can keep the test away from Plex. When it still allows pictures (`img-src`), the test uses pictures of Plex's web app. Browsers send cookies along with a picture: not Arrhouse's own, but any that are shared by all names of your domain, when Plex is at a name there. When pictures aren't allowed either, or Plex is at the same host name or IP address as Arrhouse, the page says **Couldn't check**. Arrhouse doesn't need the second header. In nginx or SWAG, this line in the `location` of Arrhouse leaves out every header that is added further up: `add_header Content-Security-Policy "";`
- **Browser rules:** when Arrhouse uses HTTPS, the services need an HTTPS address too. A browser only tells whether a service answers, not why it doesn't. A VPN and the home network look the same to it. At home, it may ask to look for devices on the network.
- **When the internet at home is down,** the test uses the last addresses that Plex gave. Those names (`plex.direct`) are looked up on the internet, so without it they often can't be found, even at home. If your own network has a name with HTTPS for Plex that works without internet, add it in **Test setup** as a service called Plex. This site has to be reachable without internet too.
- **Earlier results:** everyone sees their own on the page of the test. Admins see everybody's in **Test setup**. The newest 200 of the whole site are kept.
- **Limits:** two tests run at once, 12 per person in an hour, and one uses up to 200 MB. You can turn the test off in **Test setup**.

## What admins can see

![Connections to other apps](images/settings-connections.webp)

- Everyone who is signed in sees how many streams are playing, and how they play: the title, the quality, the kind of app and the bandwidth. Only titles from libraries they can see themselves are in there.
- Only admins see who is watching, on which device, from where and at which address, and only they can stop a stream.
- Everyone sees in **Internet capacity** how much of your upload is left, in per cent and in Mbps. See [Capacity](#capacity).
- Only admins see what someone watched lately, and when a title was last watched.
- What admins change is written to **Settings > Recent changes**. Search it, or filter by kind, such as Requests or People.
