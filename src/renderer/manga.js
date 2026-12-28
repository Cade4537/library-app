/* global api, S, $, h, icon, prefs, fillEl, keepFocus, openMenu, showToast, setView, norm */
// 0.32.0: the Manga page. Manga, manhwa and manhua from your AniList list (the same account as the
// Anime page), with a Read button that opens the series where you read it: an official reader
// AniList links to, one of your reading sites, or your own link. It opens in Crimson Vault's reader
// window (or your browser, if you prefer), which saves your chapter to AniList as you read.

const MG_PRESETS = {
  'webtoons.com': 'WEBTOON', 'mangaplus.shueisha.co.jp': 'MANGA Plus', 'viz.com': 'VIZ', 'tapas.io': 'Tapas',
  'kmanga.kodansha.com': 'K MANGA', 'tappytoon.com': 'Tappytoon', 'global.bookwalker.jp': 'BOOK☆WALKER', 'amazon.com': 'Kindle',
};
const MG_DEFAULT = ['webtoons.com', 'mangaplus.shueisha.co.jp', 'viz.com', 'tapas.io'];
const MG_TABS = [['CURRENT', 'Reading'], ['PLANNING', 'Plan to read'], ['COMPLETED', 'Completed'], ['PAUSED', 'Paused'], ['DROPPED', 'Dropped']];
const MG_KINDS = ['All', 'Manga', 'Manhwa', 'Manhua', 'Light novel'];
let mgData = null, mgBusy = false, mgQuery = '', mgResults = null, mgFilterQ = '', mgAddOpen = false;

function mgSites() {
  const l = prefs.get('readSites', null);
  return Array.isArray(l) ? l : MG_DEFAULT.map((d) => ({ domain: d }));
}
// Where Read opens: inside Crimson Vault (default), its own window, or your browser.
function mgMode() { const m = prefs.get('readerMode', null); if (m) return m; return prefs.get('readerInApp', true) === false ? 'browser' : 'inapp'; }
function mgSendSites() { if (api.mangaSites) api.mangaSites(mgSites(), mgMode()).catch(() => {}); }
const mgSiteName = (s) => (s.custom ? s.name || 'My link' : MG_PRESETS[s.domain] || s.domain);

async function mgLoad(force) {
  if (mgBusy) return;
  mgBusy = true;
  try { await api.mangaSites(mgSites(), mgMode()); mgData = await api.mangaList(!!force); } catch (e) { mgData = { configured: true, error: e.message, entries: [] }; }
  mgBusy = false;
  if (S.view.type === 'manga') renderMangaPage(true);
}

const mgChap = (e) => `${e.progress ? `Ch. ${e.progress}` : 'Not started'}${e.chapters ? ` / ${e.chapters}` : ''}`;
function mgOpen(e, t, other) {
  if (!t) { api.openExternal(e.url); return; }
  // Shift+click: the browser, or (when the browser is your choice) inside Crimson Vault.
  const mode = other ? (mgMode() === 'browser' ? 'inapp' : 'browser') : mgMode();
  S.readerHidden = false;
  api.mangaOpen(t.url, { mediaId: e.mediaId, title: e.title, progress: e.progress, chapters: e.chapters, cover: e.cover }, { mode, track: prefs.get('readerAutoSave', true) });
}
// 0.32.2: straight into a site, to browse it yourself (sites with their own AniList sync update it).
function mgSiteHome(s) {
  if (s.custom) { try { return new URL(String(s.template).replace(/\{title\}/g, '')).origin; } catch { return ''; } }
  return s.domain ? `https://${s.domain === 'amazon.com' ? 'www.amazon.com/kindle-dbs/storefront' : s.domain}` : '';
}
function mgGoSite(s, other) {
  const url = mgSiteHome(s);
  if (!url) return;
  const mode = other ? (mgMode() === 'browser' ? 'inapp' : 'browser') : mgMode();
  S.readerHidden = false;
  api.mangaOpen(url, null, { mode });
}
function mgReadButton(e) {
  const ts = e.targets || [];
  if (!ts.length) return h('button', { class: 'btn', title: 'Add a reading site below, or your own link', onclick: () => api.openExternal(e.url) }, icon('external'), 'AniList');
  const verb = (t) => (t.last ? `Continue ${t.site.replace('where you left off', '').trim() || ''}`.trim() : `${t.exact || t.custom ? 'Read on' : 'Find on'} ${t.site}`);
  const main = h('button', { class: 'btn primary', title: ts[0].url, onclick: (ev) => mgOpen(e, ts[0], ev.shiftKey) }, icon(ts[0].exact ? 'play' : 'search'), verb(ts[0]));
  const more = h('button', { class: 'btn primary split-more', 'aria-label': 'Other places to read', title: 'Other places to read', onclick: (ev) => {
    ev.stopPropagation();
    openMenu([...ts.map((t) => ({ label: t.last ? `Continue where you left off` : verb(t), hint: t.last ? 'last page you read' : t.custom ? 'your link' : t.exact ? 'exact page' : 'search', run: () => mgOpen(e, t) })), '-',
      { label: 'Open the first one in my browser', run: () => mgOpen(e, ts[0], true) }, { label: 'Open on AniList', run: () => api.openExternal(e.url) }], { el: more });
  } }, icon('chevronDown'));
  return h('span', { class: 'split-btn' }, main, more);
}

