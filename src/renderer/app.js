/* global icon, hydrateIcons, spatial */
const api = window.library;
const $ = (s, r = document) => r.querySelector(s);

// ---------- helpers ----------
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    e.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
  return e;
}

const prefs = {
  get(k, d) {
    try { const v = localStorage.getItem('lib.' + k); return v == null ? d : JSON.parse(v); } catch { return d; }
  },
  set(k, v) {
    try { localStorage.setItem('lib.' + k, JSON.stringify(v)); } catch {}
  },
};

const norm = (s) => String(s || '').toLowerCase().replace(/[™®©]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const displayName = (it) => it.customName || it.name;

function hashHue(s) {
  let x = 0;
  for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return 340 + (x % 34); // stays in the red range to match the theme
}

function timeAgo(t) {
  if (!t) return 'Never played';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  const d = Math.floor(s / 86400);
  if (d === 1) return 'Yesterday';
  if (d < 30) return `${d} days ago`;
  return new Date(t).toLocaleDateString();
}

const SOURCES = {
  steam: 'Steam', epic: 'Epic', gog: 'GOG', ubisoft: 'Ubisoft', xbox: 'Xbox', rockstar: 'Rockstar', riot: 'Riot',
  curseforge: 'CurseForge', app: 'App', msstore: 'Store', manual: 'Added',
};
const SOURCE_ORDER = Object.keys(SOURCES);

// One shared collator: creating one per comparison made sorting big libraries slow.
const COLLATE = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

// ---------- state ----------
const S = {
  lib: { items: [], categories: [], settings: {} },
  byId: new Map(),
  cats: new Map(),
  kids: new Map(),
  view: { type: 'hub' },
  search: '',
  source: 'all',
  sort: prefs.get('sort', 'name'),
  size: prefs.get('size', 170),
  collapsed: new Set(prefs.get('collapsed', [])),
  surprisePool: prefs.get('surprisePool', 'installed'),
  libMode: prefs.get('libMode', 'installed'),
  sortDir: prefs.get('sortDir', 'normal'),
  launchers: null,
  drives: null,
  modals: [],
  friends: { people: [], errors: [], configured: false },
  menuReturn: null,
  keyErrorShown: false,
  update: { status: 'dev' },
  sideCollapsed: prefs.get('sideCollapsed', false),
  accent: prefs.get('accent', 'crimson'),
  tv: false,
  stream: { open: false, full: false },
  storeInfo: new Map(),
  friendGames: new Map(),
  version: '',
};

function indexLibrary(snap) {
  S.lib = snap;
  if (S.theme === 'fusion' && typeof fusionArt === 'function') setTimeout(fusionArt, 0);
  S.byId = new Map(snap.items.map((i) => [i.id, i]));
  S.cats = new Map(snap.categories.map((c) => [c.id, c]));
  S.kids = new Map();
  for (const c of snap.categories) {
    const k = c.parentId || null;
    if (!S.kids.has(k)) S.kids.set(k, []);
    S.kids.get(k).push(c);
  }
  for (const list of S.kids.values()) list.sort((a, b) => a.order - b.order || COLLATE.compare(a.name, b.name));
  S.related = new Map();
  for (const it of snap.items) {
    if (!isGrouped(it)) continue;
    if (!S.related.has(it.parentId)) S.related.set(it.parentId, []);
    S.related.get(it.parentId).push(it);
  }
  for (const list of S.related.values()) list.sort((a, b) => COLLATE.compare(displayName(a), displayName(b)));
  viewItems.memo = null;
  if (S.view.type === 'category' && !S.cats.has(S.view.id)) S.view = { type: 'home' };
  computeMerge();
  // Forget cards and store info for items that left the library, so they do not pile up.
  for (const id of cardCache.keys()) if (!S.byId.has(id)) cardCache.delete(id);
  for (const id of S.storeInfo.keys()) if (!S.byId.has(id)) S.storeInfo.delete(id);
  if (headerCache.size > 200) headerCache.clear();
}

const childrenOf = (id) => S.kids.get(id || null) || [];
function descendants(id) {
  const out = new Set([id]);
  const stack = [id];
  while (stack.length) for (const c of childrenOf(stack.pop())) { out.add(c.id); stack.push(c.id); }
  return out;
}
function catPath(id) {
  const parts = [];
  let c = S.cats.get(id);
  while (c) { parts.unshift(c); c = c.parentId ? S.cats.get(c.parentId) : null; }
  return parts;
}
// A helper app tucked under its suite's main app (for example Blackmagic RAW Player under DaVinci Resolve).
function isGrouped(it) {
  if (!it.parentId || it.ungrouped) return false;
  const p = S.byId.get(it.parentId);
  return !!(p && !p.missing && p.installed !== false);
}
// Owned on Steam or GOG but not installed on this PC.
const notInstalled = (it) => !it.installed && !it.manual && !!it.owned;
const shown = (it) => !it.hidden && (it.installed || it.manual || (S.libMode === 'all' && !!it.owned));
const visible = (it) => shown(it) && !isGrouped(it) && !isDupe(it);
const relatedOf = (id) => (S.related && S.related.get(id)) || [];

function fmtHours(min) {
  if (!min) return '';
  if (min < 60) return `${Math.round(min)} min`;
  const h = min / 60;
  return `${h < 10 ? h.toFixed(1) : Math.round(h)} hrs`;
}

const showRemotePlay = () => !!(S.lib.settings.openXblKey || S.lib.settings.xboxConnected || S.lib.items.some((i) => i.source === 'xbox' || (i.launch && /Microsoft\.GamingApp/i.test(i.launch.target || ''))));

// Default: a Crimson Vault window that signs in with your Xbox connection and starts your console.
// Backup: open the Xbox app and press its remote play buttons automatically.
async function startRemotePlay(where) {
  if (where === 'inapp') {
    if (!S.stream.open) {
      S.stream = { open: true, full: false };
      showToast('Starting Xbox Remote Play. Your console connects by itself.');
      const r = await api.remotePlay('inapp');
      if (r && r.error) { S.stream = { open: false, full: false }; showToast(r.error, 'error'); return; }
    }
    if (S.tv) setTV(false);
    setView({ type: 'remoteplay' });
    return;
  }
  if (where === 'window') showToast('Opening Xbox Remote Play in its own window. Ctrl+W closes it.');
  if (where === 'appAuto') showToast('Opening the Xbox app and connecting to your console');
  const r = await api.remotePlay(where);
  if (r && r.error) showToast(r.error, 'error');
  else if (r && r.message) showToast(r.message);
}

// 0.24.0: a console plugged into a USB HDMI capture card, shown in its own window.
function openCaptureCard() {
  api.captureOpen().then((r) => { if (r && r.ok === false) showToast(r.error || 'The capture window did not open', 'error'); }).catch(() => showToast('The capture window did not open', 'error'));
}

function remotePlayMenu(pos) {
  openMenu([
    { label: 'Play here, next to the sidebar', run: () => startRemotePlay('inapp') },
    { label: 'Play in its own window', run: () => startRemotePlay('window') },
    { label: 'Open Xbox app and connect', run: () => startRemotePlay('appAuto') },
    { label: 'Open Xbox app only', run: () => startRemotePlay('app') },
    { label: 'Open in browser', run: () => startRemotePlay('web') },
    '-',
    { label: 'Capture card (HDMI)', run: () => openCaptureCard() },
    S.stream.open ? '-' : null,
    S.stream.open ? { label: 'End stream', danger: true, run: () => api.streamStop() } : null,
  ].filter(Boolean), pos);
}

function remotePlayButton() {
  const active = S.view.type === 'remoteplay';
  const b = h('button', { class: 'nav-btn nav-action' + (active ? ' active' : ''), 'data-label': 'Xbox Remote Play', title: 'Play games from your Xbox console on this PC' }, icon('gamepad'), h('span', { class: 'label' }, 'Xbox Remote Play'),
    S.stream.open ? h('span', { class: 'live-dot', title: 'Streaming' }) : null);
  b.addEventListener('click', () => startRemotePlay('inapp'));
  b.addEventListener('contextmenu', (e) => { e.preventDefault(); remotePlayMenu({ x: e.clientX, y: e.clientY }); });
  return b;
}

// ---------- filtering ----------
function baseItems(view = S.view) {
  // While searching, helper apps are included so they can still be found by name.
  let list = S.lib.items.filter((it) => (view.type === 'hidden' ? it.hidden : S.search ? shown(it) : visible(it)));
  switch (view.type) {
    case 'favorites': list = list.filter((it) => it.favorite); break;
    case 'games': list = list.filter((it) => it.kind === 'game'); break;
    case 'apps': list = list.filter((it) => it.kind !== 'game'); break;
    case 'added': list = list.filter((it) => it.addedAt > 0); break;
    case 'recent': list = list.filter((it) => it.lastPlayed > 0); break;
    case 'uncategorized': list = list.filter((it) => !it.categoryId || !S.cats.has(it.categoryId)); break;
    case 'category': {
      const set = descendants(view.id);
      list = list.filter((it) => set.has(it.categoryId));
      break;
    }
    case 'launcher': list = list.filter((it) => it.kind === 'game' && it.source === view.source); break;
    case 'backlog': list = list.filter((it) => it.kind === 'game' && it.status && (S.statusFilter === 'all' ? it.status !== 'dropped' : it.status === (S.statusFilter || 'backlog'))); break;
    case 'smart': list = list.filter((it) => matchSmart(smartById(view.id), it)); break;
  }
  return list;
}

// The visible list for the current page. Remembered until the library, page, search or sort changes,
// because the header and the grid both ask for it during one draw.
function viewItems() {
  const key = [S.view.type, S.view.id, S.view.source, S.source, S.search, S.sort, S.sortDir, S.libMode, S.statusFilter].join('|');
  const m = viewItems.memo;
  if (m && m.lib === S.lib && m.key === key && m.friends === S.friendGames) return m.list.slice();
  const list = viewItemsUncached();
  viewItems.memo = { lib: S.lib, key, friends: S.friendGames, list };
  return list.slice();
}
function viewItemsUncached() {
  let list = baseItems();
  if (S.source !== 'all') list = list.filter((it) => it.source === S.source);
  if (S.search) {
    const words = norm(S.search).split(' ').filter(Boolean);
    list = list.filter((it) => { const n = norm(displayName(it)); return words.every((w) => n.includes(w)); });
  }
  const names = new Map();
  const nameOf = (it) => { let n = names.get(it); if (n === undefined) { n = displayName(it); names.set(it, n); } return n; };
  const byName = (a, b) => COLLATE.compare(nameOf(a), nameOf(b));
  const sort = S.view.type === 'recent' ? 'played' : S.view.type === 'added' ? 'added' : S.sort;
  const flip = S.sortDir === 'reverse' ? -1 : 1;
  if (sort === 'played') list.sort((a, b) => flip * ((b.lastPlayed || 0) - (a.lastPlayed || 0)) || byName(a, b));
  else if (sort === 'added') list.sort((a, b) => flip * ((b.addedAt || 0) - (a.addedAt || 0)) || byName(a, b));
  else if (sort === 'most') list.sort((a, b) => flip * ((b.minutes || 0) - (a.minutes || 0) || (b.playCount || 0) - (a.playCount || 0)) || byName(a, b));
  else if (sort === 'category') { const labels = new Map(list.map((it) => [it, catLabel(it)])); list.sort((a, b) => flip * COLLATE.compare(labels.get(a), labels.get(b)) || byName(a, b)); }
  else list.sort((a, b) => flip * byName(a, b));
  return list;
}

// Category name used for grouping, relative to the current view (Games › RPG shows as RPG inside Games).
function catLabel(it) {
  if (!it.categoryId || !S.cats.has(it.categoryId)) return 'No category';
  let parts = catPath(it.categoryId).map((c) => c.name);
  if (S.view.type === 'category') {
    const base = catPath(S.view.id).length;
    parts = parts.slice(base);
    if (!parts.length) return (S.cats.get(S.view.id) || {}).name || 'Other';
  }
  return parts.join(' › ');
}

function viewTitle(view = S.view) {
  switch (view.type) {
    case 'hub': return 'Home';
    case 'library': case 'libcollections': case 'libcategories': case 'liblaunchers': case 'libmanage': return 'Library';
    case 'surprise': return 'Surprise me';
    case 'anime': return 'Anime';
    case 'manga': return 'Manga';
    case 'settings': return 'Settings';
    case 'home': return 'Everything';
    case 'games': return 'Games';
    case 'apps': return 'Apps';
    case 'added': return 'Recently added';
    case 'favorites': return 'Favorites';
    case 'recent': return 'Recently played';
    case 'uncategorized': return 'Uncategorized';
    case 'hidden': return 'Hidden';
    case 'friends': return 'Social';
    case 'launchers': return 'Launchers';
    case 'storage': return 'Storage';
    case 'remoteplay': return 'Xbox Remote Play';
    case 'stats': return 'Stats';
    case 'arcade': return 'Arcade';
    case 'backlog': return 'Backlog';
    case 'deals': return 'Deals & News';
    case 'store': return 'Store';
    case 'smart': return (smartById(view.id) || {}).name || 'Smart collection';
    case 'launcher': return `${SOURCES[view.source] || view.source} games`;
    case 'category': return (S.cats.get(view.id) || {}).name || 'Category';
    default: return 'Library';
  }
}

function setView(v, back) {
  if (!back) pushHistory(S.view, v);
  S.view = v;
  S.source = 'all';
  prefs.set('view', v);
  const c = $('#content');
  const draw = () => { render(); c.style.scrollBehavior = 'auto'; c.scrollTop = v._scroll || 0; c.style.scrollBehavior = ''; };
  // A quick cross fade between pages (skipped in Reduce motion, and while in the background).
  if (document.startViewTransition && !document.body.classList.contains('calm') && document.hasFocus() && !S.modals.length) {
    if (!setView.vt) {
      try {
        const t = document.startViewTransition(draw);
        setView.vt = t;
        const done = () => { if (setView.vt === t) setView.vt = null; };
        t.ready.catch(() => {}); t.updateCallbackDone.catch(() => {});
        t.finished.then(done, done);
        return;
      } catch { setView.vt = null; }
    }
  }
  draw();
  c.classList.remove('enter'); void c.offsetWidth; c.classList.add('enter');
}

// ---------- artwork ----------
function artFor(it) {
  const art = h('div', { class: 'art' + (it.coverFit === 'contain' ? ' contain' : '') });
  if (it.coverUrl) {
    if (it.coverFit === 'contain') art.append(h('img', { class: 'bg', src: it.coverUrl, alt: '', draggable: 'false' }));
    art.classList.add('loading');
    const img = h('img', { class: 'cover', src: it.coverUrl, alt: '', draggable: 'false', loading: 'lazy', decoding: 'async' });
    const done = () => art.classList.remove('loading');
    img.addEventListener('load', done);
    // A cover link that no longer works falls back to the made up cover.
    img.addEventListener('error', () => { done(); const fb = artFor({ ...it, coverUrl: null }); if (art.parentNode) art.replaceWith(fb); else { art.className = fb.className; art.style.cssText = fb.style.cssText; art.replaceChildren(...fb.childNodes); } }, { once: true });
    if (img.complete && img.naturalWidth) done();
    art.append(img);
  } else if (it.iconXlUrl || it.iconUrl) {
    // No cover anywhere: a made up cover from the program's own big icon and its colors.
    art.classList.add('made');
    const c = it.iconColor || `hsl(${hashHue(it.name) % 360} 50% 40%)`;
    art.style.setProperty('--ic', c);
    art.append(h('div', { class: 'made-glow' }),
      h('img', { class: 'made-icon' + (it.iconXlUrl ? '' : ' small'), src: it.iconXlUrl || it.iconUrl, alt: '', draggable: 'false', decoding: 'async' }),
      h('div', { class: 'made-name' }, displayName(it)),
      h('div', { class: 'made-kind' }, it.kind === 'game' ? 'Game' : SOURCES[it.source] || 'App'));
  } else {
    const hue = hashHue(it.name);
    art.classList.add('made', 'plain');
    art.style.setProperty('--ic', `hsl(${hue % 360} 55% 42%)`);
    const words = displayName(it).replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).filter(Boolean);
    const initials = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2)).toUpperCase();
    art.append(h('div', { class: 'made-glow' }), h('div', { class: 'made-initials' }, initials),
      h('div', { class: 'made-name' }, displayName(it)),
      h('div', { class: 'made-kind' }, it.kind === 'game' ? 'Game' : SOURCES[it.source] || 'App'));
  }
  return art;
}

// Friends playing a game, matched by the game's name in their status.
function friendsPlaying(it) {
  if (it.kind !== 'game' || !S.friendGames.size) return [];
  const n = norm(displayName(it));
  if (n.length < 3) return [];
  return S.friendGames.get(n) || [];
}

function indexFriendGames() {
  const m = new Map();
  for (const p of S.friends.people || []) {
    if (p.status !== 'ingame') continue;
    for (const a of p.accounts) {
      if (a.status !== 'ingame' || !a.activity) continue;
      const g = norm(String(a.activity).replace(/^playing\s+/i, ''));
      if (!g) continue;
      if (!m.has(g)) m.set(g, []);
      if (!m.get(g).includes(p.name)) m.get(g).push(p.name);
    }
  }
  // Also match when the status has extra words, like "Call of Duty: Black Ops 6 - Multiplayer".
  for (const it of S.lib.items) {
    if (it.kind !== 'game') continue;
    const n = norm(displayName(it));
    if (n.length < 4 || m.has(n)) continue;
    for (const [g, names] of m) if (g.startsWith(n + ' ')) { m.set(n, names); break; }
  }
  S.friendGames = m;
}

