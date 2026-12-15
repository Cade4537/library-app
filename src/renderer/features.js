/* global api, S, $, h, icon, prefs, openModal, openDetails, launch, artFor, displayName, visible, SOURCES, fmtHours, timeAgo,
   childrenOf, descendants, hashHue, render, renderSidebar, setHeroBg, heroUrlFor, spatial, hydrateIcons, showToast, closeTopLayer, notInstalled */
// Accent colors, the collapsible sidebar, embeds and the full screen controller mode.

// ---------- accent colors ----------
const ACCENTS = {
  crimson: { name: 'Crimson', c: '#e11d2e', hover: '#f5394a' },
  scarlet: { name: 'Scarlet', c: '#ff3040', hover: '#ff5866' },
  ruby: { name: 'Ruby', c: '#c8174f', hover: '#e0336a' },
  blood: { name: 'Blood', c: '#a3101e', hover: '#c21a2b' },
  ember: { name: 'Ember', c: '#f0452a', hover: '#ff6347' },
  rose: { name: 'Rose', c: '#ff4d7a', hover: '#ff7097' },
  // 0.32.2: beyond red.
  emerald: { name: 'Emerald', c: '#16a34a', hover: '#22c55e' },
  violet: { name: 'Violet', c: '#8b5cf6', hover: '#a78bfa' },
  azure: { name: 'Azure', c: '#2f7cf6', hover: '#5b9bff' },
  pink: { name: 'Pink', c: '#e8479a', hover: '#f472b6' },
  gold: { name: 'Gold', c: '#e0a100', hover: '#f5b818' },
};

// ---------- 0.32.2: themes (the look of the whole app; colors stay your accent) ----------
const THEMES = {
  classic: { name: 'Classic', blurb: 'The original: deep black, soft glow, rounded cards.' },
  tiles: { name: 'Tiles', blurb: 'Square tiles, a frosted top bar and a bright white focus ring you can follow from the couch.' },
  wave: { name: 'Wave', blurb: 'A slow tide of light on deep blue, glass panels and airy type. Cards rise toward you when chosen.' },
  fusion: { name: 'Fusion', blurb: 'The best of both: the last game you played glows behind everything, with crisp tiles and a sharp focus ring on top.' },
  blueprint: { name: 'Blueprint', blurb: 'Your vault as a technical drawing: grid paper, measured lines, corner marks and labels like a plan.' },
};
function applyTheme(key) {
  const k = THEMES[key] ? key : 'classic';
  S.theme = k;
  prefs.set('theme', k);
  for (const t of Object.keys(THEMES)) document.body.classList.toggle(`theme-${t}`, t === k);
  fusionArt();
}
// Fusion: the art of the game you played last, blurred far behind the app.
function fusionArt() {
  const root = document.documentElement.style;
  if (S.theme !== 'fusion' || !S.lib) { root.removeProperty('--fusion-art'); return; }
  const last = S.lib.items.filter((it) => it.kind === 'game' && it.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed)[0];
  if (!last) { root.removeProperty('--fusion-art'); return; }
  const set = (u) => { if (u && /^(https|file|data):/i.test(u)) root.setProperty('--fusion-art', `url("${u.replace(/"/g, '%22')}")`); };
  const u = heroUrlFor(last, (info) => set(info && info.hero));
  set(u || (last.cover && String(last.cover)));
}

