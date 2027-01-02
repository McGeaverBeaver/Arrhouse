# Changelog

## 1.0.91

- **Only the first two seasons of a show are approved by themselves now**, also for people who are always approved. The other seasons wait for an admin. You can change the number, or empty it for no limit, in **Settings > People > Limits for everyone**. Admins have no limit.
- For this, Arrhouse turns off automatic approval of shows in Seerr for the people it's for, and approves the first seasons itself. What they ask for in Seerr itself, or through Plex's watchlist, waits for you. Without a limit, they get back what they had.
- **What would you like to watch?** Requesting a show asks first: start with seasons 1 and 2, the latest season, or choose seasons or episodes. It also says what is approved right away.
- **All limits are always there** in **Limits for everyone** and for one person, and also count with **As set in Seerr**.
- **Remind the admins:** a request that has waited for more than three days has a button that sends the admins a notification.
- What an admin asks for is always approved right away.

## 1.0.90

- The **README, the guides and all pictures** show the newest version, with the features that came since.
- With a mouse, an app in **My apps** also moves when you take it by its picture.

## 1.0.89

- **Press and hold to move a row** on a phone or tablet, wherever a list can be put in order: Home, the menu and the apps. A swipe over the list only scrolls the page now. While you hold a row at the edge of the screen, the page comes along.
- **"Season 3 isn't out yet"**, and when something comes out, stand on a bright badge on the page of a title.

## 1.0.88

- **Approve only some seasons.** When somebody asks for a whole show, press **Choose seasons** and approve just the first ones. The others can be asked for later.
- The **whole cast** of a movie or show, behind a button.
- The **genres** on the page of a title lead to more of the same.
- A download that gets stuck a second time on the same day is told again.

## 1.0.87

- **Notify me.** A bell on every show tells you about new episodes, and on a title somebody else asked for, when it's ready. **What I follow** in Settings lists them.
- **More notifications:** stuck downloads, failed recordings and a disk that is almost full, for whoever runs the site, and **New this week** for everyone who turns it on.

## 1.0.86

- **A page for each movie series**, with all of its movies in order and what is here already. Open it with **Go to the series** in the popup of a movie, or from the series in the search.
- **Add new movies by itself**, a switch on that page for admins and whoever manages movies. Movies you removed don't come back.
- **Recording requests** tell you when a recording was cancelled or started later than planned, and declining one never waits for OpenDVR. Whoever only has the TV recordings sees a waiting request in Activity too.

## 1.0.85

- **On TV** in the search. With OpenDVR connected, the results also show what is coming up on TV with that name, and you can record it there.
- **Request recording.** People who can't record themselves can ask for an episode or a whole series. Whoever may record approves it in Requests, and the person hears what came of it.
- **Choose your notifications** on the first page of Settings, with a switch for each kind.

## 1.0.84

- **Leaving soon** on Home, for admins and whoever manages movies or shows, when PrunerrXT is connected. It shows what is about to be removed and when. Press a title to keep it, always keep it, or delete it now. Its own page says it too. Nobody else sees any of this.
- **Search results in a clearer order.** First the title that is called exactly what you typed, then each movie series together, and then everything else under **Other titles**.

## 1.0.83

- **Ready to watch** now only shows once a title really is in Plex or Jellyfin, and the notification waits for that too. Until then your requests say "Downloaded, but not in Plex yet", the same as the page of the title.
- The **year** is under every title on the page of an actor or a studio, in a movie series and in More like this.
- **See all movies and shows** on the page of an actor or director shows everything they were in or worked on, with the filters of the search page. A new **Role** filter has what that person did, such as actor, producer or stunts. Searching for their name shows the same titles.
- The **Actor or director** filter also counts what somebody only produced, wrote or did another job for, and says which.
- Studios and channels have a button for all of their movies or shows.
- **Default home page**, under Site in Settings, sets what everyone starts with. **Home page** is now only your own.
- **Missing posters.** A show that TMDB has no poster of gets the one from TheTVDB, through Sonarr. Titles without any poster show their name instead of a single letter.
- Logos of channels in the calendar are easier to read, such as white letters on a coloured tile.
- Press the word **Calendar** on Home for the whole month, and **Recorded from TV** to record or cancel.

## 1.0.82

