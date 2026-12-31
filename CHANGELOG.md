# Changelog

Older release notes, newest first. The latest release's notes stay in the README.

## What's new in 0.38.0: anime and rolls on the phone

- The phone remote has an **Anime** tab (once AniList is connected on the PC): Watching, Plan to watch, Paused and Completed, with episodes watched and left, and when the next one airs (shows airing today come first). Find a show or genre with the search box.
- **Watch on PC** opens the show on your first watch site on the PC; **On phone** opens it on the phone. **+1** and **−1** move your episode count on AniList (the last episode marks it completed), and the Anime page on the PC updates.
- **Roll an anime** picks from your Plan to watch list (or Watching, if that is empty) and shows it at the top, with **Again** for another. **Spin on the PC** starts the full spinning reel on your PC screen.
- The Library tab has **Roll a game** (from your installed games, or from your search) and **Spin on the PC** for the games' reel.

## What's new in 0.37.1: phone remote fixes

- Fixed: on the phone remote, **Music & sound** filled the whole screen with only the play buttons, and the page stopped updating. The Arcade controller (0.34.0) shared a name with the music buttons; they are separate now.
- **Sliders** (volumes, chat mix, trackpad speed): touch anywhere on the bar and drag, instead of having to catch the small knob. The bar is easier to hit, and the page waits until you let go before it refreshes, so a slider never jumps out from under your finger.

## What's new in 0.37.0: Two monitors

Settings, **Two monitors**, then **Arrange my monitors**. Crimson Vault arranges your screens:
- **Apps you pick** (Discord to start with; Spotify, OBS, Chrome, Edge, Firefox, Steam, Teams one click away, or any program by name) open on the monitor and the part of it you choose: all of it, a half, a third or two thirds, top or bottom. New windows are placed as they open; after that you can move them yourself.
- **The Vault itself** can stay on the monitor you want (or wherever you leave it).
- **A second Vault screen** fills the space you give it, for example the right third of your left monitor next to Discord: the guide, pinned open, with your Discord call, friends, alerts, music and quick actions. Pages, game details and Settings open in the main window.
- A **picture of your monitors** shows what goes where, and **Arrange now** puts everything in place. It rearranges by itself when a monitor is connected or removed.
- The default: Discord on the left two thirds of your left monitor, the side screen on the right third, the Vault where you keep it.
- Windows does not let one app hold another's window safely, so the Vault places them side by side instead. Apps running as administrator cannot be moved, and games choose their own monitor.

## What's new in 0.36.0: cleaner Anime, Manga and Statistics

**Advanced search on the Anime and Manga pages**, laid out like a reading site's browse page:
- One bar: a search box for your list, then buttons for **Genres**, **Tags**, **Format** (Anime) or **Type** (Manga: manga, manhwa, manhua, light novel), **Year** (Anime) and **Sort**. Each opens a small panel.
- In Genres and Tags, click once to **include** (green), twice to **leave out** (red), a third time to clear, and choose **Match all** or **Match any**. Long tag lists have their own search box.
- What is on shows under the bar as chips you can remove one by one, with the number of results and **Clear all**.
- The panel stays open while the results update behind it.

**Less clutter**
- Anime: the two rows of genre and tag chips and the stats strip are gone (your numbers are in Statistics), and **Surprise me** is a button that opens its panel when you want it.
- Manga: **Go to site** and **Add series** are buttons in the header; the AniList search only shows when you add a series.
- Clicking a genre on a show's details now filters by that genre.

**Statistics in tabs**: **Overview** (totals, your year, the daily chart, when you play and your week), **Games** (records, all time numbers, most played, launchers, closest to 100%, Remote Play), **Anime** and **Music**. Cards that load later land in the right tab too.

## What's new in 0.35.1: 52 improvements (0.35.0 and 0.35.1)

**Manga reader**
1. Remembers the page you were on for each series: Read becomes **Continue** and opens that page.
2. A **Pick up** banner on the Manga page for the series you read last.
3. Remembers the zoom you like on each site.
4. Zoom buttons in the reader bar (−, the current %, +).
5. **Mute** the page (for sites that autoplay sound).
6. **Copy the link** to the page you are on.
7. F5 or Ctrl+R reloads the page.
8. A thin loading bar while a page loads.
9. Double click the series name in the reader bar to open it on AniList.
10. Ctrl+M shows or hides the reader from anywhere.

**Manga page**
11. Sort your list: recently updated, A to Z, most read, fewest chapters left, your score.
12. Each card shows how many chapters are left.
13. / jumps to the search box; Escape clears it and closes the results.

**Statistics**
14. Click any day (calendar or daily chart) for everything you did: time played, watched, listened and read, and every game with its sessions, start time and PC.
15. The hover details name the game you played most that day.
16. **Copy summary** copies a short line about the range to paste anywhere.
17. Keys 1 to 4 switch between 7 days, 30 days, 90 days and a year.
18. Your week (the recap) also shows anime, music and reading time.
19. A missing anime cover falls back to its initial.

