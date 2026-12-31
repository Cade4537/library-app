const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Tray, Menu, globalShortcut, Notification, nativeImage } = require('electron');
// Keep data in the same folder even if the app's display name changes later. 0.31.0: this runs first,
// before anything reads the data folder (the graphics setting used to be read from the wrong one).
app.setPath('userData', require('path').join(app.getPath('appData'), 'library-app'));
const { DataGuard } = require('./src/main/dataguard');
// 0.35.0: an error nobody caught is written to the log (Settings, Help, Open log folder), not lost.
process.on('unhandledRejection', (e) => { try { require('./src/main/diag').log(`unhandled: ${e && e.stack ? e.stack : e}`); } catch {} });
process.on('uncaughtException', (e) => { try { require('./src/main/diag').log(`uncaught: ${e && e.stack ? e.stack : e}`); } catch {} });
const dataGuard = new DataGuard(app.getPath('userData'));
dataGuard.restoreLocalState();
const { DiscordRpc } = require('./src/main/discordRpc');
const { DiscordVoice } = require('./src/main/discordVoice');
const { GgDeals } = require('./src/main/ggdeals');
const { AnimeWatch, BROWSER: BROWSER_APP, dayKey } = require('./src/main/animewatch');
const { Manga } = require('./src/main/manga');
const { Sync, itemKey } = require('./src/main/sync');
const { Workspace } = require('./src/main/workspace');
let workspace = null;
let sync = null;
let manga = null;
let applyingPrefs = false;
let animeSites = [];
let ggDeals = null;
const { StreamView } = require('./src/main/streamView');
const { RemotePlayTracker } = require('./src/main/rptrack');
const { openCaptureWindow, captureOpen, closeCapture } = require('./src/main/capture');
let rpTrack = null;
let rpConsole = '';
const { UbisoftActivity } = require('./src/main/ubisoftActivity');
const services = require('./src/main/services');
const { runActions, withArgs } = require('./src/main/actions');
const { RemoteServer } = require('./src/main/remote');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { Store } = require('./src/main/store');
const { scanAll } = require('./src/main/scanners');
const { CoverService } = require('./src/main/covers');
const { launchItem } = require('./src/main/launch');
const { Updater } = require('./src/main/updater');
const { MediaBridge, APPLE_MUSIC_AUMID, APPLE_MUSIC_STORE } = require('./src/main/media');
const { SteamInfo, readSteamCollections, BASIC_CATEGORIES } = require('./src/main/steaminfo');
const { PlaytimeTracker, minutesPlayed } = require('./src/main/playtime');
const { getAchievements } = require('./src/main/achievements');
const { Friends } = require('./src/main/friends');
const { detectSteamId } = require('./src/main/owned/steam');
const auth = require('./src/main/auth');
const { XboxLive } = require('./src/main/xboxlive');
const { ConsolePlay } = require('./src/main/consoleplay');
const { Power } = require('./src/main/power');
const { TrayAlerts } = require('./src/main/trayalerts');
const { AniList } = require('./src/main/anilist');
const { Lyrics } = require('./src/main/lyrics');
const lyrics = new Lyrics();
const { Sonar } = require('./src/main/sonar');
const sonar = new Sonar();

// Turning off the graphics card for this app (Settings, Health) has to happen before the app starts.
try {
  const fs0 = require('fs');
  const saved = JSON.parse(fs0.readFileSync(path.join(app.getPath('userData'), 'library.json'), 'utf8'));
  if (saved && saved.settings && saved.settings.gpuAcceleration === false) app.disableHardwareAcceleration();
} catch {}
const { EpicClient } = require('./src/main/epicClient');
const { getLaunchers, openLauncher } = require('./src/main/launchers');
const { getDrives, SizeTracker, uninstall } = require('./src/main/storage');
const { runPowerShell, psStats } = require('./src/main/util');
const diag = require('./src/main/diag');
const { PadWatch } = require('./src/main/padwatch');
let padWatch = null;
const { Qol } = require('./src/main/qol');

const { openRemotePlayWindow, openXboxAppAndConnect } = require('./src/main/remoteplay');
const XBOX_APP_AUMID = 'Microsoft.GamingApp_8wekyb3d8bbwe!Microsoft.Xbox.App';


let win = null;
let store = null;
let covers = null;
let scanning = false;
let updater = null;
let lastOwnedStatus = null;
let media = null;
let steamInfo = null;
let playtime = null;
let friends = null;
let consolePlay = null;
let power = null;
let trayAlerts = null;
let anilist = null;
let windowCount = 0;
let xbox = null;
let epic = null;
let sizes = null;
let collections = [];
let lastRegistry = {};
let qol = null;
let steamIdCache = null;
let streamView = null;
let ubisoft = null;
let tray = null;
let remote = null;
let quitting = false;
const startHidden = process.argv.includes('--hidden');
const afterRun = new Map(); // game id -> { actions, ctx } to run when it closes
const newsCache = new Map();
let dealsCache = null;
const rpc = new DiscordRpc();
const rpcMusic = new DiscordRpc();
const rpcAnime = new DiscordRpc();
let animeWatch = null;
const DISCORD_ANIME_APP_ID = '1577115360526733516';
let discordVoice = null;
let voiceState = { setup: 'off', connected: false, authed: false, channel: null, users: [] };
const runningSince = new Map();
const APP_ICON_URL = 'https://raw.githubusercontent.com/Cade4537/library-app/main/assets/icon.png';
const REPO_URL = 'https://github.com/Cade4537/library-app';
// Discord Application IDs (discord.com/developers/applications, New Application; the app's NAME there
// is what Discord shows after "Playing" or "Listening to"). One app covers playing, the Arcade, Xbox
// and browsing; a second app is only for music, so the song can show on your profile at the same
// time as a game, the way Spotify does. A third is for anime. An ID in Settings, Connections overrides these.
const DISCORD_APP_ID = '1570574033529872536';
const DISCORD_MUSIC_APP_ID = '1570581470714662983';

// Shows the game you are playing on Discord (when Rich Presence is set up in Settings).
// Runs a game's "after playing" actions once it has been seen running and then closes.
const seenRunning = new Set();
function checkAfterActions() {
  const now = playtime ? playtime.running : new Set();
  for (const id of now) seenRunning.add(id);
  for (const [id, job] of [...afterRun]) {
    if (seenRunning.has(id) && !now.has(id)) { afterRun.delete(id); seenRunning.delete(id); runActions(job.actions, job.ctx); }
    else if (!seenRunning.has(id) && Date.now() - job.at > 15 * 60 * 1000) afterRun.delete(id); // never seen running
  }
}

// What the window says you are doing in the app right now (the Arcade, a roll, a page, Now Playing).
let uiHint = {};
let arcadeSince = 0;
let streamSince = 0;
function updatePresence() {
  const s = store.data.settings;
  rpc.configure((s.discordClientId || DISCORD_APP_ID || '').trim(), s.discordPresence !== false);
  const now = playtime ? playtime.running : new Set();
  for (const id of [...runningSince.keys()]) if (!now.has(id)) runningSince.delete(id);
  for (const id of now) if (!runningSince.has(id)) runningSince.set(id, Date.now());
  const it = [...now].map((id) => store.data.items[id]).find((x) => x && x.kind === 'game');
  const buttons = s.discordButton === false ? undefined : [{ label: 'Get Crimson Vault', url: REPO_URL }];
  // The most interesting thing wins: a PC game, then console play, then the Arcade, a roll, browsing.
  if (it) {
    const appid = it.steamAppId || (steamInfo && steamInfo.appIdFor(it));
    const image = appid ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`
      : /^https:\/\//.test(it.coverHint || '') ? it.coverHint : APP_ICON_URL;
    const LABELS = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', ubisoft: 'Ubisoft Connect', xbox: 'Xbox', rockstar: 'Rockstar', riot: 'Riot', curseforge: 'CurseForge' };
    // 0.26.0: hours played and sessions this week, so the status says more than the name.
    const mins = minutesPlayed(it);
    const weekAgo = Date.now() - 7 * 86400000;
    const week = (store.data.sessions || []).filter((x) => x.id === it.id && x.e > weekAgo).length + 1;
    const hrs = mins >= 60 ? `${Math.round(mins / 60).toLocaleString()} h played` : '';
    rpc.set({
      details: it.customName || it.name,
      state: [LABELS[it.source] ? `via ${LABELS[it.source]}` : '', hrs].filter(Boolean).join(' · ') || undefined,
      start: runningSince.get(it.id), image, imageText: `${it.customName || it.name} · session ${week} this week`, buttons,
    });
    return;
  }
  const c = consolePlay && consolePlay.current;
  if (c && c.name) { rpc.set({ details: c.name, state: `On Xbox${c.device ? ` (${c.device})` : ''}`, start: c.s || undefined, image: APP_ICON_URL, imageText: 'Xbox console play', buttons }); return; }
  if (streamView && streamView.open) {
    if (!streamSince) streamSince = Date.now();
    rpc.set({ details: 'Xbox Remote Play', state: 'Streaming a console to this PC', start: streamSince, image: APP_ICON_URL, imageText: 'Crimson Vault', buttons });
    return;
  }
  streamSince = 0;
  if (uiHint.arcade) {
    if (!arcadeSince) arcadeSince = Date.now();
    rpc.set({ details: `Playing ${uiHint.arcade}`, state: 'In the Arcade', start: arcadeSince, image: APP_ICON_URL, imageText: 'The Crimson Vault Arcade', buttons });
    return;
  }
  arcadeSince = 0;
  if (uiHint.roll) { rpc.set({ details: uiHint.roll === 'anime' ? 'Rolling for an anime' : 'Rolling for a game', state: 'Surprise me', image: APP_ICON_URL, imageText: 'Crimson Vault', buttons }); return; }
  if (s.discordBrowsing && uiHint.view) { rpc.set({ details: `Browsing ${uiHint.view}`, image: APP_ICON_URL, imageText: 'Crimson Vault', buttons }); return; }
  // 0.26.0: with nothing going on, show what you have been into lately (it changes every 30 seconds).
  const card = s.discordRecent !== false ? recentCard() : null;
  if (card) { rpc.set({ ...card, buttons }); return; }
  rpc.set(s.discordBrowsing ? { details: 'Browsing the library', image: APP_ICON_URL, imageText: 'Crimson Vault', buttons } : null);
}

// Lately: the last 3 episodes, your song and artist on repeat, and your last game. One at a time.
function recentCard() {
  const cards = [];
  const rec = animeWatch ? animeWatch.recent() : [];
  if (rec.length) {
    const ep = (x) => `${x.series}${x.season > 1 ? ` S${x.season}` : ''}${x.ep ? ` E${x.ep}` : ''}`;
    cards.push({ details: `Last watched ${ep(rec[0])}`, state: rec.length > 1 ? `Before that: ${rec.slice(1).map(ep).join(', ')}` : `on ${rec[0].site}`, image: rec[0].cover || APP_ICON_URL, imageText: `${animeWatch.today()} episodes today` });
  }
  const m = store.data.music;
  if (m && m.songs) {
    const mo = (m.months || {})[monthKey()] || { songs: {}, artists: {} };
    const topSong = Object.entries(mo.songs).sort((a, b) => b[1] - a[1])[0];
    const topArtist = Object.entries(mo.artists).sort((a, b) => b[1] - a[1])[0];
    if (topSong) {
      const song = m.songs[topSong[0]] || {};
      const ar = topArtist && m.artists[topArtist[0]];
      cards.push({ details: `On repeat: ${song.t || 'a song'}`, state: `${topSong[1]} plays this month${ar ? ` · Top artist ${ar.a} (${topArtist[1]})` : ''}`, image: song.art || APP_ICON_URL, imageText: song.a ? `${song.t} by ${song.a}` : 'Music' });
    }
  }
  const last = Object.values(store.data.items).filter((x) => x.kind === 'game' && x.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed)[0];
  if (last) {
    const appid = last.steamAppId || (steamInfo && steamInfo.appIdFor(last));
    const weekAgo = Date.now() - 7 * 86400000;
    const weekMin = Math.round((store.data.sessions || []).filter((x) => x.e > weekAgo).reduce((t, x) => t + (x.e - Math.max(x.s, weekAgo)), 0) / 60000);
    cards.push({ details: `Last played ${last.customName || last.name}`, state: weekMin >= 60 ? `${Math.round(weekMin / 60)} h of games this week` : 'Between games', image: appid ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg` : APP_ICON_URL, imageText: last.customName || last.name });
  }
  if (!cards.length) return null;
  return cards[Math.floor(Date.now() / 30000) % cards.length];
}