- **Genre defaults.** Choose what every genre shows you first: newest first, nothing older than ten years, a better score, no horror, or only certain studios. Everyone has their own, under **Genre defaults** on a genre's page or in Settings. **Show everything** is one press away.
- **Actor or director** is a filter now, also together with a genre. Pick two people and you see what they made together.
- Pick several genres and choose **All of them**, for movies that are both. Typing "romcom" in the search box does it for you.
- **Hide what I've watched** in the genres, in Popular right now and in your favorites. It goes by your own history only, and nobody else sees it.
- Leave out genres, and show only what is **not older than** some years.

## 1.0.81

- **The real status of a show or movie.** Arrhouse now checks with Sonarr and Radarr. A show that is only waiting for its next season no longer says "requested": you see when that season comes out, and you can request the older ones.
- **Your requests** on Home shows the three you asked for last, finished or not.
- In search, the box of a movie series now has **every movie of that series**, also the ones the search didn't find. A person's movies are put together by series too.
- **Request full series** only shows while there is a movie left to request.
- **Did you mean** only shows when nothing is called what you typed, and titles without a year come last.
- Analytics shows when a title was **released** in "Not watched in six months", instead of a date that was often wrong.
- When you request several seasons and one of them was already asked for, the others are still requested.
- Shows without files say "No episodes here" instead of "No episodes yet".

## 1.0.80

- Admins, and roles that approve requests, can now **cancel somebody else's request**. The download stops, files that are here stay, and the person gets a message.
- **Block a title** while you cancel or decline it, and nobody can request it. The new **Blocked** tab in Requests shows the list, with **Allow again**.
- Two new rows on Home: **Upcoming movies** and **Upcoming TV shows**, with the date under each title. Move them or turn them off in **Settings > Home page**.
- A title's page says where it's **streaming** in your country.
- Change several titles at once in the Library, now with every option on one page: which episodes to monitor, new seasons, type, folder, tags, library cleanup and more.
- Searching for a well-known person puts them **first on the search page**, also when an old movie has the same name.
- The calendar is faster with Jellyfin when many new movies come out in a month.

## 1.0.79

- **Calendar.** "Coming this week" on Home is now called Calendar. Press it for the whole month, with the posters on every day. Go to the next month with one press, or with a swipe on a phone, and back with **Today**. Show everything, only TV shows or only movies.
- The **Manage** buttons now say **Manage movie** or **Manage show**, and the popup starts with the poster and the title, so you always see what you are changing.
- The calendar is also in the search box, before you type anything.
- Fixed: a new movie from a library that isn't shared with someone could show up for them in Coming this week, also when Plex only knows it by an IMDb number.

## 1.0.78

- **New search page.** Press Enter and what was found shows as posters, with tabs for movies and TV shows and filters for genre, year, language and order. Switch to a list, or to an overview with the Request buttons.
- New filter: **Not in the library** shows only what you don't have yet. It works in search, in Popular right now and the genres, and in your favorites and their rows on Home.
- People who sign in for the first time get their **account in Seerr by themselves**, so they can request right away. This also goes for everyone who was here in the last two weeks and has none yet. Turn it off in **Settings > People > Limits for everyone**.
- A small icon on the covers says whether it's a **movie or a TV show**, wherever both are mixed.
- A favorite stays on when you go from Movies to TV shows, and the page has the name of the favorite.
- Fixed: actors who are listed in Chinese, Korean or other letters weren't found by the name you typed.

## 1.0.77

- **Request full series**, beside Request on a movie that belongs to a series. You see all of its movies, which ones you have already, and how many requests it takes.
- Search keeps the movies of a series together, in the order they came out.
- **More like this** at the bottom of every title's page.
- **Settings** shows how many requests you made in total and this month, and how many you have left.
- **Genres are easier to find**: press the empty search box, type one such as "comedy", or use the row on Home. That row now has TV genres too and is on for everyone. You can turn it off in **Settings > Home page**.

## 1.0.76

- **Your favorite filters can be rows on Home.** Turn them on in **Settings > Home page**, as many as you like, and choose movies, TV shows or both for each. A row has the name and the order of the favorite.
- On phones, **Clear** and the line about more titles in the Library have a line of their own, and the buttons for the view stay together.
- Fixed: what you were typing in the Library's search could be lost while the view changed.

## 1.0.75