**Home, Arcade, Library**
20. Your activity streak beside today's play time.
21. The clock shows the full date when you hover it.
22. Arcade: **Random game**.
23. Arcade: sort by our order, played last, or A to Z.
24. A search with no matches offers **Search the Store** for it.

**Toasts and What's new**
25. Click a toast to close it.
26. Toasts can carry a button (like **Show** for a saved file).
27. Toasts are read aloud by screen readers.
28. What's new has a search box to find any change in any release.

**Your data and Sync**
29. Settings, **Your data**: your library backups (daily and before each update) with **Restore**, which keeps a copy of how things are now so it can be undone.
30. **Clear the reader** signs you out of every site in the manga reader.
31. Sync runs right away when the PC wakes from sleep.
32. Sync runs right away when the connection comes back.
33. Each paired PC shows how many library changes came in.
34. Click the pairing code to copy it; its minutes count down live.
35. Saving a transfer file offers **Show** to open its folder.

**Quality and accessibility**
36. Errors nobody caught are written to the log instead of being lost.
37. Every icon only button has a name for screen readers.
38. A clear focus outline for keyboard users.
39. Wave and Fusion backgrounds stop moving while the window is in the background, saving power.
40. The phone remote's mouse and keyboard are capped at 120 inputs a second, so a bad connection cannot flood the PC.

**Phone remote**
41. A refresh button in the header.
42. A banner when the connection to the PC is lost, and it reconnects by itself.
43. A clear button in the search box.
44. Enter closes the keyboard after a search.
45. Opens on the tab you used last.
46. A scroll strip on the right edge of the trackpad.
47. Reverse scroll, remembered.
48. Arcade: **Random game**.
49. Gentle haptics on launches, music controls, chapter buttons and Arcade picks.
50. Two finger scrolling on the trackpad follows Reverse scroll too.
51. Arcade **Random game** never picks the game you just played.
52. Ctrl+Shift+S syncs with your other PCs right away.

## What's new in 0.34.0: the Arcade from your phone

- The phone remote has an **Arcade** tab with every game and your best score. Tap one and it opens on your PC (the window comes to the front), and your phone turns into its **controller**: a D pad, A, B, X, Y, Back and Menu.
- It works like a real controller in every game: hold a direction to keep moving, use two fingers at once, and slide a finger from one button to the next. The phone buzzes softly on each press. Turn it sideways for the most room.
- **Quit game** closes the game on the PC; **Done** just puts the controller away. If the phone loses its connection, every button is let go so nothing gets stuck.

## What's new in 0.33.0: Sync between your PCs

Link this PC to your others (your laptop, say) under **Settings, Sync**. There is no server and no password: a profile name, and PCs paired once with a code.

- **Pairing**: turn on Sync on both PCs. On one, press **Show a pairing code**; on the other, type that PC's address (its Tailscale address, 100.x.x.x, or its home network address) and the code. The code works once, for 10 minutes.
- **What syncs**: play history and statistics, music history, anime and manga history (with genres and tags), favorites, custom names, notes, ratings, hidden games, status, categories, and your preferences (theme, accent, key binds, reading and watch sites).
- **What never syncs**: sign ins and keys (Xbox, Steam, Epic, Ubisoft, Discord, AniList, API keys), install folders and drives, and per PC things like zoom and the reader's width.
- **How**: while both PCs are on and can reach each other over your home network or Tailscale, they sync every 5 minutes (and right after pairing; **Sync now** any time). It never goes over the open internet; the PC only answers private and Tailscale addresses, with a separate key for each paired PC (kept encrypted).
- **Nothing counted twice**: each PC's own history is kept under that PC, and Statistics adds them up. Library edits and preferences go by newest change wins. Games match by what they are (the same Steam game on both), so a game installed on only one PC still keeps its notes and history.
- **Send everything** pushes all of it to a paired PC now, your preferences included. **Save transfer file** and **Import a file** do a one time transfer for a PC that cannot reach this one (the file holds no sign ins or keys).
- A small **sync light** in the top bar shows when your PCs last synced (amber when they cannot reach each other).

## What's new in 0.32.5: genres and tags on the Anime page

- Under the tabs on the Anime page, **Genres** and **Tags** list every one in the tab you are on, with how many shows have it, so you can see what is there at a glance. Click one (like Isekai) to show only those; click it again, or Clear filter, to go back. The most common 18 tags show first, with All tags for the rest.
- The search box finds tags as well as titles and genres.
- A list saved before tags existed is fetched again once, so the tags fill in.

## What's new in 0.32.4: themes in the guide

- The guide follows your theme, both inside the app and over games. **Tiles**: a squared, frosted slab with an accent strip on top and white focus rings. **Wave**: a rounded pane of blue glass with light, airy type. **Fusion**: your last game's art glows through the glass. **Blueprint**: a grid paper sheet with corner marks and plan style labels. **Classic** stays as it was.
- Changing the theme or accent color in the app updates the guide over games right away.

## What's new in 0.32.3: the reader lines up

- Fixed: with the app zoomed (Ctrl and + or -, or Settings, Zoom), the manga reader's page sat off to the side of its panel, and the Xbox Remote Play stream could too. Both now line up at every zoom level and follow zoom changes right away.
- The reader's page fills its panel edge to edge, under the reader bar.

