# Privacy

Crimson Vault is a hobby project that runs on your PC. It has no account, no servers of its own, no analytics, no ads and no tracking. The developer never receives anything from your copy of the app.

This page lists everything it reads, stores and sends, so you can check for yourself. The source code is public in this repository.

## What it reads on your PC

- **Installed games and apps:** launcher folders and settings files (Steam, Epic, GOG, Ubisoft, EA, Battle.net, Xbox and Microsoft Store, Riot, Rockstar, CurseForge and others), the Windows list of installed programs, and Start menu shortcuts.
- **Running programs:** which game is running and whether it has a visible window, to count hours played. It only checks programs in your library.
- **Now playing:** the song title, artist, album art and position that Windows itself shows for media apps (Apple Music, Spotify, browsers).
- **Anime in your browser** (if "Anime you watch in your browser" is on): the title and position Windows shows for what a browser tab plays, and the window titles of open browser windows, only to tell whether one of your watch sites is playing and which show and episode. Page contents, addresses and browsing history are never read. The show's name is looked up on AniList for its proper name and cover. Saved in library.json: the last 3 episodes, how many episodes and minutes you watched each day, and each show you watched (its AniList name, cover, genres, tags and your time with it), for Statistics.
- **Your controller:** button presses from Xbox style controllers, read through Windows (XInput), so the guide can open from the controller. Only the controller is read.
- **SteelSeries Sonar** (only if you use it): Sonar's volume settings, through GG's local control server on this PC (127.0.0.1).
- **Drive space and game folder sizes,** for the Storage page.

## What it never does

- No keyboard logging. The only keys watched outside the app are the two shortcuts you set (show or hide, and the guide), registered through Windows. Inside its own windows it only reacts to its own shortcuts.
- No screen recording or screenshots.
- No camera or microphone, except the capture card window. When you open it, it shows a USB HDMI capture card (Windows treats these as cameras) with its sound, in that window only. The picture and sound go to your screen and speakers and nowhere else; that window cannot reach the internet. Every other page of the app is blocked from video and sound inputs.
- No reading your clipboard. It only writes to it when you press a Copy button.
- No reading your files, browser history, passwords or other apps' data beyond the launcher files above.
- No selling, sharing or uploading your library, playtime or activity anywhere.
- No hidden network connections. Every service it talks to is listed below.

## What it stores, and where

Everything stays in `%APPDATA%\library-app` on your PC:

- `library.json`: your library, categories, notes, ratings, hours played and settings. Keys, tokens and sign ins in it are **encrypted** with Windows' protection for your user account, so another Windows user or a copy of the file on another PC cannot read them.
- `covers` and `icons`: cached cover art.
- `backups`: dated copies of library.json (the last 7 days, and one before each update), plus a copy of the key Windows uses to unlock your saved sign ins (itself locked to your Windows account), so an interrupted update cannot reset you.
- `prefs-mirror.json`: a copy of your in-app preferences (key binds, layout, filters), put back if they are lost. It holds no keys or sign ins.
- Statistics: minutes played, watched and listened per day (about the last 400 days), in library.json.
- `diagnostics.log`: start, crash and memory notes for troubleshooting (kept under 1 MB, never sent anywhere).
- Sign in sessions for Steam, Epic, Xbox, AniList, Ubisoft and Xbox Remote Play, each in its own separate browser storage.

Uninstalling and deleting that folder removes everything. **Settings, Backup** exports your settings without any keys or sign ins.

## What it sends, and to whom

Only when the related feature is on. Each request goes straight from your PC to that service, under that service's own privacy policy.