- New in the Library: switch between posters, a **list** and an **overview** with the summary. Each browser remembers its own.
- **Quick manage** shows what is there: the seasons of a show with their episodes and sizes, or the file of a movie.
- The title in a popup can be pressed, and opens the page of the movie or show.
- Under each poster is one icon instead of words: the one of Plex or Jellyfin for what you can watch, a clock for what was requested or added, a plus for what you can request, and a lock for what isn't shared with you. Press the poster for the details.
- It no longer matters whether someone requested a title or added it in Radarr or Sonarr. Both say **Approved**, and what they're waiting for.
- Fixed: **Not shared with you** also showed on titles that Plex or Jellyfin didn't have yet, or had taken for another title. It now only shows when it's true. A movie that was taken for another one is known by the file from Radarr, and is ready to watch.

## 1.0.74

- New: **tasks**. Changing, searching for or removing many titles now runs on your server. You can close the window or the browser, and it goes on.
- **Activity** shows each task and how far it is, and so does the top of the Library. You can **stop** it at any time, there and in the window where you started it.
- Searches, and deleting more than five files, from the page of a show are tasks too.
- After a restart a task doesn't begin again by itself. It says how far it got.
- **Recent changes** has one line for a whole task, instead of one for every 25 titles.
- The buttons in the popup of a title are on one line on a computer, and fill their rows on a phone.
- **Go to the movie** and **Go to the show** are in every popup, also for titles that aren't in the library.
- The popup has **Find a trailer** too, for a title without one.

## 1.0.73

- The buttons under every poster are gone. Press a poster to request a title or to pick seasons and episodes.
- What you can watch already has a small icon of your Plex or Jellyfin next to its name, instead of **Ready to watch** under it.
- **On its way** sounded like something was being fetched. It now says **Added** while nothing is downloading yet, and **Downloading** only when it is. One that is queued or paused says **Added** too. A title that isn't released yet says **Not out yet**. With Radarr connected, a movie can also say **In cinemas**.
- New in the Library: press one title, hold **Shift** and press another to select everything in between. It works for movies and shows, and for the episodes of a season.
- Fixed: a paused download of a single episode could keep new requests for episodes off the list, so nobody could approve them.
- Fixed: on the full pages, a show's status filter and the message that it can't be looked up no longer get in the way when there is nothing to look up.

## 1.0.72

- **Coming this week** shows the logo of the channel or streaming service instead of its name. The name is there when you point at the logo, and stays where there is no logo. The logos need Seerr.
- It no longer says "TV series" with every show. Only movies say what they are.
- An episode that isn't on yet says **Ready to watch** only when Sonarr has it too. Plex sometimes numbers episodes differently, and then the wrong one could be marked.
- New: on the full pages with TV shows, **Any status** next to the other menus shows only what is running, ended or cancelled. It stays when you sort, and in a saved favorite.
- On **Popular right now** it was behind **More filters**. It has moved to the same place, with Planned and Pilot. Running now also has what is in production.

## 1.0.70

- New: request **single episodes**. Press Request on a show, open a season with its number of episodes, and tick the ones you want. On a show's page every season opens the same way, also one of which only a part is in the library.
- Single episodes need Sonarr in Arrhouse, and go through the same approval as other requests. With a limit for shows, the first episode counts as one season, and more episodes of that season are free.

## 1.0.69

- **For you** and **Popular right now** on Home no longer suggest shows that have ended or were cancelled. Their full pages still have them.
- On those full pages each show says whether it's **Running**, **Ended** or **Cancelled**.
- The same stands out in the preview of a show and on its own page.

## 1.0.68

- When you delete a movie, a show or a whole season, its request is reset, and it can be requested again. Until now the page kept saying "Approved. Looking for episodes".
- The same goes for titles deleted in Sonarr or Radarr, and for requests that were left behind before this version. Those go by themselves, mostly within 20 minutes, or press **Cancel request**.
- New: cancel your own request after it was approved too. That stops the search and the download. Files that are there already stay.
- A finished request for a title that was deleted since says so, instead of "Ready to watch".
- A new tag keeps letters such as ł, ø and ß, written as l, o and ss.

## 1.0.67

- New: **Manage** on the page of a movie or show turns that page into a place to manage it, for admins and roles that manage movies or shows. Seasons open to their episodes by name, and nearly everything Sonarr and Radarr can do to one title is there. **Done** brings the normal page back.
- New there: choose what to monitor in one step, search for everything that's missing, work on several episodes at once, add files that are already on the disk, correct a file's quality or language, and see the history of a season or an episode.
- New settings for each title: folder, tags, type, season folders, new seasons, and when to start looking for a movie.
- When a file holds two episodes, you're told that both lose it before you delete it or fix a bad copy.
- The popup is now called **Quick manage**, and has only what you need most often.
- When you request a show with a very long name, the Request button stays in sight.