## What's new in 0.32.2: themes, a docked reader and every release note

**Themes** (Settings, Look, or the guide). Each changes the shape and feel of the whole app; your accent color works with all of them.
- **Classic**: the original. Deep black, soft glow, rounded cards.
- **Tiles**: square tiles, a frosted top bar and a bright white focus ring that is easy to follow from the couch.
- **Wave**: a slow tide of light on deep blue, glass panels and airy type. Chosen cards rise toward you.
- **Fusion**: the best of both. The last game you played glows, blurred, behind everything, with crisp tiles and a sharp ring on top.
- **Blueprint**: your vault as a technical drawing. Grid paper, measured lines, corner marks and plan style labels.
- New accent colors: **Emerald, Violet, Azure, Pink and Gold**, next to the reds.

**Manga**
- The reader is now a **panel on the right** of the window, a quarter of it to start. Drag its edge to resize (double click resets), and it stays while you use the rest of the app. **Hide** tucks it away and a small pill brings it back.
- **Go to**: buttons for each of your reading sites open the site itself, to browse and sign in there. Also on the Manga page when AniList is not connected.
- **Save my chapter to AniList** (Reading sites) can be turned off, for sites that update AniList on their own.

**What's new**
- Lists **every release, newest first**, with the full notes from GitHub (the short built in notes when offline). Updates you skipped are marked and open, so nothing is missed. Open it any time from Settings, App, Release notes.

## What's new in 0.32.1: reading inside the app

- Read now opens the series **inside the main window**, on the Manga page, instead of a separate window. A reader bar on top has back and forward, reload, the series and the chapter you are on, buttons to mark a chapter read, full screen (F11), open the page in your browser, pop it out into its own window, and close.
- **Your list** takes you back to the Manga page while the page you were reading stays open; **Continue reading** brings it back where you were, and so does coming back to the Manga page from anywhere else.
- Under **Reading sites, Read opens**, choose Inside Crimson Vault (the default), Its own window, or My browser. Shift+click Read uses your browser for that one time.
- Opening a series from the phone remote opens it inside the app and brings the window to the front.

## What's new in 0.32.0: Manga, manhwa and manhua

- A **Manga** page (in the menu, the hub and the guide) with your AniList reading list: Reading, Plan to read, Completed, Paused and Dropped. Filter by type (manga, manhwa, manhua, light novel) and by any genre or tag, and search AniList to add a series.
- **Read** opens the series where you read it, and the arrow beside it lists every other place. Official readers come first when AniList links the exact page: WEBTOON, MANGA Plus, VIZ, Tapas, K MANGA, Tappytoon, BOOK☆WALKER and Kindle. Under **Reading sites** you can reorder them or add **your own link**, with {title} for a search or without it to open a fixed page.
- It opens in Crimson Vault's **reader window** (Alt+Left and Alt+Right go back and forward, F11 is full screen; pop ups are blocked). After 90 seconds on a chapter past your progress, the chapter is saved to AniList. Prefer your browser? Turn the reader off, or Shift+click Read.
- **+1 and −1** chapter buttons when you are signed in to AniList.
- The **phone remote** has a Reading tab: open a series in the reader on your PC, open it on your phone, or move the chapter count.
- **Statistics** counts reading time too, in the totals, the calendar, the daily chart and the hover details.

## What's new in 0.31.0: Statistics for games, anime and music, and settings that stay

**Statistics**
- Hover any day, in the year calendar or the daily chart, for its date and the time you played, watched anime and listened to music (and how many episodes).
- A range switch (7 days, 30 days, 90 days, year) with totals for each and the change from the period before.
- A year calendar you can switch between all, games, anime and music.
- A daily chart with games, anime and music stacked.
- Streaks: days in a row and your best.
- When you play, by hour of the day, and your average week.
- Records: biggest day, longest session, average session, new games this month and your backlog of installed games never played.
- An Anime section: hours, episodes, top genre and tag, hours by genre, and your shows. Sort them by most watched, recently watched, episodes, your score, newest or A to Z, and filter by any genre or tag (like Isekai). With AniList connected, your list is included.
- Top albums in Music, and Export CSV for every day's totals.

**Your data survives updates**
- If an update had to force Crimson Vault closed, it could lose your sign ins (the key that unlocks them) and your preferences, like key binds. Now Crimson Vault saves and flushes everything before installing, keeps a copy of the sign in key, mirrors your preferences to a file, and keeps dated backups of your library. Anything lost is put back on the next start.
- A damaged library.json is restored from the newest backup instead of starting empty, and a sign in that cannot be unlocked is kept, not erased.

## What's new in 0.30.4: more accurate lyrics

- Timed lyrics follow the song's exact position, to the hundredth of a second, instead of a rounded one that could lag up to a second. Small differences are smoothed so lines never jump back and forth.
- Lyrics match the right song more often: the title, artist and length must all agree, the closest length wins, and covers, karaoke and live versions are skipped. Songs with several artists, "(feat. ...)" or a differently named album (like a deluxe edition) are found more often, and timed lyrics are preferred over plain ones.