// ---------- cards ----------
const cardCache = new Map();

function cardSig(it) {
  const ach = it.meta && it.meta.achievements;
  return [displayName(it), it.coverUrl, it.iconUrl, it.coverFit, it.favorite, it.source, it.missing, it.hidden, relatedOf(it.id).length, isGrouped(it), notInstalled(it), Math.round(groupMinutes(it) / 6), it.running, ach ? `${ach.have}/${ach.total}` : '', friendsPlaying(it).join(','), it.status || '', dupesOf(it).map((o) => o.source).join(',')].join('|');
}

function buildCard(id) {
  const card = h('button', { class: 'card', 'data-id': id, draggable: 'true' });
  // Clicking a card opens its details; the Play button on the card (and in details) launches it.
  card.addEventListener('click', (e) => { if (selectClick(e, id)) return; openDetails(id); });
  card.addEventListener('contextmenu', (e) => { e.preventDefault(); itemMenu(id, { x: e.clientX, y: e.clientY }); });
  card.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('application/x-item', id);
    e.dataTransfer.effectAllowed = 'move';
    card.classList.add('dragging');
  });
  card.addEventListener('dragend', () => card.classList.remove('dragging'));
  return card;
}

function fillCard(card, it) {
  // Same item object and same friends list as last time: nothing can have changed.
  if (card._it === it && card._fg === S.friendGames) return;
  card._it = it; card._fg = S.friendGames;
  const sig = cardSig(it);
  if (card.dataset.sig === sig) return;
  card.dataset.sig = sig;
  card.classList.toggle('missing', !!it.missing);
  card.classList.toggle('not-installed', notInstalled(it));
  if (it.coverUrl) card.style.setProperty('--cover', `url("${it.coverUrl}")`); else card.style.removeProperty('--cover');
  const art = artFor(it);
  art.append(h('span', { class: `badge src-${it.source}` }, SOURCES[it.source] || it.source));
  if (it.favorite) art.append(h('span', { class: 'fav-mark' }, icon('star')));
  const more = h('span', { class: 'more-btn', title: 'Options' }, icon('more'));
  more.addEventListener('click', (e) => { e.stopPropagation(); itemMenu(it.id, { el: card }); });
  art.append(more);
  if (notInstalled(it)) art.append(h('span', { class: 'ni-badge' }, icon('download'), 'Not installed'));
  if (it.running) art.append(h('span', { class: 'run-badge' }, h('span', { class: 'dot' }), 'Playing now'));
  const fp = it.running ? [] : friendsPlaying(it);
  if (fp.length) art.append(h('span', { class: 'friend-badge', title: `${fp.join(', ')} ${fp.length === 1 ? 'is' : 'are'} playing this` }, icon('users'), fp.length === 1 ? fp[0] : `${fp.length} friends`));
  const ach = it.meta && it.meta.achievements && it.meta.achievements.total ? it.meta.achievements : null;
  if (it.minutes || ach) {
    art.append(h('div', { class: 'hover-stats' },
      it.minutes ? h('span', {}, icon('clock'), fmtHours(it.minutes)) : null,
      ach ? h('span', {}, icon('trophy'), `${ach.have}/${ach.total}`) : null,
      ach ? h('div', { class: 'mini-bar' }, h('span', { style: { width: `${Math.round((ach.have / ach.total) * 100)}%` } })) : null));
  }
  const pill = h('span', { class: 'pill-btn', role: 'button', title: notInstalled(it) ? 'Install' : 'Play' }, icon(notInstalled(it) ? 'download' : 'play'), notInstalled(it) ? 'Install' : it.kind === 'game' ? 'Play' : 'Open');
  pill.addEventListener('click', (e) => { e.stopPropagation(); launch(it.id); });
  art.append(h('div', { class: 'play-pill' }, pill));
  const rel = relatedOf(it.id).length;
  const sub = rel ? h('span', { class: 'sub related-link', role: 'button', onclick: (e) => { e.stopPropagation(); relatedModal(it.id); } }, `+${rel} related ${rel === 1 ? 'app' : 'apps'}`)
    : isGrouped(it) ? h('div', { class: 'sub' }, `Part of ${(S.byId.get(it.parentId) || {}).name || 'a suite'}`)
    : groupMinutes(it) ? h('div', { class: 'sub' }, fmtHours(groupMinutes(it))) : null;
  const others = dupesOf(it);
  if (others.length) art.append(h('span', { class: 'multi-src', title: `Also on ${others.map((o) => SOURCES[o.source] || o.source).join(', ')}` }, others.slice(0, 3).map((o) => h('i', { class: `src-${o.source}` }))));
  if (it.status) art.append(h('span', { class: `status-tag st-${it.status}` }, STATUS_NAMES[it.status] || it.status));
  const titleEl = h('div', { class: 'title' }, displayName(it));
  const wideSub = h('div', { class: 'wide-sub' }, [SOURCES[it.source] || it.source, it.running ? 'Playing now' : it.lastPlayed ? timeAgo(it.lastPlayed) : null].filter(Boolean).join(' · '));
  titleEl.addEventListener('click', (e) => { e.stopPropagation(); openDetails(it.id); });
  card.replaceChildren(...[art, h('div', { class: 'card-text' }, titleEl, wideSub, sub)].filter(Boolean));
  card.title = displayName(it);
}

// Cards past the first screenful are drawn when they scroll near view, so big libraries
// open instantly. Until then they show a placeholder of the same size.
const lazyCards = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    const card = e.target;
    lazyCards.unobserve(card);
    card._lazy = false;
    const it = S.byId.get(card.dataset.id);
    if (it) fillCard(card, it);
  }
}, { root: document.getElementById('content'), rootMargin: '900px 0px' }) : null;
function cardFor(it, index = 0) {
  let c = cardCache.get(it.id);
  if (!c) { c = buildCard(it.id); cardCache.set(it.id, c); }
  if (lazyCards && index > 48 && !c.dataset.sig) {
    if (!c._lazy) { c._lazy = true; c.replaceChildren(h('div', { class: 'art ph' }), h('div', { class: 'card-text' }, h('div', { class: 'title' }, displayName(it)))); lazyCards.observe(c); }
    return c;
  }
  if (c._lazy) { c._lazy = false; lazyCards.unobserve(c); }
  fillCard(c, it);
  return c;
}

// ---------- rendering ----------
// Library updates can arrive in bursts (scans, covers, play time). Draw once per frame at most.
let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}

function render() {
  renderNowPlaying();
  if (S.tv) renderTV();
  const fv = S.view.type === 'friends';
  const lv = S.view.type === 'launchers';
  const sv = S.view.type === 'storage';
  const tv2 = S.view.type === 'stats';
  const av = S.view.type === 'arcade';
  const dl = S.view.type === 'deals';
  const so = S.view.type === 'store';
  const hb = S.view.type === 'hub';
  const lb = ['library', 'libcollections', 'libcategories', 'liblaunchers', 'libmanage'].includes(S.view.type);
  const sp = S.view.type === 'surprise';
  const st = S.view.type === 'settings';
  const an = S.view.type === 'anime';
  const mg = S.view.type === 'manga';
  $('#animeView').hidden = !an;
  $('#mangaView').hidden = !mg;
  $('#surpriseView').hidden = !sp;
  $('#settingsView').hidden = !st;
  // Leaving Settings with changes saves them.
  if (render.shownView === 'settings' && !st && S.settingsDirty && S.settingsSave) S.settingsSave(true);
  { const bar = document.querySelector('body > .set-bar'); if (bar) bar.hidden = !st; }
  $('#statsView').hidden = !tv2;
  $('#arcadeView').hidden = !av;
  $('#dealsView').hidden = !dl;
  $('#storeView').hidden = !so;
  $('#hubView').hidden = !hb;
  $('#libraryView').hidden = !lb;
  $('#news').hidden = true;
  document.body.classList.toggle('hub-on', hb);
  if (tv2 || av || dl || so || hb || lb || sp || st || an || mg) {
    for (const id of ['#friendsView', '#launchersView', '#storageView', '#grid', '#filters', '#jump', '#collections', '#news', '#empty', '#streamView']) $(id).hidden = true;
    document.body.classList.remove('discord-on');
    renderSidebar();
    renderHeader();
    if (hb) renderHub();
    else if (lb) renderLibraryHub();
    else if (sp) renderSurprisePage();
    else if (an) renderAnimePage(render.shownView !== 'anime');
    else if (mg) renderMangaPage(render.shownView !== 'manga');
    else if (st) { if (render.shownView !== 'settings') buildSettingsPage(); }
    else if (dl) { if (render.shownView !== 'deals') renderDeals(); }
    else if (so) { if (render.shownView !== 'store') renderStorePage(); }
    else if (av) { if (render.shownView !== 'arcade') renderArcade(); }
    else if (render.shownView !== 'stats') renderStats();
    render.shownView = S.view.type;
    renderResume();
    syncDiscord();
    return;
  }
  render.shownView = null;
  const dv = false;
  const rv = S.view.type === 'remoteplay';
  document.body.classList.toggle('discord-on', dv || rv);
  $('#streamView').hidden = !rv;
  if (dv || rv) {
    for (const id of ['#friendsView', '#launchersView', '#storageView', '#grid', '#filters', '#jump', '#collections', '#empty']) $(id).hidden = true;
    renderResume();
    if (rv) $('#streamIdle').hidden = !!S.stream.open;
    renderSidebar();
    renderHeader();
    syncDiscord();
    return;
  }
  $('#friendsView').hidden = !fv;
  $('#launchersView').hidden = !lv;
  $('#storageView').hidden = !sv;
  $('#grid').hidden = fv || lv || sv;
  $('#filters').hidden = fv || lv || sv;
  if (fv || lv || sv) {
    $('#jump').hidden = true;
    $('#collections').hidden = true;
    renderResume();
    $('#empty').hidden = true;
    renderSidebar();
    renderHeader();
    if (fv) renderFriends(); else if (lv) renderLaunchers(); else renderStorage();
    $('#scanStatus').hidden = !S.lib.scanning;
    return;
  }
  document.documentElement.style.setProperty('--card-w', `${S.size}px`);
  renderSidebar();
  renderHeader();
  renderJump();
  renderFilters();
  renderGrid();
  const scanning = !!S.lib.scanning;
  $('#scanStatus').hidden = !scanning;
  $('#rescanBtn').classList.toggle('spinning', scanning);
  renderCollections();
  renderResume();
  syncDiscord();
}

function navButton(type, label, ic, count) {
  const active = S.view.type === type;
  const b = h('button', { class: 'nav-btn' + (active ? ' active' : ''), 'data-nav': type, 'data-label': label, onclick: () => setView({ type }) },
    icon(ic), h('span', { class: 'label' }, label), count != null ? h('span', { class: 'count' }, count) : null);
  if (type === 'favorites' || type === 'hidden') {
    dropTarget(b, {
      item: (id) => {
        undoable(id, type === 'favorites' ? { favorite: true } : { hidden: true }, type === 'favorites' ? 'Added to favorites' : 'Hidden');
      },
    });
  }
  return b;
}

// Basic genre folders stay out of the way until a game is in them.
const BASIC = new Set(['action', 'adventure', 'rpg', 'shooter', 'strategy', 'simulation', 'racing', 'sports', 'puzzle', 'horror', 'survival', 'mmo', 'casual', 'indie', 'demos']);
function hideEmpty(c, counts) {
  if (!BASIC.has(c.name.toLowerCase())) return false;
  const parent = c.parentId ? S.cats.get(c.parentId) : null;
  if (!parent || parent.parentId || !/^games$/i.test(parent.name)) return false;
  if (S.view.type === 'category' && S.view.id === c.id) return false;
  return !(counts.get(c.id) > 0) && !childrenOf(c.id).length;
}

function renderSidebar() {
  // The sidebar is replaced by the guide and stays hidden; nothing to draw.
  if (!renderSidebar.force) return;
  const vis = S.lib.items.filter(visible);
  const nav = $('#nav');
  const social = navButton('friends', 'Social', 'users', (S.friends.people || []).filter((p) => p.status !== 'offline').length || null);
  const navHead = (t) => h('div', { class: 'nav-head' }, t);
  nav.replaceChildren(
    navButton('hub', 'Home', 'home', null),
    navButton('library', 'Library', 'grid', vis.length),
    navButton('store', 'Store', 'cart', null),
    navButton('deals', 'Deals & News', 'tag', null),
    social,
    navButton('stats', 'Statistics', 'chart', null),
    showRemotePlay() ? remotePlayButton() : null,
    navHead('Library'),
    navButton('games', 'Games', 'gamepad', vis.filter((i) => i.kind === 'game').length),
    navButton('apps', 'Apps', 'rows', vis.filter((i) => i.kind !== 'game').length || null),
    navButton('favorites', 'Favorites', 'star', vis.filter((i) => i.favorite).length || null),
    navButton('recent', 'Recently played', 'clock', null),
    navButton('backlog', 'Backlog', 'list', S.lib.items.filter((i) => i.status === 'backlog' && visible(i)).length || null),
    navButton('arcade', 'Arcade', 'joystick', null),
    navHead('Manage'),
    navButton('storage', 'Storage', 'drive', S.drives ? fmtBytes(S.drives.reduce((a, d) => a + d.free, 0)) + ' free' : null),
    navButton('launchers', 'Launchers', 'rocket', null),
    navButton('uncategorized', 'Uncategorized', 'inbox', vis.filter((i) => !i.categoryId || !S.cats.has(i.categoryId)).length || null),
    navButton('hidden', 'Hidden', 'eyeOff', S.lib.items.filter((i) => i.hidden).length || null)
  );

  const counts = new Map();
  for (const it of vis) {
    let c = S.cats.get(it.categoryId);
    while (c) { counts.set(c.id, (counts.get(c.id) || 0) + 1); c = c.parentId ? S.cats.get(c.parentId) : null; }
  }

  const tree = $('#tree');
  const build = (parentId) =>
    childrenOf(parentId).filter((c) => !hideEmpty(c, counts)).map((c) => {
      const kids = childrenOf(c.id);
      const open = !S.collapsed.has(c.id);
      const active = S.view.type === 'category' && S.view.id === c.id;
      const twisty = h('button', { class: 'twisty' + (kids.length ? (open ? ' open' : '') : ' none'), tabindex: kids.length ? null : '-1', 'aria-label': open ? 'Collapse' : 'Expand' }, icon('chevronRight'));
      twisty.addEventListener('click', () => {
        if (S.collapsed.has(c.id)) S.collapsed.delete(c.id); else S.collapsed.add(c.id);
        prefs.set('collapsed', [...S.collapsed]);
        renderSidebar();
      });
      const btn = h('button', { class: 'cat-btn' + (active ? ' active' : ''), 'data-cat': c.id, draggable: 'true' },
        icon('folder'), h('span', { class: 'label' }, c.name), h('span', { class: 'count' }, counts.get(c.id) || ''));
      btn.addEventListener('click', () => setView({ type: 'category', id: c.id }));
      btn.addEventListener('contextmenu', (e) => { e.preventDefault(); categoryMenu(c.id, { x: e.clientX, y: e.clientY }); });
      btn.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-cat', c.id); e.dataTransfer.effectAllowed = 'move'; });
      const row = h('div', { class: 'cat-row' }, twisty, btn);
      dropTarget(row, {
        item: (id) => undoable(id, { categoryId: c.id }, `Moved to ${c.name}`),
        cat: (id, before) => {
          if (id === c.id) return;
          if (before) api.moveCategory(id, c.parentId, c.id);
          else { api.moveCategory(id, c.id, null); S.collapsed.delete(c.id); }
        },
      });
      const wrap = h('div', { class: 'cat-node' }, row);
      const isGamesRoot = !c.parentId && /^games$/i.test(c.name);
      if ((kids.length || isGamesRoot) && open) {
        const children = h('div', { class: 'cat-children' }, build(c.id));
        if (isGamesRoot) children.append(...launcherFolders());
        wrap.append(children);
      }
      return wrap;
    });
  tree.replaceChildren(...build(null));
  renderSmartSidebar();
}

// Filter folders under Games: every game from one launcher, wherever it is categorized.
function launcherFolders() {
  const counts = {};
  for (const it of S.lib.items) if (it.kind === 'game' && visible(it)) counts[it.source] = (counts[it.source] || 0) + 1;
  const sources = SOURCE_ORDER.filter((src) => counts[src]);
  if (!sources.length) return [];
  return [h('div', { class: 'launcher-sep' }, 'By launcher'), ...sources.map((src) => {
    const active = S.view.type === 'launcher' && S.view.source === src;
    const b = h('button', { class: 'cat-btn virtual' + (active ? ' active' : ''), title: `Every ${SOURCES[src]} game` },
      h('span', { class: `vdot src-${src}` }), h('span', { class: 'label' }, SOURCES[src]), h('span', { class: 'count' }, counts[src]));
    b.addEventListener('click', () => setView({ type: 'launcher', source: src }));
    return h('div', { class: 'cat-row' }, h('span', { class: 'twisty none' }), b);
  })];
}