| Service | What is sent | When |
|---|---|---|
| Steam (store and Web API) | Your Steam ID and API key, game IDs | Owned games, friends, achievements, store info, if you add a key |
| Steam store (public) | Your search words, game IDs and a country code | The Store page: browsing, searching and game details. No account involved |
| Epic Games | Your Epic sign in | Owned games and friends, if you sign in |
| GOG | Game IDs | Store info, and owned games from GOG Galaxy's own file |
| Microsoft / Xbox Live | Your Microsoft sign in | Xbox friends, achievements and console play, if you sign in |
| OpenXBL (xbl.io) | Your OpenXBL key | Xbox friends, only if you add that key |
| Ubisoft | Your Ubisoft sign in | Friend activity, if you turn it on |
| Discord | Nothing leaves this PC except Discord's own sign in exchange | Rich Presence, and (with your one time approval inside Discord) your current voice channel and who is in it, read locally from the Discord app. Mute, deafen and leave send those commands to the Discord app on this PC |
| AniList | Your AniList sign in or user name | The Anime page |
| SteamGridDB | Your SteamGridDB key, game names | Cover art, if you add a key |
| GG.deals | Your GG.deals key and Steam app IDs | Official and keyshop prices on game pages, only if you add a key |
| Steam image servers | Game IDs | Cover art for Steam games |
| LRCLIB (lrclib.net) | Song name, artist, album and length | Lyrics, **only if you turn lyrics on** (off by default) |
| Apple iTunes search, Deezer | Song name and artist | Album and artist pictures on Now Playing |
| SteamSpy, GamerPower, Steam and Epic store pages | Game IDs or nothing | Deals, free games and genre info |
| GitHub | Nothing personal | Checking for and downloading updates, and reading the release notes for What's new |

Links you click (store pages, guides, watch sites) open in your normal browser.

**The Manga page** reads your AniList manga list (the same account as the Anime page). Read opens the series on a reading site in Crimson Vault's reader (inside the main window or in its own window, both with their own separate browser storage), or in your browser. In the reader, Crimson Vault reads only the page's title, to see which chapter you are on and save it to your AniList list after 90 seconds (when you are signed in), and counts the minutes the reader is open for Statistics. It never reads the page itself. It remembers, on this PC, the address of the last page you read for each series and the zoom you chose on each site, so Continue can take you back; Settings, Your data, Clear the reader signs you out of every reader site. The reading sites it suggests are official ones; a link you add yourself is opened exactly as you typed it.

## The phone remote

Off by default. When you turn it on, it only answers devices on your home network (private addresses), needs the pairing code from the QR code, and blocks a device after too many wrong tries. **Unpair all phones** makes a new code. It never opens to the internet.

**Away from home (Tailscale)** is a second switch, also off by default. When on, the remote also answers Tailscale addresses, which only devices signed in to your own Tailscale account can reach. The pairing code is still required. Crimson Vault does not set up Tailscale, open ports on your router, or expose anything to the open internet.

The remote can show the song playing on your PC, send play, pause, next and previous, change SteelSeries Sonar's volumes (through Sonar on this PC), and press the Windows volume keys. It can also show your reading list, open a series in the reader on your PC, and move your chapter count. It can open an Arcade game on your PC and act as its controller; the presses go only to that game. With AniList connected, it shows your anime list and can move your episode count, the same as the Anime page. That information goes only to your paired phone, which loads the series covers straight from AniList. The phone also reads your accent color so it matches the app.

**Mouse and keyboard** is a third switch, off by default. When on, your paired phone can move the pointer, click, scroll, type and press keys on this PC. Crimson Vault does not record what you type or where you click: each press is sent once to Windows and forgotten. Windows does not let it control programs running as administrator, the lock screen or permission (UAC) prompts.

## Sync between your PCs

Off by default (Settings, Sync). When on, Crimson Vault listens on port 47393 and only answers private home network addresses and Tailscale addresses; it never opens anything to the open internet. A PC can only sync after it was paired with a one time code shown on the other PC, and each paired PC has its own key, kept encrypted on disk.

What is sent to your paired PCs: your play sessions and daily totals, music history (songs, artists, albums and play counts), anime and manga history, your library edits (favorites, names, notes, ratings, hidden, status, categories), your preferences, and the names you gave your profile and PCs. What is never sent: sign ins, keys and tokens, install folders and drives. A transfer file (Save transfer file) holds the same things, so treat it like your library file.

## Children

Crimson Vault does not collect anything from anyone, so it collects nothing from children either. The services above have their own age rules.

## Changes

Changes to this page are listed in the README under What's new. Questions: open an issue on GitHub.
