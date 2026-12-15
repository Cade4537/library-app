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
let mgData = null, mgBusy = false, mgQuery = '', mgResults = null;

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
  api.mangaOpen(t.url, { mediaId: e.mediaId, title: e.title, progress: e.progress, chapters: e.chapters, cover: e.cover }, { mode });
}
function mgReadButton(e) {
  const ts = e.targets || [];
  if (!ts.length) return h('button', { class: 'btn', title: 'Add a reading site below, or your own link', onclick: () => api.openExternal(e.url) }, icon('external'), 'AniList');
  const main = h('button', { class: 'btn primary', title: ts[0].url, onclick: (ev) => mgOpen(e, ts[0], ev.shiftKey) }, icon(ts[0].exact ? 'play' : 'search'), `${ts[0].exact || ts[0].custom ? 'Read on' : 'Find on'} ${ts[0].site}`);
  const more = h('button', { class: 'btn primary split-more', 'aria-label': 'Other places to read', title: 'Other places to read', onclick: (ev) => {
    ev.stopPropagation();
    openMenu([...ts.map((t) => ({ label: `${t.exact || t.custom ? 'Read on' : 'Find on'} ${t.site}`, hint: t.custom ? 'your link' : t.exact ? 'exact page' : 'search', run: () => mgOpen(e, t) })), '-',
      { label: 'Open the first one in my browser', run: () => mgOpen(e, ts[0], true) }, { label: 'Open on AniList', run: () => api.openExternal(e.url) }], { el: more });
  } }, icon('chevronDown'));
  return h('span', { class: 'split-btn' }, main, more);
}

async function mgStep(e, d) {
  const r = await api.mangaSave(e.mediaId, { progress: Math.max(0, e.progress + d), status: e.status === 'PLANNING' && d > 0 ? 'CURRENT' : undefined });
  if (!r.ok) { showToast(r.error, 'error'); return; }
  e.progress = r.entry.progress; e.status = r.entry.status;
  renderMangaPage(true);
}

function mgCard(e, canEdit) {
  return h('div', { class: 'mg-card', 'data-k': `mg:${e.mediaId}` },
    h('div', { class: 'mg-cover', style: `--c:${e.color || '#3a3a44'}` }, e.cover ? h('img', { src: e.cover, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (ev) => ev.target.remove() }) : null, h('span', { class: 'mg-kind' }, e.kind)),
    h('div', { class: 'mg-info' },
      h('b', { title: e.title }, e.title),
      h('span', { class: 'mg-sub' }, [mgChap(e), e.genres.slice(0, 2).join(', ')].filter(Boolean).join(' · ')),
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
        h('div', { class: 'help' }, 'Inside Crimson Vault and its own window save your chapter to AniList after 90 seconds on it. Shift+click Read to use your browser instead.')));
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
      h('button', { class: 'btn primary', onclick: () => setView({ type: 'anime' }) }, icon('tv'), 'Go to Anime to connect')));
    return;
  }
  void force;
  const R = S.reader || { open: false };
  if (R.open && !S.readerHidden) { fillEl(box, mgReaderLayout(R)); mgWatchHost(); setTimeout(syncDiscord, 0); return; }
  const tab = prefs.get('mangaTab', 'CURRENT');
  const kind = prefs.get('mangaKind', 'All');
  const genre = prefs.get('mangaGenre', '');
  const all = mgData.entries || [];
  const counts = {}; for (const e of all) counts[e.status] = (counts[e.status] || 0) + 1;
  const statusOf = (e) => (e.status === 'REPEATING' ? 'CURRENT' : e.status);
  const genres = [...new Set(all.flatMap((e) => [...e.genres, ...e.tags]))].sort();
  const list = all.filter((e) => statusOf(e) === tab && (kind === 'All' || e.kind === kind) && (!genre || e.genres.includes(genre) || e.tags.includes(genre)));
  const search = h('input', { class: 'text-input', type: 'search', placeholder: 'Add a series: search AniList', value: mgQuery, spellcheck: 'false' });
  search.addEventListener('keydown', async (ev) => {
    ev.stopPropagation();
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
      h('button', { class: 'icon-btn', title: 'Refresh from AniList', onclick: () => mgLoad(true) }, icon('refresh'))),
    h('div', { class: 'mg-filters' },
      h('div', { class: 'seg' }, MG_KINDS.map((k) => h('button', { class: kind === k ? 'on' : '', onclick: () => { prefs.set('mangaKind', k); renderMangaPage(true); } }, k))),
      h('select', { class: 'text-input mg-genre', 'aria-label': 'Genre or tag', onchange: (ev) => { prefs.set('mangaGenre', ev.target.value); renderMangaPage(true); } },
        h('option', { value: '' }, 'Any genre or tag'), genres.map((g) => h('option', { value: g, selected: g === genre }, g))),
      search),
    R.open ? h('button', { class: 'mg-resume', onclick: () => { S.readerHidden = false; renderMangaPage(true); } },
      R.series && R.series.cover ? h('img', { src: R.series.cover, alt: '' }) : h('span', { class: 'mg-resume-ic' }, icon('book')),
      h('span', {}, h('b', {}, `Continue reading ${R.series ? R.series.title : R.title || 'where you left off'}`), h('i', {}, R.chapter ? `Chapter ${R.chapter} · ${R.host}` : R.host)), icon('chevronRight')) : null,
    mgData.error ? h('div', { class: 'help', style: { color: 'var(--accent)' } }, mgData.error) : null,
    results,
    h('section', { class: 'mg-sec' }, list.length ? h('div', { class: 'mg-grid' }, list.map((e) => mgCard(e, mgData.canEdit)))
      : h('div', { class: 'loading' }, all.length ? 'Nothing here with these filters.' : 'Your AniList reading list is empty. Search above to add a series.')),
    h('details', { class: 'mg-sites' }, h('summary', {}, 'Reading sites'), mgSitesEditor())));
}