## 1.0.66

- The preview of a title that isn't in the library only has **Request** and **Trailer**. For a show, Request lets you pick the seasons right there. Press the name to open the title's own page.
- On a computer, the text of a title's page no longer shows through behind the menu when you scroll.

## 1.0.65

- **More about it**, on the big movie at the top of Home, opens the preview too.

## 1.0.64

- New movies, New episodes and Popular here on Home open the same preview as the other rows, with Play, the trailer and a button to the title's own page. So does Ready to watch on the page of a person or studio.

## 1.0.63

- New: a **Trailer** button in the preview of a movie or show. The trailer plays in a popup, without leaving the page. The button on a title's own page does the same now.

## 1.0.62

- New: save filters as a favorite on the full pages behind the rows of Home. Choose some filters, press **Save favorite** and give them a name. After that they're one press away under **Favorites**, where the pencil changes the name or removes one. They're yours alone.
- In the menus for genre, year, order and so on, you can press anywhere on a choice. With a mouse only the small circle or box worked, in the Library too.
- Press anywhere on the line of Length, Score or Votes, and the nearest handle goes there.
- New: the **Streaming test** page shows your own earlier results. Nobody but you and the admins sees them.
- Requesting a title keeps the filters you had on.
- The number of titles in **Popular right now** is closer to what there is, and its last pages are no longer empty.

## 1.0.61

- New: press the name of a row on Home, such as **New movies**, **New episodes**, **For you**, **Popular here** or **Popular right now**, to open its full page. There you can find a title, filter, sort, and request what isn't there yet.
- **Popular right now** goes on with everything Seerr can find, for movies and TV shows, with Seerr's filters: genre, year, streaming service with its logo, release date, age rating, length, score, votes, language, studio and keywords.
- New: a row with **Movie genres** on Home. It's off at first. Turn it on in **Settings > Home page**.

## 1.0.60

- **Not watched in six months** in Analytics left out movies and shows that Plex matched years ago with one of its old agents, so the list could be far too short. They are in it now.
- Those titles also get what they were missing elsewhere, such as ratings and the photos of the cast.
- New: choose the angle, the perspective and the speed of the posters behind the sign-in page, in **Settings > Appearance > Moving posters**.
- The internet capacity in Watching now says how many per cent are left, above the fuel pump.
- The drawn posters on the sign-in page now fill the corners of wide screens.

## 1.0.59

- Analytics shows two disks of the same size as two, also when they have nearly the same space left. Before, the fuller one could be hidden.
- What people and libraries you archived in Tautulli watched now counts too, so those titles don't show up as never watched.
- A completely full disk says "0 GB".
- After going back to an older version, a right that version doesn't know no longer stops its backups. This works from this version on.

## 1.0.58

- New: **Analytics**, a tab in Activity. It shows how much space is left and how fast it fills up, this week's plays next to last week's, the busiest hour, who and what is watched most, how hard the server works, and the biggest titles nobody has watched in six months.
- It uses what you have already connected: Sonarr and Radarr for the storage, Tautulli or Jellyfin for the rest. There is nothing to set up, and it works on any system.
- Only admins see it. To share it, turn on **Analytics** for a role in **Settings > People > Roles**.

## 1.0.57

- A role can let people manage more: movies, TV shows, downloads, requests, reported problems and TV recordings, each on its own. For example, a "Media manager" who looks after movies and shows but never gets into the settings of Arrhouse. Choose it in **Settings > People > Roles**.
- Every role starts without any of this, and library managers keep what they have.
- Someone who manages Sign-in, but doesn't own the site, can now only change the authentik groups while signed in with authentik. Signed in with Plex or Jellyfin, they could give their own group another role.

## 1.0.56

- Make your own roles in **Settings > People > Roles**, and rename or remove the ones that are there. Viewer and Admin can be renamed, but they always stay.
- **Who sees it** on an app now takes any mix: more than one role, sign-in groups, and single people next to them.
- Your apps keep exactly the people they have now.

## 1.0.55

- A requested show that was approved now says "Looking for episodes". Movies still say "Looking for a copy".