async function mgStep(e, d) {
  const r = await api.mangaSave(e.mediaId, { progress: Math.max(0, e.progress + d), status: e.status === 'PLANNING' && d > 0 ? 'CURRENT' : undefined });
  if (!r.ok) { showToast(r.error, 'error'); return; }
  e.progress = r.entry.progress; e.status = r.entry.status;
  if (S.view.type === 'manga') renderMangaPage(true);
  if (S.reader && S.reader.open) mgDockRender();
}

function mgCard(e, canEdit) {
  return h('div', { class: 'mg-card', 'data-k': `mg:${e.mediaId}` },
    h('div', { class: 'mg-cover', style: `--c:${e.color || '#3a3a44'}` }, e.cover ? h('img', { src: e.cover, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (ev) => ev.target.remove() }) : null, h('span', { class: 'mg-kind' }, e.kind)),
    h('div', { class: 'mg-info' },
      h('b', { title: e.title }, e.title),
      h('span', { class: 'mg-sub' }, [mgChap(e), e.chapters && e.chapters > e.progress && e.progress ? `${e.chapters - e.progress} to go` : '', e.genres.slice(0, 2).join(', ')].filter(Boolean).join(' · ')),
      e.chapters ? h('div', { class: 'hero-ach' }, h('span', { style: { width: `${Math.min(100, (e.progress / e.chapters) * 100)}%` } })) : null,
      h('div', { class: 'mg-actions' }, mgReadButton(e),
        canEdit ? h('button', { class: 'icon-btn', title: 'One chapter back', onclick: () => mgStep(e, -1) }, '−') : null,
        canEdit ? h('button', { class: 'icon-btn', title: 'One chapter read', onclick: () => mgStep(e, 1) }, icon('plus')) : null)));
}

