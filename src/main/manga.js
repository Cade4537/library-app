// 0.32.0: Manga, manhwa and manhua. Your reading list comes from AniList (the same account as the
// Anime page). "Read" opens the series on an official reader that AniList links to, on one of your
// reading sites, or on a link you added yourself; in Crimson Vault's own reader window or in your
// browser. The reader window notices the chapter number in the page title and moves your AniList
// progress forward after you have been on that chapter for a while.
//
// Crimson Vault ships with official readers only. Sites you add yourself are your choice: it only
// opens the link you typed, and reads nothing from the page except the window title.

const { BrowserWindow, WebContentsView, shell } = require('electron');
const { animeTags } = require('./anilist');

const PARTITION = 'persist:reader';

// Official readers with a search page. {q} is the series title.
const READ_PRESETS = {
  'webtoons.com': { name: 'WEBTOON', search: 'https://www.webtoons.com/en/search?keyword={q}', aliases: ['webtoon', 'webtoons', 'line webtoon'] },
  'tapas.io': { name: 'Tapas', search: 'https://tapas.io/search?q={q}', aliases: ['tapas'] },
  'mangaplus.shueisha.co.jp': { name: 'MANGA Plus', search: '', aliases: ['manga plus', 'manga plus by shueisha'] },
  'kmanga.kodansha.com': { name: 'K MANGA', search: '', aliases: ['k manga'] },
  'viz.com': { name: 'VIZ', search: 'https://www.viz.com/search?search={q}', aliases: ['viz', 'viz media', 'shonen jump'] },
  'tappytoon.com': { name: 'Tappytoon', search: 'https://www.tappytoon.com/en/search?keyword={q}', aliases: ['tappytoon'] },
  'global.bookwalker.jp': { name: 'BOOK☆WALKER', search: 'https://global.bookwalker.jp/search/?word={q}', aliases: ['bookwalker', 'book walker'] },
  'amazon.com': { name: 'Kindle', search: 'https://www.amazon.com/s?k={q}&i=digital-text', aliases: ['amazon', 'kindle'] },
};
const READ_DEFAULT = ['webtoons.com', 'mangaplus.shueisha.co.jp', 'viz.com', 'tapas.io'];

const MEDIA = `
  id siteUrl format status chapters volumes countryOfOrigin averageScore genres isAdult
  tags { name rank isGeneralSpoiler isMediaSpoiler }
  title { romaji english userPreferred }
  coverImage { extraLarge large color }
  description(asHtml: false)
  externalLinks { site url type }
`;
const LIST = `query ($name: String, $id: Int) {
  MediaListCollection(userName: $name, userId: $id, type: MANGA, sort: UPDATED_TIME_DESC) {
    lists { entries { id status progress progressVolumes updatedAt score(format: POINT_10_DECIMAL) media { ${MEDIA} } } }
  }
}`;
const SEARCH = `query ($q: String) { Page(perPage: 20) { media(search: $q, type: MANGA, sort: SEARCH_MATCH) { ${MEDIA} } } }`;
const SAVE = `mutation ($mediaId: Int, $status: MediaListStatus, $progress: Int) {
  SaveMediaListEntry(mediaId: $mediaId, status: $status, progress: $progress) { id status progress updatedAt }
}`;