// ---------- 0.18.5: listening history, and music on Discord like Spotify ----------
// A song counts as listened after 30 seconds of play. Counts live in library.json on this PC only.
const musicNow = { key: '', ms: 0, counted: false, artFor: '', art: null, flush: 0, lastPos: 0 };
const cleanArtist = (a) => String(a || '').split(/\s+—\s+/)[0].trim();
const monthKey = () => new Date().toISOString().slice(0, 7);
function musicData() {
  const d = store.data;
  if (!d.music || typeof d.music !== 'object') d.music = {};
  for (const k of ['songs', 'artists', 'months', 'days']) if (!d.music[k] || typeof d.music[k] !== 'object') d.music[k] = {};
  return d.music;
}
// 0.33.0: your music from this PC and your other PCs (Sync), added up song by song and artist by artist.
function mergedMusic() {
  const local = musicData();
  const others = Object.values(store.data.syncDevices || {}).map((b) => b.music).filter(Boolean);
  if (!others.length) return local;
  const out = { songs: {}, artists: {}, albums: {}, months: {} };
  const addMap = (dst, src) => { for (const [k, x] of Object.entries(src || {})) { const o = dst[k]; if (!o) { dst[k] = { ...x, songs: x.songs ? [...x.songs] : undefined }; continue; } o.n = (o.n || 0) + (x.n || 0); o.ms = (o.ms || 0) + (x.ms || 0); o.last = Math.max(o.last || 0, x.last || 0); if (x.songs) { o.songs = o.songs || []; for (const t of x.songs) if (!o.songs.includes(t)) o.songs.push(t); } if (!o.art && x.art) o.art = x.art; } };
  for (const m of [local, ...others]) {
    addMap(out.songs, m.songs); addMap(out.artists, m.artists); addMap(out.albums, m.albums);
    for (const [mk, mo] of Object.entries(m.months || {})) {
      const o = out.months[mk] || (out.months[mk] = { songs: {}, artists: {}, ms: 0 });
      o.ms += mo.ms || 0;
      for (const [k, n] of Object.entries(mo.songs || {})) o.songs[k] = (o.songs[k] || 0) + n;
      for (const [k, n] of Object.entries(mo.artists || {})) o.artists[k] = (o.artists[k] || 0) + n;
    }
  }
  return out;
}
function trimMusic(m) {
  const cut = (obj, max) => { const e = Object.entries(obj); if (e.length <= max) return; e.sort((a, b) => (b[1].last || 0) - (a[1].last || 0)); for (const [k] of e.slice(max)) delete obj[k]; };
  cut(m.songs, 2500); cut(m.artists, 800);
  const months = Object.keys(m.months).sort();
  for (const k of months.slice(0, -13)) delete m.months[k];
}
// The music session can be the browser tab with the anime in it (when "any app" is on).
const isAnimeTab = (st) => !!(animeWatch && animeWatch.current() && st && BROWSER_APP.test(st.app || ''));
function musicTick() {
  if (animeWatch && media && animeWatch.tick(media.state)) updateAnimePresence();
  else if (animeWatch && animeWatch.current()) updateAnimePresence();
  const st = media && media.state;
  const playing = st && st.active && st.status === 'Playing' && st.title && !isAnimeTab(st);
  if (playing) {
    const artist = cleanArtist(st.artist);
    const key = `${artist}|${st.title}`.toLowerCase();
    const posNow = Math.max(0, Number(st.posExact != null ? st.posExact : st.pos) || 0);
    if (key !== musicNow.key) Object.assign(musicNow, { key, ms: 0, counted: false, lastPos: posNow });
    // The same song starting over (on repeat, or restarted) counts as another play.
    else if (musicNow.counted && posNow < 20 && musicNow.lastPos - posNow > 60) Object.assign(musicNow, { ms: 0, counted: false });
    musicNow.lastPos = posNow;
    musicNow.ms += 5000;
    const m = musicData();
    // 0.31.0: minutes listened each day, for the Statistics calendar.
    const dk = dayKey();
    m.days[dk] = Math.round(((m.days[dk] || 0) + 5 / 60) * 100) / 100;
    if (Object.keys(m.days).length > 400) for (const k of Object.keys(m.days).sort().slice(0, -400)) delete m.days[k];
    if (!musicNow.counted && musicNow.ms >= 30000) {
      musicNow.counted = true;
      const song = m.songs[key] || (m.songs[key] = { t: st.title, a: artist, n: 0, ms: 0 });
      song.n++; song.last = Date.now();
      const ak = artist.toLowerCase() || '?';
      const ar = m.artists[ak] || (m.artists[ak] = { a: artist || 'Unknown artist', n: 0, ms: 0 });
      ar.n++; ar.last = Date.now();
      if (musicNow.art) song.art = musicNow.art;
      // Songs heard from each album.
      const album = String(st.album || String(st.artist || '').split(/\s+—\s+/)[1] || '').trim();
      if (album) {
        if (!m.albums || typeof m.albums !== 'object') m.albums = {};
        const alk = `${artist}|${album}`.toLowerCase();
        const al = m.albums[alk] || (m.albums[alk] = { t: album, a: artist, n: 0, songs: [] });
        al.n++; al.last = Date.now();
        if (!al.songs.includes(st.title) && al.songs.length < 60) al.songs.push(st.title);
        const albums = Object.entries(m.albums);
        if (albums.length > 600) { albums.sort((x, y) => (y[1].last || 0) - (x[1].last || 0)); for (const [k] of albums.slice(600)) delete m.albums[k]; }
      }
      const mo = m.months[monthKey()] || (m.months[monthKey()] = { songs: {}, artists: {}, ms: 0 });
      mo.songs[key] = (mo.songs[key] || 0) + 1;
      mo.artists[ak] = (mo.artists[ak] || 0) + 1;
      trimMusic(m);
      store.saveSoon();
    }
    if (musicNow.counted) {
      const song = m.songs[key]; const ar = m.artists[artist.toLowerCase() || '?'];
      if (song) song.ms = (song.ms || 0) + 5000;
      if (ar) ar.ms = (ar.ms || 0) + 5000;
      const mo = m.months[monthKey()]; if (mo) mo.ms = (mo.ms || 0) + 5000;
      if (++musicNow.flush % 24 === 0) store.saveSoon();
    }
  }
  updateMusicPresence();
  updatePresence();
}
// The controller helper also does the phone remote's volume keys, mouse and keyboard, so with the
// controller switched off it still runs (mode 'none') while the phone remote is on.
// Phone remote covers from iTunes: downloaded once on the PC, last 20 kept.
const phoneArtCache = new Map();
async function phoneArt(url) {
  if (phoneArtCache.has(url)) return phoneArtCache.get(url);
  let out = null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
    const type = String(r.headers.get('content-type') || '');
    if (r.ok && /^image\/(jpeg|png)/.test(type)) { const b = Buffer.from(await r.arrayBuffer()); if (b.length < 3e6) out = `data:${type.split(';')[0]};base64,${b.toString('base64')}`; }
  } catch {}
  if (out) { phoneArtCache.set(url, out); while (phoneArtCache.size > 20) phoneArtCache.delete(phoneArtCache.keys().next().value); }
  return out;
}
function localDaysOf() { return globalThis.__cvLocalDays ? globalThis.__cvLocalDays() : {}; }
function helperMode() {
  const s = store.data.settings;
  const pad = s.guidePad === undefined ? 'both' : s.guidePad;
  return pad === 'off' && (s.remoteEnabled || (s.workspace && s.workspace.on)) ? 'none' : pad;
}
const VK = { enter: 13, backspace: 8, tab: 9, esc: 27, space: 32, left: 37, up: 38, right: 39, down: 40, delete: 46, home: 36, end: 35, pageup: 33, pagedown: 34, win: 91, ctrl: 17, alt: 18, shift: 16, f11: 122, f5: 116 };
function configureVoice() {
  if (!discordVoice) return;
  const s = store.data.settings;
  discordVoice.configure((s.discordClientId || DISCORD_APP_ID || '').trim(), s.discordClientSecret || '', s.discordVoiceOn !== false);
}
function animeOnMusic() {
  const s = store.data.settings;
  return !!(animeWatch && animeWatch.current() && s.discordAnime !== false && !(s.discordAnimeClientId || DISCORD_ANIME_APP_ID || '').trim());
}
function updateAnimePresence() {
  const s = store.data.settings;
  const own = (s.discordAnimeClientId || DISCORD_ANIME_APP_ID || '').trim();
  const on = s.discordPresence !== false && s.discordAnime !== false;
  rpcAnime.configure(own, on && !!own);
  const n = animeWatch && animeWatch.current();
  const target = own ? rpcAnime : rpcMusic;
  if (!on || !n) { if (own) rpcAnime.set(null); return; }
  // A song playing wins the shared music slot.
  if (!own) {
    const st = media && media.state;
    if (st && st.active && st.status === 'Playing' && st.title && !isAnimeTab(st)) return;
    rpcMusic.configure((s.discordMusicClientId || DISCORD_MUSIC_APP_ID || '').trim(), true);
  }
  const start = Date.now() - (n.pos || 0) * 1000;
  const epTxt = [n.season > 1 ? `Season ${n.season}` : '', n.ep ? `Episode ${n.ep}${n.total ? ` of ${n.total}` : ''}` : ''].filter(Boolean).join(' · ');
  target.set({
    type: 3, details: n.name || n.series, state: epTxt || `on ${n.site}`,
    start, end: n.dur ? start + n.dur * 1000 : undefined,
    image: n.cover || APP_ICON_URL, imageText: `${animeWatch.today() + (n.counted ? 0 : 1)} ${animeWatch.today() + (n.counted ? 0 : 1) === 1 ? 'episode' : 'episodes'} today · on ${n.site}`,
    buttons: n.url ? [{ label: 'View on AniList', url: n.url }] : undefined,
  });
}
function updateMusicPresence() {
  const s = store.data.settings;
  const mode = s.discordMusic || 'always';
  rpcMusic.configure((s.discordMusicClientId || DISCORD_MUSIC_APP_ID || '').trim(), s.discordPresence !== false && mode !== 'off');
  const st = media && media.state;
  const playing = st && st.active && st.status === 'Playing' && st.title && !isAnimeTab(st);
  // Without its own Discord app, anime shows through the music one while no song plays.
  if (!playing && animeOnMusic()) return;
  if (!playing || (mode === 'npx' && !uiHint.npx)) { rpcMusic.set(null); return; }
  const artist = cleanArtist(st.artist);
  const album = String(st.album || String(st.artist || '').split(/\s+—\s+/)[1] || '').trim();
  const pos = Math.max(0, Number(st.posExact != null ? st.posExact : st.pos) || 0);
  const start = Date.now() - pos * 1000;
  // The player's own art is a local image Discord cannot show; a public picture is looked up once per song.
  if (musicNow.artFor !== musicNow.key) {
    const forKey = musicNow.artFor = musicNow.key;
    musicNow.art = null;
    musicNow.artistImage = null;
    lyrics.extras({ title: st.title, artist: st.artist, dur: st.dur }).then((x) => {
      if (!x || musicNow.artFor !== forKey) return;
      if (x.art) musicNow.art = x.art;
      if (x.artistImage) musicNow.artistImage = x.artistImage;
      const song = (store.data.music && store.data.music.songs || {})[forKey];
      if (song && x.art) song.art = x.art;
      updateMusicPresence();
    }).catch(() => {});
  }
  // 0.26.0: how many times you have played this song, this artist and this album, Spotify style.
  const m = store.data.music || {};
  const song = (m.songs || {})[`${artist}|${st.title}`.toLowerCase()];
  const ar = (m.artists || {})[artist.toLowerCase() || '?'];
  const al = album ? (m.albums || {})[`${artist}|${album}`.toLowerCase()] : null;
  const nth = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
  const plays = song && song.n ? (musicNow.counted ? song.n : song.n + 1) : 1;
  rpcMusic.set({
    type: 2, details: st.title,
    state: [artist, plays > 1 ? `${nth(plays)} play` : 'first listen'].filter(Boolean).join(' · '),
    start, end: st.dur ? start + st.dur * 1000 : undefined,
    image: musicNow.art || (song && song.art) || APP_ICON_URL,
    imageText: album ? `${album}${al && al.songs.length ? ` · ${al.songs.length} ${al.songs.length === 1 ? 'song' : 'songs'} heard from it` : ''}` : st.title,
    smallImage: musicNow.artistImage || undefined,
    smallText: ar && ar.n ? `${artist} · ${ar.n.toLocaleString()} plays` : artist,
  });
}

// Your SteamID: typed in Settings, found during the last scan, or read from the Steam app.
async function getSteamId() {
  const typed = String(store.data.settings.steamId || '').trim().match(/\d{17}/);
  if (typed) return typed[0];
  if (steamIdCache) return steamIdCache;
  steamIdCache = await detectSteamId(lastRegistry).catch(() => null);
  return steamIdCache;
}

// Settings sent to the window, without sign-in tokens.
function publicSettings() {
  const s = { ...store.data.settings };
  s.epicConnected = !!(s.epicAuth && s.epicAuth.refreshToken);
  s.epicName = (s.epicAuth && s.epicAuth.displayName) || '';
  delete s.epicAuth;
  s.xboxConnected = !!(s.xboxLive && s.xboxLive.refreshToken);
  s.xboxGamertag = (s.xboxLive && s.xboxLive.gamertag) || '';
  delete s.xboxLive;
  s.anilistConnected = !!(s.anilistAuth && s.anilistAuth.token);
  s.anilistName = (s.anilistAuth && s.anilistAuth.name) || '';
  delete s.anilistAuth;
  s.hasDiscordSecret = !!s.discordClientSecret;
  delete s.discordClientSecret;
  s.voiceConnected = !!(s.discordVoiceTokens && s.discordVoiceTokens.access);
  delete s.discordVoiceTokens;
  return s;
}