// Your reading sites, in order, and your own links.
function mgSitesEditor() {
  const box = h('div', { class: 'ws-edit' });
  const save = (l) => { prefs.set('readSites', l); mgSendSites(); draw(); setTimeout(() => mgLoad(false), 50); };
  const draw = () => {
    const list = mgSites();
    const name = h('input', { class: 'text-input', placeholder: 'Name, like My site', spellcheck: 'false' });
    const link = h('input', { class: 'text-input', placeholder: 'https://… (put {title} where the series name goes, for a search)', spellcheck: 'false' });
    for (const i of [name, link]) i.addEventListener('keydown', (ev) => ev.stopPropagation());
    const addCustom = () => {
      const u = link.value.trim();
      if (!/^https:\/\/[^\s]+\.[^\s]+/i.test(u)) { showToast('A link must start with https://', 'error'); return; }
      save([...list, { custom: true, name: name.value.trim().slice(0, 40) || (() => { try { return new URL(u.replace(/\{title\}/g, 'x')).hostname.replace(/^www\./, ''); } catch { return 'My link'; } })(), template: u }]);
    };
    const left = Object.keys(MG_PRESETS).filter((d) => !list.some((x) => x.domain === d));
    box.replaceChildren(
      h('div', { class: 'ws-list' }, list.map((s, i) => h('div', { class: 'ws-row' },
        h('span', { class: 'ws-n' }, String(i + 1)),
        h('div', { class: 'ws-main' }, h('b', {}, mgSiteName(s)), h('span', {}, s.custom ? s.template : s.domain)),
        h('button', { class: 'icon-btn', title: 'Move up', disabled: i === 0, onclick: () => { const l = mgSites(); [l[i - 1], l[i]] = [l[i], l[i - 1]]; save(l); } }, icon('chevronUp')),
        h('button', { class: 'icon-btn', title: 'Move down', disabled: i === list.length - 1, onclick: () => { const l = mgSites(); [l[i + 1], l[i]] = [l[i], l[i + 1]]; save(l); } }, icon('chevronDown')),
        h('button', { class: 'icon-btn', title: 'Remove', onclick: () => save(mgSites().filter((_, j) => j !== i)) }, icon('close'))))),
      left.length ? h('div', { class: 'ws-presets' }, h('span', { class: 'help' }, 'Official readers:'), left.map((d) => h('button', { class: 'chip', onclick: () => save([...mgSites(), { domain: d }]) }, MG_PRESETS[d]))) : null,
      h('div', { class: 'field', style: { marginTop: '12px' } }, h('label', {}, 'Your own link'),
        h('div', { class: 'help' }, 'For a site that is not listed. With {title} in it, Read searches that site for the series; without it, Read opens the link as it is.'),
        h('div', { class: 'row', style: { gap: '8px' } }, name, link, h('button', { class: 'btn', onclick: addCustom }, icon('plus'), 'Add'))),
      h('div', { class: 'field', style: { marginTop: '12px' } }, h('label', {}, 'Read opens'),
        h('div', { class: 'seg' }, [['inapp', 'Inside Crimson Vault'], ['window', 'Its own window'], ['browser', 'My browser']].map(([k, n]) => h('button', { class: mgMode() === k ? 'on' : '', onclick: () => { prefs.set('readerMode', k); mgSendSites(); draw(); } }, n))),
        h('div', { class: 'help' }, 'Shift+click Read to use your browser instead.')),
      h('label', { class: 'toggle-row', style: { marginTop: '10px' } },
        h('input', { type: 'checkbox', checked: prefs.get('readerAutoSave', true), onchange: (ev) => prefs.set('readerAutoSave', ev.target.checked) }),
        h('span', {}, h('b', {}, 'Save my chapter to AniList'), h('span', { class: 'help' }, ' After 90 seconds on a chapter past your progress. Turn it off if your reading site updates AniList itself.'))));
  };
  draw();
  return box;
}