// Handles drops of cards and categories. For categories, the top quarter of a row means "place before".
function dropTarget(el, handlers) {
  const clear = () => el.classList.remove('drop-into', 'drop-before');
  el.addEventListener('dragover', (e) => {
    const types = e.dataTransfer.types;
    const isItem = types.includes('application/x-item') && handlers.item;
    const isCat = types.includes('application/x-cat') && handlers.cat;
    if (!isItem && !isCat) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const before = isCat && e.clientY < r.top + r.height * 0.28;
    el.classList.toggle('drop-before', before);
    el.classList.toggle('drop-into', !before);
  });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) clear(); });
  el.addEventListener('drop', (e) => {
    const before = el.classList.contains('drop-before');
    clear();
    const item = e.dataTransfer.getData('application/x-item');
    const cat = e.dataTransfer.getData('application/x-cat');
    if (item && handlers.item) { e.preventDefault(); handlers.item(item); }
    else if (cat && handlers.cat) { e.preventDefault(); handlers.cat(cat, before); }
  });
}

function renderHeader() {
  const head = $('#viewHeader');
  const kids = [];
  if (S.view.type === 'launcher') {
    const games = childrenOf(null).find((c) => /^games$/i.test(c.name));
    if (games) kids.push(h('div', { class: 'crumbs' }, h('button', { onclick: () => setView({ type: 'category', id: games.id }) }, games.name), h('span', {}, '›')));
  }
  if (S.view.type === 'category') {
    const path = catPath(S.view.id);
    if (path.length > 1) {
      kids.push(h('div', { class: 'crumbs' }, path.slice(0, -1).map((c) => [
        h('button', { onclick: () => setView({ type: 'category', id: c.id }) }, c.name), h('span', {}, '›'),
      ])));
    }
  }
  const noCount = ['remoteplay', 'stats', 'arcade', 'deals', 'store', 'hub', 'library', 'libcollections', 'libcategories', 'liblaunchers', 'libmanage', 'surprise', 'launchers', 'storage', 'anime', 'manga'].includes(S.view.type);
  const total = S.view.type === 'friends' ? (S.friends.people || []).length : noCount ? 0 : viewItems().length;
  kids.push(h('div', { class: 'title-row' }, h('h1', {}, S.search ? `Results for "${S.search}"` : viewTitle()), h('span', { class: 'count' }, S.view.type === 'friends' ? `${(S.friends.people || []).filter((p) => p.status !== 'offline').length} online` : S.view.type === 'launchers' ? (S.launchers ? `${S.launchers.filter((l) => l.installed).length} installed` : '') : S.view.type === 'storage' ? (S.drives ? `${fmtBytes(S.drives.reduce((a, d) => a + d.free, 0))} free` : '') : ['remoteplay', 'stats', 'arcade', 'deals', 'store', 'hub', 'library', 'libcollections', 'libcategories', 'liblaunchers', 'libmanage', 'surprise', 'settings', 'anime', 'manga'].includes(S.view.type) ? '' : `${total} ${total === 1 ? 'item' : 'items'}`)));
  if (S.view.type === 'friends') kids.push(socialTabs());
  if (isLibraryView(S.view.type)) kids.unshift(libTabs());
  if (S.view.type === 'backlog' && !S.search) kids.push(h('div', { class: 'discord-bar' }, statusFilterBar(), h('span', { class: 'help', style: { flex: 1 } }, 'Set a status from any game\'s details page.')));
  if (S.view.type === 'smart' && !S.search && smartById(S.view.id)) kids.push(h('div', { class: 'discord-bar' }, h('span', { class: 'help', style: { flex: 1 } }, 'Fills itself from rules. New games that match show up here on their own.'), h('button', { class: 'btn', onclick: () => smartEditor(smartById(S.view.id)) }, icon('gear'), 'Edit rules')));
  if (S.view.type === 'remoteplay') {
    kids.push(h('div', { class: 'discord-bar' },
      S.console && S.console.current ? h('button', { class: 'cv-pill', onclick: openConsoleHistory, title: 'Your Xbox play history' }, h('span', { class: 'live-dot' }), `On Xbox: ${S.console.current.name}`, h('span', { class: 'count' }, consoleTime(consoleMins(S.console.current)))) : S.console && S.console.enabled ? h('button', { class: 'btn', onclick: openConsoleHistory }, icon('clock'), 'Xbox play history') : null,
      h('span', { class: 'help', style: { flex: 1 } }, S.stream.open ? 'Streaming from your Xbox. Use your controller in the stream; it keeps going while you look at other pages.' : 'Play your Xbox console on this PC, right here next to the sidebar.'),
      S.stream.open ? h('button', { class: 'btn', onclick: () => api.streamFull(true) }, icon('expand'), 'Full screen') : null,
      h('button', { class: 'btn' + (S.capture && S.capture.open ? ' cap-live' : ''), title: 'Show a console plugged into your HDMI capture card', onclick: openCaptureCard }, S.capture && S.capture.open ? h('span', { class: 'live-dot' }) : icon('monitor'), S.capture && S.capture.open ? 'Capture card open' : 'Capture card'),
      h('button', { class: 'btn', onclick: (e) => remotePlayMenu({ el: e.currentTarget }) }, icon('more'), 'Other ways'),
      S.stream.open ? h('button', { class: 'btn danger', onclick: () => api.streamStop() }, icon('close'), 'End stream') : null));
  }
  if (S.view.type === 'category' && !S.search) {
    const subCounts = new Map(childrenOf(S.view.id).map((c) => [c.id, baseItems({ type: 'category', id: c.id }).length]));
    const subs = childrenOf(S.view.id).filter((c) => !hideEmpty(c, subCounts));
    const chips = subs.map((c) => {
      const n = baseItems({ type: 'category', id: c.id }).length;
      const chip = h('button', { class: 'chip', onclick: () => setView({ type: 'category', id: c.id }) }, c.name, h('span', { class: 'count' }, n));
      dropTarget(chip, { item: (id) => undoable(id, { categoryId: c.id }, `Moved to ${c.name}`) });
      return chip;
    });
    chips.push(h('button', { class: 'chip ghost', onclick: () => newCategory(S.view.id) }, icon('plus'), 'Subcategory'));
    kids.push(h('div', { class: 'subcats' }, chips));
  }
  head.replaceChildren(...kids);
}

// Continue playing: your last game as a big banner, then the next few as tiles.
function heroUrlFor(it, cb) {
  if (it.kind !== 'game') return null;
  const cached = S.storeInfo.get(it.id);
  if (cached !== undefined) return cached && cached.hero;
  S.storeInfo.set(it.id, null);
  api.storeInfo(it.id).then((info) => { S.storeInfo.set(it.id, info || null); if (info && cb) cb(info); }).catch(() => {});
  return null;
}

function setHeroBg(el, it, info) {
  const url = info && info.hero;
  if (!url) return;
  const img = new Image();
  img.onload = () => { el.style.backgroundImage = `url("${url}")`; el.classList.add('real'); };
  img.onerror = () => { if (info.bg) { el.style.backgroundImage = `url("${info.bg}")`; el.classList.add('real'); } };
  img.src = url;
}

function renderJump() {
  const sec = $('#jump');
  const recent = S.view.type === 'home' && !S.search && S.source === 'all'
    ? S.lib.items.filter((it) => visible(it) && it.lastPlayed).sort((a, b) => (b.running ? 1 : 0) - (a.running ? 1 : 0) || b.lastPlayed - a.lastPlayed).slice(0, 5)
    : [];
  sec.hidden = !recent.length;
  if (!recent.length) return;
  const [first, ...rest] = recent;
  const key = recent.map((it) => `${it.id}:${it.lastPlayed}:${it.running}:${it.coverUrl}:${Math.round((it.minutes || 0) / 6)}`).join('|');
  if (sec.dataset.key === key) return;
  sec.dataset.key = key;

  const bg = h('div', { class: 'hero-bg' + (first.coverUrl ? '' : ' plain'), style: first.coverUrl ? { backgroundImage: `url("${first.coverUrl}")` } : { background: `hsl(${hashHue(first.name) % 360} 50% 18%)` } });
  const known = heroUrlFor(first, (info) => setHeroBg(bg, first, info));
  if (known) setHeroBg(bg, first, S.storeInfo.get(first.id));
  const ach = first.meta && first.meta.achievements && first.meta.achievements.total ? first.meta.achievements : null;
  const hero = h('div', { class: 'hero' },
    bg,
    h('div', { class: 'hero-shade' }),
    h('div', { class: 'hero-art' }, artFor(first)),
    h('div', { class: 'hero-info' },
      h('div', { class: 'hero-kicker' }, first.running ? 'Playing now' : 'Continue playing'),
      h('div', { class: 'hero-name' }, displayName(first)),
      h('div', { class: 'hero-sub' }, [SOURCES[first.source], first.running ? null : timeAgo(first.lastPlayed), first.minutes ? fmtHours(first.minutes) + ' played' : null, ach ? `${ach.have} of ${ach.total} achievements` : null].filter(Boolean).join(' · ')),
      ach ? h('div', { class: 'hero-ach' }, h('span', { style: { width: `${Math.round((ach.have / ach.total) * 100)}%` } })) : null,
      h('div', { class: 'hero-actions' },
        h('button', { class: 'btn primary big', onclick: () => launch(first.id) }, icon('play'), first.kind === 'game' ? 'Play' : 'Open'),
        h('button', { class: 'btn glass', onclick: () => openDetails(first.id) }, 'Details'))));
  hero.addEventListener('contextmenu', (e) => { e.preventDefault(); itemMenu(first.id, { x: e.clientX, y: e.clientY }); });

  const tiles = rest.map((it) => {
    const t = h('button', { class: 'tile', title: displayName(it) });
    if (it.coverUrl) t.append(h('div', { class: 'tile-bg', style: { backgroundImage: `url("${it.coverUrl}")` } }));
    else t.append(h('div', { class: 'tile-bg', style: { background: `hsl(${hashHue(it.name) % 360} 50% 22%)` } }));
    t.append(
      h('div', { class: 'tile-art' }, artFor(it)),
      h('div', { class: 'tile-info' },
        h('div', { class: 'tile-name' }, displayName(it)),
        h('div', { class: 'tile-sub' }, [SOURCES[it.source], it.running ? 'Playing now' : timeAgo(it.lastPlayed), fmtHours(it.minutes)].filter(Boolean).join(' · ')),
        h('span', { class: 'tile-play' }, icon('play'), it.kind === 'game' ? 'Play' : 'Open'))
    );
    t.addEventListener('click', () => launch(it.id));
    t.addEventListener('contextmenu', (e) => { e.preventDefault(); itemMenu(it.id, { x: e.clientX, y: e.clientY }); });
    return t;
  });
  sec.replaceChildren(hero, tiles.length ? h('div', { class: 'jump-row' }, tiles) : null);
}

const SORTS = { name: 'Name', category: 'Category', played: 'Last played', added: 'Date added', most: 'Hours played' };
const DIR_LABELS = { name: ['A to Z', 'Z to A'], category: ['A to Z', 'Z to A'], played: ['Newest first', 'Oldest first'], added: ['Newest first', 'Oldest first'], most: ['Most first', 'Least first'] };

function renderFilters() {
  const base = baseItems();
  const present = SOURCE_ORDER.filter((s) => base.some((it) => it.source === s));
  if (S.source !== 'all' && !present.includes(S.source)) S.source = 'all';
  const chip = (key, label, n) =>
    h('button', { class: 'chip' + (S.source === key ? ' active' : ''), onclick: () => { S.source = key; render(); } },
      key !== 'all' ? h('span', { class: `dot src-${key}`, style: { background: 'var(--src)' } }) : null, label, h('span', { class: 'count' }, n));
  const chips = present.length > 1 ? [chip('all', 'All', base.length), ...present.map((s) => chip(s, SOURCES[s], base.filter((it) => it.source === s).length))] : [];
  const sortBtn = h('button', { class: 'chip', onclick: (e) => openMenu(Object.entries(SORTS).map(([k, v]) => ({ label: v, hint: S.sort === k ? '✓' : '', run: () => { S.sort = k; prefs.set('sort', k); render(); } })), { el: e.currentTarget }) },
    'Sort: ', S.view.type === 'recent' ? SORTS.played : SORTS[S.sort] || SORTS.name, icon('chevron'));
  const sortKey = S.view.type === 'recent' ? 'played' : S.sort in SORTS ? S.sort : 'name';
  const dirBtn = h('button', { class: 'chip', title: 'Flip the order', onclick: () => { S.sortDir = S.sortDir === 'reverse' ? 'normal' : 'reverse'; prefs.set('sortDir', S.sortDir); render(); } },
    icon('sort'), DIR_LABELS[sortKey][S.sortDir === 'reverse' ? 1 : 0]);
  const range = h('input', { type: 'range', min: '120', max: '260', step: '10', value: String(S.size), title: 'Card size' });
  range.addEventListener('input', () => {
    S.size = +range.value;
    document.documentElement.style.setProperty('--card-w', `${S.size}px`);
    prefs.set('size', S.size);
  });
  const anyOwned = S.lib.items.some((it) => notInstalled(it) && !it.hidden);
  const modeSeg = anyOwned ? h('div', { class: 'seg' },
    h('button', { class: S.libMode === 'installed' ? 'on' : '', onclick: () => { S.libMode = 'installed'; prefs.set('libMode', 'installed'); render(); } }, 'Installed'),
    h('button', { class: S.libMode === 'all' ? 'on' : '', onclick: () => { S.libMode = 'all'; prefs.set('libMode', 'all'); render(); } }, 'All owned')) : null;
  $('#filters').replaceChildren(...[modeSeg].filter(Boolean), ...chips, h('span', { class: 'spacer' }),
    h('div', { class: 'row', style: { gap: '8px' } }, layoutSwitch(), sortBtn, dirBtn, h('label', { class: 'size-ctl', title: 'Card size' }, icon('image'), range)));
}

const headerCache = new Map();
function groupHeader(label, n) {
  let el = headerCache.get(label);
  if (!el) { el = h('div', { class: 'grid-head' }); headerCache.set(label, el); }
  el.replaceChildren(h('span', {}, label), h('span', { class: 'count' }, n));
  return el;
}

function renderGrid() {
  const list = viewItems();
  const grid = $('#grid');
  const want = [];
  let lastGroup = null;
  for (const it of list) {
    if (S.sort === 'category' && S.view.type !== 'recent') {
      const g = catLabel(it);
      if (g !== lastGroup) { want.push(groupHeader(g, list.filter((x) => catLabel(x) === g).length)); lastGroup = g; }
    }
    want.push(cardFor(it, want.length));
  }
  const keep = new Set(want);
  for (const c of [...grid.children]) if (!keep.has(c)) c.remove();
  want.forEach((c, i) => { if (grid.children[i] !== c) grid.insertBefore(c, grid.children[i] || null); });

  const empty = $('#empty');
  empty.hidden = list.length > 0;
  if (!list.length) {
    let msg;
    if (S.search) msg = ['Nothing matches that search', 'Try a different name, or look it up in the Store.', true];
    else if (S.lib.scanning && !S.lib.items.length) msg = ['Scanning your launchers', 'Your games and apps will show up here in a moment.'];
    else if (S.view.type === 'favorites') msg = ['No favorites yet', 'Right click a card, press Y on a controller, or drag a card onto Favorites.'];
    else if (S.view.type === 'recent') msg = ['Nothing played yet', 'Games you launch from here will show up in this list.'];
    else if (S.view.type === 'hidden') msg = ['Nothing hidden', 'Hidden items stay out of every other view.'];
    else if (S.view.type === 'category') msg = ['This category is empty', 'Drag cards onto it in the sidebar, or use Move to category.'];
    else msg = ['Your library is empty', 'Press rescan or add something by hand.'];
    empty.replaceChildren(h('h3', {}, msg[0]), h('div', {}, msg[1]), msg[2] && typeof STORE !== 'undefined' ? h('button', { class: 'btn', style: { marginTop: '12px' }, onclick: () => { STORE.q = S.search; STORE.seq++; const q = S.search; S.search = ''; const si = $('#search'); if (si) si.value = ''; setView({ type: 'store' }); void q; } }, icon('cart'), `Search the Store for ${S.search}`) : null);
  }
}

// ---------- actions ----------
async function launch(id) {
  const it = S.byId.get(id);
  if (!it) return;
  if (it.kind === 'game') launchSplash(it);
  else showToast(`Opening ${displayName(it)}`);
  const r = await api.launch(id);
  if (!r || !r.ok) showToast(`Could not launch: ${(r && r.error) || 'unknown error'}`, 'error');
}