// ---------- the reader, inside the window ----------
function mgReaderLayout(R) {
  const btn = (ic, title, cmd, dis) => h('button', { class: 'icon-btn', title, 'aria-label': title, disabled: !!dis, onclick: () => api.readerCmd(cmd) }, icon(ic));
  const e = R.series && mgData && (mgData.entries || []).find((x) => x.mediaId === R.series.mediaId);
  const canEdit = mgData && mgData.canEdit && e;
  return h('div', { class: 'rd-wrap' + (R.full ? ' full' : '') },
    h('div', { class: 'rd-bar' },
      h('button', { class: 'btn ghost rd-list', title: 'Back to your list (the page stays open)', onclick: () => { S.readerHidden = true; renderMangaPage(true); setTimeout(syncDiscord, 0); } }, icon('chevron'), 'Your list'),
      h('div', { class: 'rd-nav' }, btn('chevron', 'Back (Alt+Left)', 'back', !R.canBack), btn('chevronRight', 'Forward (Alt+Right)', 'forward', !R.canForward), btn('refresh', 'Reload', 'reload')),
      h('div', { class: 'rd-title' },
        R.series && R.series.cover ? h('img', { src: R.series.cover, alt: '' }) : null,
        h('div', {}, h('b', {}, R.series ? R.series.title : R.title || 'Reader'),
          h('span', {}, [R.loading ? 'Loading' : '', R.chapter ? `Chapter ${R.chapter}` : '', e ? `${e.progress ? `read to ${e.progress}` : 'not started'}${e.chapters ? ` of ${e.chapters}` : ''}` : '', R.host].filter(Boolean).join(' · ')))),
      canEdit ? h('div', { class: 'rd-ch' },
        h('button', { class: 'icon-btn', title: 'One chapter back', onclick: () => mgStep(e, -1) }, '−'),
        h('button', { class: 'btn', title: 'Save that you read this chapter', onclick: () => mgStep(e, 1) }, icon('check'), R.chapter && R.chapter > e.progress ? `Mark ch. ${R.chapter} read` : 'Chapter read')) : null,
      h('div', { class: 'rd-tools' }, btn('expand', 'Full screen (F11)', 'full'), btn('external', 'Open this page in your browser', 'browser'), btn('copy', 'Pop out into its own window', 'window'), btn('close', 'Close the reader', 'close'))),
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
    // Opening a series brings you to it; closing it goes back to your list.
    if (S.reader.open && !was) { S.readerHidden = false; if (S.view.type !== 'manga') { setView({ type: 'manga' }); return; } }
    if (S.view.type === 'manga') {
      // Small updates (title, chapter, loading) only redraw the bar, so the page does not flicker.
      const bar = document.querySelector('.rd-wrap');
      if (bar && S.reader.open && !S.readerHidden && was) { bar.replaceWith(mgReaderLayout(S.reader)); mgWatchHost(); setTimeout(syncDiscord, 0); }
      else renderMangaPage(true);
    }
    syncDiscord();
  });
  if (api.onMangaChanged) api.onMangaChanged(() => { mgData = null; if (S.view.type === 'manga') mgLoad(true); else mgLoad(false); });
});