## What's new in 0.30.3: gentler Ubisoft hours

- If reading your Ubisoft games activity page fails, Crimson Vault now waits a day before trying again on its own. Before, it retried on every library rescan, which could load the page many times an hour. If Ubisoft signs you out, it stops until you sign in again in Settings.

## What's new in 0.30.2: Discord out of the box

- Rich Presence for games, music and anime now has built in Discord Application IDs, so it works without creating a Discord application. An ID you paste in Settings, Discord still takes over.

## What's new in 0.30.1: covers on your phone

- The phone remote's Music tab and mini player now show the cover for every song. Songs whose player gives no cover (Crimson Vault looks those up on iTunes) only showed the title before. The PC downloads that cover and hands it to the phone, so your phone never contacts Apple itself.

## What's new in 0.30.0: mouse and keyboard from your phone

- The phone remote has a **Mouse** tab: a trackpad (drag to move, tap to click, two fingers to scroll or tap for right click, hold then drag to select or move things), Left and Right click buttons and a speed slider.
- A keyboard box that types on your PC as you type, plus keys for Enter, Backspace, Esc, Tab, Start, arrows, Alt+Tab, Copy, Paste, F11, Alt+F4 and Show desktop.
- Off by default. Turn on **Mouse and keyboard** under Phone remote in Settings. It works with the controller guide switched off too.

## What's new in 0.29.0: sound from your phone

- **Music & sound** on the phone remote. Under the player: a slider and mute button for every SteelSeries Sonar channel (Master, Game, Chat, Media, Aux, Mic), the chat mix slider, and in Streamer mode a switch between your mix and the stream mix. It refreshes every few seconds, but never while you are dragging a slider.
- **Windows volume** up, down and mute buttons, which work like the volume keys on a keyboard and need no Sonar. They use the controller helper, so keep "Controller opens the guide" on in Settings.

## What's new in 0.28.0: the phone remote, anywhere, with music

- **Music on your phone.** A new Music tab shows what your PC is playing (Apple Music, Spotify or a browser) with the cover, a progress bar, and previous, play or pause, and next. The Library tab gets a mini player with play and skip at the top.
- **Away from home.** Settings, Phone remote, **Away from home (Tailscale)** lets the remote work on mobile data or any network. Install Tailscale (free) on the PC and your phone, sign in to the same account on both, turn the switch on, and scan the second QR code. Only your own signed in devices can reach it, the pairing code is still required, and nothing is opened to the open internet or your router.

## What's new in 0.27.0: Save and Clear always in view

- **Settings:** the Save bar is pinned to the bottom of the window, so Save and Undo changes are always in reach no matter how far you scroll. The moment you change something it pops up and lights up, Discord style, with "You have unsaved changes". Ctrl+S still saves, and leaving Settings still saves for you.
- **Alerts in the guide:** the alert count and **Clear all** (or Clear for the filter you picked) are pinned at the top of the list instead of below it.

## What's new in 0.26.0: Discord remembers what you are into