function itemMenu(id, pos) {
  const it = S.byId.get(id);
  if (!it) return;
  openMenu([
    { label: notInstalled(it) ? 'Install' : it.kind === 'game' ? 'Play' : 'Open', run: () => launch(id) },
    { label: 'Details', run: () => openDetails(id) },
    { label: it.favorite ? 'Remove from favorites' : 'Add to favorites', run: () => undoable(id, { favorite: !it.favorite }, it.favorite ? 'Removed from favorites' : 'Added to favorites') },
    '-',
    { label: 'Change cover', run: () => coverPicker(id) },
    { label: 'Rename', run: () => renameItem(id) },
    { label: 'Move to category', run: () => pickCategory(it.categoryId).then((c) => { if (c !== undefined) undoable(id, { categoryId: c }, c ? `Moved to ${(S.cats.get(c) || {}).name || 'category'}` : 'Moved out of its category'); }) },
    { label: `Set as ${it.kind === 'game' ? 'app' : 'game'}`, run: () => undoable(id, { kind: it.kind === 'game' ? 'app' : 'game' }, `Now an ${it.kind === 'game' ? 'app' : 'game'}`.replace('an game', 'a game')) },
    { label: 'Open install folder', disabled: !it.installDir, run: () => api.openFolder(id) },
    it.installed && !it.manual && it.kind === 'game' ? { label: 'Uninstall', danger: true, run: () => uninstallGame(id) } : null,
    relatedOf(id).length ? { label: `Related apps (${relatedOf(id).length})`, run: () => relatedModal(id) } : null,
    isGrouped(it) ? { label: 'Show as separate app', run: () => api.updateItem(id, { ungrouped: true }) } : null,
    isGrouped(it) ? { label: 'Make this the main app', run: () => { api.updateItem(id, { suiteMain: true }); showToast(`${displayName(it)} is now the main app`); } } : null,
    it.parentId && it.ungrouped && S.byId.has(it.parentId) ? { label: `Group under ${displayName(S.byId.get(it.parentId))}`, run: () => api.updateItem(id, { ungrouped: false }) } : null,
    '-',
    { label: it.hidden ? 'Unhide' : 'Hide', run: () => undoable(id, { hidden: !it.hidden }, it.hidden ? `${displayName(it)} is back` : `${displayName(it)} hidden`) },
    it.manual ? { label: 'Remove from library', danger: true, run: () => confirmBox('Remove from library?', `${displayName(it)} will be removed. The program itself is not touched.`, 'Remove').then((ok) => ok && api.removeItem(id)) } : null,
  ].filter(Boolean), pos);
}

function categoryMenu(id, pos) {
  const c = S.cats.get(id);
  if (!c) return;
  openMenu([
    { label: 'Add subcategory', run: () => newCategory(id) },
    { label: 'Rename', run: () => promptText('Rename category', c.name).then((n) => n && api.renameCategory(id, n)) },
    { label: 'Move to top level', disabled: !c.parentId, run: () => api.moveCategory(id, null, null) },
    '-',
    { label: 'Delete', danger: true, run: () => confirmBox(`Delete "${c.name}"?`, 'Its items and subcategories move up one level. Nothing is uninstalled.', 'Delete').then((ok) => {
      if (!ok) return;
      if (S.view.type === 'category' && S.view.id === id) setView(c.parentId ? { type: 'category', id: c.parentId } : { type: 'home' });
      api.deleteCategory(id);
    }) },
  ], pos);
}

async function newCategory(parentId = null) {
  const parent = parentId ? S.cats.get(parentId) : null;
  const name = await promptText(parent ? `New subcategory in ${parent.name}` : 'New category', '', 'Name');
  if (!name) return;
  if (parentId) { S.collapsed.delete(parentId); prefs.set('collapsed', [...S.collapsed]); }
  await api.createCategory(name, parentId);
}

async function renameItem(id) {
  const it = S.byId.get(id);
  const name = await promptText('Rename', displayName(it), it.name);
  if (name === null) return;
  api.updateItem(id, { customName: name.trim() && name.trim() !== it.name ? name.trim() : null });
}

// ---------- menus ----------
function openMenu(items, pos) {
  closeMenu(false);
  const m = h('div', { class: 'menu', role: 'menu' },
    items.map((i) => (i === '-' ? h('div', { class: 'sep' }) : h('button', {
      class: 'menu-item' + (i.danger ? ' danger' : ''), disabled: !!i.disabled,
      onclick: () => { closeMenu(true); i.run(); },
    }, i.label, i.hint ? h('span', { class: 'hint' }, i.hint) : null))));
  S.menuReturn = document.activeElement;
  $('#menuRoot').append(m);
  const mw = m.offsetWidth;
  const mh = m.offsetHeight;
  let x;
  let y;
  if (pos && pos.el) {
    const r = pos.el.getBoundingClientRect();
    x = r.left;
    y = r.bottom + 6;
    if (y + mh > innerHeight - 8) y = Math.max(8, r.top - mh - 6);
  } else {
    x = pos ? pos.x : 100;
    y = pos ? pos.y : 100;
  }
  m.style.left = `${Math.max(8, Math.min(x, innerWidth - mw - 8))}px`;
  m.style.top = `${Math.max(8, Math.min(y, innerHeight - mh - 8))}px`;
  const first = m.querySelector('button:not([disabled])');
  if (first) first.focus();
  syncDiscord();
}

function closeMenu(restore = true) {
  const m = $('#menuRoot .menu');
  if (!m) return false;
  m.remove();
  setTimeout(syncDiscord, 0);
  if (restore && S.menuReturn && document.contains(S.menuReturn)) S.menuReturn.focus({ preventScroll: true });
  return true;
}
document.addEventListener('mousedown', (e) => { if (!e.target.closest('.menu')) closeMenu(false); }, true);
window.addEventListener('blur', () => closeMenu(false));

// ---------- modals ----------
function openModal({ title, body, actions = [], cls = '', onClose }) {
  const back = h('div', { class: 'modal-back' });
  let closed = false;
  const ret = document.activeElement;
  const close = () => {
    if (closed) return;
    closed = true;
    back.remove();
    S.modals = S.modals.filter((f) => f !== close);
    syncDiscord();
    if (onClose) onClose();
    if (ret && document.contains(ret)) ret.focus({ preventScroll: true });
  };
  const mk = (a) => h('button', {
    class: 'btn' + (a.primary ? ' primary' : '') + (a.danger ? ' danger' : ''),
    onclick: async () => { const r = a.run ? await a.run() : undefined; if (r !== false) close(); },
  }, a.label);
  const leftActions = actions.filter((a) => a.left);
  const foot = actions.length
    ? h('div', { class: 'modal-foot' },
      leftActions.length ? h('div', { class: 'left' }, leftActions.map(mk)) : null,
      actions.filter((a) => !a.left).map(mk))
    : null;
  const panel = h('div', { class: 'modal ' + cls, role: 'dialog' },
    title ? h('div', { class: 'modal-head' }, h('h2', {}, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: close }, icon('close'))) : null,
    h('div', { class: 'modal-body' }, body),
    foot);
  back.append(panel);
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  $('#modalRoot').append(back);
  S.modals.push(close);
  syncDiscord();
  setTimeout(() => {
    const f = panel.querySelector('[autofocus]') || panel.querySelector('.modal-body input, .modal-body button') || panel.querySelector('.btn.primary, button');
    if (f) f.focus();
  }, 0);
  return { close, panel };
}

function closeTopLayer() {
  if (closeMenu(true)) return true;
  const top = S.modals[S.modals.length - 1];
  if (top) { top(); return true; }
  if (closeGuide()) return true;
  return false;
}

function promptText(title, value = '', placeholder = '') {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { class: 'text-input', value, placeholder, autofocus: true, spellcheck: 'false' });
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const m = openModal({
      title,
      body: input,
      actions: [{ label: 'Cancel', run: () => finish(null) }, { label: 'Save', primary: true, run: () => finish(input.value.trim()) }],
      onClose: () => finish(null),
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { finish(input.value.trim()); m.close(); } });
    setTimeout(() => input.select(), 10);
  });
}

function confirmBox(title, text, okLabel = 'OK') {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    openModal({
      title,
      body: h('p', { style: { margin: 0, color: 'var(--muted)' } }, text),
      actions: [{ label: 'Cancel', run: () => finish(false) }, { label: okLabel, danger: true, run: () => finish(true) }],
      onClose: () => finish(false),
    });
  });
}

// Resolves to a category id, null for "no category", or undefined if cancelled.
function pickCategory(current) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    let m;
    const pick = (v) => { finish(v); m.close(); };
    const rows = [];
    const walk = (pid, depth) => {
      for (const c of childrenOf(pid)) {
        rows.push(h('button', { class: c.id === current ? 'current' : '', style: { paddingLeft: `${10 + depth * 18}px` }, onclick: () => pick(c.id) }, icon('folder'), c.name));
        walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    rows.push(h('button', { class: !current ? 'current' : '', style: { paddingLeft: '10px' }, onclick: () => pick(null) }, icon('inbox'), 'No category'));
    m = openModal({
      title: 'Move to category',
      body: h('div', { class: 'picker' }, rows),
      actions: [{ label: 'Cancel', run: () => finish(undefined) }],
      onClose: () => finish(undefined),
    });
  });
}

// ---------- game details ----------
// 0.21.0: where else to buy it. Lowest official and keyshop prices come from GG.deals (with a key in
// Settings); the Loaded and Instant Gaming buttons open that store's search in the browser.
const KEYSHOPS = [
  ['Loaded', (q) => `https://www.loaded.com/catalogsearch/result/?q=${encodeURIComponent(q)}`],
  ['Instant Gaming', (q) => `https://www.instant-gaming.com/en/search/?query=${encodeURIComponent(q)}`],
];
function keyshopBox(it) { return keyshopPanel(displayName(it), () => api.keyshopPrices(it.id)); }
function keyshopPanel(title, load) {
  const name = String(title || '').replace(/[®™©]/g, '').trim();
  const money = (v, cur) => {
    if (v == null || v === '') return null;
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'USD' }).format(Number(v)); } catch { return `${v} ${cur || ''}`.trim(); }
  };
  const priceLine = h('div', { class: 'ks-prices' }, h('span', { class: 'ks-wait' }, 'Checking prices'));
  const allBtn = h('button', { class: 'btn ks-all', hidden: true }, icon('external'), 'All offers');
  const box = h('div', { class: 'ks' },
    priceLine,
    h('div', { class: 'ks-btns' },
      KEYSHOPS.map(([label, url]) => h('button', { class: 'btn', title: `Search ${label} for ${name}`, onclick: () => api.openUrl(url(name)) }, icon('external'), label)),
      allBtn),
    h('div', { class: 'ks-note' }, 'Keyshops resell keys from distributors, not the publisher. Check the region and platform before buying.'));
  load().then((r) => {
    if (r && r.ok) {
      const p = r.prices || {};
      const cell = (label, now, low) => {
        const n = money(now, p.currency);
        const l = money(low, p.currency);
        return h('div', { class: 'ks-cell' }, h('span', { class: 'ks-l' }, label), h('b', {}, n || 'None now'), l ? h('span', { class: 'ks-low' }, `Lowest ever ${l}`) : null);
      };
      const cheaper = p.currentKeyshops != null && p.currentRetail != null && Number(p.currentKeyshops) < Number(p.currentRetail);
      priceLine.replaceChildren(cell('Official stores', p.currentRetail, p.historicalRetail), cell('Keyshops', p.currentKeyshops, p.historicalKeyshops));
      priceLine.classList.toggle('ks-cheaper', cheaper);
      if (r.url) { allBtn.hidden = false; allBtn.onclick = () => api.openUrl(r.url); allBtn.title = 'Every store and keyshop on GG.deals'; }
      return;
    }
    const msg = r && r.nokey ? 'Add a free GG.deals key in Settings, Connections to see prices here.'
      : r && r.nosteam ? 'Prices need a Steam version of this game to look up.'
        : r && r.none ? 'GG.deals has no prices for this game.'
          : (r && r.error) || 'Prices could not be checked.';
    priceLine.replaceChildren(h('span', { class: 'ks-wait' }, msg));
  }).catch(() => priceLine.replaceChildren(h('span', { class: 'ks-wait' }, 'Prices could not be checked.')));
  return box;
}

function openDetails(id) {
  const it = S.byId.get(id);
  if (!it) return;
  const ni = notInstalled(it);
  const stat = (label, value) => h('div', { class: 'stat' }, h('div', { class: 'stat-v' }, value), h('div', { class: 'stat-l' }, label));
  const achBox = h('div', { class: 'ach' }, h('div', { class: 'loading' }, h('span', { class: 'spinner' }), 'Loading achievements'));
  const achStat = h('div', { class: 'stat-v' }, '…');
  const cat = it.categoryId ? catPath(it.categoryId).map((c) => c.name).join(' › ') : 'No category';
  let m;
  const ex = detailsExtras(it, () => m);
  const actions = h('div', { class: 'det-actions' },
    h('button', { class: 'btn primary', onclick: () => { m.close(); launch(id); } }, icon(ni ? 'download' : 'play'), ni ? 'Install' : it.kind === 'game' ? 'Play' : 'Open'),
    ...ex.via,
    it.source === 'xbox' ? h('button', { class: 'btn', onclick: () => { m.close(); startRemotePlay('inapp'); }, oncontextmenu: (e) => { e.preventDefault(); remotePlayMenu({ x: e.clientX, y: e.clientY }); } }, icon('gamepad'), 'Stream from console') : null,
    h('button', { class: 'btn', onclick: () => { m.close(); coverPicker(id); } }, icon('image'), 'Change cover'),
    it.installDir ? h('button', { class: 'btn', onclick: () => api.openFolder(id) }, icon('folder'), 'Open folder') : null,
    ...ex.more,
    it.installed && !it.manual && it.kind === 'game' ? h('button', { class: 'btn danger', onclick: () => { m.close(); uninstallGame(id); } }, icon('trash'), 'Uninstall') : null);
  const heroBg = h('div', { class: 'det-hero' + (it.coverUrl ? '' : ' plain'), style: it.coverUrl ? { backgroundImage: `url("${it.coverUrl}")` } : { background: `hsl(${hashHue(it.name) % 360} 45% 16%)` } });
  const about = h('div', { class: 'det-about' });
  let video = null;
  const showInfo = (info) => {
    if (!info) return;
    setHeroBg(heroBg, it, info);
    // The game's trailer plays quietly behind the top of the page.
    if (info.movie && prefs.get('trailers', true) && !video && heroBg.isConnected) {
      video = h('video', { class: 'det-video', src: info.movie, muted: true, autoplay: true, loop: true, playsinline: true, preload: 'auto' });
      video.muted = true;
      video.volume = 0.5;
      video.addEventListener('playing', () => video.classList.add('on'), { once: true });
      video.addEventListener('error', () => { video.remove(); });
      const mute = h('button', { class: 'icon-btn det-mute', title: 'Sound' }, h('span', { class: 'det-mute-txt' }, 'Sound off'));
      mute.addEventListener('click', () => { video.muted = !video.muted; mute.firstChild.textContent = video.muted ? 'Sound off' : 'Sound on'; });
      heroBg.after(video);
      body.append(mute);
    }
    const facts = [info.date ? ['Released', info.date] : null, info.devs && info.devs.length ? ['Developer', info.devs.join(', ')] : null, info.genres && info.genres.length ? ['Genre', info.genres.join(', ')] : null, info.metacritic ? ['Metacritic', String(info.metacritic)] : null].filter(Boolean);
    about.replaceChildren(
      info.desc ? h('p', { class: 'det-desc' }, info.desc) : null,
      facts.length ? h('div', { class: 'det-facts' }, facts.map(([k, v]) => h('div', {}, h('span', {}, k), v))) : null,
      info.shots && info.shots.length ? h('div', { class: 'det-shots' }, info.shots.map((sh, i) => h('button', { class: 'shot', onclick: () => openShots(info.shots, i) }, h('img', { src: sh.thumb, alt: '', loading: 'lazy' })))) : null);
  };
  const body = h('div', { class: 'det' },
    heroBg,
    h('div', { class: 'det-hero-shade' }),
    h('div', { class: 'det-top' },
      h('div', { class: 'det-art' }, artFor(it)),
      h('div', { class: 'det-info' },
        h('div', { class: 'det-kicker' }, [SOURCES[it.source], cat, it.meta && it.meta.family ? 'Steam Family' : null, ni ? 'Not installed' : null].filter(Boolean).join(' · ')),
        h('h2', { class: 'det-name' }, displayName(it)),
        h('div', { class: 'det-stats' },
          stat('Played', groupMinutes(it) ? fmtHours(groupMinutes(it)) : 'Not yet'),
          stat('Last played', it.running ? 'Playing now' : timeAgo(it.lastPlayed)),
          it.installed && it.meta && it.meta.sizeBytes ? stat('Size', fmtBytes(it.meta.sizeBytes)) : null,
          h('div', { class: 'stat' }, achStat, h('div', { class: 'stat-l' }, 'Achievements'))),
        actions, ex.backlog, it.kind === 'game' ? keyshopBox(it) : null)),
    about,
    ex.news,
    h('h3', { class: 'section-title', style: { marginTop: '24px' } }, 'Achievements'),
    achBox);
  m = openModal({ title: null, body, cls: 'wide details-modal', onClose: () => { if (video) { video.pause(); video.removeAttribute('src'); video.load(); video.remove(); video = null; } } });
  m.panel.querySelector('.modal-body').style.padding = '0';
  if (it.kind === 'game') {
    const cached = S.storeInfo.get(it.id);
    if (cached) showInfo(cached);
    else api.storeInfo(id).then((info) => { S.storeInfo.set(it.id, info || null); showInfo(info); }).catch(() => {});
  }
  if (it.kind !== 'game') { achStat.textContent = 'None'; achBox.replaceChildren(h('div', { class: 'loading' }, 'Apps do not have achievements.')); return; }
  api.achievements(id).then((r) => {
    if (r.list) {
      const pct = r.total ? Math.round((r.have / r.total) * 100) : 0;
      achStat.textContent = `${r.have} / ${r.total}`;
      achBox.replaceChildren(
        r.notice ? h('div', { class: 'note' }, r.notice) : '',
        h('div', { class: 'ach-bar' }, h('span', { style: { width: `${pct}%` } })),
        h('div', { class: 'ach-sum' }, `${pct}% complete`),
        h('div', { class: 'ach-list' }, r.list.map((a) => h('div', { class: 'ach-row' + (a.unlocked ? ' got' : '') },
          a.icon ? h('img', { src: a.icon, alt: '', loading: 'lazy' }) : h('span', { class: 'ach-ic' }, icon('trophy')),
          h('div', { class: 'ach-text' }, h('div', { class: 'ach-name' }, a.name), h('div', { class: 'ach-desc' }, a.description || '')),
          h('div', { class: 'ach-when' }, a.unlocked ? (a.unlockTime ? new Date(a.unlockTime).toLocaleDateString() : 'Unlocked') : a.gamerscore ? `${a.gamerscore} G` : a.xp ? `${a.xp} XP` : 'Locked')))));
    } else {
      achStat.textContent = r.none || r.unsupported ? 'None' : '?';
      const msg = r.error || (r.none ? 'This game has no achievements.' : 'Achievements are available for Steam, Xbox and Epic games.');
      achBox.replaceChildren(h('div', { class: r.error ? 'note err' : 'loading' }, msg));
    }
  });
}