## 1.0.54

- Titles now show the director, the producer and the studio, or the creator and the network of a show.
- Press anyone in the cast, a director or a studio to open their page: their story, what's ready to watch, what's popular with them, and what you may also like. This needs Seerr.
- Search finds people and studios too. Type a whole name, and their titles come right below it.
- On a computer, the cast stands closer together.
- For you no longer stays empty when TMDB has removed the titles somebody watched last.

## 1.0.52

- A small button beside **For you** and **Popular right now** shows other suggestions. It only changes your own row.
- Both rows now keep to the languages each person really watches, whatever others on the server watch. Without a history, that's the main language of the library.
- While TMDB or Seerr is down, Arrhouse waits longer and longer before it asks for suggestions again.

## 1.0.51

- Internet capacity now shows everyone the real Mbps used and available. It was rounded to steps of 10% for people who aren't admins.

## 1.0.50

- Apps is only in the menu when there is an app to see. Admins add the first one in Settings > App list.
- When Pause all doesn't work in one of two download apps, the message now says which one.
- An answer from another app that never ends can't fill the memory anymore.

## 1.0.49

- NZBGet now works in Activity the same way as SABnzbd: progress, speed, pausing, moving and removing downloads.
- Arrhouse finds NZBGet by itself and takes the username from Sonarr or Radarr. You only type the password.
- In Settings > Connections, the address of SABnzbd is now filled in from Sonarr or Radarr too.
- A Rotten Tomatoes rating that couldn't be read is now asked for again, not left out for a day.
- IMDb's credit now shows on its rating.

## 1.0.48

- Title pages now show ratings from IMDb and Rotten Tomatoes, for movies and shows.
- In the cast, a gold star marks the most popular people, and a green arrow marks who is trending. This needs Seerr.
- For this, Arrhouse downloads a file from IMDb (9 MB, every three days) and one from TMDB (80 MB, once a week).

## 1.0.47

- Title pages now show photos of the cast. They come from the same place as the posters, or else from Plex or Jellyfin. People without a photo keep their initials.
- A show now says how many seasons it has run for, not how many are in the library.

## 1.0.46

- On a slow phone or computer, what you type into a form before the page has finished loading now stays. It could vanish before.

## 1.0.45

- An app's own icon now also loads when its address has unusual characters in it.
- Search engines may use the demo's phone icon.

## 1.0.44

- The demo has an icon in the formats that search engines look for, so its search result can show the logo.

## 1.0.43

- The demo's robots.txt kept Google from reading its sitemap. Fixed.
- On low, wide screens, the link at the bottom of the demo's front page no longer runs into the text above it.
- With Jellyfin, the log says when it can't be read which episodes someone may see.

## 1.0.42

- Your site now tells search engines not to list it. Before, Google could show its sign-in page.
- With Jellyfin, one question that fails no longer hides the library from someone new.
- Shows without a number in the TV guides take less memory.
- The demo at arrhouse.app says what Arrhouse is below its sign-in page, and has a picture for shared links.

## 1.0.41

- **Coming this week** shows a green check with "Ready to watch" on episodes and movies that are already in Plex or Jellyfin. Press one to play it.
- Movies there no longer have a lighter background.

## 1.0.40

- Copying posters for the sign-in page stops while less than 100 MB is free on the disk, and copies that were cut off are cleaned up.
- The demo at arrhouse.app starts at the sign-in page, with posters moving by behind it. Either button leads in, without an account.

## 1.0.39

- Let posters from your own Radarr and Sonarr move by behind the sign-in page. Turn it on with **Library posters on the sign-in page** in Settings > Appearance. Anyone who opens your site can see them, so it's off until you do.
- A backup holds this choice too. One made with this version can't be restored in an older version.

## 1.0.38

- Turn off the "Welcome to" text on the sign-in page, under Settings > Appearance.
- Turn off the hint under the sign-in buttons there too, or write your own.
- A backup holds these choices too. One made with this version can't be restored in an older version.

## 1.0.37

- Many visitors who ask for the logo or the sign-in background at once hardly use memory anymore.
- Full-size photos of 50-megapixel phones also work as a background without JavaScript, when the file is under 3 MB.

## 1.0.36

- Pick your own background for the sign-in page, under Settings > Appearance. It is darkened and fades out behind the words, so any picture works, on a computer and on a phone.
- Appearance shows a preview of the sign-in page while you choose, and can open it at full size.
- A backup holds the background too. One made with this version can't be restored in an older version.