function renderMangaPage(force) {
  const box = $('#mangaView');
  if (!box) return;
  if (!mgData) { if (!mgBusy) mgLoad(false); fillEl(box, h('div', { class: 'an-loading' }, h('div', { class: 'spinner' }), 'Loading your reading list')); return; }
  if (!mgData.configured) {
    fillEl(box, h('div', { class: 'mg-empty' }, h('h2', {}, 'Track what you read with AniList'),
      h('p', { class: 'help' }, 'Manga, manhwa and manhua use the same AniList account as the Anime page. Connect it there, and your reading list shows up here.'),
      h('button', { class: 'btn primary', onclick: () => setView({ type: 'anime' }) }, icon('tv'), 'Go to Anime to connect')),
      h('div', { class: 'mg-go', style: { justifyContent: 'center' } }, h('span', { class: 'help' }, 'Or just go to a site:'), mgSites().map((st) => h('button', { class: 'chip', onclick: (ev) => mgGoSite(st, ev.shiftKey) }, icon('external'), mgSiteName(st)))),
      h('details', { class: 'mg-sites' }, h('summary', {}, 'Reading sites'), mgSitesEditor()));
    return;
  }
  void force;
  const R = S.reader || { open: false };
  const tab = prefs.get('mangaTab', 'CURRENT');
  const kind = prefs.get('mangaKind', 'All');
  const genre = prefs.get('mangaGenre', '');
  const all = mgData.entries || [];
  const counts = {}; for (const e of all) counts[e.status] = (counts[e.status] || 0) + 1;
  const statusOf = (e) => (e.status === 'REPEATING' ? 'CURRENT' : e.status);
  const genres = [...new Set(all.flatMap((e) => [...e.genres, ...e.tags]))].sort();
  // 0.36.0: advanced search over your list (filters.js); the type is the format here.
  void kind; void genre;
  const inTab = all.filter((e) => statusOf(e) === tab).map((e) => ({ ...e, format: e.kind }));
  const adv = advState('manga');
  const list = inTab.filter((e) => advMatch(adv, e, mgFilterQ)).map((e) => all.find((x) => x.mediaId === e.mediaId));
  // 0.35.0: sort your list.
  const sort = prefs.get('mangaSort', 'updated');
  const SORTS = { updated: ['Recently updated', (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)], az: ['A to Z', (a, b) => a.title.localeCompare(b.title)], progress: ['Most read', (a, b) => (b.progress || 0) - (a.progress || 0)], left: ['Fewest chapters left', (a, b) => ((a.chapters || 9999) - (a.progress || 0)) - ((b.chapters || 9999) - (b.progress || 0))], score: ['Your score', (a, b) => (b.score || 0) - (a.score || 0)] };
  list.sort((SORTS[sort] || SORTS.updated)[1]);
  const bar = advBar({
    key: 'manga', items: inTab, query: mgFilterQ, placeholder: 'Search your list', total: list.length,
    onQuery: (v) => { mgFilterQ = v; renderMangaPage(true); const s2 = document.querySelector('#mangaView .adv-q'); if (s2) { s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); } },
    formats: MG_KINDS.slice(1).filter((k) => inTab.some((e) => e.kind === k)).map((k) => [k, k]), formatLabel: 'Type',
    sorts: Object.entries(SORTS).map(([k, [n]]) => [k, n]), sort, onSort: (v) => { prefs.set('mangaSort', v); renderMangaPage(true); }, onChange: () => renderMangaPage(true),
  });
  const search = h('input', { class: 'text-input mg-add', type: 'search', placeholder: 'Search AniList for a series to add', value: mgQuery, spellcheck: 'false' });
  search.id = 'mgSearch';
  search.addEventListener('keydown', async (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Escape') { ev.preventDefault(); search.value = ''; mgQuery = ''; mgResults = null; renderMangaPage(true); return; }
    if (ev.key !== 'Enter') return;
    mgQuery = search.value.trim();
    if (!mgQuery) { mgResults = null; renderMangaPage(true); return; }
    const r = await api.mangaSearch(mgQuery);
    mgResults = r.ok ? r.results : []; if (!r.ok) showToast(r.error, 'error');
    renderMangaPage(true);
  });
  const results = mgResults ? h('section', { class: 'mg-sec' },
    h('div', { class: 'sec-head' }, h('h3', { class: 'section-title' }, `AniList results for "${mgQuery}"`), h('button', { class: 'link-btn', onclick: () => { mgResults = null; mgQuery = ''; renderMangaPage(true); } }, 'Close')),
    h('div', { class: 'mg-grid' }, mgResults.slice(0, 12).map((e) => {
      const on = all.find((x) => x.mediaId === e.mediaId);
      return h('div', { class: 'mg-card' },
        h('div', { class: 'mg-cover', style: `--c:${e.color || '#3a3a44'}` }, e.cover ? h('img', { src: e.cover, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null, h('span', { class: 'mg-kind' }, e.kind)),
        h('div', { class: 'mg-info' }, h('b', {}, e.title), h('span', { class: 'mg-sub' }, [e.chapters ? `${e.chapters} chapters` : '', e.genres.slice(0, 3).join(', ')].filter(Boolean).join(' · ')),
          h('div', { class: 'mg-actions' }, mgReadButton(e),
            on ? h('span', { class: 'chip' }, 'On your list') : mgData.canEdit ? h('button', { class: 'btn', onclick: async () => { const r = await api.mangaSave(e.mediaId, { status: 'PLANNING' }); if (!r.ok) { showToast(r.error, 'error'); return; } showToast(`Added ${e.title} to Plan to read`); mgResults = null; mgLoad(true); } }, icon('plus'), 'Plan to read') : null)));
    }))) : null;
  keepFocus(box, () => fillEl(box,
    h('div', { class: 'mg-head' },
      h('div', { class: 'seg wrap' }, MG_TABS.map(([k, n]) => h('button', { class: tab === k ? 'on' : '', onclick: () => { prefs.set('mangaTab', k); renderMangaPage(true); } }, n, h('span', { class: 'seg-count' }, String((counts[k] || 0) + (k === 'CURRENT' ? counts.REPEATING || 0 : 0)))))),
      h('div', { class: 'row', style: { gap: '6px' } },
        // 0.36.0: the sites and adding a series are buttons now, so the page itself stays clean.
        h('button', { class: 'btn', title: 'Open one of your reading sites to browse it', onclick: (ev) => openMenu(mgSites().map((st) => ({ label: mgSiteName(st), hint: st.custom ? 'your link' : '', run: () => mgGoSite(st) })), { el: ev.currentTarget }) }, icon('external'), 'Go to site', icon('chevronDown')),
        mgData.canEdit ? h('button', { class: 'btn' + (mgAddOpen ? ' on' : ''), onclick: () => { mgAddOpen = !mgAddOpen; renderMangaPage(true); if (mgAddOpen) setTimeout(() => { const f = document.getElementById('mgSearch'); if (f) f.focus(); }, 30); } }, icon('plus'), 'Add series') : null,
        h('button', { class: 'icon-btn', title: 'Refresh from AniList', onclick: () => mgLoad(true) }, icon('refresh')))),
    mgAddOpen || mgResults ? h('div', { class: 'mg-addrow' }, search) : null,
    bar,
    R.open && S.readerHidden ? h('button', { class: 'mg-resume', onclick: () => mgDockShow(true) },
      R.series && R.series.cover ? h('img', { src: R.series.cover, alt: '' }) : h('span', { class: 'mg-resume-ic' }, icon('book')),
      h('span', {}, h('b', {}, `Continue reading ${R.series ? R.series.title : R.title || 'where you left off'}`), h('i', {}, R.chapter ? `Chapter ${R.chapter} · ${R.host}` : R.host)), icon('chevronRight')) : null,
    !R.open ? mgPickUp(all) : null,
    mgData.error ? h('div', { class: 'help', style: { color: 'var(--accent)' } }, mgData.error) : null,
    results,
    h('section', { class: 'mg-sec' }, list.length ? h('div', { class: 'mg-grid' }, list.map((e) => mgCard(e, mgData.canEdit)))
      : h('div', { class: 'loading' }, all.length ? 'Nothing here with these filters.' : 'Your AniList reading list is empty. Search above to add a series.')),
    h('details', { class: 'mg-sites' }, h('summary', {}, 'Reading sites'), mgSitesEditor())));
}

// 0.35.0: pick up the series you read last, on the page you left it.
function mgPickUp(all) {
  let best = null;
  for (const e of all) { const t = (e.targets || []).find((x) => x.last); if (t && (!best || (e.updatedAt || 0) > (best.e.updatedAt || 0))) best = { e, t }; }
  if (!best || !(best.e.status === 'CURRENT' || best.e.status === 'REPEATING')) return null;
  return h('button', { class: 'mg-resume', onclick: () => mgOpen(best.e, best.t) },
    best.e.cover ? h('img', { src: best.e.cover, alt: '' }) : h('span', { class: 'mg-resume-ic' }, icon('book')),
    h('span', {}, h('b', {}, `Pick up ${best.e.title}`), h('i', {}, best.t.site.replace('where you left off', 'where you left off').replace(/^./, (c) => c.toUpperCase()))), icon('chevronRight'));
}

// ---------- the reader, docked beside the page ----------
// 0.32.2: the reader is a panel on the right of the window (a quarter of it to start; drag its edge to
// resize). It stays while you use the rest of the app. Hide tucks it away; the pill brings it back.
const DOCK_MIN = 300;
function mgDockWidth() {
  const saved = Number(prefs.get('readerDockW', 0));
  const w = saved || Math.round(window.innerWidth * 0.25);
  return Math.max(DOCK_MIN, Math.min(Math.round(window.innerWidth * 0.7), w));
}
function mgDockShow(on) { S.readerHidden = !on; mgDockRender(); if (S.view.type === 'manga') renderMangaPage(true); }
function mgDockRender() {
  const R = S.reader || { open: false };
  let dock = document.getElementById('readerDock');
  let pill = document.getElementById('readerPill');
  const show = R.open && !S.readerHidden;
  document.body.classList.toggle('dock-on', !!show);
  document.documentElement.style.setProperty('--dock', `${mgDockWidth()}px`);
  if (!show) {
    if (dock) dock.hidden = true;
    if (R.open && S.readerHidden) {
      if (!pill) { pill = h('button', { id: 'readerPill', class: 'rd-pill', onclick: () => mgDockShow(true) }); document.body.append(pill); }
      pill.replaceChildren(icon('book'), h('span', {}, R.series ? R.series.title : 'Reader'), R.chapter ? h('i', {}, `Ch. ${R.chapter}`) : null);
      pill.hidden = false;
    } else if (pill) pill.hidden = true;
    setTimeout(syncDiscord, 0);
    return;
  }
  if (pill) pill.hidden = true;
  if (!dock) { dock = h('aside', { id: 'readerDock', 'aria-label': 'Reader' }); document.body.append(dock); }
  dock.hidden = false;
  fillEl(dock, mgReaderLayout(R));
  mgWatchHost();
  setTimeout(syncDiscord, 0);
}
function mgReaderLayout(R) {
  const btn = (ic, title, cmd, dis) => h('button', { class: 'icon-btn', title, 'aria-label': title, disabled: !!dis, onclick: () => (cmd === 'hide' ? mgDockShow(false) : api.readerCmd(cmd)) }, icon(ic));
  const e = R.series && mgData && (mgData.entries || []).find((x) => x.mediaId === R.series.mediaId);
  const canEdit = mgData && mgData.canEdit && e;
  const grip = h('div', { class: 'rd-grip', title: 'Drag to resize', role: 'separator', 'aria-orientation': 'vertical' });
  grip.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    grip.setPointerCapture(ev.pointerId);
    document.body.classList.add('dock-drag');
    // The reader steps aside while you drag, so the mouse is not caught by the page in it.
    api.readerBounds(null);
    const move = (m) => { const w = Math.max(DOCK_MIN, Math.min(window.innerWidth * 0.7, window.innerWidth - m.clientX)); document.documentElement.style.setProperty('--dock', `${Math.round(w)}px`); };
    const up = (u) => { grip.releasePointerCapture(u.pointerId); grip.removeEventListener('pointermove', move); document.body.classList.remove('dock-drag'); prefs.set('readerDockW', parseInt(getComputedStyle(document.documentElement).getPropertyValue('--dock'), 10)); syncDiscord(); };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up, { once: true });
  });
  grip.addEventListener('dblclick', () => { prefs.set('readerDockW', 0); mgDockRender(); });
  return h('div', { class: 'rd-wrap' + (R.full ? ' full' : '') }, grip,
    h('div', { class: 'rd-bar' },
      h('div', { class: 'rd-title' },
        R.series && R.series.cover ? h('img', { src: R.series.cover, alt: '' }) : h('span', { class: 'rd-ic' }, icon('book')),
        h('div', { ondblclick: () => { if (e && e.url) api.openExternal(e.url); }, title: e ? 'Double click to open on AniList' : '' }, h('b', { title: R.series ? R.series.title : R.title }, R.series ? R.series.title : R.title || 'Reader'),
          h('span', {}, [R.loading ? 'Loading' : '', R.chapter ? `Chapter ${R.chapter}` : '', e ? `read to ${e.progress || 0}${e.chapters ? ` of ${e.chapters}` : ''}` : '', R.host].filter(Boolean).join(' · ')))),
      h('div', { class: 'rd-tools' }, btn('chevronDown', 'Hide the reader (it keeps your place)', 'hide'), btn('close', 'Close the reader', 'close'))),
    h('div', { class: 'rd-bar rd-bar2' },
      h('div', { class: 'rd-nav' }, btn('chevron', 'Back (Alt+Left)', 'back', !R.canBack), btn('chevronRight', 'Forward (Alt+Right)', 'forward', !R.canForward), btn('refresh', 'Reload', 'reload')),
      canEdit ? h('div', { class: 'rd-ch' },
        h('button', { class: 'icon-btn', title: 'One chapter back', onclick: () => mgStep(e, -1) }, '−'),
        h('button', { class: 'btn sm-btn', title: 'Save that you read this chapter', onclick: () => mgStep(e, 1) }, icon('check'), R.chapter && R.chapter > e.progress ? `Ch. ${R.chapter} read` : '+1')) : null,
      h('div', { class: 'rd-tools' },
        h('button', { class: 'icon-btn rd-z', title: 'Smaller (Ctrl and -)', onclick: () => api.readerCmd('zoomout') }, '−'),
        h('button', { class: 'rd-zv', title: 'Back to 100%', onclick: () => api.readerCmd('zoom0') }, `${R.zoom || 100}%`),
        h('button', { class: 'icon-btn rd-z', title: 'Bigger (Ctrl and +)', onclick: () => api.readerCmd('zoomin') }, '+'),
        btn(R.muted ? 'volumeOff' : 'volume', R.muted ? 'Unmute the page' : 'Mute the page', 'mute'),
        h('button', { class: 'icon-btn', title: 'Copy the link to this page', 'aria-label': 'Copy link', onclick: () => { api.readerCmd('copy'); showToast('Link copied'); } }, icon('link')),
        btn('expand', 'Full screen (F11)', 'full'), btn('external', 'Open in your browser', 'browser'), btn('copy', 'Pop out into its own window', 'window'))),
    R.loading ? h('div', { class: 'rd-load' }) : null,
    h('div', { id: 'readerHost', class: 'rd-host' }, R.loading ? h('div', { class: 'spinner' }) : null));
}
let mgHostObs = null;
function mgWatchHost() {
  const host = $('#readerHost');
  if (!host || !window.ResizeObserver) return;
  if (mgHostObs) mgHostObs.disconnect();
  mgHostObs = new ResizeObserver(() => syncDiscord());
  mgHostObs.observe(host);
}

function mangaTileText() {
  if (!mgData || !mgData.configured) return 'Manga, manhwa and manhua';
  const r = (mgData.entries || []).filter((e) => e.status === 'CURRENT' || e.status === 'REPEATING');
  return r.length ? `${r.length} reading · ${r[0].title}` : 'Your reading list';
}

document.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => { mgSendSites(); }, 600);
  if (api.readerState) api.readerState().then((st) => { S.reader = st || { open: false }; }).catch(() => {});
  if (api.onReaderState) api.onReaderState((st) => {
    const was = S.reader && S.reader.open;
    S.reader = st || { open: false };
    if (S.reader.open && !was) S.readerHidden = false;
    mgDockRender();
    if (S.view.type === 'manga' && (!S.reader.open || !was)) renderMangaPage(true);
  });
  window.addEventListener('resize', () => { if (S.reader && S.reader.open) document.documentElement.style.setProperty('--dock', `${mgDockWidth()}px`); });
  if (api.onMangaChanged) api.onMangaChanged(() => { mgData = null; if (S.view.type === 'manga') mgLoad(true); else mgLoad(false); });
});