- **Anime in your browser.** When one of your watch sites (Anime page, Watch sites, including any you added yourself) plays in Opera, Chrome, Edge, Firefox, Brave or Vivaldi, Discord shows **Watching** with the show, the episode (and how many it has), its AniList cover, how many episodes you watched today, and a View on AniList button. The show and episode come from the titles Windows already shows for the video and the browser window; page contents and history are never read. An episode counts after 5 minutes, and the **last 3** are saved.
- **Music, Spotify style.** While a song plays your status says which play it is ("4th play"), how many songs from the album you have heard, and (with the artist's picture) your total plays of that artist. Albums are now tracked too.
- **Games** show hours played and which session this week it is.
- **Recent activity when idle.** With nothing playing, your status rotates every 30 seconds through the last episodes you watched, your song and top artist on repeat this month, and your last game, so your profile shows what you have been into, not just what is on right now. Turn it off in Settings.
- **Optional third Discord app for anime.** Discord shows the app's name after "Watching", so make one named Anime and paste its ID in Settings, Connections. Without it, anime uses the music app while no song plays.

## What's new in 0.25.0: a sharper capture card

- **Sharpen** slider in the capture window (on at 40 by default, 0 turns it off). Cheap capture cards soften edges; this redraws each frame on your graphics card with contrast adaptive sharpening, which sharpens soft detail more than edges that are already crisp, so text gets crisper without halos. It waits for each new frame from the card, so it adds no delay.
- **Pixel exact** (button or N) shows the picture at its real size, every capture pixel on one screen pixel. Without it, Windows display scaling (125%, 150%) still stretches a "full size" picture slightly.
- **1080p 30 sharpest:** some capture cards send 1080p 60 compressed but 1080p 30 uncompressed. Try it to compare.
- The capture picture is never rescaled by Crimson Vault before it reaches the screen.

## What's new in 0.24.0: capture card

- **Play through a capture card.** On the Xbox Remote Play page, **Capture card** (also under Other ways, and on the start screen) opens a window showing whatever is plugged into your USB HDMI capture card: an Xbox, PlayStation, Switch or anything with HDMI. Unlike Remote Play, the picture comes straight over the cable, so there is almost no delay and no internet needed.
- **Sets itself up.** It finds the capture card (not your webcam) and its sound by themselves, and remembers your pick. Choose 1080p 60, 1440p 60, 4K 30 or 4K 60, set the volume or mute, and go full screen with F11 or a double click. The controls and pointer hide while you play.
- **Clear messages** when the card is busy in another app (like OBS), unplugged, or blocked by Windows camera privacy settings, with what to do about each.
- **Counts as Remote Play time** on the Stats page.
- Most 4K capture cards pass 4K through to a TV but send the PC 1080p 60 or 4K 30. If 4K 60 falls back, that is the card's limit.

## What's new in 0.23.0: Remote Play on Stats

- **Xbox Remote Play is tracked.** Streaming inside Crimson Vault or in its own Remote Play window counts as a session, from when the stream opens to when it closes. Sessions under a minute (a misclick, a failed connect) are left out.
- **Stats page** gains an Xbox Remote Play section: total time streamed, sessions, this week, longest and average session, a 14 day bar chart, and the games you streamed most (from what your console reports, when Xbox is signed in).
- Remote Play started through the separate Xbox app is not counted, since Crimson Vault cannot see that app's stream.

## What's new in 0.22.1

- **Fixed:** many Store pictures were blank. Newer Steam games keep their pictures at addresses with a unique code in them, so the Store now uses the addresses Steam gives with each game, and falls back to the game's first letter if a picture still fails.
- **Store tile** on the home screen.
- Steam Deck, Steam Frame and other hardware no longer appear in the game rows.

## What's new in 0.22.0: the Store

- **A Store page** in the sidebar (and the guide). Browse On sale, Top sellers, New releases and Coming soon, or search any game on Steam, owned or not. Every card shows the Steam price and discount.
- **Open any game** for its description, release date, developer, publisher, genre, Metacritic score and screenshots, its Steam price, and (with your GG.deals key) the lowest official store and keyshop prices, with **Loaded**, **Instant Gaming** and **All offers** buttons.
- **Already own it?** The card says Owned, and the game page opens your copy in the library.
- Steam prices use the country of your GG.deals region in Settings, so both price columns share a currency.

## What's new in 0.21.0: where to buy

- **Prices on every game page.** With a free GG.deals key (Settings, Connections, GG.deals), each game shows the lowest price right now in official stores and in keyshops, plus the lowest ever for each. When keyshops are cheaper, that side lights up green. **All offers** opens the game on GG.deals with every store listed.
- **Loaded and Instant Gaming buttons** on every game page open that store's search for the game in your browser. They work with or without a key.
- Keyshops resell keys from distributors rather than the publisher, so the page reminds you to check the region and platform before buying.
- Prices need a Steam version of the game to look up, and GG.deals allows 100 lookups a minute, so they load one game at a time and are kept for 6 hours.

## What's new in 0.20.0: the guide, refit

- **The guide looks the part now.** Smoked glass with one crimson light along its opening edge, a bigger clock, calmer unified cards, a glossy sheen on the playing game's cover, a tiny live equalizer beside the song, pulsing speaking rings in the call card, and proper focus outlines everywhere for the controller. Reduce motion in Quick settings stills all of it.
- **Songs on repeat count every play.** The listening history used to count a looped song once.
- **Pairs with cards deep link.** The phone remote and lyrics cards open Settings at the exact section and flash it.
- **Call card:** a missed "stopped talking" event can no longer leave a green ring stuck.
- **Housekeeping:** old release notes live in [CHANGELOG.md](CHANGELOG.md) now, the empty Music section on Stats explains how it fills up, the diagnostics line reads like words, and settings left behind by the removed Discord tab are cleaned up.

## What's new in 0.19.1

- **Fixed:** Connect voice failed with "Missing redirect_uri in request". The sign in exchange now sends Discord's required redirect address. One portal step goes with it: in your Discord application, under OAuth2, Redirects, add `http://127.0.0.1`, press Save Changes, then press Connect voice again.

## What's new in 0.19.0: the Discord tab becomes the call card

- **The Discord tab is gone.** It was a whole copy of Discord's web app living inside Crimson Vault: heavy, needing its own sign in, and redundant next to the real Discord app. Removing it frees memory and one more background web view.
- **Your call, in the guide.** In its place, the guide Home now shows the voice call you are in, read from the Discord desktop app itself: channel name, who is in it with avatars, a green ring around whoever is talking, and working Mute, Deafen and Leave buttons. It also works in the overlay, so you can mute Discord from inside a game.
- **One time setup:** Settings, Connections, Rich Presence now has a client secret field and a Connect voice button. Press it and Discord itself shows an Allow popup once. The approval is stored encrypted on this PC.
- The Pairs with card for Discord now opens the Discord app.

## What's new in 0.18.7: guide and settings polish

- **Downloads in the guide** only appear while bytes are actually moving. Paused, queued and abandoned installs used to sit there forever.
- **Friend profiles open over the guide** and the guide stays put. This also fixes the overlay: clicking a friend used to hide the overlay with the profile stranded inside it.
- **Pairs with** on the Launchers page: SteelSeries Sonar, Apple Music and Spotify, Discord, AniList, Xbox console, the phone remote and LRCLIB lyrics, each with where to open or set it up.
- **Alerts:** every alert has an x to dismiss just that one, and Clear only clears the kind you filtered to.
- **Settings search** (after looking at how Steam, Discord and the usual settings design guides do it): matches are highlighted and counted, the section list narrows to sections with matches, Enter jumps to the first one, Escape clears the search, and Ctrl+F or / search settings while you are on the page.

## What's new in 0.18.6

- **Fixed:** the full screen music view froze on the song it opened with; the sidebar kept up but the big view did not. Title, cover art, background colors and lyrics now follow every song change.

## What's new in 0.18.5: Discord presence everywhere, and your music

- **Music on Discord, like Spotify.** The song you are listening to shows on your profile as "Listening to", with the album art and a progress bar, separately from (and at the same time as) the game you are playing. It uses a second Discord application made just for music, so name that one something like "Music". Choose While music plays, Only in Now Playing, or Off in Settings.
- **Your music.** Crimson Vault now keeps a listening history on this PC only: a song counts after 30 seconds. The Stats page shows your top artists, top songs, play counts, time listening and what is on repeat this month.
- **Presence for everything else.** The Arcade (with the mini game's name), Xbox console play, Remote Play streaming, Surprise me rolls, and the page you are browsing (only if "Show when browsing" is on). A "Get Crimson Vault" button can show on your status; turn it off in Settings.
- **Guide:** Roll a game and Roll an anime from Home, an On Xbox card when a console session is live, click the music bar to jump, filter Alerts by kind, the clock ticks, friends show how long they have been in a game, and the guide reopens on the tab you used last.
- **Quick settings** gains lyrics and Discord toggles.
- Set up: make two applications at discord.com/developers/applications (one named Crimson Vault, one named Music), paste both IDs in Settings, Connections, Rich Presence.

## What's new in 0.18.4: privacy and trust

- **Lyrics are opt in.** Off by default. The first time you press Lyrics, the app explains that they come from LRCLIB (a free community database, not Apple Music or Spotify) and asks before turning them on. There is also a toggle in Settings.
- **Secrets encrypted.** API keys and sign ins in library.json are now encrypted with Windows' protection for your user account. Another Windows user, or a copy of the file, cannot read them. The settings backup still never includes them.
- **Hardened exe.** The built app refuses Node.js code injection (ELECTRON_RUN_AS_NODE, NODE_OPTIONS, debugger flags), encrypts its cookies, and only loads its own packaged code. The main window now runs sandboxed, never navigates away, and camera, microphone and screen capture are blocked for the app's own pages.
- **PRIVACY.md and TERMS.md** spell out what the app reads, stores and sends, what it never does, and that it is not affiliated with any of the services it connects to.
- **MIT license** added to the repo.

## What's new in 0.18.3: the guide from anywhere, for real

- **Controller opens the guide anywhere.** Press the Xbox button, or View + Menu together, with Crimson Vault minimized or in the tray, even on an empty desktop. Pick which in Settings. Crimson Vault reads the controller itself through XInput (built into Windows), so it works without focus, and the controller drives the overlay the same way it drives the app (B closes it).
- **Fixed:** the overlay could close the instant it opened, because Windows sent a focus loss while it was still appearing.
- **Open the guide** from the tray icon's menu.
- If another app already uses the guide shortcut, Crimson Vault says so instead of failing quietly.
- If the Xbox button also opens Xbox Game Bar, turn that off in Windows Settings, Gaming, Game Bar, or use View + Menu.

## What's new in 0.18.2: Sound tab and the guide from anywhere

- **Sound tab in the guide.** Every Sonar channel (Master, Game, Chat, Media, Aux, Mic) with a slider, 5% steps and mute, plus chat mix and Classic or Streamer mode. Updates every 2 seconds while the tab is open. Big mixer opens the full one.
- **The guide while minimized.** Press **Ctrl+Alt+G** anywhere and the guide slides in over whatever you are doing, even with Crimson Vault minimized or in the tray. Click outside it or press Escape to put it away. Picking a page or a game opens the full app; starting a game or changing music and sound stays in the overlay. Change or turn off the shortcut in Settings.
- Games in exclusive full screen draw over everything, so use borderless or windowed to see the overlay.

## What's new in 0.18.1: SteelSeries Sonar

A Sound mixer for SteelSeries Sonar (part of SteelSeries GG). Open it from Now Playing (the sliders button, or S), the Home music card, the guide's Music tab, or Ctrl+K "Sound mixer".

- **Every Sonar channel:** Master, Game, Chat, Media, Aux and Mic, each with a volume slider and a mute button.
- **Chat mix:** the game and chat balance dial (double click to center).
- **Classic or Streamer mode:** switch between them, and in Streamer mode choose Your mix or Stream mix.
- **Live:** changes made in GG or with a headset dial show up within two seconds.
- **Nothing to set up:** Crimson Vault finds Sonar on its own through GG. Everything stays on this PC. If GG is closed or Sonar is off, the mixer says so.

Sonar's control routes are not officially documented by SteelSeries; Crimson Vault uses the same ones as the open source SteelSeries-NET-API and steelseries-sonar-py projects, so a big GG update could change them.

## What's new in 0.18.0: Now Playing

A full screen view of what is playing in Apple Music, Spotify or any player Windows knows about. Open it with **M**, the expand button on the music cards, a click on the cover, or Now Playing in the guide's Music tab.

- **Lyrics that follow the song:** timed lyrics from LRCLIB (a free public lyrics database), looked up while the song plays. The current line is large and bright and fills in word by word as it is sung, the next line waits below, and the view scrolls by itself. Click any line to jump to it. If the words run early or late, nudge them by half a second (remembered per song). Untimed lyrics scroll gently with the song, and instrumentals say so.
- **Art from the album and the artist:** the cover in high resolution (Apple's public iTunes search), and the artist's photo fading in behind the lyrics (Deezer's public search). Album, year and genre under the title.
- **Colors from the cover:** the whole screen takes its colors from the album art, with drifting light, floating specks that rise faster while music plays, and a soft pulse on every new line.
- **Touches:** the cover tilts a little with the mouse and breathes while playing, the controls fade when the mouse rests, a progress bar you can click to jump, and full screen with F.
- **Keys:** Space play or pause, N next, P previous, Left and Right jump 5 seconds, L lyrics on or off, F full screen, Esc close.
- **Small cards:** the sidebar and Home music cards show the line being sung right now.
- **Spotify:** turn on "Spotify and other music apps too" in Settings, Connections.

## What's new in 0.17.3

- **Zoom inside Xbox Remote Play:** Ctrl and + (or =) zoom in, Ctrl and - zoom out, Ctrl+0 resets. Zooming in used to need Shift there.

## What's new in 0.17.2

- **Background programs no longer count as playing:** a game now only counts while one of its programs has a window open. Some games, Roblox above all, leave a process running in the background after you close them, which used to show as Playing now and add hours. Each game's details have a "Counts as playing" switch: Automatic (the default), Only with its window open, or Any of its programs. Microsoft Store and Xbox app games keep the old way automatically, because their windows belong to a Windows helper.

## What's new in 0.17.0: a hundred improvements

**Anime (21)**
1. Watch sites: your own list of sites, in order (Settings, Connections, AniList).
2. Exact pages when AniList links the show on that site.
3. Built in searches for Crunchyroll, HIDIVE, Netflix, Hulu, Prime Video, Disney+, Max, YouTube, Tubi and RetroCrush.
4. Any other site works through a web search limited to that site that opens the first result.
5. Your own search link per site, with {title}.
6. Search by the English or the Japanese title.
7. Watch on button with a menu of every other site.
8. Where to watch shows which links are exact pages and which are searches.
9. Undo after +1 episode.
10. + and - keys change episodes on the focused card.
11. W opens your first watch site for the focused card.
12. Genres in the details are clickable and filter your list.
13. Stats strip: completed, episodes, days watched, mean score, top genre.
14. Next episodes say Today, Tomorrow or the weekday, with the time.
15. Sort by shortest left.
16. Rewatching badge with how many times.
17. Copy title in the right click menu.
18. / or Ctrl+F jumps to the anime search.
19. The header says when the list was last updated.
20. Your list is kept on disk, so the page opens instantly and works offline.
21. When AniList is busy, Crimson Vault waits and tries again.

**Library and details (17)**
22. Copy name. 23. Copy folder path. 24. Reset a renamed game. 25. Find guides online. 26. Steam store page (all in the right click menu).
27. Play something random from a category.
28. Details say where the game ranks among your most played.
29. Sessions, 30. longest session, 31. this week and 32. time on Xbox in the details.
33. Achievement filter: all, unlocked, locked. 34. Newest unlocks first.
35. [ and ] move to the previous and next game. 36. Enter plays.
37. Hover a card for hours and when you last played. 38. Middle click a card to play.

**Keyboard and window (12)**
39. F2 renames. 40. Delete hides (with undo). 41. Ctrl+D favorites. 42. Ctrl+1 to 9 for the main pages. 43. Ctrl+, opens Settings. 44. Alt+Left goes back. 45. The mouse back button goes back.
46. Ctrl and + / - / 0 zoom. 47. Zoom is remembered and has a setting.
48. ? shows every shortcut. 49. The window title follows the page. 50. The window reopens at the size and place you left it, maximized too.

**Toasts, Home, guide and search (10)**
51. Hovering a toast keeps it. 52. Toasts can be clicked.
53. Home shows what you played today. 54. Click the clock for 24 hour time. 55. Favorite friends first on Home. 56. How many more friends are online.
57. The guide shows your next anime episode.
58. Ctrl+K finds Settings sections, 59. your anime and 60. the shortcut list.

**Deals and news (5)**
61. Read news posts dim. 62. Mark a free game as claimed to hide it. 63. Copy a free game's link. 64. Right click a wishlist deal to search its price history. 65. News shows how many posts are new.

**Statistics (5)**
66. Play streak and your best streak. 67. Longest session. 68. Hours on Xbox. 69. Anime hours. 70. Export your play history to a spreadsheet.

**Friends (5)**
71. Sort by who just started playing. 72. Offline friends fold away. 73. Offline cards say what they last played. 74. Message on Steam. 75. Games you both have, with covers.

**Arcade (12)**
76. Games pause when you switch windows. 77. A setting for that. 78. Each tile says when you last played it. 79. Total games played. 80. Continue your last game.
81. Vault Words: Copy result (without the word). 82. Vault Words hard mode.
83. Word Search hint. 84. Maze: show the way. 85. Crossword jumps to the next unfinished word. 86. Crossword Reveal all. 87. Sudoku: right click clears a square.

**Settings and reliability (13)**
88. Back up your settings to a file. 89. Restore a backup (passwords, keys and sign ins are never included).
90. Settings search highlights what matches. 91. Settings reopens at the section you were reading.
92. Reduce animations. 93. A short What's new after each update.
94. Health: Restart now. 95. Health shows how long the app has been running.
96. Tray menu: Anime. 97. Clicking a new episode alert opens that show.
98. Search waits a moment while you type in big libraries.
99. A running game's right click menu says Back to game.
100. News: Mark all read.

## What's new in 0.16.6

- **Anime Surprise me uses the full games reel:** spinning covers, sound, sparks and the show's banner when it lands.

## What's new in 0.16.5

- **Anime page with AniList:** Watching, Planned, Completed, Paused, Dropped and All, a Surprise me picker, next episode countdowns and alerts, and editing when signed in. See Anime above.

## What's new in 0.16.4

- **Background mode, for leaving Crimson Vault open for days:**
  - Minimized or in the tray, every part of the app runs at below normal priority, and the page stops its timers and animations.
  - After 3 minutes in the tray the window closes to free memory and graphics resources. Alerts, hours tracking, Xbox play, music and the phone remote keep working, and the window opens again from the tray icon. Alerts that came in meanwhile show up in the Alerts tab.
  - Once a day, or if Windows handles or memory start to build up, Crimson Vault restarts itself quietly in the tray when nothing is going on (never during a game, a console session, a stream or a download).
  - Drive space is read straight from the disk instead of starting PowerShell every few minutes.
  - Settings, Health shows Windows handle and graphics counts, logs them every 30 minutes, and has a switch to stop using the graphics card if the screen, wallpaper or taskbar act up.

## What's new in 0.16.3

- **Four puzzle games in the Arcade:** Vault Crossword, Vault Sudoku, Vault Word Search and Vault Maze.

## What's new in 0.16.2

- **Vault Words:** a daily five letter word game in the Arcade, with free play and streaks.

## What's new in 0.16.1

- **Friend alerts fixed:** only when a friend changes games, never repeats for the same game within 3 hours, and one alert for friends who start together.
- **Made up profile pictures** for friends without one, or when theirs fails to load.
- **Friends:** favorites pinned to the top, mute alerts per friend, "playing for" times, last seen playing, friends in the same game grouped together, copy name, search shortcuts, and the page only redraws when something changes.
- **Alert setting:** games you own or any game.
- **Home and guide:** clicking a friend opens their profile; so does clicking a friend pop up.
- **Covers:** a cover link that stops working falls back to the made up cover.
- **Xbox play:** the session in progress is saved when Crimson Vault closes, and console time counts toward a game's hours.
- **Smaller things:** Ctrl+S saves Settings, repeated toasts merge into one, and the same alert is not saved twice within 30 minutes.

## What's new in 0.16

- **Six new arcade games:** Gem Merge, Vault Sweeper, Ember Flight, Sky Raiders, Vault Runner and Memory Vault.
- **Settings is a page:** a section list on the left, a search box, and a save bar with Undo changes. Leaving the page saves.
- **Better covers for apps and games without art:** Crimson Vault pulls the big Windows icon from the app or its shortcut and builds a cover in that icon's color; anything without an icon gets a clean name card.
- **Friends page and profiles:** see Friends above.
- **Xbox console play tracking:** see above.

## What's new in 0.15

- **Guide Alerts tab:** friend activity, session summaries, price drops, finished downloads and storage warnings are kept so you can read the ones you missed. A red badge counts new ones.
- **Ready to play:** a pop up when a Steam download finishes.
- **Game details:** your play history (sessions, average and longest session, last time, first seen, and a 30 day chart) and "More like this" from the same genre in your library.
- **Friends:** a Join button on a friend who is playing a game you own launches it (or installs it).
- **Deals:** search your wishlist, filter by On sale, $10 or less or Don't own, and see "Owned on …" when you already have a wishlist game on another launcher.
- **Surprise me:** skips your last 5 picks and gives backlog and never played games a better chance (both can be turned off on the page).
- **Home:** greets you by gamertag and shows your next 3 recent games in the corner of the banner.
- **Stats:** hours by genre and this month's most played.