## 1.0.35

- In the demo, the page about versions looks and works like the real one. It asks nobody.
- Times look the same everywhere, such as 11:14 AM, without a second full stop after them.

## 1.0.34

- Installed as an app on a computer, the menu no longer shows the logo, because the window already has it in its title bar. The menu starts at the left there, with room for more of your apps. In a browser tab and on tablets the logo stays.
- When you signed in with Plex or Jellyfin and remove that connection, the question says that you'll be signed out too.

## 1.0.33

- Remove is now red and on the far right in Settings, away from Save and Test, and it asks "Are you sure?" first. This goes for connections, apps and the services of the streaming test.
- The Unraid guide says when to turn on "Host access to custom networks".

## 1.0.32

- Arrhouse is in Unraid's app store. The demo and the guides link to its page there.
- **Guides:** checked against the app and corrected. The one for Unraid now says which address and port to open. With Docker Compose, you use the ready-made image.
- **Fixed:** **Internet capacity** could show too much as available while Plex's settings couldn't be read. It keeps the last known limit now.

## 1.0.31

- **Internet capacity** shows admins what is used and what is really available to Plex. With OPNsense, other uploads at home only count when they leave less than Plex's own limit.
- The OPNsense form shows the upload limit from Plex's settings. When Plex has none, it suggests setting one. The speed you fill in is now called **ISP upload bandwidth**.
- When `ORIGIN` isn't a complete address, Arrhouse says what's wrong in its log when it starts.

## 1.0.30

- **Fixed:** the site could stop when a library manager who isn't an admin opened a title while Radarr or Sonarr gave an error. One failed question in the background no longer stops the site for everyone.
- **Library:** when Radarr or Sonarr has no folder for a new title, it says so.

## 1.0.29

- **Library:** its search now also finds movies and shows you don't have yet, and you add them right there. The separate page for adding is gone.
- **Library:** **Select** sits beside the filters, which leaves more room on a phone.
- **Library:** what you type while results are loading is no longer lost.
- **Fixed:** adding a show while Sonarr isn't connected could stop the site.

## 1.0.28

- **Nextcloud on Android:** opening it from Arrhouse no longer crashes the Nextcloud app when it wasn't running yet.
- **Internet capacity:** it fits on one line on the narrowest phones.

## 1.0.27

- **The whole home counts:** connect OPNsense under **Connections**, and the fuel gauge also counts everything else at home that uses your internet. It needs a key with one privilege, and the docs say how to make it (Features in detail > Capacity). Without OPNsense nothing changes.
- **Internet capacity:** that's the new name of the gauge. For admins, the speed of each stream that counts has the same colour. Press the gauge to check again right away.
- **Test setup:** the latest results come five at a time, with pages. You can also show 10, 25, 50 or 100.
- **Sign-in:** "Emergency code" is called **Local login** now, like the container setting, and says how to turn it on or off.

## 1.0.25

- **Streaming test:** it also says whether the Plex server itself is healthy. Admins see what's wrong under **Nerd stats**.
- **Fuel gauge:** Watching now and the streaming test show how much of your upload is left. It uses the internet upload speed from Plex's **Remote Access** settings.
- With ten or more streams, the number of people watching has more room on a phone.

## 1.0.24

- **The search box** and the icons beside it are easy to see on any picture, bright or dark.
- **Demo:** the big pictures are sharper.

## 1.0.23

- **A new look for Settings:** thin lines instead of grey boxes, and a picture at the top of each page. The menu is unchanged.
- **Recent changes** shows each day apart, with a label on every change and filters for requests, library, people, apps, connections and settings.
- **Backup:** drop a file anywhere in the frame to restore it, and turn automatic backups on or off with a switch.
- **App list:** pressing Enter in an app's name saves the app. It used to remove an app that had its own picture, or get the icon again.
- New pictures in Settings, the demo and the README.
- **Streaming test:** the result says whether the test ran directly from Plex or from this website.
- **Coming this week** shows all seven days on a computer, also those with nothing new. Today used to be missing when nothing was on.

## 1.0.22

- **Invite people to Plex or Jellyfin:** admins find it in **Settings > People**. Enter who it is and pick the libraries they get. No email server is needed.
    - With Plex, Plex itself sends the invite, and they accept it with their own Plex account.
    - Jellyfin has no invites, so Arrhouse makes their account and shows a first password once, for you to pass on. Arrhouse doesn't keep it.
