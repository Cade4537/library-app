// 0.26.0: anime you watch in a web browser, for Discord and the guide. Windows reports what a browser
// tab is playing (title and position, the same info the volume flyout shows), and the browser's
// window title says which site the tab is on. When that site is one of your watch sites (Anime page,
// Watch sites), the show and episode are read from those titles, matched on AniList for the proper
// name and cover, and an episode counts as watched after 5 minutes of play. The last 3 are saved.
// Nothing about the page itself is read: only the titles Windows already shows.

const { animeTags } = require('./anilist');

const COUNT_AFTER = 5 * 60 * 1000;
const BROWSER = /chrome|msedge|edge|opera|firefox|308046B0AF4A39CB|brave|vivaldi|arc/i;
const BROWSER_SUFFIX = /\s+[-|–—]\s+(google chrome|microsoft​? ?edge|opera( gx)?|mozilla firefox|firefox|brave|vivaldi|arc)\s*$/i;
const EP = /(?:^|[\s([{|:,-])(?:e|ep|eps|episode|episodio|épisode|folge)\.?\s*#?\s*(\d{1,4})(?:\b|$)/i;
const SEASON = /(?:^|[\s([{|:,-])(?:s|season|saison|temporada)\s*(\d{1,2})(?:\b|$)/i;
const SE = /\bS(\d{1,2})\s*E(\d{1,4})\b/i;

const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
// Your own calendar day (not UTC), so late night watching lands on the right day.
const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const KEEP_DAYS = 400;

class AnimeWatch {
  // d: { store, getSites: () => [{ domain, name }] }
  constructor(d) {
    this.d = d;
    this.now = null; // { key, series, ep, season, site, at, ms, counted, cover, url, total }
    this.anilist = new Map(); // lowercase name -> { name, cover, url, total } | null
  }

  data() {
    const st = this.d.store.data;
    if (!st.anime || typeof st.anime !== 'object') st.anime = {};
    if (!Array.isArray(st.anime.recent)) st.anime.recent = [];
    if (!st.anime.days || typeof st.anime.days !== 'object') st.anime.days = {};
    // 0.31.0: minutes watched each day, and every show you watched with its genres and tags.
    if (!st.anime.mins || typeof st.anime.mins !== 'object') st.anime.mins = {};
    if (!st.anime.series || typeof st.anime.series !== 'object') st.anime.series = {};
    return st.anime;
  }

  // Which of your sites this tab is on: its name or domain in the window title, or in what plays.
  siteFor(v) {
    const sites = this.d.getSites() || [];
    const hay = [...(v.wins || []), v.title, v.artist, v.album].map((x) => String(x || '').toLowerCase());
    for (const s of sites) {
      const words = [s.name, s.domain, String(s.domain || '').replace(/\.[a-z.]+$/, '')].filter((w) => w && w.length > 2).map((w) => w.toLowerCase());
      for (const win of hay) if (words.some((w) => win.includes(w))) return s;
    }
    return null;
  }

  // The browser window showing this video: the one whose title mentions the video or the site.
  windowFor(v, site) {
    const wins = (v.wins || []).map((w) => clean(String(w).replace(BROWSER_SUFFIX, '')));
    const t = clean(v.title).toLowerCase().slice(0, 24);
    const siteWords = [site.name, site.domain, String(site.domain).replace(/\.[a-z.]+$/, '')].filter(Boolean).map((w) => w.toLowerCase());
    return wins.find((w) => t && w.toLowerCase().includes(t)) || wins.find((w) => siteWords.some((x) => w.toLowerCase().includes(x))) || '';
  }

  // Show, season and episode from the video's own title, its "artist" and the tab title.
  parse(v, site) {
    const win = this.windowFor(v, site);
    const siteWords = [site.name, site.domain, String(site.domain).replace(/\.[a-z.]+$/, ''), 'watch on', 'watch', 'stream', 'free', 'online', 'english sub', 'english dub', 'sub', 'dub']
      .filter(Boolean).map((w) => w.toLowerCase());
    const strip = (txt) => {
      let x = ` ${clean(txt)} `;
      for (const w of siteWords) x = x.replace(new RegExp(`\\s[-|–—:]?\\s*${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-|–—:]?\\s`, 'ig'), ' ');
      return clean(x.replace(/^[\s|:–—-]+|[\s|:–—-]+$/g, ''));
    };
    const texts = [v.title, win, v.album].map(clean).filter(Boolean);
    let ep = 0, season = 0;
    for (const t of texts) {
      const se = SE.exec(t);
      if (se) { season = season || +se[1]; ep = ep || +se[2]; }
      const e = EP.exec(t); if (e && !ep) ep = +e[1];
      const s = SEASON.exec(t); if (s && !season) season = +s[1];
    }
    // The show: the player's "artist" field when it is a show name (not the site or the browser),
    // otherwise the tab title up to where the episode starts.
    const artist = strip(v.artist);
    let series = artist && !BROWSER.test(artist) && artist.length > 1 && !/^\d+$/.test(artist) ? artist : '';
    if (!series) {
      for (const t of [win, v.title]) {
        const cut = strip(t).split(/\s+(?:[-|–—:]\s+)?(?:s\d{1,2}\s*e\d|e\d|ep\.?\s*\d|episode\s*\d|season\s*\d)/i)[0];
        const name = clean(cut.replace(/^watch\s+/i, '').replace(/[-|–—:,]+$/, ''));
        if (name && name.length > 1) { series = name; break; }
      }
    }
    series = series.replace(/\s*\((sub|dub|english|japanese)[^)]*\)\s*/ig, ' ').trim();
    return series ? { series, ep, season, site: site.name || site.domain } : null;
  }

  async lookup(name) {
    const key = name.toLowerCase();
    if (this.anilist.has(key)) return this.anilist.get(key);
    this.anilist.set(key, null);
    try {
      const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query: 'query($q:String){Media(search:$q,type:ANIME){id episodes siteUrl format seasonYear genres tags{name rank isGeneralSpoiler isMediaSpoiler} title{english romaji} coverImage{large}}}', variables: { q: name } }),
        signal: AbortSignal.timeout(8000),
      });
      const m = res.ok ? (await res.json()).data.Media : null;
      const hit = m ? { id: m.id, name: m.title.english || m.title.romaji || name, cover: m.coverImage && m.coverImage.large, url: m.siteUrl, total: m.episodes || 0, genres: m.genres || [], tags: animeTags(m.tags), format: m.format || '', year: m.seasonYear || 0 } : null;
      this.anilist.set(key, hit);
      if (this.anilist.size > 200) this.anilist.delete(this.anilist.keys().next().value);
      return hit;
    } catch { this.anilist.delete(key); return null; }
  }

  // Called every 5 seconds with the media state. Returns true when what you watch changed.
  tick(state) {
    const v = state && state.video;
    const playing = v && BROWSER.test(v.app || '') && v.status === 'Playing' && (v.title || v.artist);
    const site = playing ? this.siteFor(v) : null;
    const p = site ? this.parse(v, site) : null;
    if (!p) { const had = !!this.now && this.now.live; if (this.now) this.now.live = false; return had; }
    const key = `${p.series}|${p.season}|${p.ep}`.toLowerCase();
    let changed = false;
    if (!this.now || this.now.key !== key) {
      this.now = { key, ...p, at: Date.now(), ms: 0, counted: false, live: true, pos: v.pos || 0, dur: v.dur || 0 };
      changed = true;
      const forKey = key;
      this.lookup(p.series).then((hit) => {
        if (!hit || !this.now || this.now.key !== forKey) return;
        Object.assign(this.now, { name: hit.name, cover: hit.cover, url: hit.url, total: hit.total, alId: hit.id, genres: hit.genres, tags: hit.tags, format: hit.format, year: hit.year });
        this.adopt(hit);
        if (this.d.onChange) this.d.onChange();
      });
    }
    if (!this.now.live) changed = true;
    this.now.live = true;
    this.now.pos = v.pos || 0;
    this.now.dur = v.dur || 0;
    this.now.ms += 5000;
    this.addTime(5000);
    if (!this.now.counted && this.now.ms >= COUNT_AFTER) { this.now.counted = true; this.save(); }
    return changed;
  }

  // The saved record for the show playing now: by its AniList id once known, else by its name.
  seriesEntry() {
    const n = this.now;
    const a = this.data();
    const key = n.alId ? `al:${n.alId}` : `raw:${String(n.series).toLowerCase()}`;
    const e = a.series[key] || (a.series[key] = { name: n.name || n.series, eps: [], n: 0, ms: 0, first: Date.now(), last: Date.now() });
    if (n.alId) Object.assign(e, { id: n.alId, name: n.name || e.name, cover: n.cover || e.cover || '', url: n.url || e.url || '', genres: n.genres || e.genres || [], tags: n.tags || e.tags || [], format: n.format || e.format || '', year: n.year || e.year || 0, total: n.total || e.total || 0 });
    return e;
  }

  // When the AniList match arrives, time saved under the show's raw name moves to its proper record.
  adopt(hit) {
    const a = this.data();
    const raw = `raw:${String(this.now.series).toLowerCase()}`;
    const old = a.series[raw];
    const e = this.seriesEntry();
    if (old && old !== e) {
      e.ms += old.ms || 0; e.n += old.n || 0; e.first = Math.min(e.first, old.first || e.first);
      for (const x of old.eps || []) if (!e.eps.includes(x)) e.eps.push(x);
      delete a.series[raw];
    }
    void hit;
  }

  addTime(ms) {
    const a = this.data();
    const d = dayKey();
    a.mins[d] = Math.round(((a.mins[d] || 0) + ms / 60000) * 100) / 100;
    const e = this.seriesEntry();
    e.ms += ms; e.last = Date.now();
    if (Object.keys(a.mins).length > KEEP_DAYS) for (const k of Object.keys(a.mins).sort().slice(0, -KEEP_DAYS)) delete a.mins[k];
    const all = Object.entries(a.series);
    if (all.length > 1500) { all.sort((x, y) => (y[1].last || 0) - (x[1].last || 0)); for (const [k] of all.slice(1500)) delete a.series[k]; }
  }

  save() {
    const n = this.now;
    const a = this.data();
    const se = this.seriesEntry();
    const epKey = `${n.season || 0}x${n.ep || 0}`;
    if (!se.eps.includes(epKey)) { se.eps.push(epKey); if (se.eps.length > 2000) se.eps.shift(); }
    se.n++;
    const entry = { series: n.name || n.series, ep: n.ep || 0, season: n.season || 0, site: n.site, at: Date.now(), cover: n.cover || '', url: n.url || '' };
    a.recent = [entry, ...a.recent.filter((x) => !(x.series === entry.series && x.ep === entry.ep && x.season === entry.season))].slice(0, 3);
    const day = dayKey();
    a.days[day] = (a.days[day] || 0) + 1;
    for (const k of Object.keys(a.days).sort().slice(0, -KEEP_DAYS)) delete a.days[k];
    a.total = (a.total || 0) + 1;
    this.d.store.saveSoon();
  }

  today() { return this.data().days[dayKey()] || 0; }
  recent() { return this.data().recent; }
  current() { return this.now && this.now.live ? this.now : null; }
}

module.exports = { AnimeWatch, BROWSER, dayKey };