// Screenshots, full size. Arrow keys or the controller move between them.
function openShots(shots, start) {
  let i = start;
  const img = h('img', { class: 'shot-full', alt: '' });
  const counter = h('span', { class: 'count' });
  const show = () => { img.src = shots[i].full; counter.textContent = `${i + 1} / ${shots.length}`; };
  const prev = h('button', { class: 'btn', onclick: () => { i = (i + shots.length - 1) % shots.length; show(); } }, 'Previous');
  const next = h('button', { class: 'btn', onclick: () => { i = (i + 1) % shots.length; show(); } }, 'Next');
  show();
  openModal({ title: null, body: h('div', { class: 'shot-view' }, img, h('div', { class: 'row', style: { justifyContent: 'center', gap: '10px', marginTop: '12px' } }, prev, counter, next)), cls: 'wide shots-modal' });
  setTimeout(() => next.focus(), 0);
}

// ---------- friends ----------
const PLAT = { steam: 'Steam', xbox: 'Xbox', epic: 'Epic' };
const STATUS_LABEL = { ingame: 'In game', online: 'Online', busy: 'Busy', away: 'Away', offline: 'Offline' };

function renderFriends() { renderFriendsPage(); }

// The menu for a friend: profiles, linking accounts, removing.
function friendMenu(p, pos) {
  openMenu([
    { label: 'View profile', run: () => openFriendProfile(p) },
    { label: favFriends().has(friendKey(p)) ? 'Remove from favorites' : 'Add to favorites', run: () => toggleFavFriend(p) },
    { label: mutedFriends().has(friendKey(p)) ? 'Unmute alerts' : 'Mute alerts', run: () => toggleMuteFriend(p) },
    { label: 'Copy name', run: () => { navigator.clipboard.writeText(p.name).then(() => showToast(`Copied ${p.name}`)).catch(() => {}); } },
    ...p.accounts.map((a) => ({ label: `Open ${PLAT[a.platform] || a.platform} profile`, run: () => api.openExternal(a.profile) })),
    '-',
    { label: 'Link with another friend', run: () => pickFriendToLink(p) },
    p.accounts.length > 1 ? { label: 'Unlink accounts', run: async () => { await api.unlinkFriends(p.accounts.map((a) => a.key)); showToast('Accounts unlinked'); } } : null,
    '-',
    ...p.accounts.map((a) => ({ label: a.platform === 'steam' ? 'Remove on Steam (opens profile)' : `Remove ${a.name} from ${PLAT[a.platform] || a.platform} friends`, danger: true, run: () => removeFriend(a) })),
  ].filter(Boolean), pos);
}
function friendCard(p) { return friendCardV2(p); }

async function removeFriend(a) {
  const plat = PLAT[a.platform] || a.platform;
  if (a.platform !== 'steam') {
    const ok = await confirmBox(`Remove ${a.name}?`, `${a.name} will be removed from your ${plat} friends. This happens on ${plat} itself, so you would need to add them again to undo it.`, 'Remove friend');
    if (!ok) return;
  }
  const r = await api.removeFriend(a.key);
  if (r && r.ok) showToast(r.message || `Removed ${a.name} from ${plat} friends`);
  else showToast((r && r.error) || 'Could not remove that friend', 'error');
}

function pickFriendToLink(p) {
  const myPlats = new Set(p.accounts.map((a) => a.platform));
  const others = (S.friends.people || []).filter((o) => o.id !== p.id && !o.accounts.some((a) => myPlats.has(a.platform)));
  const input = h('input', { class: 'text-input', placeholder: 'Search by name', spellcheck: 'false', autofocus: true });
  const list = h('div', { class: 'picker' });
  let m;
  const fill = () => {
    const q = norm(input.value);
    const rows = others.filter((o) => !q || o.accounts.some((a) => norm(a.name).includes(q))).slice(0, 60).map((o) =>
      h('button', { onclick: async () => { m.close(); await api.linkFriends(p.accounts.map((a) => a.key), o.accounts.map((a) => a.key)); showToast(`Linked ${p.name} and ${o.name}`); } },
        h('span', { class: `f-dot st-${o.status}` }), `${o.name}`, h('span', { class: 'count', style: { marginLeft: 'auto' } }, o.accounts.map((a) => (PLAT[a.platform] || a.platform)).join(', '))));
    list.replaceChildren(...(rows.length ? rows : [h('div', { class: 'loading' }, 'No one else to link with')]));
  };
  input.addEventListener('input', fill);
  fill();
  m = openModal({ title: `Link ${p.name} with`, body: h('div', {}, h('p', { class: 'help', style: { marginTop: 0, color: 'var(--faint)', fontSize: '12px' } }, 'Pick the same person on the other platform. They will show as one friend.'), input, h('div', { style: { height: '10px' } }), list), actions: [{ label: 'Cancel' }] });
}

function setFriends(st) {
  S.friends = st || S.friends;
  try { friendAlerts(S.friends); } catch {}
  try { trackFriendHistory(S.friends); } catch {}
  const before = [...S.friendGames.keys()].join('|');
  indexFriendGames();
  if (S.view.type === 'friends') { renderHeader(); renderFriends(); }
  else if (S.view.type === 'hub') renderHub();
  else if (before !== [...S.friendGames.keys()].join('|') && !['launchers', 'storage'].includes(S.view.type)) renderGrid();
  if (S.guideOpen) renderGuide();
  renderSidebar();
}