- Smaller packages that Arrhouse is built with are updated.

## 1.0.21

- **Fixed: the streaming test didn't measure Plex behind some proxies.** When a proxy adds its own security header, the browser wasn't allowed to download from Plex. The test now uses pictures from Plex then, when that header allows them. Nothing has to change on the proxy.
- **Fixed: it could say Working without having checked.** With such a header, Plex was shown as working even when the browser couldn't try. If it can't check, it now says so.
- The response time is no longer about twice as long as it really is when Plex is measured.
- Admins see under **Nerd stats** why a test couldn't measure Plex.
- The tip for a better connection fits mobile data too.

## 1.0.20

- **Fixed: at home, the streaming test could give up on Plex too soon.** When your home's outside address doesn't work from inside, the test waited for that one first. Now it tries both at once.
- When a test can't measure Plex, the container's log says why, without names or addresses.
- **Less text:** the streaming test, **Test setup** and the other settings pages say what you need in a few words. The details are in the documentation.

## 1.0.19

- **Notifications about requests:** admins get one when a request waits for approval, and pressing it opens the request. The person who asked gets one when it's approved or declined, also when that happened in Seerr itself. Nobody is told twice, or about what they just did themselves, and a request that is approved right away stays quiet. **It's ready to watch** works as before. All of it goes to devices where someone turned notifications on.
- **Library filters take more than one choice:** pick **Missing** and **Not monitored** together to see titles that are both, or several qualities, genres and years to see any of them. The menus now look like the rest of the site.
- **Sort the Library by file size:** **Biggest files first** and **Smallest files first**. Titles without a file come last.
- **Fixed: Select all could select titles you didn't choose.** On a slow connection, pressing **Select all** and then switching between movies and TV shows, or changing a filter, could select other titles than the ones on the page. A late answer is now ignored, and the server refuses a change when the names don't fit the titles.
- When you change a filter while selecting titles, the ones it hides are no longer selected.
- The search box at the top is as wide on the page of a title as on the other pages.

## 1.0.18

- **The streaming test measures Plex itself:** the speed now comes from the connection to your Plex server, the way movies come in, and not from the way this site takes. So it's right behind Cloudflare too, with nothing to set up and no new address. Devices that can't reach Plex directly are still tested through this site, and the result says which way it was. With Jellyfin the test still goes through this site.
- **What the device can play:** the result says whether the browser can play 4K and HDR. **Nerd stats** lists the video and sound formats, the screen and the browser. Admins see it with each result in **Settings > Test setup**.
- **Send the test around the proxy** in **Test setup** is gone, because it isn't needed anymore. Older backups that have it can still be restored.
- **Watching now:** people who aren't admins no longer see what an episode is called, only the show, season and episode. With Jellyfin, a title that was just hidden from someone is gone there within 15 minutes, and one odd session no longer empties the list.

## 1.0.17

- **Watching now is for everyone:** each person who is signed in sees how many streams are playing, and can open the list with the title, time left, quality, app and bandwidth. It only holds titles from libraries they can see themselves.
- Only admins see who is watching, on which device, whether they are at home, their location and address. Those details aren't even sent to anyone else. Stopping a stream stays with admins too.
- The texts in **Settings > Test setup** say more clearly who can run the streaming test, and which way it goes.

## 1.0.16

- **Your requests** on Home: on a computer, **See all** is now a bright button right beside the heading, and the heading opens the list too.

## 1.0.15

- **Watching now:** the name of the person stands out, so you see at a glance who is watching.
- An import that hangs in Sonarr or Radarr shows up again in Activity after three hours, so you can still do something about it.

## 1.0.14

- **Alerts leave when you act:** press **Complete import**, **Get another release** or **Delete download** in Activity and the alert is gone at once, from the count and for the other admins too. If it didn't work, the alert comes back by itself and says why, as far as Sonarr or Radarr tells.
- An import that is still running stays out of the way, also when a big file takes long. Nobody can start the same one twice.
- **Far fewer questions to your apps:** with one Activity page open, Sonarr and Radarr get about 2 a minute each instead of 18, and more people looking doesn't make it more. Free disk space and library cleanup are read every five minutes.
- When an app doesn't answer, the site waits longer each time, up to two minutes.
- While nobody uses the site, it asks your media server and Seerr less often, and catches up when someone comes back.