const KIND = { JP: 'Manga', KR: 'Manhwa', CN: 'Manhua', TW: 'Manhua' };
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function slim(e) {
  const m = e.media || {};
  const t = m.title || {};
  return {
    mediaId: m.id,
    status: e.status || null,
    progress: e.progress || 0,
    volumes: e.progressVolumes || 0,
    score: e.score || 0,
    updatedAt: (e.updatedAt || 0) * 1000,
    title: t.english || t.userPreferred || t.romaji || 'Untitled',
    romaji: t.romaji || '',
    cover: (m.coverImage && (m.coverImage.extraLarge || m.coverImage.large)) || '',
    color: (m.coverImage && m.coverImage.color) || '',
    url: m.siteUrl || `https://anilist.co/manga/${m.id}`,
    format: m.format || '',
    kind: m.format === 'NOVEL' ? 'Light novel' : (KIND[m.countryOfOrigin] || 'Manga'),
    airing: m.status || '',
    chapters: m.chapters || 0,
    totalVolumes: m.volumes || 0,
    avg: m.averageScore || 0,
    genres: m.genres || [],
    tags: animeTags(m.tags),
    description: String(m.description || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim().slice(0, 1200),
    links: (m.externalLinks || []).filter((l) => /^https:\/\//.test(l.url) && l.type !== 'SOCIAL').map((l) => ({ site: l.site, url: l.url })).slice(0, 12),
  };
}

class Manga {
  // d: { store, anilist, onProgress(entry, chapter), onReadTime(ms), getWindow(), onState(state) }
  constructor(d) {
    this.d = d;
    this.cache = null;
    this.last = 0;
    this.sites = null; // your reading sites, sent by the window
    this.reader = null; // the separate reader window, when chosen
    this.readerFor = null;
    // 0.32.1: the reader inside the main window (a view laid over the Manga page, like Remote Play).
    this.view = null;
    this.bounds = null;
    this.shown = false;
    this.full = false;
    this.chapter = { n: 0, since: 0, saved: 0 };
  }

  get al() { return this.d.anilist; }

  async list(force) {
    if (!this.al || !this.al.configured) return { configured: false, entries: [] };
    const st = this.d.store.data;
    if (!this.cache && st.mangaCache && st.mangaCache.forUser === (this.al.user || '').toLowerCase()) { this.cache = st.mangaCache.data; this.last = st.mangaCache.at || 0; }
    if (!force && this.cache && Date.now() - this.last < 10 * 60 * 1000) return this.decorate(this.cache);
    const vars = this.al.token && this.al.s.anilistAuth.userId ? { id: this.al.s.anilistAuth.userId } : { name: this.al.user };
    const data = await this.al.gql(LIST, vars, !!this.al.token);
    const seen = new Set();
    const entries = [];
    for (const l of (data.MediaListCollection && data.MediaListCollection.lists) || []) {
      for (const e of l.entries || []) {
        if (!e.media || e.media.isAdult || seen.has(e.media.id)) continue;
        seen.add(e.media.id);
        entries.push(slim(e));
      }
    }
    this.cache = { configured: true, canEdit: !!this.al.token, entries, updated: Date.now() };
    this.last = Date.now();
    st.mangaCache = { forUser: (this.al.user || '').toLowerCase(), at: this.last, data: this.cache };
    this.d.store.saveSoon();
    return this.decorate(this.cache);
  }

  decorate(c) { return { ...c, canEdit: !!this.al.token, entries: c.entries.map((e) => ({ ...e, targets: this.targets(e) })) }; }

  async search(q) {
    const data = await this.al.gql(SEARCH, { q: String(q || '').slice(0, 100) }, !!this.al.token);
    return ((data.Page && data.Page.media) || []).filter((m) => !m.isAdult).map((m) => { const e = slim({ media: m }); return { ...e, targets: this.targets(e) }; });
  }

  async save(mediaId, patch) {
    if (!this.al.token) throw new Error('Sign in to AniList in Settings to update your list from here.');
    const v = { mediaId: Number(mediaId) };
    if (patch.status) v.status = patch.status;
    if (patch.progress != null) v.progress = Math.max(0, Math.floor(Number(patch.progress) || 0));
    const r = (await this.al.gql(SAVE, v, true)).SaveMediaListEntry;
    if (this.cache) {
      const e = this.cache.entries.find((x) => x.mediaId === Number(mediaId));
      if (e) Object.assign(e, { status: r.status, progress: r.progress, updatedAt: r.updatedAt * 1000 });
      else this.cache = null;
      if (this.cache) this.d.store.data.mangaCache.data = this.cache;
      this.d.store.saveSoon();
    }
    return r;
  }

  // ---------- where to read ----------
  setSites(list) {
    this.sites = (Array.isArray(list) ? list : []).slice(0, 30).map((x) => ({
      name: String(x.name || '').slice(0, 40),
      domain: String(x.domain || '').slice(0, 80).toLowerCase(),
      template: /^https:\/\//i.test(String(x.template || '')) ? String(x.template).slice(0, 400) : '',
      custom: !!x.custom,
    })).filter((x) => x.domain || x.template);
  }
  siteList() { return this.sites || READ_DEFAULT.map((d) => ({ domain: d })); }

  // Every place this series can be opened, in your order: { site, url, exact, custom }.
  targets(e) {
    const out = [];
    const last = (this.d.store.data.readerLast || {})[e.mediaId];
    if (last && last.url) out.push({ site: last.chapter ? `where you left off (ch. ${last.chapter})` : 'where you left off', url: last.url, exact: true, last: true });
    const q = encodeURIComponent(e.title || e.romaji || '');
    for (const s of this.siteList()) {
      const d = s.domain;
      const p = READ_PRESETS[d];
      const name = s.name || (p ? p.name : d);
      // Your own link: with {title} it searches, without it opens that page as it is.
      if (s.custom) {
        if (!s.template) continue;
        out.push({ site: name, url: s.template.includes('{title}') ? s.template.replace(/\{title\}/g, q) : s.template, exact: false, custom: true });
        continue;
      }
      const exact = (e.links || []).find((l) => { const h = host(l.url); return h === d || h.endsWith(`.${d}`) || (p && p.aliases.includes(norm(l.site))); });
      if (exact) { out.push({ site: name, url: exact.url, exact: true }); continue; }
      const tpl = (s.template && s.template.includes('{title}') ? s.template.replace('{title}', '{q}') : '') || (p && p.search) || '';
      if (tpl) out.push({ site: name, url: tpl.replace('{q}', q), exact: false });
    }
    // An exact page for this series beats a search, so those go first (in your order otherwise).
    out.sort((x, y) => (y.last ? 2 : y.exact ? 1 : 0) - (x.last ? 2 : x.exact ? 1 : 0));
    // Official links AniList knows that are not on your list.
    for (const l of e.links || []) {
      const h = host(l.url);
      if (Object.keys(READ_PRESETS).some((d) => h === d || h.endsWith(`.${d}`)) && !out.some((o) => o.url === l.url)) out.push({ site: l.site, url: l.url, exact: true, extra: true });
    }
    return out;
  }

  // ---------- the reader ----------
  // Rules shared by the in-window reader and the separate window.
  wire(wc, onFull) {
    // Pop ups (mostly ads) are refused; links meant for a new tab on the same site open here instead.
    wc.setWindowOpenHandler(({ url: u }) => { if (/^https:\/\//i.test(u) && host(u) === host(wc.getURL())) wc.loadURL(u); return { action: 'deny' }; });
    wc.on('will-navigate', (ev, u) => { if (!/^https?:\/\//i.test(u)) ev.preventDefault(); });
    wc.session.setPermissionRequestHandler((_w, perm, cb) => cb(perm === 'fullscreen'));
    wc.on('before-input-event', (ev, i) => {
      if (i.type !== 'keyDown') return;
      const nav = wc.navigationHistory;
      if (i.alt && i.key === 'ArrowLeft' && nav.canGoBack()) { nav.goBack(); ev.preventDefault(); }
      else if (i.alt && i.key === 'ArrowRight' && nav.canGoForward()) { nav.goForward(); ev.preventDefault(); }
      else if (i.key === 'F11') { onFull('toggle'); ev.preventDefault(); }
      else if (i.key === 'F5' || (i.control && i.key.toLowerCase() === 'r')) { wc.reload(); ev.preventDefault(); }
      else if (i.key === 'Escape') { if (onFull('exit')) ev.preventDefault(); }
      else if (i.control && !i.alt && ['=', '+', '-', '_', '0'].includes(i.key)) {
        ev.preventDefault();
        const z = wc.getZoomFactor();
        wc.setZoomFactor(i.key === '0' ? 1 : Math.max(0.5, Math.min(2.5, Math.round((z + (i.key === '-' || i.key === '_' ? -0.1 : 0.1)) * 10) / 10)));
        this.saveZoom(wc); this.emit();
      }
    });
    wc.on('enter-html-full-screen', () => onFull(true));
    wc.on('leave-html-full-screen', () => onFull(false));
    const st = () => this.emit();
    // 0.35.0: remember the page you were on for each series, and the zoom you like on each site.
    wc.on('did-navigate', (_e, u) => this.remember(u));
    wc.on('did-navigate-in-page', (_e, u, main) => { if (main) this.remember(u); });
    wc.on('did-finish-load', () => { const z = (this.d.store.data.readerZoom || {})[host(wc.getURL())]; if (z && z !== wc.getZoomFactor()) wc.setZoomFactor(z); });
    wc.on('zoom-changed', () => setTimeout(() => this.saveZoom(wc), 50));
    for (const e of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page']) wc.on(e, st);
    wc.on('page-title-updated', (_e, title) => { this.sawTitle(title); st(); });
  }

  // mode: 'inapp' (default, inside the main window), 'window' (its own window) or 'browser'.
  open(url, entry, opts = {}) {
    if (!/^https:\/\//i.test(String(url || ''))) return { ok: false };
    const mode = opts.browser ? 'browser' : opts.mode || 'inapp';
    if (mode === 'browser') { shell.openExternal(url); return { ok: true }; }
    this.readerFor = entry ? { mediaId: entry.mediaId, title: entry.title, progress: entry.progress || 0, chapters: entry.chapters || 0, cover: entry.cover || '', track: opts.track !== false } : null;
    this.chapter = { n: 0, since: 0, saved: 0 };
    if (!this.timer) this.timer = setInterval(() => this.tick(), 15000);
    if (mode === 'window') { this.closeView(); this.openWindow(url); return { ok: true, mode }; }
    if (this.reader && !this.reader.isDestroyed()) this.reader.close();
    if (!this.view) {
      this.view = new WebContentsView({ webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true } });
      this.view.setBackgroundColor('#0a0a0b');
      this.wire(this.view.webContents, (v) => this.setFull(v));
      this.view.webContents.on('render-process-gone', () => this.closeView());
    }
    this.view.webContents.loadURL(url);
    this.emit();
    return { ok: true, mode };
  }

  openWindow(url) {
    if (!this.reader || this.reader.isDestroyed()) {
      this.reader = new BrowserWindow({
        width: 1100, height: 1000, minWidth: 420, minHeight: 400, backgroundColor: '#0a0a0b', autoHideMenuBar: true, title: 'Reader',
        webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true },
      });
      const w = this.reader;
      this.wire(w.webContents, (v) => { if (v === 'exit') { if (!w.isFullScreen()) return false; w.setFullScreen(false); return true; } w.setFullScreen(v === 'toggle' ? !w.isFullScreen() : !!v); return true; });
      w.on('closed', () => { this.reader = null; if (!this.view) this.stopTimer(); });
    }
    this.reader.loadURL(url);
    this.reader.show(); this.reader.focus();
  }

  stopTimer() { clearInterval(this.timer); this.timer = null; }

  remember(u) {
    const f = this.readerFor;
    if (!f || !/^https:\/\//i.test(String(u || ''))) return;
    const d = this.d.store.data;
    const m = d.readerLast || (d.readerLast = {});
    m[f.mediaId] = { url: String(u).slice(0, 1000), at: Date.now(), chapter: this.chapter.n || 0, title: f.title };
    const keys = Object.keys(m);
    if (keys.length > 300) { keys.sort((a, b) => m[a].at - m[b].at); for (const k of keys.slice(0, keys.length - 300)) delete m[k]; }
    this.d.store.saveSoon();
  }
  saveZoom(wc) {
    const h = host(wc.getURL());
    if (!h) return;
    const z = this.d.store.data.readerZoom || (this.d.store.data.readerZoom = {});
    z[h] = Math.round(wc.getZoomFactor() * 100) / 100;
    this.d.store.saveSoon();
  }

  // The page tells where the reader goes (its placeholder box), or null to hide it.
  setBounds(b) {
    this.bounds = b;
    this.layout();
  }

  layout() {
    const win = this.d.getWindow && this.d.getWindow();
    if (!this.view || !win || win.isDestroyed()) return;
    if (!win.contentView.children.includes(this.view)) win.contentView.addChildView(this.view);
    let b = this.bounds;
    if (this.full) { const [w, ht] = win.getContentSize(); b = { x: 0, y: 0, width: w, height: ht }; }
    if (!b || b.width < 50 || b.height < 50) { if (this.shown) { this.view.setVisible(false); this.shown = false; } return; }
    this.view.setBounds({ x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) });
    if (!this.shown) { this.view.setVisible(true); this.shown = true; this.view.webContents.focus(); }
  }

  // Full screen reading: the page covers the whole window, and the window goes full screen.
  setFull(v) {
    const win = this.d.getWindow && this.d.getWindow();
    if (!this.view || !win || win.isDestroyed()) return false;
    if (v === 'exit') { if (!this.full) return false; v = false; }
    if (v === 'toggle') v = !this.full;
    this.full = !!v;
    win.setFullScreen(this.full);
    this.emit();
    setTimeout(() => this.layout(), 150);
    return true;
  }

  // Reader buttons from the page: back, forward, reload, browser, window, close.
  command(cmd) {
    const wc = this.view && this.view.webContents;
    if (cmd === 'close') { this.closeView(); return; }
    if (!wc) return;
    const nav = wc.navigationHistory;
    if (cmd === 'back' && nav.canGoBack()) nav.goBack();
    else if (cmd === 'forward' && nav.canGoForward()) nav.goForward();
    else if (cmd === 'reload') wc.reload();
    else if (cmd === 'browser') shell.openExternal(wc.getURL());
    else if (cmd === 'window') { const u = wc.getURL(); this.closeView(true); this.openWindow(u); }
    else if (cmd === 'full') this.setFull('toggle');
    else if (cmd === 'mute') { wc.setAudioMuted(!wc.isAudioMuted()); this.emit(); }
    else if (cmd === 'copy') require('electron').clipboard.writeText(wc.getURL());
    else if (cmd === 'zoomin' || cmd === 'zoomout' || cmd === 'zoom0') {
      const z = wc.getZoomFactor();
      wc.setZoomFactor(cmd === 'zoom0' ? 1 : Math.max(0.5, Math.min(2.5, Math.round((z + (cmd === 'zoomin' ? 0.1 : -0.1)) * 10) / 10)));
      this.saveZoom(wc); this.emit();
    }
  }

  closeView(keepTimer) {
    const win = this.d.getWindow && this.d.getWindow();
    if (this.view) {
      try { if (win && !win.isDestroyed()) win.contentView.removeChildView(this.view); } catch {}
      try { this.view.webContents.close(); } catch {}
    }
    if (this.full && win && !win.isDestroyed()) win.setFullScreen(false);
    this.view = null; this.shown = false; this.full = false;
    if (!keepTimer && !(this.reader && !this.reader.isDestroyed())) this.stopTimer();
    this.emit();
  }

  state() {
    const wc = this.view && this.view.webContents;
    if (!wc) return { open: false };
    return {
      open: true, full: this.full, loading: wc.isLoading(), title: wc.getTitle(), host: host(wc.getURL()),
      canBack: wc.navigationHistory.canGoBack(), canForward: wc.navigationHistory.canGoForward(),
      series: this.readerFor, chapter: this.chapter.n || 0, muted: wc.isAudioMuted(), zoom: Math.round(wc.getZoomFactor() * 100),
    };
  }
  emit() { if (this.d.onState) this.d.onState(this.state()); }

  // "Chapter 45", "Ch. 45", "Episode 45" (webtoons) in the page title.
  sawTitle(title) {
    const m = /(?:chapter|chap\.?|ch\.?|episode|ep\.?)\s*#?\s*(\d{1,4})(?:\.\d+)?/i.exec(String(title || ''));
    if (this.reader && !this.reader.isDestroyed()) this.reader.setTitle(`${title} · Reader`);
    if (!m || !this.readerFor) return;
    const n = Number(m[1]);
    if (n !== this.chapter.n) this.chapter = { n, since: Date.now(), saved: this.chapter.saved };
  }

  // Counts reading time, and after 90 seconds on a chapter past your progress, saves it.
  tick() {
    const win = this.reader && !this.reader.isDestroyed() ? this.reader : null;
    const main = this.d.getWindow && this.d.getWindow();
    // Reading time: the reader window is open and not minimized, or the in-window reader is on screen.
    const reading = win ? win.isVisible() && !win.isMinimized() : !!(this.view && this.shown && main && !main.isDestroyed() && main.isVisible() && !main.isMinimized());
    if (!win && !this.view) return;
    if (reading && this.d.onReadTime) this.d.onReadTime(15000);
    const f = this.readerFor;
    const c = this.chapter;
    if (!f || f.track === false || !c.n || c.saved >= c.n || c.n <= f.progress || Date.now() - c.since < 90 * 1000) return;
    if (f.chapters && c.n > f.chapters) return;
    c.saved = c.n;
    f.progress = c.n;
    if (this.d.onProgress) this.d.onProgress(f, c.n);
    this.emit();
  }

  current() { return ((this.reader && !this.reader.isDestroyed()) || this.view) && this.readerFor ? { ...this.readerFor, chapter: this.chapter.n } : null; }
}

module.exports = { Manga, READ_PRESETS, READ_DEFAULT };