// Description, release date and screenshots from the Steam store, for the details page.
const storeInfoMem = new Map();
// A trailer that plays in a normal video tag (mp4 or webm), preferring the highlighted one.
function pickMovie(movies) {
  const list = Array.isArray(movies) ? movies : [];
  for (const m of [...list.filter((x) => x.highlight), ...list]) {
    const url = (m.mp4 && (m.mp4['480'] || m.mp4.max)) || (m.webm && (m.webm['480'] || m.webm.max));
    if (url) return String(url).replace(/^http:/, 'https:');
  }
  return null;
}
// The Store page asks Steam's public store (no account or key needed) in the country of your
// GG.deals region, so both price columns use the same currency.
const STEAM_CC = { us: 'US', ca: 'CA', gb: 'GB', eu: 'DE', ie: 'IE', de: 'DE', fr: 'FR', es: 'ES', it: 'IT', nl: 'NL', be: 'BE', ch: 'CH', pl: 'PL', dk: 'DK', fi: 'FI', no: 'NO', se: 'SE', au: 'AU', br: 'BR' };
const storeCc = () => STEAM_CC[String(store.data.settings.ggDealsRegion || 'us').toLowerCase()] || 'US';
const storeMem = new Map(); // url -> { at, value }
async function steamJson(url, ttl) {
  const hit = storeMem.get(url);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`Steam answered ${res.status}`);
  const value = await res.json();
  storeMem.set(url, { at: Date.now(), value });
  if (storeMem.size > 300) storeMem.delete(storeMem.keys().next().value);
  return value;
}
const capsule = (id) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`;
// Newer Steam games keep their pictures at addresses with a unique code (.../apps/ID/CODE/header.jpg),
// so a picture built from the ID alone only works for older games. Steam's answers carry the right one.
const steamPic = (url, id) => {
  const u = String(url || '');
  if (!/^https:\/\/[a-z0-9.-]*steamstatic\.com\//i.test(u)) return capsule(id);
  return u.replace(/capsule_(231x87|sm_120|184x69)(\.jpg)/, 'header$2');
};
// Steam hardware shows up in its top sellers; this is a game store.
const HARDWARE = /^Steam (Deck|Frame|Controller|Machine|Link)\b|^Valve Index\b/i;
async function storeSearch(term) {
  const q = String(term || '').trim().slice(0, 100);
  if (!q) return { items: [] };
  try {
    const j = await steamJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=english&cc=${storeCc()}`, 10 * 60 * 1000);
    const items = ((j && j.items) || []).filter((x) => x.type === 'app' && x.id && !HARDWARE.test(x.name || '')).slice(0, 30).map((x) => ({
      appid: String(x.id), name: x.name, img: steamPic(x.tiny_image, x.id),
      price: x.price ? { final: x.price.final / 100, initial: x.price.initial / 100, currency: x.price.currency } : null,
      score: Number(x.metascore) || null,
    }));
    return { items };
  } catch (e) { return { error: 'Steam store could not be reached.' }; }
}
async function storeFeatured() {
  try {
    const j = await steamJson(`https://store.steampowered.com/api/featuredcategories?l=english&cc=${storeCc()}`, 30 * 60 * 1000);
    const seen = new Set();
    const row = (k) => (((j || {})[k] || {}).items || []).filter((x) => x.id && x.type !== 2 && !HARDWARE.test(x.name || '')).filter((x) => { const key = `${k}:${x.id}`; if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, 18).map((x) => ({
      appid: String(x.id), name: x.name, img: steamPic(x.header_image || x.large_capsule_image, x.id),
      price: x.final_price != null ? { final: x.final_price / 100, initial: (x.original_price || x.final_price) / 100, currency: x.currency } : null,
      discount: x.discount_percent || 0,
    }));
    return { rows: [['specials', 'On sale'], ['top_sellers', 'Top sellers'], ['new_releases', 'New releases'], ['coming_soon', 'Coming soon']].map(([k, t]) => ({ key: k, title: t, items: row(k) })).filter((r) => r.items.length) };
  } catch (e) { return { error: 'Steam store could not be reached.' }; }
}
async function storeApp(appid) {
  const id = String(appid || '').replace(/\D/g, '');
  if (!id) return null;
  try {
    const j = await steamJson(`https://store.steampowered.com/api/appdetails?appids=${id}&l=english&cc=${storeCc()}`, 60 * 60 * 1000);
    const d = ((j || {})[id] || {}).data;
    if (!d) return null;
    const po = d.price_overview;
    return {
      appid: id, name: d.name, img: steamPic(d.header_image, id), capsule: steamPic(d.capsule_imagev5 || d.capsule_image, id),
      desc: String(d.short_description || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim(),
      date: d.release_date ? (d.release_date.coming_soon ? `Coming ${d.release_date.date || 'soon'}` : d.release_date.date) : '',
      devs: (d.developers || []).slice(0, 2), pubs: (d.publishers || []).slice(0, 2),
      genres: (d.genres || []).map((g) => g.description).slice(0, 4),
      bg: d.background_raw || d.background || '', hero: `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_hero.jpg`,
      shots: (d.screenshots || []).slice(0, 8).map((x) => ({ thumb: x.path_thumbnail, full: x.path_full })),
      movie: pickMovie(d.movies),
      metacritic: d.metacritic && d.metacritic.score ? d.metacritic.score : null,
      free: !!d.is_free,
      price: po ? { final: po.final / 100, initial: po.initial / 100, currency: po.currency, discount: po.discount_percent || 0 } : null,
      platforms: d.platforms || {},
    };
  } catch { return null; }
}

async function storeInfo(it) {
  if (!it || it.kind !== 'game') return null;
  const appid = it.steamAppId || (steamInfo && steamInfo.appIdFor(it));
  if (!appid) return null;
  if (!store.data.storeExtra) store.data.storeExtra = {};
  const cached = store.data.storeExtra[appid];
  if (cached && cached.v === 2 && Date.now() - cached.t < 30 * 86400000) return cached;
  if (storeInfoMem.has(appid)) return storeInfoMem.get(appid);
  const p = (async () => {
    try {
      const res = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appid}&l=english&cc=US`, { signal: AbortSignal.timeout(15000) });
      const d = ((await res.json())[appid] || {}).data;
      if (!d) return null;
      const out = {
        t: Date.now(),
        appid: String(appid),
        desc: String(d.short_description || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim(),
        date: d.release_date && !d.release_date.coming_soon ? d.release_date.date : d.release_date && d.release_date.date ? `Coming ${d.release_date.date}` : '',
        devs: (d.developers || []).slice(0, 2),
        genres: (d.genres || []).map((g) => g.description).slice(0, 4),
        hero: `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_hero.jpg`,
        bg: d.background_raw || d.background || d.header_image || '',
        shots: (d.screenshots || []).slice(0, 8).map((s) => ({ thumb: s.path_thumbnail, full: s.path_full })),
        metacritic: d.metacritic && d.metacritic.score ? d.metacritic.score : null,
        v: 2,
        movie: pickMovie(d.movies),
      };
      store.data.storeExtra[appid] = out;
      store.changed();
      return out;
    } catch {
      return null;
    } finally {
      setTimeout(() => storeInfoMem.delete(appid), 60000);
    }
  })();
  storeInfoMem.set(appid, p);
  return p;
}

// Brings a running game's window to the front (for the "Back to game" bar).
async function focusGame(it) {
  if (!it || !it.installDir) return { ok: false };
  const dir = String(it.installDir).replace(/'/g, "''");
  const out = await runPowerShell(`
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class CvWin { [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); }
'@
$dir = '${dir}'
$p = Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if ($p) { if ([CvWin]::IsIconic($p.MainWindowHandle)) { [CvWin]::ShowWindow($p.MainWindowHandle, 9) | Out-Null }; [CvWin]::SetForegroundWindow($p.MainWindowHandle) | Out-Null; 'ok' } else { 'none' }
`, 20000);
  return { ok: String(out || '').trim().endsWith('ok') };
}

function applyAutoCategories() {
  if (store.applyAutoCategories((it) => steamInfo.autoCategory(it, collections))) store.changed();
}

function sendTo(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  // The guide overlay (used while the app is minimized) gets the same live updates.
  // Only live state: prompts (Discord pickers, app commands) belong to the main window.
  if (overlay && !overlay.isDestroyed() && OVERLAY_CHANNELS.has(channel)) overlay.webContents.send(channel, payload);
  // 0.37.0: the second Vault screen (Two monitors) gets the same live updates.
  const side = workspace && workspace.sideWindow();
  if (side && OVERLAY_CHANNELS.has(channel)) side.webContents.send(channel, payload);
}
const OVERLAY_CHANNELS = new Set(['friends:state', 'media:state', 'update:state', 'toast', 'library:changed', 'voice:state']);

// ---------- 0.18.2: the guide overlay ----------
// A see-through window over everything (games included, unless they use exclusive full screen) that
// shows only the guide. It opens with the guide hotkey while Crimson Vault is minimized or in the tray.
let overlay = null;
let overlayTimer = null;
let pendingCommand = null;
let overlayFocused = false;
let overlayShownAt = 0;
let overlayReady = false;
function createOverlay() {
  const { screen } = require('electron');
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  overlay = new BrowserWindow({
    x: d.x, y: d.y, width: d.width, height: d.height,
    frame: false, transparent: true, backgroundColor: '#00000000', resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, show: false, hasShadow: false, title: 'Crimson Vault guide',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setVisibleOnAllWorkspaces(true);
  overlay.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'), { query: { overlay: '1' } });
  overlay.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  overlay.webContents.on('will-navigate', (e) => e.preventDefault());
  // Clicking anywhere else (another window) puts it away, like the Xbox Game Bar.
  // Only after it really had focus: Windows can send a blur while the window is still appearing, which
  // used to put the overlay away the moment it opened.
  overlay.on('focus', () => { overlayFocused = true; });
  overlay.on('blur', () => {
    if (!overlayFocused || Date.now() - overlayShownAt < 700) return;
    overlayFocused = false;
    if (overlay && !overlay.isDestroyed() && overlay.isVisible() && !overlay.webContents.isDevToolsOpened()) hideOverlay();
  });
  overlay.on('closed', () => { overlay = null; });
}
function showOverlay() {
  clearTimeout(overlayTimer);
  if (!overlay || overlay.isDestroyed()) {
    createOverlay();
    overlayReady = false;
    const first = () => { if (!overlay || overlay.isDestroyed() || overlayReady) return; overlayReady = true; revealOverlay(); };
    overlay.once('ready-to-show', first);
    overlay.webContents.once('did-finish-load', () => setTimeout(first, 300));
    setTimeout(first, 6000);
    return;
  }
  // Follow the screen the mouse is on.
  const { screen } = require('electron');
  overlay.setBounds(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea);
  revealOverlay();
}
function revealOverlay() {
  overlayShownAt = Date.now();
  overlayFocused = false;
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.show();
  overlay.moveTop();
  overlay.focus();
  overlay.webContents.focus();
  overlay.webContents.send('overlay:open', true);
  // Opened from the controller, Windows may refuse focus; the controller helper asks for it.
  if (padWatch && !overlay.isFocused()) { try { const b = overlay.getNativeWindowHandle(); padWatch.front(b.length >= 8 ? b.readBigUInt64LE(0).toString() : String(b.readUInt32LE(0))); } catch {} }
  diag.log('overlay-shown', { focused: overlay.isFocused() });
}
function hideOverlay() {
  if (!overlay || overlay.isDestroyed() || !overlay.isVisible()) return;
  overlayFocused = false;
  overlay.webContents.send('overlay:open', false);
  overlay.hide();
  // Kept ready for 10 minutes so it opens instantly, then closed to free memory.
  clearTimeout(overlayTimer);
  overlayTimer = setTimeout(() => { if (overlay && !overlay.isDestroyed() && !overlay.isVisible()) overlay.destroy(); }, 10 * 60 * 1000);
}
// The guide hotkey: the guide in the app when it is in front, otherwise the overlay.
function mainInFront() { return !!(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused()); }
function guideHotkey() {
  if (mainInFront()) { win.webContents.send('app:command', 'guide'); return; }
  if (overlay && !overlay.isDestroyed() && overlay.isVisible()) hideOverlay(); else showOverlay();
}
if (process.env.CV_TEST) global.__cvGuide = () => guideHotkey();
if (process.env.CV_TEST) global.__cvPresence = { recentCard, musicTick, updatePresence, rpc, rpcMusic, rpcAnime, get media() { return media; }, get store() { return store; }, get anime() { return animeWatch; }, get manga() { return manga; } };
// Something picked in the overlay that needs the full app (a page, the details of a game).
function commandMain(cmd) {
  hideOverlay();
  const fresh = !win || win.isDestroyed();
  showWindow();
  if (win && win.isMinimized()) win.restore();
  const send = () => { if (win && !win.isDestroyed()) win.webContents.send('app:command', cmd); };
  if (fresh && win) { pendingCommand = cmd; win.webContents.once('did-finish-load', () => setTimeout(() => { if (pendingCommand) { send(); pendingCommand = null; } }, 600)); } else setTimeout(send, 120);
}

const fileUrl = (p) => (p ? pathToFileURL(p).href : null);

function snapshot() {
  const running = playtime ? playtime.running : new Set();
  const items = Object.values(store.data.items).map((it) => ({
    ...it,
    coverUrl: fileUrl(it.cover),
    iconUrl: fileUrl(it.icon),
    iconXlUrl: fileUrl(it.iconXl),
    minutes: minutesPlayed(it),
    running: running.has(it.id),
  }));
  return {
    items,
    categories: store.data.categories,
    settings: publicSettings(),
    scanning,
    ownedStatus: lastOwnedStatus,
    coverKeyError: covers ? covers.keyError : false,
  };
}

let pushTimer = null;
function pushUpdate() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    const live = [win, overlay].filter((w) => w && !w.isDestroyed());
    if (!live.length) return;
    const snap = snapshot();
    for (const w of live) w.webContents.send('library:changed', snap);
  }, 150);
}

function toast(text, kind = 'info') {
  if (win && !win.isDestroyed()) win.webContents.send('toast', { text, kind });
}

const SOURCE_LABELS = {
  steam: 'Steam', epic: 'Epic', gog: 'GOG', ubisoft: 'Ubisoft', xbox: 'Xbox', rockstar: 'Rockstar',
  riot: 'Riot', curseforge: 'CurseForge', app: 'Apps', msstore: 'Store apps',
};

async function rescan(silent = false) {
  if (scanning) return null;
  scanning = true;
  pushUpdate();
  try {
    const ctx = {
      settings: store.data.settings,
      desktopDirs: [app.getPath('desktop'), path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Desktop')],
      readShortcut: (p) => shell.readShortcutLink(p),
      saveSetting: (k, v) => { store.data.settings[k] = v; store.changed(); },
      xbox,
      epic,
    };
    const { entries, sources, counts, errors, owned, ownedSources, ownedCounts, ownedErrors, detectedSteamId } = await scanAll(ctx);
    store.mergeScan(entries, sources, owned, ownedSources);
    lastRegistry = ctx.registry || {};
    if (detectedSteamId) steamIdCache = detectedSteamId;
    // Steam collections are no longer turned into categories. Remove ones made by earlier versions.
    const cols = await readSteamCollections(lastRegistry, await getSteamId()).catch(() => []);
    for (const c of cols) {
      const p = `Games/${c.name}`;
      if (!store.data.ensuredPaths.includes(p)) continue;
      const id = store.resolveCategoryPath(p);
      const cat = id && store.cat(id);
      if (cat && cat.name.toLowerCase() === c.name.toLowerCase()) store.deleteCategory(id);
      store.data.ensuredPaths = store.data.ensuredPaths.filter((x) => x !== p);
    }
    collections = store.data.settings.steamCollections === true ? cols : [];
    applyAutoCategories();
    steamInfo.refresh();
    if (qol) qol.watch().catch(() => {});
    sizes.run();
    if (ubisoft && ubisoft.connected) ubisoft.refresh(false).then((r) => { if (r && !r.skipped) store.changed(); }).catch(() => {});
    lastOwnedStatus = { counts: ownedCounts, errors: ownedErrors, steamId: detectedSteamId || null, at: Date.now() };
    store.changed();
    covers.queueAll();
    if (errors.length) console.warn('Scan errors', errors);
    if (!silent) {
      const parts = Object.entries(counts).filter(([, n]) => n > 0).map(([k, n]) => `${SOURCE_LABELS[k] || k} ${n}`);
      const ownedParts = Object.entries(ownedCounts).map(([k, n]) => (k === 'family' ? `${n} from Steam Family` : `${n} owned on ${SOURCE_LABELS[k] || k}`));
      toast(parts.length ? `Scan finished: ${parts.join(', ')}${ownedParts.length ? `. ${ownedParts.join(', ')}` : ''}` : 'Scan finished, nothing new found');
    }
    if (ownedErrors.length) {
      toast(ownedErrors.join(' '), 'error');
    }
    return counts;
  } catch (e) {
    toast(`Scan failed: ${e.message}`, 'error');
    return null;
  } finally {
    scanning = false;
    pushUpdate();
  }
}

// 0.17.0: the window opens where you left it, at the size you left it (if that screen is still there).
function savedBounds() {
  const b = store.data.windowState;
  if (!b || !b.width || !b.height) return { width: 1440, height: 900 };
  const { screen } = require('electron');
  const onScreen = screen.getAllDisplays().some((d) => { const a = d.workArea; return b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y < a.y + a.height - 40 && b.y + 40 > a.y; });
  return onScreen ? { x: b.x, y: b.y, width: Math.max(900, b.width), height: Math.max(600, b.height) } : { width: Math.max(900, b.width), height: Math.max(600, b.height) };
}
function trackBounds(w) {
  let t = null;
  const save = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (!w || w.isDestroyed() || w.isMinimized() || w.isFullScreen()) return;
      const max = w.isMaximized();
      const b = max ? (store.data.windowState || {}) : w.getBounds();
      store.data.windowState = { ...b, maximized: max };
      store.saveSoon();
    }, 600);
  };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) w.on(ev, save);
}

function createWindow() {
  win = new BrowserWindow({
    ...savedBounds(),
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0a0a0b',
    title: 'Crimson Vault',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0a0a0b', symbolColor: '#d6d6da', height: 44 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // The app page never navigates anywhere else (a dropped link or file would replace the app).
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  if (store.data.windowState && store.data.windowState.maximized) win.maximize();
  trackBounds(win);
  win.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  windowCount++;
  if (startHidden && windowCount === 1 && store.data.settings.closeToTray !== false) win.once('ready-to-show', () => hideWindow());
  // Background mode follows every change in the window's state.
  for (const ev of ['show', 'hide', 'minimize', 'restore', 'focus', 'blur']) win.on(ev, () => { if (power) power.update(); });
  win.on('closed', () => { win = null; if (power) power.update(); });
  win.on('resize', () => { if (streamView && streamView.full) streamView.layout(); if (manga && manga.full) manga.layout(); });
  win.webContents.on('did-finish-load', () => { if (power) sendTo('app:background', power.background); });
  // Closing the window keeps Crimson Vault running in the tray (unless turned off in Settings).
  win.on('close', (e) => {
    if (!quitting && store.data.settings.closeToTray !== false && tray) { e.preventDefault(); hideWindow(); }
  });
  // Never leave a stuck full screen window over the desktop: if the page crashes or hangs,
  // leave full screen (so the taskbar and desktop come back) and reload it.
  win.webContents.on('render-process-gone', (_e, d) => {
    diag.log('window-crashed', d);
    leaveFullScreen();
    if (d && d.reason !== 'clean-exit') setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.reload(); }, 1500);
  });
  win.on('unresponsive', () => { diag.log('window-unresponsive'); leaveFullScreen(); });
  win.on('responsive', () => diag.log('window-responsive'));
  win.webContents.on('did-fail-load', (_e, code, desc) => diag.log('load-failed', { code, desc }));
  win.on('enter-full-screen', () => win.webContents.send('fullscreen', true));
  win.on('leave-full-screen', () => win.webContents.send('fullscreen', false));
}

function leaveFullScreen() {
  try { if (streamView && streamView.full) streamView.setFull(false); } catch {}
  try { if (win && !win.isDestroyed() && win.isFullScreen()) win.setFullScreen(false); } catch {}
}

// Hiding to the tray leaves full screen first, so a hidden window never keeps Windows in full screen mode.
function hideWindow() {
  if (!win || win.isDestroyed()) return;
  leaveFullScreen();
  setTimeout(() => { if (win && !win.isDestroyed()) win.hide(); }, win.isFullScreen() ? 300 : 0);
}

function showWindow() {
  // The window is closed after a while in the tray to free memory; open a new one.
  if (!win || win.isDestroyed()) { createWindow(); return; }
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}

function setupTray() {
  if (tray) return;
  const img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('Crimson Vault');
  const menu = () => Menu.buildFromTemplate([
    { label: 'Open Crimson Vault', click: showWindow },
    { label: 'Open the guide', click: () => showOverlay() },
    { label: 'Surprise me', click: () => { showWindow(); sendTo('app:command', 'surprise'); } },
    { label: 'Controller mode', click: () => { showWindow(); sendTo('app:command', 'tv'); } },
    { label: 'Anime', click: () => { showWindow(); setTimeout(() => sendTo('app:command', 'anime'), 400); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on('click', () => { if (win && win.isVisible() && win.isFocused()) hideWindow(); else showWindow(); });
}

// Start with Windows (quietly in the tray) and the show/hide hotkey.
function applyStartup() {
  const s = store.data.settings;
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!s.startWithWindows, args: ['--hidden'] });
  globalShortcut.unregisterAll();
  const key = s.hotkey === undefined ? 'Control+Alt+Space' : s.hotkey;
  if (key) {
    try {
      // In full screen the shortcut first leaves full screen, so it is always a way out.
      globalShortcut.register(key, () => {
        if (win && win.isFullScreen()) { leaveFullScreen(); showWindow(); return; }
        if (win && win.isVisible() && win.isFocused()) hideWindow(); else showWindow();
      });
    } catch {}
  }
  // The guide hotkey works everywhere, even with Crimson Vault minimized or in the tray.
  const gk = s.guideHotkey === undefined ? 'Control+Alt+G' : s.guideHotkey;
  if (gk) {
    let ok = false;
    try { ok = globalShortcut.register(gk, guideHotkey); } catch {}
    // Another app (a recorder, a GPU overlay) may already own the keys.
    if (!ok) { diag.log('guide-hotkey-taken', { key: gk }); setTimeout(() => sendTo('toast', { text: `${gk.replace(/Control/g, 'Ctrl')} is taken by another app. Pick another guide shortcut in Settings.`, kind: 'error' }), 8000); }
  }
  const padMode = helperMode();
  if (padWatch && padWatch.mode !== padMode) padWatch.restart(padMode);
}

// Data the phone remote can see and the things it can do.
function remoteApi() {
  const SRC = { steam: 'Steam', epic: 'Epic', gog: 'GOG', ubisoft: 'Ubisoft', xbox: 'Xbox', rockstar: 'Rockstar', riot: 'Riot', curseforge: 'CurseForge', app: 'App', msstore: 'Store', manual: 'Added' };
  const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return {
    async library() {
      const running = playtime ? playtime.running : new Set();
      const list = Object.values(store.data.items).filter((it) => !it.hidden && !it.missing && (it.installed || it.owned || it.manual) && !(it.parentId && !it.ungrouped));
      // One entry per game: an installed copy wins over owned copies with the same name.
      const best = new Map();
      for (const it of list) {
        const k = it.kind === 'game' ? norm(it.customName || it.name) : it.id;
        const cur = best.get(k);
        const score = (x) => (x.installed ? 2 : 0) + (running.has(x.id) ? 4 : 0) + (x.minutes || 0) / 1e9;
        if (!cur || score(it) > score(cur)) best.set(k, it);
      }
      return [...best.values()].map((it) => ({
        id: it.id, name: it.customName || it.name, kind: it.kind, source: it.source, sourceName: SRC[it.source] || it.source,
        installed: !!(it.installed || it.manual), owned: !!it.owned, favorite: !!it.favorite, hidden: !!it.hidden,
        cover: !!it.cover, minutes: minutesPlayed(it), lastPlayed: it.lastPlayed || 0, running: running.has(it.id),
        size: (it.meta && it.meta.sizeBytes) || 0, drive: it.installDir ? String(it.installDir).slice(0, 2).toUpperCase() : '',
      }));
    },
    async launch(id) {
      const it = store.data.items[id];
      try { await launchItem({ ...it, launch: withArgs(it.launch, (it.launchOpts || {}).args, it) }); it.lastPlayed = Date.now(); store.changed(); sendTo('toast', { text: `Started ${it.customName || it.name} from your phone` }); return { ok: true }; }
      catch (e) { return { ok: false, error: e.message }; }
    },
    async install(id) {
      const it = store.data.items[id];
      if (it.installed) return { ok: false, error: 'Already installed' };
      try { await launchItem(it); sendTo('toast', { text: `Install of ${it.customName || it.name} started from your phone` }); return { ok: true, message: 'The launcher on your PC opened the install.' }; }
      catch (e) { return { ok: false, error: e.message }; }
    },
    async uninstall(id) {
      const it = store.data.items[id];
      if (!it.installed || it.manual || it.kind !== 'game') return { ok: false, error: 'Only installed games can be uninstalled here' };
      try { const msg = await uninstall(it); setTimeout(() => rescan(true), 90 * 1000); sendTo('toast', { text: `Uninstall of ${it.customName || it.name} started from your phone` }); return { ok: true, message: msg }; }
      catch (e) { return { ok: false, error: e.message }; }
    },
    drives: () => getDrives().catch(() => []),
    async status() { return { running: [...(playtime ? playtime.running : [])] }; },
    // 0.28.0: the song playing on the PC. The cover only travels when it changed (k is the phone's).
    async media(k) {
      const st = media && media.state;
      if (!st || !st.active) return { active: false };
      let art = st.art || '';
      // When the player gives no cover, Crimson Vault finds one on Apple's iTunes artwork server. The PC
      // downloads it and passes it on as a picture, so the phone never contacts Apple itself.
      if (/^https:\/\/[a-z0-9.-]+\.mzstatic\.com\//i.test(art)) art = (await phoneArt(art)) || '';
      const key = art ? `${art.length}:${art.slice(-24)}` : '';
      const pos = Math.max(0, Number(st.posExact != null ? st.posExact : st.pos) || 0);
      return {
        active: true, title: st.title || '', artist: String(st.artist || '').split(/\s+—\s+/)[0], album: st.album || String(st.artist || '').split(/\s+—\s+/)[1] || '',
        playing: st.status === 'Playing', pos, dur: Number(st.dur) || 0, app: st.app || '',
        artKey: key, art: key && key !== k && /^data:image\/(png|jpe?g|bmp|gif);base64,/.test(art) ? art : undefined,
      };
    },
    mediaCommand(cmd) { if (media && ['toggle', 'next', 'prev'].includes(cmd)) media.command(cmd); },
    // 0.32.0: your reading list on the phone.
    async manga() {
      if (!manga) return { configured: false, entries: [] };
      try {
        const l = await manga.list(false);
        return { configured: l.configured, canEdit: l.canEdit, entries: (l.entries || []).filter((e) => e.status === 'CURRENT' || e.status === 'REPEATING' || e.status === 'PLANNING').slice(0, 80).map((e) => ({ id: e.mediaId, title: e.title, kind: e.kind, cover: e.cover, status: e.status, progress: e.progress, chapters: e.chapters, link: (e.targets[0] && e.targets[0].url) || e.url, site: (e.targets[0] && e.targets[0].site) || 'AniList' })) };
      } catch (e) { return { configured: true, error: e.message, entries: [] }; }
    },
    async mangaOpen(id) {
      if (!manga) return { ok: false };
      const l = await manga.list(false).catch(() => null);
      const e = l && l.entries.find((x) => x.mediaId === Number(id));
      if (!e) return { ok: false, error: 'Not on your list' };
      const t = e.targets[0];
      if (!t) return { ok: false, error: 'No reading site for this one yet. Add one on the Manga page.' };
      const r = manga.open(t.url, e, { mode: manga.mode || 'inapp' });
      if (r.mode === 'inapp') showWindow();
      sendTo('toast', { text: `Opened ${e.title} from your phone` });
      return { ok: true };
    },
    look() {
      const A = { crimson: '#e11d2e', scarlet: '#ff3040', ruby: '#c8174f', blood: '#a3101e', ember: '#f0452a', rose: '#ff4d7a', emerald: '#16a34a', violet: '#8b5cf6', azure: '#2f7cf6', pink: '#e8479a', gold: '#e0a100' };
      let k = 'crimson';
      try { const v = dataGuard.mirrorGet()['lib.accent']; if (v) k = JSON.parse(v); } catch {}
      return { accent: A[k] || A.crimson };
    },
    // 0.38.0: your anime on the phone (the same list as the Anime page, with where to watch each show).
    async anime() {
      if (!anilist || !anilist.configured) return { configured: false, entries: [] };
      let l;
      try { l = await anilist.list(false); } catch (e) { return { configured: true, error: e.message, entries: [] }; }
      let links = {};
      try {
        if (win && !win.isDestroyed()) links = await win.webContents.executeJavaScript(`(() => { const out = {}; const list = (S.anime && S.anime.entries) || []; if (typeof watchTargets !== 'function') return out; for (const e of list) { const t = watchTargets(e)[0]; if (t) out[e.mediaId] = { url: t.url, site: t.site, exact: !!t.exact }; } return out; })()`);
      } catch {}
      const pick = (e) => ({ id: e.mediaId, title: e.title, cover: e.cover, status: e.status, progress: e.progress || 0, episodes: e.episodes || 0, format: e.format || '', genres: (e.genres || []).slice(0, 3), next: e.next || null, avg: e.avg || 0, duration: e.duration || 24, link: (links[e.mediaId] && links[e.mediaId].url) || e.url, site: (links[e.mediaId] && links[e.mediaId].site) || 'AniList' });
      return { configured: true, canEdit: !!anilist.token, entries: (l.entries || []).filter((e) => ['CURRENT', 'REPEATING', 'PLANNING', 'PAUSED', 'COMPLETED'].includes(e.status)).slice(0, 300).map(pick) };
    },
    async animeStep(id, d) {
      try {
        const l = await anilist.list(false);
        const e = (l.entries || []).find((x) => x.mediaId === Number(id));
        if (!e) return { ok: false, error: 'Not on your list' };
        const progress = Math.max(0, (e.progress || 0) + (Number(d) < 0 ? -1 : 1));
        const done = e.episodes && progress >= e.episodes;
        const r = await anilist.save(e.mediaId, { progress, status: done ? 'COMPLETED' : e.status === 'PLANNING' ? 'CURRENT' : undefined });
        sendTo('anime:changed', {});
        return { ok: true, progress: r.progress, status: r.status };
      } catch (err) { return { ok: false, error: err.message }; }
    },
    // Open a show to watch on the PC (its first watch site), or the big spinning reel on the PC screen.
    async animeWatch(id) {
      const l = await this.anime();
      const e = l.entries.find((x) => x.id === Number(id));
      if (!e || !/^https:\/\//.test(e.link)) return { ok: false, error: 'No watch site for this one yet. Add one on the Anime page.' };
      shell.openExternal(e.link);
      return { ok: true, site: e.site };
    },
    spin(kind) {
      if (!win || win.isDestroyed()) return { ok: false };
      showWindow(); win.focus();
      win.webContents.executeJavaScript(kind === 'anime'
        ? `(() => { setView({ type: 'anime' }); setTimeout(() => { if (typeof animeSpin === 'function') animeSpin(); }, 450); })()`
        : `(() => { if (typeof surprise === 'function') surprise(); })()`).catch(() => {});
      return { ok: true };
    },
    // 0.34.0: the Arcade from your phone. The game plays on the PC; the phone is the controller.
    async arcade() {
      if (!win || win.isDestroyed()) return { games: [] };
      try {
        const games = await win.webContents.executeJavaScript(`(typeof ARCADE !== 'undefined' ? ARCADE.map((g) => { let b = ''; try { b = g.best(); } catch {} return { id: g.id, name: g.name, sub: g.sub, best: typeof b === 'number' ? b.toLocaleString() : String(b), bestLabel: g.bestLabel }; }) : [])`);
        const open = await win.webContents.executeJavaScript(`(() => { const t = document.querySelector('.game .game-title'); return t ? t.textContent : ''; })()`);
        return { games, open };
      } catch { return { games: [] }; }
    },
    arcadeOpen(id) {
      if (!/^[a-z0-9]{1,20}$/.test(String(id)) || !win || win.isDestroyed()) return { ok: false };
      showWindow(); win.focus();
      win.webContents.executeJavaScript(`(() => { const g = document.querySelector('.game .game-close'); if (g) g.click(); setView({ type: 'arcade' }); setTimeout(() => openGame(${JSON.stringify(String(id))}), g ? 400 : 150); })()`).catch(() => {});
      return { ok: true };
    },
    arcadeClose() { if (win && !win.isDestroyed()) win.webContents.executeJavaScript(`(() => { const g = document.querySelector('.game .game-close'); if (g) g.click(); })()`).catch(() => {}); return { ok: true }; },
    pad(mask) { if (win && !win.isDestroyed()) win.webContents.send('phone:pad', Math.max(0, Math.min(0xffff, Number(mask) || 0))); return { ok: true }; },
    async mangaStep(id, d) {
      if (!manga) return { ok: false };
      const l = await manga.list(false).catch(() => null);
      const e = l && l.entries.find((x) => x.mediaId === Number(id));
      if (!e) return { ok: false, error: 'Not on your list' };
      try { const r = await manga.save(e.mediaId, { progress: Math.max(0, e.progress + (Number(d) < 0 ? -1 : 1)), status: e.status === 'PLANNING' ? 'CURRENT' : undefined }); sendTo('manga:changed', {}); return { ok: true, progress: r.progress }; } catch (err) { return { ok: false, error: err.message }; }
    },
    // 0.30.0: mouse and keyboard, only when "Mouse and keyboard" is on for the phone remote.
    inputOn: () => !!store.data.settings.remoteInput,
    input(kind, q) {
      if (!store.data.settings.remoteInput) return { ok: false, error: 'Mouse and keyboard are off. Turn them on in Crimson Vault, Settings, Phone remote.' };
      if (!padWatch || !padWatch.proc) return { ok: false, error: 'The input helper is not running on the PC.' };
      const n = (v, lim) => Math.max(-lim, Math.min(lim, Math.round(Number(v) || 0)));
      let line = '';
      if (kind === 'move') line = `mm:${n(q.x, 800)}:${n(q.y, 800)}`;
      else if (kind === 'click') line = `mc:${['l', 'r', 'm', 'd', 'ld', 'lu'].includes(q.b) ? q.b : 'l'}`;
      else if (kind === 'scroll') line = `mw:${n(q.v, 20)}:${n(q.h, 20)}`;
      else if (kind === 'text') line = `kt:${Buffer.from(String(q.t || '').slice(0, 200), 'utf8').toString('base64')}`;
      else if (kind === 'key') {
        const parts = String(q.k || '').toLowerCase().split('+').slice(0, 4);
        const codes = parts.map((p) => VK[p] || (/^[a-z0-9]$/.test(p) ? p.toUpperCase().charCodeAt(0) : 0));
        if (!codes.length || codes.includes(0)) return { ok: false, error: 'Unknown key' };
        line = `kk:${codes.join('+')}`;
      }
      return padWatch.input(line) ? { ok: true } : { ok: false, error: 'That did not go through.' };
    },
    // 0.29.0: sound. SteelSeries Sonar's mixer when it runs, plus Windows volume keys either way.
    async sound() {
      let sonarState = null;
      let error = '';
      try { sonarState = await sonar.state(); } catch (e) { error = e.message; }
      return { sonar: sonarState, sonarError: error, system: !!(padWatch && padWatch.proc) };
    },
    async soundSet(kind, q) {
      try {
        if (kind === 'volume') await sonar.setVolume(String(q.id), Math.max(0, Math.min(1, Number(q.v) || 0)), String(q.mix || ''), String(q.mode || ''));
        else if (kind === 'mute') await sonar.setMute(String(q.id), q.m === '1' || q.m === 'true', String(q.mix || ''), String(q.mode || ''));
        else if (kind === 'chatmix') await sonar.setChatMix(Math.max(-1, Math.min(1, Number(q.b) || 0)));
        else if (kind === 'system') { if (!padWatch || !padWatch.volume(String(q.k))) return { ok: false, error: 'The volume helper is not running on the PC. Restart Crimson Vault.' }; }
        else return { ok: false, error: 'Unknown' };
        return { ok: true };
      } catch (e) { return { ok: false, error: e.message }; }
    },
  };
}

async function remoteInfo() {
  const i = remote.info();
  let qr = null;
  let qrError = null;
  if (i.url) {
    try { qr = await require('qrcode').toDataURL(i.url, { margin: 1, width: 240, color: { dark: '#0a0a0b', light: '#ffffff' } }); }
    catch (e) { qrError = /Cannot find module/.test(e.message) ? 'The QR code part is missing. Close Crimson Vault, run npm install in the app folder, then start it again. You can still type the link below into your phone.' : 'Could not make the QR code. Type the link below into your phone instead.'; }
  } else if (!i.error) qrError = 'No home network found. Connect this PC to your Wi-Fi or router and try again.';
  let tsQr = null;
  if (i.tsUrl) { try { tsQr = await require('qrcode').toDataURL(i.tsUrl, { margin: 1, width: 240, color: { dark: '#0a0a0b', light: '#ffffff' } }); } catch {} }
  return { ...i, qr, qrError, tsQr, enabled: !!store.data.settings.remoteEnabled, input: !!store.data.settings.remoteInput };
}

// Deals page data, cached for 6 hours. Price drops pop a Windows notification.
async function deals(force) {
  if (!force && dealsCache && Date.now() - dealsCache.at < services.SIX_HOURS) return dealsCache;
  const [wish, epic, other] = await Promise.all([
    services.wishlist(store, await getSteamId()).catch((e) => ({ error: e.message })),
    services.epicFree().catch(() => []),
    services.otherFree().catch(() => []),
  ]);
  const free = [...epic, ...other];
  dealsCache = { wish, free, at: Date.now() };
  store.changed();
  const s = store.data.settings;
  if (s.dealAlerts !== false && Notification.isSupported()) {
    for (const d of (wish.drops || []).slice(0, 3)) qol.notify({ hold: true, kind: 'deal', title: `Price drop: ${d.name}`, body: `$${d.from.toFixed(2)} → $${d.to.toFixed(2)}${d.discount ? ` (${d.discount}% off)` : ''}`, click: () => { showWindow(); sendTo('app:command', 'deals'); } });
    const seen = new Set(store.data.seenFree || []);
    const fkey = (f) => `${f.store}:${f.title}`;
    const fresh = free.filter((f) => f.now && !seen.has(fkey(f)) && !seen.has(f.title));
    const NAMES = { epic: 'Epic', steam: 'Steam', gog: 'GOG', ubisoft: 'Ubisoft' };
    if (fresh.length && store.data.seenFree) qol.notify({ hold: true, kind: 'deal', title: 'Free games to keep', body: fresh.slice(0, 5).map((f) => `${f.title} (${NAMES[f.store] || f.store})`).join(', '), click: () => { showWindow(); sendTo('app:command', 'deals'); } });
    store.data.seenFree = free.filter((f) => f.now).map(fkey);
  }
  return dealsCache;
}

async function newsFor(appids) {
  const out = [];
  for (const appid of appids.slice(0, 8)) {
    const c = newsCache.get(appid);
    if (c && Date.now() - c.at < 3 * 3600 * 1000) { out.push(...c.items); continue; }
    try { const items = await services.steamNews(appid, 4); newsCache.set(appid, { at: Date.now(), items }); out.push(...items); } catch {}
  }
  return out.sort((a, b) => b.date - a.date);
}

function registerIpc() {
  const item = (id) => store.data.items[id];

  ipcMain.handle('deals:get', (_e, force) => deals(!!force));
  ipcMain.handle('news:get', (_e, ids) => {
    const appids = [...new Set((ids || []).map((id) => { const it = item(id); return it && (it.steamAppId || (steamInfo && steamInfo.appIdFor(it))); }).filter(Boolean))];
    return newsFor(appids);
  });
  ipcMain.handle('remote:info', () => remoteInfo());
  ipcMain.handle('remote:set', async (_e, on) => { store.data.settings.remoteEnabled = !!on; store.changed(); if (on) remote.start(); else remote.stop(); if (padWatch && padWatch.mode !== helperMode()) padWatch.restart(helperMode()); return remoteInfo(); });
  ipcMain.handle('remote:input', async (_e, on) => { store.data.settings.remoteInput = !!on; store.changed(); return remoteInfo(); });
  ipcMain.handle('remote:newToken', async () => { remote.newToken(); return remoteInfo(); });
  ipcMain.handle('remote:tailscale', async (_e, on) => { store.data.settings.remoteTailscale = !!on; store.changed(); return remoteInfo(); });
  ipcMain.handle('app:applyStartup', () => applyStartup());
  // Power menu on Home. The renderer asks first; restart and shut down wait a few seconds.
  ipcMain.handle('app:power', async (_e, action) => {
    if (action === 'quit') { quitting = true; app.quit(); return { ok: true }; }
    if (process.platform !== 'win32') return { error: 'Only on Windows' };
    const { execFile } = require('child_process');
    const run = (cmd, args) => new Promise((res) => execFile(cmd, args, { windowsHide: true }, (err) => res(err ? { error: 'Windows did not allow that.' } : { ok: true })));
    if (action === 'lock') return run('rundll32.exe', ['user32.dll,LockWorkStation']);
    if (action === 'restart') return run('shutdown', ['/r', '/t', '5']);
    if (action === 'shutdown') return run('shutdown', ['/s', '/t', '5']);
    if (action === 'sleep') { const r = await runPowerShell("Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)").catch(() => null); return r === null ? { error: 'Windows did not allow sleep.' } : { ok: true }; }
    return { error: 'Unknown action' };
  });
  ipcMain.handle('app:pickExe', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Programs', extensions: ['exe', 'bat', 'cmd', 'lnk'] }] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('app:openUrl', (_e, url) => { if (/^(https:\/\/|steam:\/\/|ms-settings:|com\.epicgames\.launcher:\/\/|goggalaxy:\/\/|steelseries-gg:\/\/)/.test(String(url))) shell.openExternal(url); });

  ipcMain.handle('library:get', () => snapshot());
  ipcMain.handle('library:rescan', () => rescan(false));

  ipcMain.handle('item:launch', async (_e, id) => {
    const it = item(id);
    if (!it) return { ok: false, error: 'Not found' };
    try {
      const o = it.launchOpts || {};
      const ctx = {};
      const notes = o.before && o.before.length ? await runActions(o.before, ctx) : [];
      if (o.after && o.after.length || ctx.savedPlan) afterRun.set(it.id, { actions: [...(o.after || []), ...(ctx.savedPlan ? [{ type: 'restorePower' }] : [])], ctx, at: Date.now() });
      await launchItem({ ...it, launch: withArgs(it.launch, o.args, it) });
      if (notes.length) sendTo('toast', { text: notes.join(' · '), kind: 'error' });
      it.lastPlayed = Date.now();
      it.playCount = (it.playCount || 0) + 1;
      store.changed();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('item:update', (_e, id, patch) => {
    const it = store.updateItem(id, patch || {});
    if (it && 'customName' in (patch || {}) && !it.coverLocked) {
      // A new name may find better art.
      it.coverTried = 0;
      if (!it.coverHint && !it.steamAppId) {
        covers.removeFile(it.cover);
        it.cover = null;
      }
      covers.enqueue(id);
    }
    store.changed();
    return !!it;
  });

  ipcMain.handle('item:remove', (_e, id) => {
    store.removeItem(id);
    store.changed();
  });

  ipcMain.handle('item:addManual', (_e, data) => {
    if (!data || !data.target) return null;
    const it = store.addManual(data);
    store.changed();
    covers.enqueue(it.id);
    return it.id;
  });

  ipcMain.handle('item:openFolder', (_e, id) => {
    const it = item(id);
    if (it && it.installDir) shell.openPath(it.installDir);
  });

  ipcMain.handle('dialog:pickFile', async (_e, kind) => {
    const filters =
      kind === 'image'
        ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
        : [{ name: 'Programs and shortcuts', extensions: ['exe', 'lnk', 'url', 'bat', 'cmd'] }, { name: 'All files', extensions: ['*'] }];
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
    return r.canceled ? null : r.filePaths[0];
  });

  ipcMain.handle('dialog:pickFolder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });

  ipcMain.handle('category:create', (_e, name, parentId) => {
    const c = store.addCategory(name, parentId || null);
    store.changed();
    return c.id;
  });
  ipcMain.handle('category:rename', (_e, id, name) => { store.renameCategory(id, name); store.changed(); });
  ipcMain.handle('category:delete', (_e, id) => { store.deleteCategory(id); store.changed(); });
  ipcMain.handle('category:move', (_e, id, parentId, beforeId) => {
    const ok = store.moveCategory(id, parentId || null, beforeId || null);
    store.changed();
    return ok;
  });

  ipcMain.handle('stream:bounds', (_e, b) => { if (streamView) streamView.set(b); });
  ipcMain.handle('stream:full', (_e, v) => streamView && streamView.setFull(v));
  ipcMain.handle('stream:stop', () => streamView && streamView.stop());
  ipcMain.handle('remoteplay:stats', () => (rpTrack ? rpTrack.stats() : null));
  // A console through a USB HDMI capture card, in its own window. Counts as Remote Play time.
  ipcMain.handle('capture:open', () => openCaptureWindow(win, {
    onOpen: () => { if (rpTrack) rpTrack.start('capture'); sendTo('capture:state', { open: true }); },
    onClose: () => { if (rpTrack) rpTrack.stop('capture'); sendTo('capture:state', { open: false }); },
  }));
  ipcMain.handle('capture:close', () => closeCapture());
  ipcMain.handle('capture:state', () => ({ open: captureOpen() }));
  ipcMain.handle('stream:state', () => ({ open: !!(streamView && streamView.open), full: !!(streamView && streamView.full) }));
  ipcMain.handle('discord:openApp', () => shell.openExternal('discord://'));
  ipcMain.handle('voice:get', () => voiceState);
  ipcMain.handle('voice:connect', async () => { try { configureVoice(); await discordVoice.authorize(); return { ok: true }; } catch (e) { diag.log('voice-auth-failed', { e: e.message }); return { ok: false, error: e.message }; } });
  ipcMain.handle('voice:signOut', () => { if (discordVoice) discordVoice.signOut(); return { ok: true }; });
  ipcMain.handle('voice:mute', async (_e, v) => { try { await discordVoice.setMute(v); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle('voice:deaf', async (_e, v) => { try { await discordVoice.setDeaf(v); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle('voice:leave', async () => { try { await discordVoice.leave(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle('anime:sites', (_e, list) => { animeSites = (Array.isArray(list) ? list : []).slice(0, 40).map((x) => ({ domain: String(x.domain || '').slice(0, 80), name: String(x.name || '').slice(0, 60) })).filter((x) => x.domain); });
  ipcMain.handle('anime:recent', () => (animeWatch ? { recent: animeWatch.recent(), today: animeWatch.today(), now: animeWatch.current() } : null));
  ipcMain.handle('presence:hint', (_e, hint) => { uiHint = hint && typeof hint === 'object' ? hint : {}; updateMusicPresence(); updatePresence(); });
  // 0.31.0: minutes played, watched and listened for each day (games come from play sessions, kept
  // as daily totals too so days stay after old sessions are trimmed).
  ipcMain.handle('stats:days', () => {
    // 0.33.0: this PC's days plus those of your other PCs (Sync), added up.
    const out = localDays();
    for (const b of Object.values(store.data.syncDevices || {})) {
      for (const [k, v] of Object.entries(b.days || {})) {
        const o = out[k] || (out[k] = { g: 0, a: 0, m: 0, e: 0, r: 0 });
        for (const f of ['g', 'a', 'm', 'e', 'r']) o[f] += Number(v[f]) || 0;
      }
    }
    return out;
  });
  function localDays() {
    const d = store.data;
    if (!d.gameDays || typeof d.gameDays !== 'object') d.gameDays = {};
    const fresh = {};
    let oldest = Infinity;
    for (const x of d.sessions || []) {
      if (!(x.e > x.s)) continue;
      oldest = Math.min(oldest, x.s);
      let t = x.s;
      while (t < x.e) {
        const day = new Date(t); day.setHours(24, 0, 0, 0);
        const end = Math.min(x.e, day.getTime());
        const k = dayKey(t);
        fresh[k] = (fresh[k] || 0) + (end - t) / 60000;
        t = end;
      }
    }
    // Days the sessions still fully cover are recounted; older days keep their saved total.
    const from = oldest === Infinity ? '9999' : dayKey(oldest);
    for (const k of Object.keys(d.gameDays)) if (k > from) delete d.gameDays[k];
    for (const [k, v] of Object.entries(fresh)) if (k > from || !d.gameDays[k]) d.gameDays[k] = Math.round(v * 10) / 10;
    const keys = Object.keys(d.gameDays).sort();
    for (const k of keys.slice(0, -400)) delete d.gameDays[k];
    const anime = (d.anime && d.anime.mins) || {};
    const eps = (d.anime && d.anime.days) || {};
    const music = (d.music && d.music.days) || {};
    const read = (d.reading && d.reading.mins) || {};
    const out = {};
    for (const k of new Set([...Object.keys(d.gameDays), ...Object.keys(anime), ...Object.keys(music), ...Object.keys(read)])) {
      out[k] = { g: d.gameDays[k] || 0, a: anime[k] || 0, m: music[k] || 0, e: eps[k] || 0, r: read[k] || 0 };
    }
    store.saveSoon();
    return out;
  }
  globalThis.__cvLocalDays = localDays;
  ipcMain.handle('stats:anime', () => {
    // Your shows from every synced PC, joined by show (AniList id) and added up.
    const all = {};
    const add = (series) => { for (const [k, x] of Object.entries(series || {})) {
      const o = all[k];
      if (!o) { all[k] = { ...x, eps: [...(x.eps || [])] }; continue; }
      o.ms = (o.ms || 0) + (x.ms || 0); o.n = (o.n || 0) + (x.n || 0);
      for (const e of x.eps || []) if (!o.eps.includes(e)) o.eps.push(e);
      o.first = Math.min(o.first || Infinity, x.first || Infinity); o.last = Math.max(o.last || 0, x.last || 0);
      for (const f of ['cover', 'url', 'genres', 'tags', 'format', 'year', 'total', 'id']) if (!o[f] || (Array.isArray(o[f]) && !o[f].length)) o[f] = x[f];
    } };
    add(store.data.anime && store.data.anime.series);
    for (const b of Object.values(store.data.syncDevices || {})) add(b.anime && b.anime.series);
    return Object.values(all).map((x) => ({ id: x.id || 0, name: x.name, cover: x.cover || '', url: x.url || '', genres: x.genres || [], tags: x.tags || [], format: x.format || '', year: x.year || 0, total: x.total || 0, eps: (x.eps || []).length, n: x.n || 0, min: Math.round((x.ms || 0) / 60000), first: x.first || 0, last: x.last || 0 }));
  });
  ipcMain.handle('music:stats', () => {
    const m = mergedMusic();
    const mo = m.months[monthKey()] || { songs: {}, artists: {}, ms: 0 };
    const top = (obj, by) => Object.values(obj).sort((a, b) => (b[by] || 0) - (a[by] || 0)).slice(0, 60);
    return {
      songs: top(m.songs, 'n'), artists: top(m.artists, 'n'),
      albums: Object.values(m.albums || {}).sort((a, b) => (b.n || 0) - (a.n || 0)).slice(0, 12).map((x) => ({ t: x.t, a: x.a, n: x.n, songs: (x.songs || []).length })),
      totalMs: Object.values(m.artists).reduce((t, x) => t + (x.ms || 0), 0),
      plays: Object.values(m.songs).reduce((t, x) => t + (x.n || 0), 0),
      month: {
        ms: mo.ms || 0,
        songs: Object.entries(mo.songs).map(([k, n]) => ({ ...(m.songs[k] || { t: k, a: '' }), n })).sort((a, b) => b.n - a.n).slice(0, 20),
        artists: Object.entries(mo.artists).map(([k, n]) => ({ a: (m.artists[k] || { a: k }).a, n })).sort((a, b) => b.n - a.n).slice(0, 20),
      },
    };
  });
  ipcMain.handle('discord:testPresence', () => {
    rpc.configure((store.data.settings.discordClientId || DISCORD_APP_ID || '').trim(), true);
    rpc.set({ details: 'Testing Crimson Vault', state: 'Rich Presence works', image: APP_ICON_URL, imageText: 'Crimson Vault', start: Date.now() });
    setTimeout(updatePresence, 15000);
    return { ok: !!rpc.clientId, connected: rpc.ready };
  });
  ipcMain.handle('item:storeInfo', (_e, id) => storeInfo(store.data.items[id]));
  // Lowest official and keyshop prices for a game, from GG.deals (needs a key in Settings).
  // ---------- 0.22.0: the Store page. Any game on Steam, searched or browsed, with prices. ----------
  ipcMain.handle('store:search', (_e, term) => storeSearch(term));
  ipcMain.handle('store:featured', () => storeFeatured());
  ipcMain.handle('store:app', (_e, appid) => storeApp(appid));
  ipcMain.handle('store:prices', (_e, appid) => {
    if (!ggDeals) ggDeals = new GgDeals(() => store.data.settings);
    return ggDeals.prices(appid);
  });
  ipcMain.handle('item:keyshopPrices', async (_e, id) => {
    const it = store.data.items[id];
    if (!it || it.kind !== 'game') return { none: true };
    const appid = it.steamAppId || (steamInfo && steamInfo.appIdFor(it));
    if (!appid) return { nosteam: true };
    if (!ggDeals) ggDeals = new GgDeals(() => store.data.settings);
    return ggDeals.prices(appid);
  });
  ipcMain.handle('stats:sessions', () => {
    const own = (store.data.sessions || []).slice(-1000);
    const devs = Object.values(store.data.syncDevices || {});
    if (!devs.length) return own;
    // Sessions from your other PCs, pointed at the same game here when you have it.
    const byKey = new Map(Object.values(store.data.items).map((it) => [itemKey(it), it.id]));
    const more = [];
    for (const b of devs) for (const x of b.sessions || []) more.push({ id: byKey.get(x.k) || `sync:${x.k}`, s: x.s, e: x.e, console: !!x.c, pc: b.deviceName, name: (b.names || {})[x.k] });
    return [...own, ...more].sort((a, b) => a.s - b.s).slice(-2500);
  });
  ipcMain.handle('item:focus', (_e, id) => focusGame(store.data.items[id]));

  ipcMain.handle('settings:update', (_e, patch) => {
    const before = store.data.settings;
    patch = { ...patch };
    delete patch.anilistAuth;
    store.data.settings = { ...before, ...patch };
    if ('anilistUser' in patch && patch.anilistUser !== before.anilistUser && anilist) anilist.cache = null;
    if (['discordClientId', 'discordPresence', 'discordBrowsing', 'discordMusicClientId', 'discordMusic', 'discordButton', 'discordAnime', 'discordAnimeClientId', 'discordRecent'].some((k) => k in patch)) { updatePresence(); updateMusicPresence(); updateAnimePresence(); }
    if (['discordClientId', 'discordClientSecret', 'discordVoiceOn'].some((k) => k in patch)) configureVoice();
    const keyChanged = 'steamGridDbKey' in patch && patch.steamGridDbKey !== before.steamGridDbKey;
    if (ggDeals && ['ggDealsKey', 'ggDealsRegion'].some((k) => k in patch && patch[k] !== before[k])) ggDeals.clear();
    store.changed();
    if (keyChanged) {
      covers.keyError = false;
      covers.refetchMissing();
    }
    media.configure({ enabled: store.data.settings.musicEnabled !== false, anyApp: !!store.data.settings.musicAnyApp });
    if (['steamApiKey', 'steamId', 'openXblKey'].some((k) => k in patch && patch[k] !== before[k])) {
      steamIdCache = null;
      if ('openXblKey' in patch) delete store.data.settings.xboxXuid;
      setTimeout(() => friends.refresh(), 500);
    }
    if (['genreSort', 'steamCollections'].some((k) => k in patch && patch[k] !== before[k])) {
      for (const it of Object.values(store.data.items)) if (it.catAuto !== false && it.kind === 'game') it.categoryId = store.resolveCategoryPath(it.defaultCategory || 'Games');
      applyAutoCategories();
      store.changed();
    }
    const ownedKeys = ['steamApiKey', 'steamId', 'gogOwned', 'openXblKey', 'ubisoftOwned'];
    if (ownedKeys.some((k) => k in patch && patch[k] !== before[k])) {
      rescan(false);
      return;
    }
    if (('includeApps' in patch && patch.includeApps !== before.includeApps) || ('curseforgeInstancesPath' in patch && patch.curseforgeInstancesPath !== before.curseforgeInstancesPath)) {
      rescan(true);
    }
  });

  ipcMain.handle('covers:options', (_e, id, term) => covers.options(id, term));
  ipcMain.handle('covers:apply', (_e, id, url) => covers.apply(id, url));
  ipcMain.handle('covers:file', async (_e, id) => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] });
    if (r.canceled) return false;
    return covers.applyFile(id, r.filePaths[0]);
  });
  ipcMain.handle('covers:reset', (_e, id) => covers.reset(id));
  ipcMain.handle('covers:refetchMissing', () => { covers.keyError = false; covers.refetchMissing(); });

  ipcMain.handle('update:get', () => updater.state);
  ipcMain.handle('update:check', () => updater.check());
  // 0.32.2: release notes for What's new, from the README (latest) and CHANGELOG.md (the rest) on GitHub.
  let changelogCache = null;
  ipcMain.handle('app:changelog', async () => {
    if (changelogCache && Date.now() - changelogCache.at < 60 * 60 * 1000) return changelogCache.data;
    const get = async (f) => { const r = await fetch(`https://raw.githubusercontent.com/Cade4537/library-app/main/${f}`, { signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error(`GitHub answered ${r.status}`); return r.text(); };
    try {
      const [readme, log] = await Promise.all([get('README.md'), get('CHANGELOG.md')]);
      const out = [];
      for (const text of [readme, log]) {
        const parts = text.split(/^## What's new in /m).slice(1);
        for (const p of parts) {
          const head = p.split('\n')[0];
          const m = /^(\d+\.\d+\.\d+)(?::\s*(.*))?/.exec(head);
          if (!m || out.some((x) => x.v === m[1])) continue;
          const body = p.split('\n').slice(1).join('\n').split(/^(?:## |Older releases are in )/m)[0].trim();
          out.push({ v: m[1], title: (m[2] || '').trim(), body: body.slice(0, 8000) });
        }
      }
      const num = (v) => v.split('.').map(Number);
      out.sort((a, b) => { const x = num(a.v), y = num(b.v); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; });
      changelogCache = { at: Date.now(), data: { ok: true, releases: out } };
      return changelogCache.data;
    } catch (e) { return { ok: false, error: e.message, releases: [] }; }
  });
  ipcMain.handle('update:install', async () => {
    // Save everything and write Electron's storage to disk before the installer closes the app.
    try { if (playtime) playtime.flushSessions(); if (store) store.saveNow(); dataGuard.flush(require('electron').session); } catch {}
    await new Promise((r) => setTimeout(r, 600));
    return updater.install();
  });
  // Preferences mirror (see dataguard.js): read once by the window's preload, written as they change.
  ipcMain.on('prefs:mirrorGet', (e) => { e.returnValue = dataGuard.mirrorGet(); });
  ipcMain.on('prefs:mirror', (_e, obj) => { if (dataGuard.mirrorSet(obj) && store && !applyingPrefs) { store.data.prefsAt = Date.now(); store.saveSoon(); } });
  // ---------- 0.33.0: Sync between your PCs ----------
  ipcMain.handle('sync:state', () => (sync ? sync.state() : { enabled: false, peers: [] }));
  ipcMain.handle('sync:set', (_e, on) => sync.setEnabled(!!on));
  ipcMain.handle('sync:code', () => sync.makeCode());
  ipcMain.handle('sync:pair', (_e, addr, code) => sync.pair(addr, code));
  ipcMain.handle('sync:now', async () => { await sync.syncAll(); return sync.state(); });
  ipcMain.handle('sync:remove', (_e, id) => sync.removePeer(id));
  ipcMain.handle('sync:names', (_e, profile, device) => { store.data.settings.syncProfileName = String(profile || '').slice(0, 40); store.data.settings.syncDeviceName = String(device || '').slice(0, 40); store.changed(); sync.emit(); return sync.state(); });
  ipcMain.handle('sync:send', async (_e, id) => { const p = sync.peers().find((x) => x.id === id); return p ? sync.syncWith(p, { force: true }) : { ok: false, error: 'Not paired' }; });
  ipcMain.handle('sync:online', () => { if (sync) setTimeout(() => sync.syncAll().catch(() => {}), 3000); });
  // 0.35.0: your library backups (Settings, App), and putting one back.
  ipcMain.handle('backups:list', () => {
    const fs = require('fs');
    const dir = require('path').join(app.getPath('userData'), 'backups');
    try { return fs.readdirSync(dir).filter((n) => /^library-.*\.json$/.test(n)).map((n) => { const st = fs.statSync(require('path').join(dir, n)); return { name: n, at: st.mtimeMs, size: st.size }; }).sort((a, b) => b.at - a.at); } catch { return []; }
  });
  ipcMain.handle('backups:restore', async (_e, name) => {
    const fs = require('fs'); const p = require('path');
    if (!/^library-[\w.-]+\.json$/.test(String(name))) return { ok: false };
    const src = p.join(app.getPath('userData'), 'backups', name);
    try { const j = JSON.parse(fs.readFileSync(src, 'utf8')); if (!j || !j.items) throw new Error('That backup cannot be read.'); } catch (e) { return { ok: false, error: e.message }; }
    store.saveNow();
    fs.copyFileSync(store.file, p.join(app.getPath('userData'), 'backups', `library-before-restore-${Date.now()}.json`));
    store.saveNow = () => {}; store.saveSoon = () => {}; // nothing may write over the restored file before the restart
    fs.copyFileSync(src, store.file);
    setTimeout(() => { app.relaunch(); app.exit(0); }, 400);
    return { ok: true };
  });
  ipcMain.handle('reader:clear', async () => {
    try { if (manga) manga.closeView(); await require('electron').session.fromPartition('persist:reader').clearStorageData(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('app:showFile', (_e, f) => { if (typeof f === 'string' && f) shell.showItemInFolder(f); });
  ipcMain.handle('sync:export', async () => {
    const r = await dialog.showSaveDialog(win, { title: 'Save a transfer file', defaultPath: `Crimson Vault transfer ${new Date().toISOString().slice(0, 10)}.cvsync`, filters: [{ name: 'Crimson Vault transfer', extensions: ['cvsync'] }] });
    if (r.canceled || !r.filePath) return { ok: false };
    require('fs').writeFileSync(r.filePath, require('zlib').gzipSync(Buffer.from(JSON.stringify(sync.exportFile()))));
    return { ok: true, file: r.filePath };
  });
  ipcMain.handle('sync:import', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Open a transfer file', properties: ['openFile'], filters: [{ name: 'Crimson Vault transfer', extensions: ['cvsync'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    try {
      let buf = require('fs').readFileSync(r.filePaths[0]);
      if (buf.length > 80 * 1024 * 1024) return { ok: false, error: 'That file is too large.' };
      try { buf = require('zlib').gunzipSync(buf); } catch {}
      return sync.importFile(JSON.parse(buf.toString('utf8')));
    } catch (e) { return { ok: false, error: `Could not read that file: ${e.message}` }; }
  });

  ipcMain.handle('media:get', () => media.state);
  ipcMain.handle('media:command', (_e, cmd) => media.command(cmd));
  // Now Playing: lyrics (LRCLIB) and artwork (iTunes, Deezer) for the current song.
  // SteelSeries Sonar: volume, mute and chat mix for each channel (all on this PC).
  const sonarSafe = (fn) => async (_e, ...a) => { try { const r = await fn(...a); return r && r.ok ? r : { ok: true, result: r }; } catch (e) { return { ok: false, error: e.message, code: e.code || '' }; } };
  ipcMain.handle('overlay:hide', () => hideOverlay());
  ipcMain.handle('ws:state', () => (workspace ? workspace.state() : { on: false, displays: [] }));
  ipcMain.handle('ws:set', (_e, patch) => { const st = workspace.set(patch || {}); if (padWatch && padWatch.mode !== helperMode()) padWatch.restart(helperMode()); return st; });
  ipcMain.handle('ws:arrange', () => { if (workspace) workspace.apply(true); return true; });
  // The side screen hands pages, details and settings to the main window, which stays where it is.
  ipcMain.handle('side:command', (_e, cmd) => { if (cmd && typeof cmd === 'object' && win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); win.webContents.send('app:command', cmd); } });
  ipcMain.handle('overlay:command', (_e, cmd) => { if (cmd && (typeof cmd === 'string' || typeof cmd === 'object')) commandMain(cmd); });
  ipcMain.handle('sonar:state', sonarSafe(() => sonar.state()));
  ipcMain.handle('sonar:volume', sonarSafe((id, v, mix, mode) => sonar.setVolume(String(id), Number(v), String(mix || ''), String(mode || ''))));
  ipcMain.handle('sonar:mute', sonarSafe((id, m, mix, mode) => sonar.setMute(String(id), !!m, String(mix || ''), String(mode || ''))));
  ipcMain.handle('sonar:chatMix', sonarSafe((b) => sonar.setChatMix(Number(b))));
  ipcMain.handle('sonar:mode', sonarSafe((m) => sonar.setMode(String(m))));
  ipcMain.handle('music:lyrics', async (_e, t) => { try { return await lyrics.lyrics(t || {}); } catch { return { error: 'Lyrics could not be reached right now.' }; } });
  ipcMain.handle('music:extras', async (_e, t) => { try { return await lyrics.extras(t || {}); } catch { return {}; } });
  ipcMain.handle('media:openApp', async () => {
    const found = Object.values(store.data.items).find((i) => i.launch && i.launch.type === 'aumid' && /^AppleInc\.AppleMusic/i.test(i.launch.target));
    try {
      await launchItem(found || { launch: { type: 'aumid', target: APPLE_MUSIC_AUMID } });
      return true;
    } catch {
      shell.openExternal(APPLE_MUSIC_STORE);
      return false;
    }
  });

  ipcMain.handle('app:version', () => app.getVersion());

  // ---------- connections ----------
  ipcMain.handle('auth:epicSignIn', async () => {
    try {
      const a = await auth.epicSignIn(win);
      if (!a) return { ok: false };
      store.data.settings.epicAuth = a;
      epic.reset();
      store.changed();
      setTimeout(() => friends.refresh(), 1500);
      rescan(false);
      return { ok: true, name: a.displayName };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });
  ipcMain.handle('auth:ubisoftSignIn', async () => {
    const ok = await ubisoft.signIn(win).catch(() => false);
    if (!ok) return { ok: false };
    store.data.settings.ubisoftActivity = true;
    const r = await ubisoft.refresh(true);
    store.changed();
    return { ok: true, count: r && r.count, error: r && r.error };
  });
  ipcMain.handle('auth:ubisoftSignOut', async () => {
    await ubisoft.signOut().catch(() => {});
    store.changed();
  });
  ipcMain.handle('auth:ubisoftRefresh', async () => { const r = await ubisoft.refresh(true); store.changed(); return r; });
  ipcMain.handle('auth:epicSignOut', async () => {
    delete store.data.settings.epicAuth;
    epic.reset();
    setTimeout(() => friends.refresh(), 200);
    await auth.epicSignOut().catch(() => {});
    store.changed();
  });
  ipcMain.handle('auth:steamSignIn', async () => {
    try {
      const ok = await auth.steamSignIn(win);
      if (!ok) return { ok: false };
      store.data.settings.steamFamily = true;
      store.changed();
      rescan(false);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });
  ipcMain.handle('auth:steamSignOut', async () => {
    store.data.settings.steamFamily = false;
    await auth.steamSignOut().catch(() => {});
    store.changed();
  });
  ipcMain.handle('auth:xboxSignIn', async () => {
    const r = await xbox.signIn(win);
    if (r.ok) { rescan(false); setTimeout(() => friends.refresh(), 1000); }
    return r;
  });
  ipcMain.handle('auth:xboxSignOut', async () => {
    await xbox.signOut();
    friends.refresh();
  });
  ipcMain.handle('auth:testXbox', async (_e, key) => {
    try {
      const acc = await require('./src/main/xbl').xblAccount(String(key || '').trim());
      return { ok: true, gamertag: acc.gamertag };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  // ---------- details, friends, remote play ----------
  ipcMain.handle('item:achievements', async (_e, id) => {
    const it = item(id);
    if (!it) return { error: 'Not found' };
    return getAchievements(store, it, await getSteamId(), xbox, epic);
  });
  ipcMain.handle('friends:get', () => friends.state);
  ipcMain.handle('storage:drives', () => getDrives().catch(() => []));
  // AniList (the Anime page)
  ipcMain.handle('manga:list', async (_e, force) => { try { return await manga.list(!!force); } catch (e) { return { configured: !!(anilist && anilist.configured), error: e.message, entries: manga && manga.cache ? manga.decorate(manga.cache).entries : [] }; } });
  ipcMain.handle('manga:search', async (_e, q) => { try { return { ok: true, results: await manga.search(q) }; } catch (e) { return { ok: false, error: e.message, results: [] }; } });
  ipcMain.handle('manga:save', async (_e, id, patch) => { try { return { ok: true, entry: await manga.save(id, patch || {}) }; } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle('manga:open', (_e, url, entry, opts) => (manga ? manga.open(url, entry, opts || {}) : { ok: false }));
  ipcMain.handle('manga:sites', (_e, list, mode) => { if (manga) { manga.setSites(list); if (['inapp', 'window', 'browser'].includes(mode)) manga.mode = mode; } return true; });
  ipcMain.handle('reader:bounds', (_e, b) => { if (manga) manga.setBounds(b); });
  ipcMain.handle('reader:cmd', (_e, cmd) => { if (manga && ['back', 'forward', 'reload', 'browser', 'window', 'close', 'full', 'mute', 'copy', 'zoomin', 'zoomout', 'zoom0'].includes(cmd)) manga.command(cmd); });
  ipcMain.handle('reader:state', () => (manga ? manga.state() : { open: false }));
  ipcMain.handle('anime:list', async (_e, force) => { try { return await anilist.list(!!force); } catch (e) { return { configured: anilist.configured, error: e.message, entries: (anilist.cache && anilist.cache.entries) || [] }; } });
  ipcMain.handle('anime:save', async (_e, mediaId, patch) => { try { return { ok: true, entry: await anilist.save(mediaId, patch || {}) }; } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle('anime:search', async (_e, q) => { try { return { ok: true, results: await anilist.search(q) }; } catch (e) { return { ok: false, error: e.message, results: [] }; } });
  ipcMain.handle('anime:signIn', async (_e, clientId) => anilist.signIn(win, clientId));
  ipcMain.handle('anime:signOut', async () => { await anilist.signOut(); return true; });
  ipcMain.handle('alerts:sync', (_e, p) => { store.data.settings.friendAlertPrefs = { on: p && p.on !== false, mode: (p && p.mode) || 'owned', muted: (p && Array.isArray(p.muted) ? p.muted : []).slice(0, 500) }; store.changed(); });
  ipcMain.handle('qol:pending', () => { const l = (qol && qol.pending) || []; if (qol) qol.pending = []; return l; });
  // Settings backup: everything except keys, tokens and sign ins.
  const SECRET = /key|token|auth|secret|password|cookie|xboxlive|epic|ubisoft|refresh|session|ticket/i;
  ipcMain.handle('settings:backup', () => Object.fromEntries(Object.entries(store.data.settings).filter(([k]) => !SECRET.test(k))));
  ipcMain.handle('settings:restore', (_e, s) => {
    if (!s || typeof s !== 'object') return false;
    for (const [k, v] of Object.entries(s)) if (!SECRET.test(k) && k.length < 60) store.data.settings[k] = v;
    store.changed();
    applyStartup();
    return true;
  });
  ipcMain.handle('power:restart', () => { if (power) power.restart(); });
  ipcMain.handle('power:state', () => (power ? power.state() : null));
  ipcMain.handle('power:check', async () => { if (power) await power.health().catch(() => {}); return power ? power.state() : null; });
  ipcMain.handle('console:state', () => (consolePlay ? consolePlay.state() : null));
  ipcMain.handle('console:check', async () => { if (!consolePlay || !consolePlay.enabled()) return consolePlay ? consolePlay.state() : null; try { await consolePlay.check(); consolePlay.error = ''; } catch (e) { consolePlay.error = e.message; } return consolePlay.state(); });
  ipcMain.handle('qol:downloads', () => (qol ? qol.downloads().catch(() => []) : []));
  ipcMain.handle('qol:battery', () => (qol ? qol.battery().catch(() => null) : null));
  ipcMain.handle('qol:screenshots', async (_e, id) => (qol ? (await qol.screenshots(item(id)).catch(() => [])).map((f) => ({ url: fileUrl(f.path), t: f.t, path: f.path })) : []));
  ipcMain.handle('qol:showFile', (_e, p) => { if (typeof p === 'string' && /\.(png|jpe?g)$/i.test(p) && fs.existsSync(p)) shell.showItemInFolder(p); });
  ipcMain.handle('item:uninstall', async (_e, id) => {
    const it = item(id);
    if (!it) return { ok: false, error: 'Not found' };
    try {
      const msg = await uninstall(it);
      setTimeout(() => rescan(true), 90 * 1000);
      return { ok: true, message: msg };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });
  ipcMain.handle('launchers:get', () => getLaunchers(store, lastRegistry, (p) => app.getFileIcon(p, { size: 'large' })));
  ipcMain.handle('launchers:open', async (_e, id) => openLauncher(store, lastRegistry, id));
  ipcMain.handle('friends:refresh', () => friends.refresh());
  ipcMain.handle('friends:link', (_e, a, b) => friends.link(a, b));
  ipcMain.handle('friends:unlink', (_e, keys) => friends.unlink(keys));
  ipcMain.handle('friends:remove', async (_e, key) => {
    const r = await friends.remove(String(key || ''));
    if (r.openProfile) { shell.openExternal(r.openProfile); return { ok: true, message: 'Steam opened their profile. Use the ... menu there and pick Remove Friend.' }; }
    return r;
  });
  ipcMain.handle('xbox:remotePlay', async (_e, where) => {
    if (where === 'web') return shell.openExternal('https://www.xbox.com/play/consoles');
    let consoleName = '';
    if (where === 'window' || where === 'appAuto' || where === 'inapp') {
      try {
        const list = await xbox.consoles();
        const pick = list.find((c) => /^on$/i.test(c.power || '')) || list[0];
        consoleName = (pick && pick.name) || '';
      } catch {}
    }
    rpConsole = consoleName;
    if (where === 'inapp') { streamView.start(consoleName); return { ok: true }; }
    if (where === 'window') { if (streamView.open) streamView.stop(); return openRemotePlayWindow(win, consoleName, { onOpen: () => rpTrack && rpTrack.start('window', consoleName), onClose: () => rpTrack && rpTrack.stop('window') }); }
    if (where === 'appAuto') return openXboxAppAndConnect(consoleName);
    try {
      await launchItem({ launch: { type: 'aumid', target: XBOX_APP_AUMID } });
    } catch {
      shell.openExternal('https://www.xbox.com/play/consoles');
    }
  });
  ipcMain.handle('app:openDataFolder', () => shell.openPath(app.getPath('userData')));
  ipcMain.handle('app:toggleFullscreen', () => { if (win.isFullScreen()) leaveFullScreen(); else if (win.isVisible()) win.setFullScreen(true); });
  // Only a visible window may go full screen.
  ipcMain.handle('app:setFullscreen', (_e, v) => { if (!v) leaveFullScreen(); else if (win.isVisible() && !win.isMinimized()) win.setFullScreen(true); });
  ipcMain.handle('diag:get', () => ({ ...diag.snapshot({ powershell: { ...psStats }, helpers: { music: !!(media && media.proc), playtime: !!(playtime && playtime.proc) }, streamOpen: !!(streamView && streamView.open), sessions: (store.data.sessions || []).length, items: Object.keys(store.data.items).length }), log: diag.tail(30), file: diag.logFile() }));
  ipcMain.handle('app:copyText', (_e, text) => clipboard.writeText(String(text || '')));
  ipcMain.handle('app:openExternal', (_e, url) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());

  app.whenReady().then(async () => {
    // The app's own pages may only show notifications, go full screen and copy text. Camera,
    // microphone, location, screen capture and the rest are refused (the Discord and Xbox tabs
    // have their own rules for calls and streaming).
    const { session } = require('electron');
    const OWN_PERMS = ['notifications', 'fullscreen', 'clipboard-sanitized-write'];
    session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(OWN_PERMS.includes(perm)));
    session.defaultSession.setPermissionCheckHandler((_wc, perm) => OWN_PERMS.includes(perm));
    store = new Store(path.join(app.getPath('userData'), 'library.json'));
    store.guard = dataGuard;
    store.load();
    store.onChange = pushUpdate;
    // 0.31.0: dated backups, and a copy of the sign in key once it is known to work.
    dataGuard.backupLibrary(store.file, app.getVersion(), store.data.appVersion);
    if (store.data.appVersion !== app.getVersion()) { store.data.appVersion = app.getVersion(); store.saveSoon(); }
    if (!store.unreadable.length) dataGuard.backupLocalState();
    else diag.log(`sign ins could not be unlocked: ${store.unreadable.join(', ')}`);
    if (store.restoredFrom) diag.log(`library.json was unreadable; restored from ${store.restoredFrom}`);
    setInterval(() => dataGuard.flush(session), 3 * 60 * 1000);
    sync = new Sync({
      store, guard: dataGuard, localDays: () => localDaysOf(), log: (m) => diag.log(m),
      onState: (st) => sendTo('sync:state', st),
      onMerged: (r) => { pushUpdate(); if (r && r.changed) diag.log(`sync: ${r.changed} library changes from ${r.peer}`); },
      onPrefs: (values) => {
        // Preferences from your other PC go into this PC's windows (and the mirror) as they are.
        applyingPrefs = true;
        for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('prefs:apply', values); } catch {} }
        setTimeout(() => { applyingPrefs = false; }, 20000);
      },
    });
    sync.start();
    // Waking the PC, or coming back online, syncs right away instead of waiting up to 5 minutes.
    try { require('electron').powerMonitor.on('resume', () => setTimeout(() => sync.syncAll().catch(() => {}), 8000)); } catch {}
    if (store.restoredFrom || dataGuard.restored.length) setTimeout(() => sendTo('toast', { text: store.restoredFrom ? 'Your library file was damaged, so Crimson Vault restored it from a backup.' : 'Crimson Vault put your saved sign ins back after they went missing.' }), 5000);
    covers = new CoverService({ store, cacheDir: app.getPath('userData'), getFileIcon: (p, o) => app.getFileIcon(p, o) });
    await covers.init();
    updater = new Updater((s) => sendTo('update:state', s));
    media = new MediaBridge((s) => sendTo('media:state', s));
    for (const c of BASIC_CATEGORIES) store.ensureCategoryPath(`Games/${c}`);
    steamInfo = new SteamInfo(store, () => { applyAutoCategories(); store.changed(); });
    playtime = new PlaytimeTracker(store, () => { store.changed(); updatePresence(); checkAfterActions(); if (qol) qol.tick(); });
    qol = new Qol({
      store,
      running: () => (playtime ? playtime.running : new Set()),
      registry: () => lastRegistry,
      rescan: () => rescan(true),
      getDrives: () => getDrives(),
      achievements: async (it, force) => getAchievements(store, it, await getSteamId(), xbox, epic, force),
      sendTo: (ch, v) => sendTo(ch, v),
      showWindow: () => showWindow(),
      hasWindow: () => !!(win && !win.isDestroyed()),
    });
    anilist = new AniList(store);
    // 0.32.0: manga, manhwa and manhua from the same AniList account, with a reader window.
    manga = new Manga({
      store, anilist,
      getWindow: () => win,
      onState: (st) => sendTo('reader:state', st),
      onReadTime: (ms) => {
        const r = store.data.reading || (store.data.reading = { mins: {} });
        const k = dayKey();
        r.mins[k] = Math.round(((r.mins[k] || 0) + ms / 60000) * 100) / 100;
        if (Object.keys(r.mins).length > 400) for (const x of Object.keys(r.mins).sort().slice(0, -400)) delete r.mins[x];
        store.saveSoon();
      },
      onProgress: async (f, ch) => {
        if (!anilist.token) { sendTo('toast', { text: `${f.title}: you are on chapter ${ch}. Sign in to AniList to save it automatically.` }); return; }
        try {
          await manga.save(f.mediaId, { progress: ch, status: 'CURRENT' });
          sendTo('toast', { text: `${f.title}: saved chapter ${ch} to AniList` });
          sendTo('manga:changed', {});
        } catch (e) { diag.log(`manga progress: ${e.message}`); }
      },
    });
    // New episode alerts for shows you are watching (works in the tray too).
    const animeAlerts = async () => {
      if (!anilist.configured || store.data.settings.animeAlerts === false) return;
      let l;
      try { l = await anilist.list(false); } catch { return; }
      const seen = store.data.settings.anilistNext || (store.data.settings.anilistNext = {});
      const sent = store.data.settings.anilistSent || (store.data.settings.anilistSent = {});
      const now = Date.now();
      for (const e of l.entries || []) {
        if (!['CURRENT', 'REPEATING'].includes(e.status)) continue;
        const prev = seen[e.mediaId];
        // The episode we were waiting for has aired (and you have not watched it yet).
        if (prev && prev.at <= now && prev.episode > e.progress && sent[e.mediaId] !== prev.episode && now - prev.at < 2 * 86400e3) {
          sent[e.mediaId] = prev.episode;
          qol.notify({ kind: 'anime', id: `anime:${e.mediaId}`, title: `${e.title}: episode ${prev.episode} is out`, body: e.streams && e.streams[0] ? `Watch it on ${e.streams[0].site}` : 'New episode' });
        }
        if (e.next) seen[e.mediaId] = { episode: e.next.episode, at: e.next.at };
      }
      store.changed();
    };
    setTimeout(animeAlerts, 60 * 1000);
    setInterval(animeAlerts, 15 * 60 * 1000);
    trayAlerts = new TrayAlerts({ store, notify: (n) => qol.notify(n), prefs: () => store.data.settings.friendAlertPrefs || {} });
    sizes = new SizeTracker(store, () => store.changed());
    xbox = new XboxLive(store);
    epic = new EpicClient(store);
    ubisoft = new UbisoftActivity(store);
    consolePlay = new ConsolePlay({ store, xbox, notify: (n) => qol.notify(n), sendTo: (ch, v) => { sendTo(ch, v); if (ch === 'console:state') updatePresence(); } });
    friends = new Friends(store, (s) => { sendTo('friends:state', s); if (win && !win.isDestroyed()) trayAlerts.reset(); else trayAlerts.check(s); }, getSteamId, xbox, epic);
    diag.log('start', { version: app.getVersion(), hidden: startHidden });
    app.on('child-process-gone', (_e, d) => { diag.log('process-gone', d); if (d && d.type === 'GPU') leaveFullScreen(); });
    // Memory every 30 minutes, so a slow leak shows up in the log.
    setInterval(() => diag.log('health', diag.snapshot({ ps: psStats.active, psTimedOut: psStats.timedOut })), 30 * 60 * 1000);
    registerIpc();
    createWindow();
    setupTray();
    padWatch = new PadWatch({
      log: (k, d) => diag.log(k, d),
      // In the app, the app reads the controller itself; the Xbox button still toggles its guide.
      onGuide: (src) => { if (mainInFront()) { if (src === 'guide') win.webContents.send('app:command', 'guide'); return; } guideHotkey(); },
      onInput: (name, repeat) => { if (overlay && !overlay.isDestroyed() && overlay.isVisible()) overlay.webContents.send('overlay:pad', name, repeat); },
    });
    padWatch.start(helperMode());
    applyStartup();
    workspace = new Workspace({ store, getWindow: () => win, getPad: () => padWatch, preload: path.join(__dirname, 'preload.js'), page: path.join(__dirname, 'src', 'renderer', 'index.html') });
    setTimeout(() => workspace.start(), 2500);
    for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) require('electron').screen.on(ev, () => { clearTimeout(workspace.dt); workspace.dt = setTimeout(() => workspace.apply(false), 1500); });
    remote = new RemoteServer(store, remoteApi());
    if (store.data.settings.remoteEnabled) remote.start();
    setTimeout(() => deals(false).catch(() => {}), 60 * 1000);
    setInterval(() => deals(true).catch(() => {}), services.SIX_HOURS);
    playtime.start();
    animeWatch = new AnimeWatch({ store, getSites: () => animeSites, onChange: () => updateAnimePresence() });
    setInterval(musicTick, 5000);
    // Settings from removed features (the old Discord tab).
    for (const k of ['discordTab', 'closeDiscordInTray']) if (k in store.data.settings) { delete store.data.settings[k]; store.saveSoon(); }
    qol.start();
    consolePlay.start();
    rpTrack = new RemotePlayTracker({ store, current: () => (consolePlay && consolePlay.current && consolePlay.current.name) || '' });
    streamView = new StreamView(() => win, (st) => { sendTo('stream:state', st); if (st.open) rpTrack.start('inapp', rpConsole); else rpTrack.stop('inapp'); });
    discordVoice = new DiscordVoice({
      getTokens: () => store.data.settings.discordVoiceTokens || null,
      saveTokens: (t) => { if (t) store.data.settings.discordVoiceTokens = t; else delete store.data.settings.discordVoiceTokens; store.saveSoon(); },
      push: (st) => { voiceState = st; sendTo('voice:state', st); },
      log: (k, v) => diag.log(k, v),
    });
    configureVoice();
    power = new Power({
      store, diag,
      getWin: () => win,
      destroyWin: () => { leaveFullScreen(); if (win && !win.isDestroyed()) win.destroy(); win = null; },
      // Not while a game, a console session, a stream or a scan is going.
      isBusy: (o) => {
        const gameOn = playtime && [...playtime.running].some((id) => { const it = store.data.items[id]; return it && it.kind === 'game'; });
        return !!(gameOn || (consolePlay && consolePlay.current) || (streamView && streamView.open) || scanning || (o.restart && updater && updater.state && updater.state.status === 'downloading'));
      },
      helperPids: () => [playtime && playtime.proc && playtime.proc.pid, media && media.proc && media.proc.pid].filter(Boolean),
      onBackground: (bg) => sendTo('app:background', bg),
    });
    power.start();
    power.update();
    updatePresence();
    setTimeout(() => friends.start(), 4000);
    updater.start();
    media.configure({ enabled: store.data.settings.musicEnabled !== false, anyApp: !!store.data.settings.musicAnyApp });
    covers.queueAll();
    rescan(true);
  });

  app.on('before-quit', () => {
    try { if (rpTrack) rpTrack.stop(); } catch {}
    quitting = true;
    diag.log('quit');
    globalShortcut.unregisterAll();
    if (padWatch) padWatch.stop();
    if (remote) remote.stop();
    if (playtime) playtime.flushSessions();
    if (consolePlay) { consolePlay.stop(); consolePlay.flush(); }
    rpc.set(null); rpc.close();
    rpcMusic.set(null); rpcMusic.close();
    rpcAnime.set(null); rpcAnime.close();
    if (discordVoice) discordVoice.close();
    if (sync) sync.stop();
    if (workspace) workspace.stop();
    if (store) store.saveNow();
    dataGuard.flush(require('electron').session);
    if (media) { media.enabled = false; media.stop(); }
    if (playtime) playtime.stop();
  });
  app.on('window-all-closed', () => { if (!tray || store.data.settings.closeToTray === false) app.quit(); });
}