## 1.0.13

- **Fewer false alarms in Activity:** when a download only waits because its release uses a longer or another name, it now says that it looks like the right one, with **Complete import** as the main button. A different year, episode or episode name, or another title with that same name, keeps the usual warning. Nothing is imported without your click.
- **Add it now** is now called **Complete import**, also in the **Manage** panel of a title, where it works right away.
- The public demo at [arrhouse.app](https://arrhouse.app) greets new visitors, and **Show me around** walks them past the main pages. The **Demo** button starts that tour again. It's only in the demo, not on your own site.
- **Check now** in **Settings > Version** says so when GitHub gives an odd answer, instead of showing an error page.

## 1.0.10

- **Clearer alerts in Activity:** a download that needs you now says why in plain words, and shows what came next to what was expected. **What Sonarr said** (or Radarr) shows the original message.
- **Get another release** deletes a download that waits for you, never uses that release again, and looks for a different one. **Delete download** only deletes it. Both ask first.
- The same alerts and buttons are in the **Manage** panel of a title.
- The **version** is at the bottom of the menu in **Settings**, for people who manage the site. It says **Update available** when a newer one is out, with what's new and how to update. The server asks GitHub for this once a day and sends nothing about your site. You can turn it off there.
- Downloads that are still being unpacked are no longer called damaged.
- Small fixes to the way the streaming test finds Plex.
- Backups made by this version can't be restored on an older one.

## 1.0.9

- The **streaming test** now checks Plex by itself when Plex is connected, with nothing to fill in. Its addresses come from Plex, so they stay right when your internet address changes.
- It says how a device reaches Plex: over the home network, over the internet, or only through Plex's slow relay. If it can't, the test says whether Plex itself is running.
- With Jellyfin, it uses the address in **Connections**.
- You can turn this off in **Settings > Test setup**, or add another address for Plex there.
- A service that doesn't answer no longer holds up the test.
- Backups made by this version can't be restored on an older one.

## 1.0.8

- **Requests** opens inside **Settings**, with the list of settings next to it, like the other pages there. Links to it still work.

## 1.0.7

- **Streaming test:** everyone can see in about 15 seconds how well movies should play on their device, from Potato to Superb. It's in **Settings**, runs in the browser, and has the numbers under **Nerd stats**.
- Admins choose which services it checks, such as Plex, in **Settings > Test setup**. People only see their names. The latest results are there too.
- Someone who reports a problem with playing or the picture gets a link to the test.
- Backups made by this version can't be restored on an older one.

Fixes for sites that do HTTPS themselves, without a reverse proxy:

- A Jellyfin account that may only be used at home could sign in from somewhere else in some setups, such as an `ORIGIN` with a port. If your site is on the internet that way, please update.
- Visitors can't make up another address anymore to get around the limit on sign-in attempts.
- The container stops quickly, also when a connection was left half open.
- When a certificate file is cut off, the log says so once, and the self-signed one steps in if `SELF_SIGNED` is on.

## 1.0.5

- The site now runs on port `80` in the container, made for a reverse proxy such as SWAG. **You don't have to change anything:** port `3000` still answers too, so your port mapping and proxy keep working.
- Without a reverse proxy, the site can do HTTPS itself, on port `443`. Set `CERT_DIR` to a folder with your certificate, or `SELF_SIGNED` to `true`. See [HTTPS without a reverse proxy](https://github.com/McGeaverBeaver/Arrhouse/blob/main/docs/configuration.md#https-without-a-reverse-proxy).
- The README has a complete site file for SWAG.

## 1.0.4

- **Settings > Appearance** has the line on the sign-in page, under the welcome. Write your own, or turn it off.

## 1.0.3

- Once the setup is finished, nobody can open its page anymore, admins included. The page that says your site is ready shows once, right after finishing.

## 1.0.2

- Apps that the setup finds, and Sonarr and Radarr from Seerr, are now saved with an IP address on your home network when they answer there. A name stays when it uses HTTPS or is the only address that works.
- To switch apps you already connected, open **Settings > Connections**, then **Use IP addresses instead of names**. You don't need to enter the keys again.

## 1.0.1

- The setup screens now look right on wide windows. In 1.0.0, windows wider than about 1900 pixels squeezed the text into a narrow column.

## 1.0.0

- The first public version.