function applyAccent(key) {
  const a = ACCENTS[key] || ACCENTS.crimson;
  S.accent = ACCENTS[key] ? key : 'crimson';
  prefs.set('accent', S.accent);
  const r = parseInt(a.c.slice(1, 3), 16), g = parseInt(a.c.slice(3, 5), 16), b = parseInt(a.c.slice(5, 7), 16);
  const root = document.documentElement.style;
  root.setProperty('--accent', a.c);
  root.setProperty('--accent-hover', a.hover);
  root.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, .14)`);
  root.setProperty('--blue', a.c);
}

// ---------- collapsible sidebar ----------
function setSideCollapsed(v) {
  S.sideCollapsed = v;
  prefs.set('sideCollapsed', v);
  document.body.classList.toggle('side-collapsed', v);
  const b = $('#sideToggle');
  if (b) b.title = v ? 'Show the sidebar' : 'Shrink the sidebar to icons';
  setTimeout(syncDiscord, 220);
}

// ---------- Embedded views (Xbox Remote Play) ----------
// Discord and the Remote Play stream are native views laid over the page. They follow their
// placeholder box, and step aside while a menu, dialog or controller mode is on top.
const embedShown = { stream: false, reader: false };
function syncEmbed(kind, hostSel, viewType, send) {
  if (!api || !send) return;
  const clear = !S.modals.length && !document.querySelector('#menuRoot .menu') && !S.guideOpen;
  const host = $(hostSel);
  // The reader is docked beside every page, so it follows its box whatever page is open.
  const on = (viewType === '*' || S.view.type === viewType) && clear && !S.tv && host && !host.closest('[hidden]') && !document.body.classList.contains('dock-drag') && (kind !== 'stream' || (S.stream && S.stream.open));
  if (!on) {
    if (embedShown[kind]) { send(null); embedShown[kind] = false; }
    return;
  }
  // 0.32.3: the page's numbers are zoomed (Ctrl and + or -); the window's are not, so they are scaled
  // back. Without this the reader and the stream sat off to one side when the app was zoomed.
  const r = host.getBoundingClientRect();
  const z = (api.getZoom && api.getZoom()) || 1;
  send({ x: r.left * z, y: r.top * z, width: r.width * z, height: r.height * z });
  embedShown[kind] = true;
}
function syncDiscord() {
  syncEmbed('stream', '#streamHost', 'remoteplay', api && api.streamBounds);
  // 0.32.1: the manga reader, laid over the Manga page.
  syncEmbed('reader', '#readerHost', '*', api && api.readerBounds);
}


// ---------- full screen controller mode ----------
function tvRows() {
  const games = S.lib.items.filter((it) => visible(it) && it.kind === 'game');
  const apps = S.lib.items.filter((it) => visible(it) && it.kind !== 'game');
  const byName = (a, b) => COLLATE.compare(displayName(a), displayName(b));
  const rows = [];
  const recent = S.lib.items.filter((it) => visible(it) && it.lastPlayed).sort((a, b) => (b.running ? 1 : 0) - (a.running ? 1 : 0) || b.lastPlayed - a.lastPlayed).slice(0, 14);
  if (recent.length) rows.push(['Continue playing', recent]);
  const fav = S.lib.items.filter((it) => visible(it) && it.favorite).sort(byName);
  if (fav.length) rows.push(['Favorites', fav]);
  const root = childrenOf(null).find((c) => /^games$/i.test(c.name));
  if (root) {
    const cats = childrenOf(root.id).map((c) => {
      const set = descendants(c.id);
      return [c.name, games.filter((it) => set.has(it.categoryId)).sort(byName)];
    }).filter(([, list]) => list.length).sort((a, b) => b[1].length - a[1].length);
    rows.push(...cats);
    const placed = new Set(cats.flatMap(([, l]) => l.map((it) => it.id)));
    const rest = games.filter((it) => !placed.has(it.id)).sort(byName);
    if (rest.length) rows.push([cats.length ? 'More games' : 'Games', rest]);
  } else if (games.length) rows.push(['Games', games.sort(byName)]);
  if (apps.length) rows.push(['Apps', apps.sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || byName(a, b)).slice(0, 40)]);
  return rows;
}

function tvFeature(it) {
  const tv = $('#tv');
  if (!tv || !it) return;
  const bg = tv.querySelector('.tv-bg');
  bg.classList.remove('real');
  bg.style.backgroundImage = it.coverUrl ? `url("${it.coverUrl}")` : '';
  bg.style.backgroundColor = it.coverUrl ? '' : `hsl(${hashHue(it.name) % 360} 45% 14%)`;
  const cur = it.id;
  // Wait until focus settles before asking Steam, so scrolling fast does not send dozens of lookups.
  clearTimeout(tvFeature.timer);
  if (S.storeInfo.has(it.id)) { const info = S.storeInfo.get(it.id); if (info) setHeroBg(bg, it, info); }
  else tvFeature.timer = setTimeout(() => heroUrlFor(it, (info) => { if (tv.dataset.focus === cur) setHeroBg(bg, it, info); }), 450);
  tv.dataset.focus = it.id;
  const ach = it.meta && it.meta.achievements && it.meta.achievements.total ? it.meta.achievements : null;
  tv.querySelector('.tv-feature').replaceChildren(
    h('div', { class: 'tv-kicker' }, [SOURCES[it.source], it.running ? 'Playing now' : null, notInstalled(it) ? 'Not installed' : null].filter(Boolean).join(' · ')),
    h('div', { class: 'tv-name' }, displayName(it)),
    h('div', { class: 'tv-sub' }, [it.minutes ? `${fmtHours(it.minutes)} played` : null, it.lastPlayed && !it.running ? `Last played ${timeAgo(it.lastPlayed).toLowerCase()}` : null, ach ? `${ach.have} of ${ach.total} achievements` : null].filter(Boolean).join(' · ')));
}

// Controller mode now uses the Home hub, full screen. The old row screen stays hidden.
function renderTV() { const tv = $('#tv'); if (tv) tv.hidden = true; }

function tvClock() {
  const el = $('#tv .tv-clock');
  if (el) el.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function setTV(on) {
  S.tv = on;
  document.body.classList.toggle('ctl-mode', on);
  $('#tv').hidden = true;
  if (api.setFullscreen) api.setFullscreen(on);
  if (on) setView({ type: 'hub' });
  else render();
  syncDiscord();
  setTimeout(() => spatial.focusDefault(), 80);
}

// LB / RB in controller mode: jump to the row above or below, keeping roughly the same spot.
function tvJumpRow(delta) {
  const cur = document.activeElement && document.activeElement.closest && document.activeElement.closest('.tv-card');
  const sections = [...document.querySelectorAll('#tv .tv-section')];
  if (!sections.length) return;
  const at = cur ? sections.indexOf(cur.closest('.tv-section')) : -1;
  const next = sections[Math.max(0, Math.min(sections.length - 1, at + delta))];
  if (!next || (cur && next === cur.closest('.tv-section'))) return;
  const cards = [...next.querySelectorAll('.tv-card')];
  let pick = cards[0];
  if (cur) {
    const x = cur.getBoundingClientRect().left;
    pick = cards.reduce((best, c) => (Math.abs(c.getBoundingClientRect().left - x) < Math.abs(best.getBoundingClientRect().left - x) ? c : best), cards[0]);
  }
  spatial.focusEl(pick);
}

function wireFeatures() {
  applyAccent(S.accent);
  applyTheme(prefs.get('theme', 'classic'));
  // The guide over games is its own window: it follows a theme or accent change made in the app.
  window.addEventListener('storage', (e) => { if (e.key === 'lib.theme') applyTheme(prefs.get('theme', 'classic')); if (e.key === 'lib.accent') applyAccent(prefs.get('accent', 'crimson')); });
  setInterval(fusionArt, 60 * 1000);
  document.body.classList.toggle('side-collapsed', !!S.sideCollapsed);
  $('#sideToggle').addEventListener('click', () => toggleGuide());
  $('#guideBack').addEventListener('mousedown', () => closeGuide());
  $('#tvBtn').addEventListener('click', () => setTV(true));
  $('#tvExit').addEventListener('click', () => setTV(false));
  $('#streamStartBtn').addEventListener('click', () => startRemotePlay('inapp'));
  $('#captureStartBtn').addEventListener('click', () => openCaptureCard());
  if (api.streamState) api.streamState().then((st) => { S.stream = st; if (S.view.type === 'remoteplay') render(); });
  window.addEventListener('resize', syncDiscord);
  window.addEventListener('cv-zoom', () => setTimeout(syncDiscord, 60));
  const sHost = $('#streamHost');
  if (window.ResizeObserver && sHost) new ResizeObserver(() => syncDiscord()).observe(sHost);
  S.capture = { open: false };
  if (api.captureState) api.captureState().then((c) => { S.capture = c || { open: false }; }).catch(() => {});
  if (api.onCaptureState) api.onCaptureState((c) => { S.capture = c || { open: false }; if (S.view.type === 'remoteplay') renderHeader(); });
  if (api.onStreamState) api.onStreamState((st) => { S.stream = st; if (S.view.type === 'remoteplay' || !st.open) render(); else renderSidebar(); });
  setInterval(tvClock, 15000);
  document.addEventListener('keydown', (e) => {
    if (!S.tv) return;
    if (e.key === 'Escape' && S.view.type === 'hub' && !S.modals.length && !document.querySelector('#menuRoot .menu')) { e.preventDefault(); setTV(false); }
  });
  hydrateIcons();
  // Open in controller mode when that is turned on in Settings.
  const wait = setInterval(() => {
    if (!S.lib || !S.lib.items.length) return;
    clearInterval(wait);
    if (S.lib.settings.tvOnStart) setTV(true);
  }, 300);
  setTimeout(() => clearInterval(wait), 20000);
}

document.addEventListener('DOMContentLoaded', wireFeatures);