// ---------- storage ----------
function fmtBytes(n) {
  if (!n) return '0 GB';
  const gb = n / 1024 ** 3;
  if (gb >= 1000) return `${(gb / 1024).toFixed(2)} TB`;
  if (gb >= 10) return `${Math.round(gb)} GB`;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${Math.max(1, Math.round(n / 1024 ** 2))} MB`;
}

async function loadDrives() {
  S.drives = await api.getDrives();
  renderSidebar();
  if (S.view.type === 'storage') { renderHeader(); renderStorage(); }
  else if (S.view.type === 'hub') renderHub();
}

async function uninstallGame(id) {
  const it = S.byId.get(id);
  if (!it) return;
  const size = it.meta && it.meta.sizeBytes ? ` and free about ${fmtBytes(it.meta.sizeBytes)}` : '';
  const ok = await confirmBox(`Uninstall ${displayName(it)}?`, `This removes the game from this PC${size}. Your saves in the cloud are not touched. ${SOURCES[it.source] || 'The launcher'} may ask you to confirm too.`, 'Uninstall');
  if (!ok) return;
  const r = await api.uninstall(id);
  if (r.ok) showToast(r.message || 'Uninstall started');
  else showToast(r.error || 'Could not start the uninstall', 'error');
  setTimeout(loadDrives, 60000);
}

function renderStorage() {
  const box = $('#storageView');
  const drives = S.drives || [];
  const driveOf = (dir) => (String(dir || '').match(/^[a-z]:/i) || [''])[0].toUpperCase();
  const games = S.lib.items.filter((it) => it.kind === 'game' && it.installed && !it.manual && it.installDir && !isGrouped(it));
  const byDrive = {};
  for (const g of games) { const d = driveOf(g.installDir); byDrive[d] = (byDrive[d] || 0) + ((g.meta && g.meta.sizeBytes) || 0); }
  const driveCards = drives.map((d) => {
    const used = d.size - d.free;
    const pct = d.size ? Math.round((used / d.size) * 100) : 0;
    const gamesPct = d.size ? Math.min(pct, Math.round(((byDrive[d.id] || 0) / d.size) * 100)) : 0;
    return h('div', { class: 'drive' + (d.free / d.size < 0.1 ? ' low' : '') },
      h('div', { class: 'drive-top' }, h('span', { class: 'drive-name' }, icon('drive'), `${d.id} ${d.label ? `(${d.label})` : ''}`), h('span', { class: 'drive-free' }, `${fmtBytes(d.free)} free`)),
      h('div', { class: 'drive-bar' }, h('span', { class: 'games', style: { width: `${gamesPct}%` } }), h('span', { class: 'other', style: { width: `${pct - gamesPct}%` } })),
      h('div', { class: 'drive-sub' }, `${fmtBytes(used)} used of ${fmtBytes(d.size)}`, byDrive[d.id] ? h('span', {}, h('i', { class: 'key games' }), `Games ${fmtBytes(byDrive[d.id])}`) : null));
  });
  const sized = games.slice().sort((a, b) => ((b.meta && b.meta.sizeBytes) || 0) - ((a.meta && a.meta.sizeBytes) || 0));
  const pending = sized.filter((g) => !(g.meta && g.meta.sizeBytes)).length;
  const rows = sized.map((g) => {
    const sz = g.meta && g.meta.sizeBytes;
    const thumb = g.coverUrl ? h('img', { src: g.coverUrl, alt: '' }) : h('span', { class: 'rel-initial' }, (displayName(g)[0] || '?').toUpperCase());
    const row = h('div', { class: 'srow' },
      h('button', { class: 'srow-main', onclick: () => openDetails(g.id) }, h('span', { class: 'srow-thumb' }, thumb),
        h('span', { class: 'srow-name' }, displayName(g)), h('span', { class: `srow-src src-${g.source}` }, SOURCES[g.source]), h('span', { class: 'srow-drive' }, driveOf(g.installDir))),
      h('span', { class: 'srow-size' }, sz ? fmtBytes(sz) : 'Measuring'),
      h('button', { class: 'btn danger', onclick: () => uninstallGame(g.id) }, 'Uninstall'));
    return row;
  });
  box.replaceChildren(
    h('div', { class: 'friends-bar' }, h('button', { class: 'chip', onclick: loadDrives }, icon('refresh'), 'Refresh')),
    h('div', { class: 'drives' }, driveCards.length ? driveCards : h('div', { class: 'loading' }, h('span', { class: 'spinner' }), 'Reading drives')),
    h('h3', { class: 'section-title', style: { marginTop: '26px' } }, `Installed games by size${pending ? ` (${pending} still measuring)` : ''}`),
    h('div', { class: 'slist' }, rows));
}

// ---------- launchers ----------
async function renderLaunchers() {
  const box = $('#launchersView');
  if (!S.launchers) {
    box.replaceChildren(h('div', { class: 'loading' }, h('span', { class: 'spinner' }), 'Checking which launchers are installed'));
    S.launchers = await api.getLaunchers();
    if (S.view.type !== 'launchers') return;
    renderHeader();
  }
  const list = S.launchers.slice().sort((a, b) => Number(b.installed) - Number(a.installed) || b.games - a.games || a.name.localeCompare(b.name));
  const card = (l) => {
    const b = h('button', { class: 'lcard' + (l.installed ? '' : ' missing') },
      l.icon ? h('img', { class: 'l-icon', src: l.icon, alt: '' }) : h('div', { class: 'l-icon l-init' }, l.name[0]),
      h('div', { class: 'l-body' },
        h('div', { class: 'l-name' }, l.name),
        h('div', { class: 'l-sub' }, l.installed ? `Installed${l.games ? ` · ${l.games} ${l.games === 1 ? 'game' : 'games'}` : ''}` : 'Not installed')),
      h('span', { class: 'btn' + (l.installed ? ' primary' : '') }, l.installed ? 'Open' : 'Get it'));
    b.addEventListener('click', async () => {
      const r = await api.openLauncher(l.id);
      if (r && r.download) showToast(`Opening the ${l.name} download page`);
      else if (r && !r.ok) showToast(r.error || `Could not open ${l.name}`, 'error');
      else showToast(`Opening ${l.name}`);
    });
    return b;
  };
  // Things Crimson Vault pairs with that are not game launchers.
  const st = S.lib.settings || {};
  const pairs = [
    { ic: 'sliders', name: 'SteelSeries Sonar', sub: 'Volume mixer for Game, Chat, Media, Aux and Mic, in the guide\'s Sound tab', btn: 'Open mixer', go: () => openSoundMixer() },
    { ic: 'music', name: 'Apple Music and Spotify', sub: st.musicEnabled === false ? 'Off in Settings' : 'Playback controls, the full screen player and lyrics', btn: 'Now Playing', go: () => { if (NP.state.active) openNowPlaying(); else showToast('Play a song first'); } },
    { ic: 'chat', name: 'Discord', sub: st.discordClientId ? 'Rich Presence and your voice call in the guide' : 'Rich Presence, and your voice call in the guide', btn: 'Open Discord', go: () => api.discordOpenApp() },
    { ic: 'tv', name: 'AniList', sub: st.anilistUser ? `Anime tracking as ${st.anilistUser}` : 'Anime tracking and Surprise me rolls', btn: 'Open Anime', go: () => setView({ type: 'anime' }) },
    { ic: 'gamepad', name: 'Xbox console', sub: st.xboxGamertag ? `Console play and streaming as ${st.xboxGamertag}` : 'Console play history and Remote Play streaming', btn: 'Remote Play', go: () => setView({ type: 'remoteplay' }) },
    { ic: 'monitor', name: 'Phone remote', sub: st.remoteEnabled ? 'On, for devices on your home network' : 'Start and install games from your phone', btn: 'Set up', go: () => openSettings('phone remote') },
    { ic: 'bell', name: 'LRCLIB lyrics', sub: prefs.get('lyricsOptIn', false) ? 'On, synced lyrics in Now Playing' : 'Off by default; turn on in Settings or Now Playing', btn: 'Settings', go: () => openSettings('music') },
  ];
  const pcard = (x) => h('button', { class: 'lcard pair', onclick: () => x.go() },
    h('div', { class: 'l-icon l-pair' }, icon(x.ic)),
    h('div', { class: 'l-body' }, h('div', { class: 'l-name' }, x.name), h('div', { class: 'l-sub' }, x.sub)),
    h('span', { class: 'btn' }, x.btn));
  box.replaceChildren(
    h('div', { class: 'friends-bar' }, h('button', { class: 'chip', onclick: () => { S.launchers = null; renderLaunchers(); } }, icon('refresh'), 'Check again')),
    h('div', { class: 'launcher-grid' }, list.map(card)),
    h('h3', { class: 'section-title', style: { margin: '22px 0 4px' } }, 'Pairs with'),
    h('div', { class: 'help', style: { margin: '0 0 10px' } }, 'Beyond launchers, Crimson Vault also works with these.'),
    h('div', { class: 'launcher-grid' }, pairs.map(pcard)));
}

// ---------- related apps ----------
function relatedModal(id) {
  const main = S.byId.get(id);
  if (!main) return;
  let m;
  const rows = relatedOf(id).map((r) => {
    const ic = r.iconUrl ? h('img', { src: r.iconUrl, alt: '' }) : h('span', { class: 'rel-initial' }, (displayName(r)[0] || '?').toUpperCase());
    const open = h('button', { class: 'rel-open', title: `Open ${displayName(r)}`, onclick: () => { m.close(); launch(r.id); } }, ic, h('span', { class: 'rel-name' }, displayName(r)));
    const split = h('button', { class: 'btn', title: 'Show this as its own card', onclick: () => { api.updateItem(r.id, { ungrouped: true }); showToast(`${displayName(r)} now shows as its own app`); m.close(); } }, 'Show separately');
    return h('div', { class: 'rel-row' }, open, split);
  });
  m = openModal({
    title: `${displayName(main)} related apps`,
    body: h('div', {}, h('p', { class: 'help', style: { margin: '0 0 12px', color: 'var(--faint)', fontSize: '12px' } }, `Support tools installed with ${main.suiteName || displayName(main)}. The main card opens ${displayName(main)}.`), h('div', { class: 'rel-list' }, rows)),
    actions: [{ label: 'Close' }],
  });
}

// ---------- cover picker ----------
function coverPicker(id) {
  const it = S.byId.get(id);
  if (!it) return;
  const input = h('input', { class: 'text-input', value: displayName(it), spellcheck: 'false' });
  const results = h('div', {});
  let m;
  const load = async () => {
    results.replaceChildren(h('div', { class: 'loading' }, h('span', { class: 'spinner' }), 'Looking for artwork'));
    const r = await api.coverOptions(id, input.value);
    const kids = [];
    if (r.error) kids.push(h('div', { class: 'note err' }, r.error));
    if (r.keyMissing) kids.push(h('div', { class: 'note' }, 'Add a free SteamGridDB API key in Settings to get many more cover options, including art for apps.'));
    const section = (title, list) => {
      if (!list.length) return null;
      return h('div', { class: 'cover-section' }, h('h4', {}, title), h('div', { class: 'cover-grid' }, list.map((o) => {
        const b = h('button', { class: 'cover-opt', title: o.label },
          h('img', { src: o.thumb, alt: '', loading: 'lazy', onerror: (e) => e.target.closest('.cover-opt').remove() }),
          h('span', { class: 'cap' }, o.label));
        b.addEventListener('click', async () => {
          b.disabled = true;
          const ok = await api.applyCover(id, o.url);
          if (ok) { showToast('Cover updated'); m.close(); } else { showToast('That image could not be downloaded', 'error'); b.disabled = false; }
        });
        return b;
      })));
    };
    const a = section('SteamGridDB', r.sgdb);
    const b = section('Steam', r.steam);
    if (!a && !b) kids.push(h('div', { class: 'loading' }, 'No artwork found. Try a different search or choose an image file.'));
    kids.push(a, b);
    results.replaceChildren(...kids.filter(Boolean));
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') load(); });
  m = openModal({
    title: `Cover for ${displayName(it)}`,
    cls: 'wide',
    body: h('div', {}, h('div', { class: 'row', style: { marginBottom: '6px' } }, input, h('button', { class: 'btn', onclick: load }, icon('search'), 'Search')), results),
    actions: [
      { label: 'Choose image file', left: true, run: async () => { const ok = await api.coverFromFile(id); if (ok) showToast('Cover updated'); return ok ? undefined : false; } },
      { label: 'Reset to automatic', left: true, run: async () => { await api.resetCover(id); showToast('Looking for a cover again'); } },
      { label: 'Close' },
    ],
  });
  load();
}

// ---------- add by hand ----------
function addManual() {
  let type = 'path';
  let categoryId = S.view.type === 'category' ? S.view.id : (childrenOf(null).find((c) => /^games$/i.test(c.name)) || {}).id || null;
  const name = h('input', { class: 'text-input', placeholder: 'Shown on the card', spellcheck: 'false' });
  const target = h('input', { class: 'text-input', placeholder: 'C:\\Games\\MyGame\\game.exe', spellcheck: 'false' });
  const browse = h('button', { class: 'btn' }, 'Browse');
  const pathLabel = h('label', {}, 'Program or shortcut');
  const catBtn = h('button', { class: 'btn' });
  const setCatLabel = () => { catBtn.replaceChildren(icon('folder'), categoryId ? catPath(categoryId).map((c) => c.name).join(' › ') : 'No category'); };
  setCatLabel();
  catBtn.addEventListener('click', async () => { const c = await pickCategory(categoryId); if (c !== undefined) { categoryId = c; setCatLabel(); } });
  const segPath = h('button', { class: 'on' }, 'Program or shortcut');
  const segUrl = h('button', {}, 'Link or URL');
  const setType = (t) => {
    type = t;
    segPath.classList.toggle('on', t === 'path');
    segUrl.classList.toggle('on', t === 'url');
    browse.hidden = t === 'url';
    pathLabel.textContent = t === 'url' ? 'Link' : 'Program or shortcut';
    target.placeholder = t === 'url' ? 'https://… or steam://rungameid/…' : 'C:\\Games\\MyGame\\game.exe';
  };
  segPath.addEventListener('click', () => setType('path'));
  segUrl.addEventListener('click', () => setType('url'));
  browse.addEventListener('click', async () => {
    const f = await api.pickFile('program');
    if (!f) return;
    target.value = f;
    if (!name.value.trim()) name.value = f.split(/[\\/]/).pop().replace(/\.(exe|lnk|url|bat|cmd)$/i, '');
  });
  openModal({
    title: 'Add to library',
    body: h('div', {},
      h('div', { class: 'field' }, h('div', { class: 'seg' }, segPath, segUrl)),
      h('div', { class: 'field' }, pathLabel, h('div', { class: 'row' }, target, browse)),
      h('div', { class: 'field' }, h('label', {}, 'Name'), name),
      h('div', { class: 'field' }, h('label', {}, 'Category'), h('div', {}, catBtn), h('div', { class: 'help' }, 'Anything under Games counts as a game for Surprise me.'))),
    actions: [
      { label: 'Cancel' },
      { label: 'Add', primary: true, run: async () => {
        const t = target.value.trim();
        if (!t) { showToast('Pick a program or enter a link first', 'error'); return false; }
        await api.addManual({ name: name.value.trim(), target: t, type, categoryId });
        showToast(`Added ${name.value.trim() || 'item'}`);
      } },
    ],
  });
}

// ---------- settings ----------
function toggleRow(label, sub, on, onChange) {
  const b = h('button', { class: 'toggle' + (on ? ' on' : '') }, h('span', { class: 'tlabel' }, label, sub ? h('small', {}, sub) : null), h('span', { class: 'knob' }));
  b.addEventListener('click', () => { on = !on; b.classList.toggle('on', on); onChange(on); });
  return b;
}

function secretInput(value, placeholder) {
  const input = h('input', { class: 'text-input', type: 'password', value: value || '', placeholder, spellcheck: 'false' });
  const show = h('button', { class: 'btn', onclick: () => { input.type = input.type === 'password' ? 'text' : 'password'; show.textContent = input.type === 'password' ? 'Show' : 'Hide'; } }, 'Show');
  return { input, row: h('div', { class: 'row' }, input, show) };
}

function connBlock(title, connected, statusText, helpId, ...kids) {
  return h('div', { class: 'conn' },
    h('div', { class: 'conn-head' },
      h('span', { class: 'conn-title' }, title),
      h('span', { class: 'pill' + (connected ? ' on' : '') }, statusText || (connected ? 'Connected' : 'Not connected')),
      helpId ? h('button', { class: 'link-btn conn-help', onclick: () => openConnectionsHelp(helpId) }, 'How to connect') : null),
    kids);
}

// Settings is a page now. openSettings() goes there; buildSettingsPage() draws it.
function openSettings(section) { setView({ type: 'settings', section: section || null }); }
function buildSettingsPage() {
  const s = { ...S.lib.settings };
  const os = S.lib.ownedStatus || {};
  const counts = os.counts || {};
  let includeApps = s.includeApps !== false;
  let musicEnabled = s.musicEnabled !== false;
  let musicAnyApp = !!s.musicAnyApp;
  let gogOwned = s.gogOwned !== false;
  let ubisoftOwned = s.ubisoftOwned !== false;
  let genreSort = s.genreSort !== false;
  let discordPresence = s.discordPresence !== false;
  let discordBrowsing = !!s.discordBrowsing;
  let discordMusic = s.discordMusic || 'always';
  let discordButton = s.discordButton !== false;
  let discordVoiceOn = s.discordVoiceOn !== false;
  let tvOnStart = !!s.tvOnStart;
  const app = {};
  const appSections = moreSettingsSections(s, app);
  const dcId = h('input', { class: 'text-input', value: s.discordClientId || '', placeholder: 'Built in. Paste your own only to use a different one', spellcheck: 'false' });
  const dcTest = h('button', { class: 'btn', onclick: async () => {
    await api.updateSettings({ discordClientId: dcId.value.trim() });
    const r = await api.discordTestPresence();
    showToast(r.ok ? 'Sent a test status. Check your Discord profile in a few seconds.' : 'That Application ID did not work. Clear the box to use the built in one.', r.ok ? 'info' : 'error');
  } }, 'Test');
  const dcMusicId = h('input', { class: 'text-input', value: s.discordMusicClientId || '', placeholder: 'Built in. Paste your own only to use a different one', spellcheck: 'false' });
  const dcAnimeId = h('input', { class: 'text-input', value: s.discordAnimeClientId || '', placeholder: 'Built in. Paste your own only to use a different one', spellcheck: 'false' });
  let discordAnime = s.discordAnime !== false;
  let discordRecent = s.discordRecent !== false;
  const dcSecret = h('input', { class: 'text-input', type: 'password', value: '', placeholder: s.hasDiscordSecret ? 'Saved. Paste again only to replace it' : 'Client secret, from the same application page', spellcheck: 'false', autocomplete: 'off' });
  const vcStatus = h('span', { class: 'help' }, s.voiceConnected ? 'Approved. Your call shows on the guide Home.' : 'Not approved yet.');
  const vcBtn = h('button', { class: 'btn', onclick: async () => {
    vcBtn.disabled = true;
    vcStatus.textContent = 'Asking Discord. Watch for a popup in the Discord app.';
    const patch = { discordClientId: dcId.value.trim(), discordVoiceOn };
    if (dcSecret.value.trim()) patch.discordClientSecret = dcSecret.value.trim();
    await api.updateSettings(patch);
    const r = await api.voiceConnect();
    vcBtn.disabled = false;
    vcStatus.textContent = r.ok ? 'Approved. Your call shows on the guide Home.' : r.error || 'That did not work.';
  } }, 'Connect voice');
  const dcMusicSeg = h('div', { class: 'seg' });
  const drawDcMusic = () => fillEl(dcMusicSeg, ...[['always', 'While music plays'], ['npx', 'Only in Now Playing'], ['off', 'Off']].map(([k, n]) => h('button', { class: discordMusic === k ? 'on' : '', onclick: () => { discordMusic = k; drawDcMusic(); } }, n)));
  drawDcMusic();
  const accentRow = h('div', { class: 'swatches' }, Object.entries(ACCENTS).map(([k, a]) => {
    const b = h('button', { class: 'swatch' + (S.accent === k ? ' on' : ''), title: a.name, style: { background: a.c }, onclick: () => {
      applyAccent(k); accentRow.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('on', x === b));
    } }, h('span', {}, a.name));
    return b;
  }));
  const themeRow = h('div', { class: 'theme-picks' }, Object.entries(THEMES).map(([k, t]) => {
    const b = h('button', { class: `theme-pick tp-${k}` + (S.theme === k ? ' on' : ''), onclick: () => { applyTheme(k); themeRow.querySelectorAll('.theme-pick').forEach((x) => x.classList.toggle('on', x === b)); } },
      h('span', { class: 'tp-prev' }, h('i'), h('i'), h('i')), h('b', {}, t.name), h('span', { class: 'help' }, t.blurb));
    return b;
  }));
  const sizeRange = h('input', { type: 'range', min: '120', max: '260', step: '10', value: String(S.size) });
  sizeRange.addEventListener('input', () => { S.size = +sizeRange.value; prefs.set('size', S.size); document.documentElement.style.setProperty('--card-w', `${S.size}px`); renderFilters(); });

  const sgdb = secretInput(s.steamGridDbKey, 'Paste your SteamGridDB API key');
  const ggKey = secretInput(s.ggDealsKey, 'Paste your GG.deals API key');
  const ggRegion = h('select', { class: 'text-input' }, [['us', 'United States'], ['ca', 'Canada'], ['gb', 'United Kingdom'], ['eu', 'Europe (euro)'], ['ie', 'Ireland'], ['de', 'Germany'], ['fr', 'France'], ['es', 'Spain'], ['it', 'Italy'], ['nl', 'Netherlands'], ['be', 'Belgium'], ['ch', 'Switzerland'], ['pl', 'Poland'], ['dk', 'Denmark'], ['fi', 'Finland'], ['no', 'Norway'], ['se', 'Sweden'], ['au', 'Australia'], ['br', 'Brazil']].map(([v, n]) => h('option', { value: v, selected: (s.ggDealsRegion || 'us') === v }, n)));
  const steamKey = secretInput(s.steamApiKey, 'Paste your Steam Web API key');
  const xblKey = secretInput(s.openXblKey, 'Paste your OpenXBL API key');
  const steamId = h('input', { class: 'text-input', value: s.steamId || '', placeholder: os.steamId ? `Found automatically: ${os.steamId}` : 'Leave empty to detect from Steam', spellcheck: 'false' });
  const cf = h('input', { class: 'text-input', value: s.curseforgeInstancesPath || '', placeholder: 'Default: %USERPROFILE%\\curseforge\\minecraft\\Instances', spellcheck: 'false' });
  const cfBrowse = h('button', { class: 'btn', onclick: async () => { const f = await api.pickFolder(); if (f) cf.value = f; } }, 'Browse');

  const xboxBtn = h('button', { class: 'btn' });
  const fillXbox = (on) => {
    xboxBtn.textContent = on ? 'Sign out' : 'Sign in with Microsoft';
    xboxBtn.className = 'btn' + (on ? '' : ' primary');
    xboxBtn.onclick = async () => {
      if (on) { await api.xboxSignOut(); showToast('Signed out of Xbox'); fillXbox(false); return; }
      xboxBtn.disabled = true;
      const r = await api.xboxSignIn();
      xboxBtn.disabled = false;
      if (r.ok) { showToast(`Signed in to Xbox as ${r.gamertag}. Reading your games and friends.`); fillXbox(true); }
      else if (r.error) showToast(r.error, 'error');
    };
  };
  fillXbox(!!s.xboxConnected);
  const xblDetails = h('details', { class: 'alt-key' }, h('summary', {}, 'Use an OpenXBL key instead'));
  const xblStatus = h('div', { class: 'help' });
  const xblTest = h('button', { class: 'btn', onclick: async () => {
    xblTest.disabled = true;
    xblStatus.textContent = 'Checking key';
    const r = await api.testXbox(xblKey.input.value);
    xblTest.disabled = false;
    xblStatus.textContent = r.ok ? `Works. Signed in as ${r.gamertag}.` : r.error || 'That key did not work.';
    xblStatus.className = 'help ' + (r.ok ? 'ok-text' : 'err-text');
  } }, 'Test key');

  // Ubisoft hours played: sign in on Ubisoft's own page, then Crimson Vault reads your games activity.
  const ubiStatus = h('div', { class: 'help' }, s.ubisoftActivity
    ? (s.ubisoftActivityError || (s.ubisoftActivityAt ? `Hours and last played read ${timeAgo(s.ubisoftActivityAt).toLowerCase()}. Updates every 6 hours.` : 'Signed in. Reading your hours.'))
    : 'Sign in to add Ubisoft\'s hours played and last played (including console time) to your games.');
  const ubiBtns = h('div', { class: 'row', style: { gap: '8px', marginTop: '8px' } });
  const fillUbi = (on) => {
    ubiBtns.replaceChildren(...(on ? [
      h('button', { class: 'btn', onclick: async (e) => { e.currentTarget.disabled = true; const r = await api.ubisoftRefresh(); ubiStatus.textContent = r && r.error ? r.error : r && r.count != null ? `Read ${r.count} games from Ubisoft just now.` : 'Up to date.'; } }, icon('refresh'), 'Refresh hours'),
      h('button', { class: 'btn', onclick: async () => { await api.ubisoftSignOut(); fillUbi(false); ubiStatus.textContent = 'Signed out of Ubisoft.'; } }, 'Sign out'),
    ] : [
      h('button', { class: 'btn primary', onclick: async (e) => {
        e.currentTarget.disabled = true;
        ubiStatus.textContent = 'Sign in on Ubisoft\'s page. The window closes by itself when your games show.';
        const r = await api.ubisoftSignIn();
        if (r && r.ok) { fillUbi(true); ubiStatus.textContent = r.error || `Signed in. Read ${r.count || 0} games from Ubisoft.`; showToast('Ubisoft hours added'); }
        else { e.currentTarget.disabled = false; ubiStatus.textContent = 'Sign in did not finish. Try again.'; }
      } }, 'Sign in for hours played'),
    ]));
  };
  fillUbi(!!s.ubisoftActivity);
  const epicBtn = h('button', { class: 'btn' + (s.epicConnected ? '' : ' primary') });
  const fillEpic = (connected, name) => {
    epicBtn.textContent = connected ? 'Sign out' : 'Sign in to Epic';
    epicBtn.className = 'btn' + (connected ? '' : ' primary');
    epicBtn.onclick = async () => {
      if (connected) { await api.epicSignOut(); showToast('Signed out of Epic'); fillEpic(false); return; }
      epicBtn.disabled = true;
      const r = await api.epicSignIn();
      epicBtn.disabled = false;
      if (r.ok) { showToast(`Connected to Epic${r.name ? ` as ${r.name}` : ''}. Reading your library.`); fillEpic(true, r.name); }
      else if (r.error) showToast(r.error, 'error');
    };
  };
  fillEpic(!!s.epicConnected, s.epicName);

  const famBtn = h('button', { class: 'btn' });
  const fillFam = (on) => {
    famBtn.textContent = on ? 'Turn off Steam Family' : 'Sign in for Steam Family';
    famBtn.className = 'btn' + (on ? '' : ' primary');
    famBtn.onclick = async () => {
      if (on) { await api.steamSignOut(); showToast('Steam Family turned off'); fillFam(false); return; }
      famBtn.disabled = true;
      const r = await api.steamSignIn();
      famBtn.disabled = false;
      if (r.ok) { showToast('Steam Family connected. Reading shared games.'); fillFam(true); }
      else if (r.error) showToast(r.error, 'error');
    };
  };
  fillFam(!!s.steamFamily);

  const errFor = (label) => (os.errors || []).filter((e) => e.startsWith(label)).join(' ');
  const errNote = (label) => { const e = errFor(label); return e ? h('div', { class: 'note err' }, e) : null; };

  const about = h('div', { class: 'about' });
  const fillAbout = () => {
    const u = S.update;
    const status = {
      dev: 'Updates work in the installed version',
      idle: 'Up to date',
      current: 'Up to date',
      checking: 'Checking for updates',
      downloading: `Downloading version ${u.next || ''} (${u.progress || 0}%)`,
      ready: `Version ${u.next} is ready to install`,
      error: u.error || 'Update check failed',
    }[u.status] || '';
    const btn = u.status === 'ready'
      ? h('button', { class: 'btn primary', onclick: () => api.installUpdate() }, 'Restart to update')
      : h('button', { class: 'btn', disabled: u.status === 'dev' || u.status === 'checking' || u.status === 'downloading', onclick: () => api.checkUpdate() }, 'Check for updates');
    about.replaceChildren(h('div', {}, h('b', {}, `Crimson Vault ${S.version ? 'v' + S.version : ''}`), h('small', {}, status)), btn);
  };
  fillAbout();
  S.refreshAbout = () => { if (document.contains(about)) fillAbout(); };

  showSettingsPage({
    title: 'Settings',
    body: h('div', {},
      about,
      h('div', { class: 'section-label' }, 'Connections'),
      connBlock('Steam', !!s.steamApiKey, s.steamApiKey && counts.steam != null ? `${counts.steam} games` : null, 'steam',
        errNote('Steam:'),
        h('div', { class: 'field' }, h('label', {}, 'Steam Web API key'), steamKey.row,
          h('div', { class: 'help' }, 'Owned games, hours played, achievements and Steam friends.')),
        h('div', { class: 'field' }, h('label', {}, 'SteamID or profile link'), steamId,
          h('div', { class: 'help' }, 'Optional. Only needed if the wrong Steam account is picked up.')),
        h('div', { class: 'field' }, h('label', {}, 'Steam Family'),
          h('div', { class: 'row' }, h('div', { class: 'help', style: { flex: 1 } }, s.steamFamily ? `Connected${counts.family != null ? `. ${counts.family} shared games.` : '.'}` : 'Shows games your family shares with you. Sign in to the Steam store once.'), famBtn),
          errNote('Steam Family:'))),
      connBlock('Xbox', !!(s.xboxConnected || s.openXblKey), s.xboxConnected ? `Signed in${s.xboxGamertag ? ` as ${s.xboxGamertag}` : ''}` : s.openXblKey ? 'Using OpenXBL' : null, 'xbox',
        errNote('Xbox:'),
        h('div', { class: 'row' }, h('div', { class: 'help', style: { flex: 1 } }, 'Xbox PC games you own, achievements and Xbox friends. Only games that run on PC are added. You sign in on Microsoft\'s own page.'), xboxBtn),
        (xblDetails.append(h('div', { class: 'field', style: { marginTop: '10px' } }, h('label', {}, 'OpenXBL API key'), h('div', { class: 'row' }, xblKey.row, xblTest), xblStatus)), xblDetails)),
      connBlock('Epic Games', !!s.epicConnected, s.epicConnected ? `Connected${s.epicName ? ` as ${s.epicName}` : ''}` : null, 'epic',
        errNote('Epic:'),
        h('div', { class: 'row' }, h('div', { class: 'help', style: { flex: 1 } }, 'Every game on your Epic account, installed or not. You sign in on Epic\'s own page.'), epicBtn)),
      connBlock('GOG', gogOwned, gogOwned ? (counts.gog != null ? `${counts.gog} games` : 'On') : 'Off', 'gog',
        toggleRow('Read GOG library', 'From GOG Galaxy on this PC, no sign in needed', gogOwned, (v) => { gogOwned = v; })),
      connBlock('Ubisoft', ubisoftOwned, ubisoftOwned ? (counts.ubisoft != null ? `${counts.ubisoft} games` : 'On') : 'Off', 'ubisoft',
        errNote('Ubisoft:'),
        toggleRow('Read Ubisoft library', 'From Ubisoft Connect on this PC. Open Ubisoft Connect and sign in once first.', ubisoftOwned, (v) => { ubisoftOwned = v; }),
        h('div', { class: 'field', style: { marginTop: '10px' } }, h('label', {}, 'Hours played'), ubiStatus, ubiBtns)),
      connBlock('SteamGridDB', !!s.steamGridDbKey, null, 'sgdb',
        h('div', { class: 'field' }, h('label', {}, 'SteamGridDB API key'), sgdb.row,
          h('div', { class: 'help' }, 'Cover art for games from other launchers and for apps.'))),
      connBlock('GG.deals', !!s.ggDealsKey, null, 'ggdeals',
        h('div', { class: 'field' }, h('label', {}, 'GG.deals API key'), ggKey.row,
          h('div', { class: 'help' }, 'Free. Sign in at gg.deals, open Settings, API, and generate a key. Game pages then show the lowest official and keyshop prices (Loaded, Instant Gaming and others).')),
        h('div', { class: 'field' }, h('label', {}, 'Prices for'), ggRegion)),
      anilistConnBlock(s, connBlock),
      h('div', { class: 'section-label' }, 'Library'),
      h('div', { class: 'field' }, toggleRow('Sort games by genre', 'Uses Steam store info, like Action, RPG or Racing. Demos and playtests always go to Demos.', genreSort, (v) => { genreSort = v; })),
      h('div', { class: 'field' }, toggleRow('Include Windows apps', 'Start Menu, Desktop and Microsoft Store apps', includeApps, (v) => { includeApps = v; })),
      h('div', { class: 'field' },
        h('label', {}, 'CurseForge instances folder'),
        h('div', { class: 'row' }, cf, cfBrowse),
        h('div', { class: 'help' }, 'Only needed if you moved CurseForge\'s Minecraft folder.')),
      h('div', { class: 'section-label' }, 'Discord'),
      connBlock('Rich Presence', !!s.discordClientId && discordPresence, s.discordClientId ? (discordPresence ? 'On' : 'Off') : 'Not set up', 'discord',
        h('div', { class: 'help' }, 'Shows the game you are playing on your Discord profile, with its cover. Needs the Discord app running on this PC.'),
        h('div', { class: 'field', style: { marginTop: '10px' } }, h('label', {}, 'Discord Application ID'), h('div', { class: 'row' }, dcId, dcTest)),
        toggleRow('Show what I play', null, discordPresence, (v) => { discordPresence = v; }),
        toggleRow('Show when browsing the library', 'Shows the page you are on (deals, stats, the Arcade) when no game is running', discordBrowsing, (v) => { discordBrowsing = v; }),
        toggleRow('Get Crimson Vault button', 'Others see a button on your status that opens this project', discordButton, (v) => { discordButton = v; }),
        h('div', { class: 'field', style: { marginTop: '10px' } }, h('label', {}, 'Music on Discord'), dcMusicSeg, h('div', { class: 'help' }, 'Like Spotify: the song shows as "Listening to", with the album art and a progress bar, separately from the game you are playing. Works out of the box; the Application ID below is only to use your own.')),
        h('div', { class: 'field' }, h('label', {}, 'Music Application ID'), dcMusicId),
        toggleRow('Anime you watch in your browser', 'When one of your watch sites (Anime page, Watch sites) plays in a browser, Discord shows the show and episode as Watching, with its AniList cover. The last 3 episodes are saved.', discordAnime, (v) => { discordAnime = v; }),
        h('div', { class: 'field' }, h('label', {}, 'Anime Application ID (optional)'), dcAnimeId,
          h('div', { class: 'help' }, 'Discord shows this application\'s name after "Watching", so name it Anime. Without it, anime uses the music application while no song plays.')),
        toggleRow('Recent activity when idle', 'With nothing playing, your status rotates through the last 3 episodes you watched, your song and artist on repeat this month, and your last game.', discordRecent, (v) => { discordRecent = v; }),
        toggleRow('Voice call in the guide', 'Your current call on the guide Home: who is in it, who is talking, mute, deafen and leave', discordVoiceOn, (v) => { discordVoiceOn = v; }),
        h('div', { class: 'field', style: { marginTop: '10px' } }, h('label', {}, 'Client secret (for voice)'), dcSecret,
          h('div', { class: 'help' }, 'From the same Discord application page (Reset Secret shows it). Kept encrypted on this PC. Also add http://127.0.0.1 under OAuth2, Redirects there and save; Discord requires it for the sign in.')),
        h('div', { class: 'field' }, h('div', { class: 'row' }, vcBtn), vcStatus)),
      h('div', { class: 'section-label' }, 'Look'),
      h('div', { class: 'field' }, h('label', {}, 'Theme'), h('div', { class: 'help' }, 'How the whole app looks. Your accent color works with every theme.'), themeRow),
      h('div', { class: 'field' }, h('label', {}, 'Accent color'), accentRow),
      h('div', { class: 'field' }, h('label', {}, 'Card size'), h('label', { class: 'size-ctl wide' }, icon('image'), sizeRange)),
      h('div', { class: 'field' }, toggleRow('Play trailers on game pages', 'A muted trailer plays behind the top of a game\'s details', prefs.get('trailers', true), (v) => prefs.set('trailers', v))),
      h('div', { class: 'field' }, toggleRow('Startup animation', 'The crimson gem intro when Crimson Vault opens', prefs.get('intro', true), (v) => prefs.set('intro', v))),
      h('div', { class: 'field' }, toggleRow('Back to game bar', 'A small bar at the bottom while a game is running', prefs.get('resumeBar', true), (v) => { prefs.set('resumeBar', v); renderResume(); })),
      h('div', { class: 'field' }, toggleRow('Collections on Home', 'Big tiles for each genre folder', prefs.get('showCollections', true), (v) => { prefs.set('showCollections', v); renderCollections(); })),
      h('div', { class: 'field' }, toggleRow('Start in controller mode', 'Opens the full screen controller layout when Crimson Vault starts', tvOnStart, (v) => { tvOnStart = v; })),
      ...appSections,
      h('div', { class: 'section-label' }, 'Music'),
      h('div', { class: 'field' }, toggleRow('Apple Music player', 'Shows what is playing in the sidebar with play, pause and skip', musicEnabled, (v) => { musicEnabled = v; })),
      h('div', { class: 'field' }, toggleRow('Spotify and other music apps too', 'Falls back to Spotify, a browser, or whatever is playing when Apple Music is closed', musicAnyApp, (v) => { musicAnyApp = v; }))),
    actions: [
      { label: 'Help', left: true, run: () => { openConnectionsHelp(); return false; } },
      { label: 'Find missing covers', left: true, run: async () => { await api.refetchCovers(); showToast('Looking for missing covers'); return false; } },
      { label: 'Open data folder', left: true, run: () => { api.openDataFolder(); return false; } },
      { label: 'Cancel' },
      { label: 'Save', primary: true, run: async () => {
        await api.updateSettings({
          steamGridDbKey: sgdb.input.value.trim(), ggDealsKey: ggKey.input.value.trim(), ggDealsRegion: ggRegion.value, curseforgeInstancesPath: cf.value.trim(), includeApps, musicEnabled, musicAnyApp,
          steamApiKey: steamKey.input.value.trim(), steamId: steamId.value.trim(), gogOwned, openXblKey: xblKey.input.value.trim(), genreSort, ubisoftOwned,
          discordPresence, discordBrowsing, discordClientId: dcId.value.trim(), tvOnStart,
          discordMusic, discordButton, discordMusicClientId: dcMusicId.value.trim(), discordVoiceOn,
          discordAnime, discordRecent, discordAnimeClientId: dcAnimeId.value.trim(),
          ...(dcSecret.value.trim() ? { discordClientSecret: dcSecret.value.trim() } : {}),
          closeToTray: app.closeToTray, startWithWindows: app.startWithWindows, hotkey: app.hotkey, guideHotkey: app.guideHotkey, guidePad: app.guidePad, dealAlerts: app.dealAlerts,
        });
        api.applyStartup();
        S.keyErrorShown = false;
        showToast('Settings saved');
      } },
    ],
  });
}

// ---------- connections help ----------
const STEAM_DOMAIN = 'https://github.com/Cade4537/library-app';

function copyRow(text) {
  const btn = h('button', { class: 'btn', onclick: async () => { await api.copyText(text); btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = 'Copy'; }, 1500); } }, 'Copy');
  return h('div', { class: 'copy-row' }, h('code', {}, text), btn);
}

function linkBtn(label, url) {
  return h('button', { class: 'btn primary small-btn', onclick: () => api.openExternal(url) }, label);
}

function helpSection(id, title, sub, steps) {
  return h('section', { class: 'help-sec', 'data-sec': id },
    h('h3', {}, title), sub ? h('p', { class: 'help-sub' }, sub) : null,
    h('ol', { class: 'help-steps' }, steps.map((st) => h('li', {}, st))));
}

function openConnectionsHelp(focus) {
  const body = h('div', { class: 'help-body' },
    h('p', { class: 'help-sub', style: { marginTop: 0 } }, 'Some features need a free key from another service. A key is like a password that lets this app ask that service for your info. Each one takes about a minute. Keys stay on this PC.'),
    helpSection('steam', 'Steam: show every game you own', 'Lets the app list games on your Steam account that are not installed.', [
      ['Open the Steam key page and sign in with your Steam account. ', linkBtn('Open Steam key page', 'https://steamcommunity.com/dev/apikey')],
      ['In the Domain Name box, paste this:', copyRow(STEAM_DOMAIN)],
      'Check "I agree to the Steam Web API Terms of Use" and click Register. Steam may ask you to confirm in the Steam mobile app.',
      'Copy the Key it shows (a long mix of letters and numbers).',
      'In this app, open Settings, paste it into Steam Web API key, and click Save.',
      ['Make your game list visible: on your Steam privacy page, set Game details to Public. ', linkBtn('Open Steam privacy settings', 'https://steamcommunity.com/my/edit/settings')],
    ]),
    h('p', { class: 'help-note' }, 'If Steam says your account is limited, it needs at least $5 spent on Steam before it can make keys. Friends list must also be Public on the privacy page for the Friends tab.'),
    helpSection('family', 'Steam Family: games shared with you', 'Only needed if you are in a Steam Family.', [
      'In Settings, under Steam, click Sign in for Steam Family.',
      'A Steam store window opens. Sign in like normal (scan the QR code with the Steam app, or type your password).',
      'The window closes by itself and the shared games show up under All owned.',
    ]),
    helpSection('xbox', 'Xbox: PC games, achievements and friends', null, [
      'In Settings, under Xbox, click Sign in with Microsoft.',
      'Microsoft\'s sign in page opens in a small window. Use the account you play Xbox with and allow access if asked.',
      'The window closes by itself. Your Xbox PC games, achievements and Xbox friends start loading.',
      'Only Xbox games that run on PC are added. For console games, use Xbox Remote Play in the sidebar.',
      'If sign in does not work, open "Use an OpenXBL key instead" under Xbox and follow the steps at xbl.io.',
    ]),
    helpSection('ubisoft', 'Ubisoft', null, [
      'Open Ubisoft Connect on this PC and sign in once. It saves your game list on this PC.',
      'Click the rescan button in this app. Your owned Ubisoft games show up under All owned.',
      'For hours played: in Settings, under Ubisoft, click Sign in for hours played and sign in on Ubisoft\'s page. Tick Keep me logged so it stays signed in. The window closes by itself when your games show.',
      'Hours come from your Ubisoft account\'s Games activity page, so they include time on Xbox and other platforms. Ubisoft friends are not available: Ubisoft only shows friends inside the Ubisoft Connect app, not on the web.',
    ]),
    helpSection('epic', 'Epic Games: every game on your account', null, [
      'In Settings, under Epic Games, click Sign in to Epic.',
      'Epic\'s own sign in page opens in a small window. Sign in like normal.',
      'The window closes by itself and your Epic games show up under All owned. You stay signed in until you click Sign out.',
    ]),
    helpSection('sgdb', 'SteamGridDB: cover art for everything else', 'Gives covers to games from other launchers and to apps.', [
      ['Open SteamGridDB and click Login. You can sign in with Steam. ', linkBtn('Open SteamGridDB', 'https://www.steamgriddb.com')],
      ['Go to your API page. ', linkBtn('Open SteamGridDB API page', 'https://www.steamgriddb.com/profile/preferences/api')],
      'Click Generate API Key and copy it.',
      'In this app, open Settings, paste it into SteamGridDB API key, and click Save. Covers start filling in right away.',
    ]),
    helpSection('ggdeals', 'GG.deals: official and keyshop prices', 'Shows the lowest current and all time prices on each game page, split into official stores and keyshops like Loaded and Instant Gaming.', [
      ['Open GG.deals and sign in (Steam sign in works). ', linkBtn('Open GG.deals', 'https://gg.deals')],
      ['Open the API page and generate your key. ', linkBtn('Open GG.deals API page', 'https://gg.deals/api/')],
      'In this app, open Settings, Connections, GG.deals, paste the key, pick your region, and click Save.',
      'Open any game. Prices show under the buttons, with Loaded, Instant Gaming and All offers next to them.',
    ]),
    helpSection('anilist', 'AniList: your anime list', 'Reading your list only needs your AniList user name (Settings, Connections, AniList, or the Anime page). Signing in lets you change episodes, status and scores from Crimson Vault and shows a private list. AniList asks every app to use its own free API client, so this takes a minute once.', [
      ['Open AniList\'s developer settings and sign in. ', linkBtn('Open AniList developer page', 'https://anilist.co/settings/developer')],
      'Click Create New Client. Name it Crimson Vault.',
      ['For Redirect URL, paste this:', copyRow('https://anilist.co/api/v2/oauth/pin')],
      'Click Save, then copy the number shown as the client ID.',
      'In Crimson Vault, open Settings, Connections, AniList, paste the ID next to Sign in and click Sign in. Sign in on AniList\'s own page and click Authorize. The window closes by itself.',
    ]),
    helpSection('gog', 'GOG', null, [
      'Nothing to set up. If GOG Galaxy is installed and signed in on this PC, your GOG games show up automatically.',
    ]),
    helpSection('discord', 'Discord Rich Presence: show what you play', 'Discord needs an "application" to show a status. It is free, takes a minute, and its name is what your profile shows, like "Playing Crimson Vault".', [
      ['Open the Discord Developer Portal and sign in with your Discord account. ', linkBtn('Open Developer Portal', 'https://discord.com/developers/applications')],
      'Click New Application in the top right, name it Crimson Vault, tick the box and click Create.',
      'On the General Information page, copy the Application ID.',
      'Paste it into Settings > Discord > Discord Application ID, click Test, then Save.',
      'Make sure Discord is running on this PC and that Settings > Activity Privacy > "Share your detected activities with others" is on in Discord.',
    ]),
    helpSection('music', 'Apple Music', null, [
      'Nothing to set up. Play something in Apple Music and it shows in the sidebar.',
    ]));
  openModal({ title: 'Connections help', body, cls: 'wide help-modal', actions: [{ label: 'Close' }] });
  if (focus) setTimeout(() => {
    const sec = document.querySelector(`.help-sec[data-sec="${focus}"]`);
    if (sec) { sec.scrollIntoView({ block: 'start' }); sec.classList.add('flash'); }
  }, 50);
}

// ---------- surprise me ----------
function surprisePool() {
  if (S.view.type === 'surprise') return surpriseFromPage();
  const isGame = (it) => it.kind === 'game';
  const installedOnly = S.surprisePool === 'installed';
  const ok = (it) => isGame(it) && (!installedOnly || it.installed || it.manual);
  const savedMode = S.libMode;
  if (!installedOnly) S.libMode = 'all';
  let pool = viewItems().filter(ok);
  S.libMode = savedMode;
  let from = S.search ? 'your search' : viewTitle();
  if (S.view.type === 'home' && !S.search && S.source === 'all') from = 'your games';
  if (!pool.length) { pool = S.lib.items.filter((it) => !it.hidden && !isGrouped(it) && (it.installed || it.manual || (!installedOnly && it.owned)) && ok(it)); from = 'your games'; }
  return { pool, from };
}

function surprise() {
  if (S.spin && document.contains(document.querySelector('.spin'))) { S.spin.spinAgain(); return; }
  const { pool, from } = surprisePool();
  if (!pool.length) { showToast('No games to pick from yet'); return; }
  S.spin = spinOverlay(pool, from);
}

function surpriseModeMenu(e) {
  openMenu([
    { label: 'Installed games', hint: S.surprisePool === 'installed' ? '✓' : '', run: () => { S.surprisePool = 'installed'; prefs.set('surprisePool', 'installed'); showToast('Surprise me picks from installed games'); } },
    { label: 'All owned games', hint: S.surprisePool === 'owned' ? '✓' : '', run: () => { S.surprisePool = 'owned'; prefs.set('surprisePool', 'owned'); showToast('Surprise me picks from every game you own, installed or not'); } },
  ], { el: e.currentTarget });
}

// ---------- now playing ----------
const NP = { state: { active: false }, base: 0, at: 0, built: null, els: null };

function fmtTime(sec) {
  if (!sec || sec < 0) return '0:00';
  sec = Math.round(sec);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function npSourceLabel(st) {
  if (st.isApple) return 'Apple Music';
  const raw = String(st.app || '').split('!').pop().replace(/\.exe$/i, '');
  return raw && raw.toLowerCase() !== 'app' ? raw : 'Now playing';
}

function npArtist(st) {
  // Apple Music for Windows sends "Artist — Album" in the artist field.
  const parts = String(st.artist || '').split(/\s+\u2014\s+/);
  return [parts[0], st.album || parts[1]].filter(Boolean).join(' · ');
}

async function openAppleMusic() {
  const ok = await api.openAppleMusic();
  if (!ok) showToast('Apple Music is not installed. Opening the Microsoft Store page.');
}

function renderNowPlaying() {
  const box = $('#nowPlaying');
  const st = NP.state;
  const set = S.lib.settings || {};
  if (set.musicEnabled === false || st.unavailable) { box.replaceChildren(); NP.built = null; return; }
  if (!st.active) {
    if (NP.built === 'idle') return;
    NP.built = 'idle';
    box.replaceChildren(h('div', { class: 'np' },
      h('div', { class: 'np-top' }, h('div', { class: 'np-art empty' }, icon('music')),
        h('div', { class: 'np-text' }, h('div', { class: 'np-src' }, 'Apple Music'), h('div', { class: 'np-title' }, 'Nothing playing'))),
      h('button', { class: 'btn np-open', onclick: openAppleMusic }, 'Open Apple Music')));
    return;
  }
  if (NP.built !== 'active') {
    NP.built = 'active';
    const e = {};
    e.bg = h('div', { class: 'np-bg' });
    e.art = h('img', { class: 'np-art', alt: '' });
    e.src = h('div', { class: 'np-src' });
    e.title = h('div', { class: 'np-title' });
    e.artist = h('div', { class: 'np-artist' });
    e.fill = h('span', {});
    e.cur = h('span', {});
    e.dur = h('span', {});
    e.toggle = h('button', { class: 'main', title: 'Play or pause', onclick: () => sendMedia('toggle') });
    e.text = h('div', { class: 'np-text', title: 'Now Playing with lyrics (M)', style: { cursor: 'pointer' }, onclick: () => openNowPlaying() }, e.src, e.title, e.artist, h('div', { class: 'np-lyric' }));
    box.replaceChildren(h('div', { class: 'np' }, e.bg,
      h('div', { class: 'np-top' }, e.art, e.text, h('button', { class: 'np-expand', title: 'Now Playing with lyrics (M)' }, icon('expand'))),
      h('div', { class: 'np-bar' }, e.fill),
      h('div', { class: 'np-times' }, e.cur, e.dur),
      h('div', { class: 'np-ctrls' },
        h('button', { title: 'Previous', onclick: () => sendMedia('prev') }, icon('prev')),
        e.toggle,
        h('button', { title: 'Next', onclick: () => sendMedia('next') }, icon('next')))));
    NP.els = e;
  }
  const e = NP.els;
  e.src.textContent = npSourceLabel(st);
  e.title.textContent = st.title || 'Unknown track';
  e.artist.textContent = npArtist(st);
  if (st.art) {
    if (e.art.getAttribute('src') !== st.art) { e.art.src = st.art; e.bg.style.backgroundImage = `url("${st.art}")`; }
    e.art.hidden = false;
  } else {
    e.art.removeAttribute('src');
    e.bg.style.backgroundImage = 'none';
  }
  const playing = st.status === 'Playing';
  const want = playing ? 'pause' : 'play';
  if (e.toggle.dataset.icon !== want) { e.toggle.dataset.icon = want; e.toggle.replaceChildren(icon(want)); }
  tickNowPlaying();
}

function tickNowPlaying() {
  const st = NP.state;
  if (NP.built !== 'active' || !NP.els) return;
  const playing = st.status === 'Playing';
  const pos = Math.min(st.dur || 0, NP.base + (playing ? (Date.now() - NP.at) / 1000 : 0));
  const pct = st.dur ? Math.max(0, Math.min(100, (pos / st.dur) * 100)) : 0;
  NP.els.fill.style.width = `${pct}%`;
  NP.els.cur.textContent = fmtTime(pos);
  NP.els.dur.textContent = st.dur ? fmtTime(st.dur) : '';
}
setInterval(tickNowPlaying, 1000);

function sendMedia(cmd) {
  api.mediaCommand(cmd);
  if (cmd === 'toggle' && NP.state.active) {
    // Flip the icon right away so the button feels instant.
    NP.base = NP.base + (NP.state.status === 'Playing' ? (Date.now() - NP.at) / 1000 : 0);
    NP.at = Date.now();
    NP.state = { ...NP.state, status: NP.state.status === 'Playing' ? 'Paused' : 'Playing' };
    renderNowPlaying();
  }
}

function setMediaState(st) {
  const prev = NP.state;
  NP.state = st || { active: false };
  // 0.30.4: follow the exact position (to the hundredth of a second), not the rounded one, and only
  // re-anchor when the guess has drifted, so lyrics neither lag nor jitter back and forth.
  const exact = st && typeof st.posExact === 'number' ? st.posExact : (st && st.pos) || 0;
  const now = Date.now();
  const guess = NP.base + (prev && prev.status === 'Playing' ? (now - NP.at) / 1000 : 0);
  const same = prev && st && prev.title === st.title && prev.artist === st.artist && prev.status === st.status;
  if (!same || Math.abs(guess - exact) > 0.35) { NP.base = exact; NP.at = now; }
  else { NP.base = guess + (exact - guess) * 0.3; NP.at = now; }
  renderNowPlaying();
  if (S.view.type === 'hub') renderHubMusic();
  if (S.guideOpen) renderGuide();
}

// ---------- updates ----------
function setUpdateState(u) {
  const prev = S.update.status;
  S.update = u || { status: 'dev' };
  $('#updateBtn').hidden = S.update.status !== 'ready';
  if (S.update.status === 'ready' && prev !== 'ready') showToast(`Version ${S.update.next} is ready. Restart to update.`);
  if (S.refreshAbout) S.refreshAbout();
}

// ---------- toasts ----------
// 0.35.0: click a toast to close it, hover to keep it, and an optional button (like Undo or Show).
function showToast(text, kind = 'info', action) {
  const life = kind === 'error' ? 6000 : action ? 6000 : 3200;
  const box = $('#toasts');
  const arm = (t) => { clearTimeout(t._t); t._t = setTimeout(() => { if (t.matches(':hover')) return arm(t); t.classList.add('out'); setTimeout(() => t.remove(), 300); }, life); };
  // The same message twice in a row just restarts the first one's timer.
  const last = box.lastElementChild;
  if (last && !last.classList.contains('out') && last.dataset.text === text) { last.classList.remove('bump'); void last.offsetWidth; last.classList.add('bump'); arm(last); return; }
  const t = h('div', { class: 'toast' + (kind === 'error' ? ' error' : ''), role: kind === 'error' ? 'alert' : 'status', title: 'Click to close' },
    h('span', { class: 'toast-ic' }, icon(kind === 'error' ? 'close' : 'check')), h('span', {}, text),
    action && action.label ? h('button', { class: 'toast-act', onclick: (e) => { e.stopPropagation(); try { action.run(); } catch {} t.classList.add('out'); setTimeout(() => t.remove(), 300); } }, action.label) : null);
  t.dataset.text = text;
  t.addEventListener('click', () => { clearTimeout(t._t); t.classList.add('out'); setTimeout(() => t.remove(), 300); });
  box.append(t);
  while (box.children.length > 4) box.firstChild.remove();
  arm(t);
}
window.showToast = showToast;

// ---------- controller and keyboard ----------
function focusedCardId() {
  const el = document.activeElement;
  const card = el && el.closest && el.closest('.card');
  return card ? card.dataset.id : null;
}

// LB / RB only move between pages (never buttons that do something, like Xbox Remote Play),
// stop at the first and last page instead of wrapping, and ignore presses closer than 250 ms apart.
let lastCycle = 0;
// LB / RB: switch tabs where a page has them (Library, Social), otherwise move between the main pages.
function cycleView(delta) {
  const now = performance.now();
  if (now - lastCycle < 250) return;
  lastCycle = now;
  const tabs = [...document.querySelectorAll('#viewHeader .page-tabs button, #viewHeader .social-bar .seg button')];
  if (tabs.length > 1) {
    const i = tabs.findIndex((b) => b.classList.contains('on'));
    const j = i + delta;
    if (j >= 0 && j < tabs.length) { tabs[j].click(); setTimeout(() => spatial.focusDefault(), 40); return; }
  }
  const pages = MAIN_PAGES.map(([t]) => t);
  const at = pages.indexOf(pageOf(S.view.type));
  const next = pages[Math.max(0, Math.min(pages.length - 1, (at < 0 ? 0 : at) + delta))];
  if (next && next !== pageOf(S.view.type)) { setView({ type: next }); setTimeout(() => spatial.focusDefault(), 40); }
}

window.padActions = {
  a: () => { const el = document.activeElement; if (el && el !== document.body && el.click) el.click(); else spatial.focusDefault(); },
  b: () => {
    if (closeTopLayer()) return;
    if (goBack()) setTimeout(() => spatial.focusDefault(), 40);
  },
  x: () => { if (!S.modals.length || (S.spin && document.querySelector('.spin'))) surprise(); },
  y: () => { const id = focusedCardId(); if (id) { const it = S.byId.get(id); undoable(id, { favorite: !it.favorite }, it.favorite ? 'Removed from favorites' : 'Added to favorites'); } },
  lb: () => { if (S.modals.length) return; if (S.guideOpen) guideTab(-1); else cycleView(-1); },
  rb: () => { if (S.modals.length) return; if (S.guideOpen) guideTab(1); else cycleView(1); },
  menu: () => {
    const el = document.activeElement;
    if (el && el.classList && el.classList.contains('nav-action')) return remotePlayMenu({ el });
    const id = focusedCardId(); if (id) itemMenu(id, { el }); else if (!S.tv && !S.modals.length) setTV(true);
  },
  // View button: leaves controller mode, or jumps to search.
  view: () => { if (S.modals.length) return; toggleGuide(); },
  lt: () => $('#content').scrollBy({ top: -innerHeight * 0.7 }),
  rt: () => $('#content').scrollBy({ top: innerHeight * 0.7 }),
};

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (closeTopLayer()) { e.preventDefault(); return; }
    if (clearSelection()) { e.preventDefault(); return; }
    if (document.activeElement === $('#search') && S.search) { $('#search').value = ''; S.search = ''; render(); return; }
    const t = document.activeElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) { t.blur(); return; }
    if (S.tv && S.view.type === 'hub') return;
    if (goBack()) e.preventDefault();
  } else if ((e.ctrlKey && e.key.toLowerCase() === 'f') || (e.key === '/' && document.activeElement.tagName !== 'INPUT')) {
    e.preventDefault();
    const setSearch = S.view.type === 'settings' && document.querySelector('.set-search');
    if (setSearch) { setSearch.focus(); setSearch.select(); return; }
    $('#search').focus();
    $('#search').select();
  } else if ((e.key === 'g' || e.key === 'G') && !e.ctrlKey && !e.altKey && !e.metaKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && !S.modals.length) {
    e.preventDefault();
    toggleGuide();
  } else if (e.key === 'F11') {
    e.preventDefault();
    api.toggleFullscreen();
  } else if (e.key === 'F5') {
    e.preventDefault();
    api.rescan();
  } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
    const id = focusedCardId();
    if (id) { e.preventDefault(); itemMenu(id, { el: document.activeElement }); }
  }
});

// ---------- wiring ----------
function wire() {
  hydrateIcons();
  const content = $('#content');
  let scrolled = false;
  content.addEventListener('scroll', () => { const on = content.scrollTop > 8; if (on !== scrolled) { scrolled = on; document.body.classList.toggle('scrolled', on); } }, { passive: true });
  const search = $('#search');
  // A short pause before searching, so big libraries stay smooth while you type.
  let searchT = null;
  search.addEventListener('input', () => { clearTimeout(searchT); searchT = setTimeout(runSearch, S.lib && S.lib.items.length > 400 ? 90 : 0); });
  const runSearch = () => {
    S.search = search.value.trim();
    if (S.view.type === 'friends') { renderFriends(); return; }
    // Pages without a grid (Home, Library, Deals, Stats...) switch to Everything to show results.
    if (S.search && ['hub', 'library', 'deals', 'store', 'stats', 'arcade', 'remoteplay', 'launchers', 'storage'].includes(S.view.type)) { setView({ type: 'home' }); return; }
    renderHeader(); renderJump(); renderGrid();
  };
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); spatial.focusDefault(); } });
  $('#surpriseBtn').addEventListener('click', surprise);
  $('#surpriseMode').addEventListener('click', surpriseModeMenu);
  $('#addBtn').addEventListener('click', addManual);
  $('#rescanBtn').addEventListener('click', () => { if (!S.lib.scanning) { showToast('Scanning launchers'); api.rescan(); } });
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#fullscreenBtn').addEventListener('click', () => api.toggleFullscreen());
  $('#newCatBtn').addEventListener('click', () => newCategory(null));
  dropTarget($('#catHead'), { cat: (id) => api.moveCategory(id, null, null) });
  api.onToast((t) => showToast(t.text, t.kind));
  api.onMedia((st) => window.setMediaState(st));
  if (api.onVoice) api.onVoice((v) => { S.voice = v; if (S.guideOpen && S.guideTab === 'home') renderGuide(); });
  api.onFriends(setFriends);
  api.onUpdate(setUpdateState);
  $('#updateBtn').addEventListener('click', () => api.installUpdate());
  api.onFullscreen((v) => document.body.classList.toggle('fullscreen', v));
  api.onChange((snap) => {
    indexLibrary(snap);
    scheduleRender();
    if (snap.coverKeyError && !S.keyErrorShown) { S.keyErrorShown = true; showToast('SteamGridDB rejected your API key. Check it in Settings.', 'error'); }
  });
}

(async function start() {
  wire();
  indexLibrary(await api.get());
  render();
  S.version = await api.version();
  setUpdateState(await api.getUpdate());
  window.setMediaState(await api.getMedia());
  if (api.voiceState) api.voiceState().then((v) => { S.voice = v; }).catch(() => {});
  setFriends(await api.getFriends());
  loadDrives();
  setInterval(loadDrives, 5 * 60 * 1000);
})();
