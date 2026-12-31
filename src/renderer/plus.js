/* global api, S, $, h, icon, prefs, fillEl, openMenu, openModal, showToast, setView, timeAgo, norm, displayName, fmtHours,
   openDetails, launch, renameItem, undoable, focusedCardId, goBack, openSettings, catPath, descendants, openStore, SOURCES,
   openFriendProfile, friendKey, avatarFor, historyOf, gameFromActivity, artFor, notInstalled, renderFriendsPage, keepFocus,
   openAnimeDetails, loadAnime, animeIn, untilText, MAIN_PAGES, isGrouped, confirmBox, toggleRow, fmtBytes */
// 0.17.0: a hundred smaller improvements across the app. Each block says what it adds.
// Wrappers run once every script has loaded, so they always wrap the final version of a function.

const PLUS = {};

// ---------- small helpers ----------
const copyText = (t, label) => navigator.clipboard.writeText(String(t)).then(() => showToast(label || `Copied ${t}`)).catch(() => showToast('Could not copy', 'error'));
const isTyping = () => { const el = document.activeElement; return !!el && (/^(input|textarea|select)$/i.test(el.tagName) || el.isContentEditable); };
const PAGE_KEYS = [['hub', 'Home'], ['library', 'Library'], ['deals', 'Deals & News'], ['stats', 'Statistics'], ['friends', 'Social'], ['anime', 'Anime'], ['arcade', 'Arcade'], ['surprise', 'Surprise me'], ['remoteplay', 'Xbox Remote Play']];

document.addEventListener('DOMContentLoaded', () => {
  // ===== Library: more in the right click menu =====
  // Copy name, copy folder path, reset a renamed game, find guides, the Steam store page.
  const baseItemMenu = window.itemMenu;
  window.itemMenu = (id, pos) => {
    const it = S.byId.get(id);
    if (!it) return baseItemMenu(id, pos);
    baseItemMenu(id, pos);
    const menu = document.querySelector('#menuRoot .menu');
    if (!menu) return;
    // A game that is already running: the first item brings it back instead of starting it again.
    if (it.running && api.focusGame) {
      const first = menu.querySelector('.menu-item');
      if (first) { const b = h('button', { class: 'menu-item', onclick: () => { menu.remove(); api.focusGame(id).then((r) => { if (!r || !r.ok) launch(id); }); } }, 'Back to game'); first.replaceWith(b); }
    }
    const extra = [
      { label: 'Copy name', run: () => copyText(displayName(it)) },
      it.installDir ? { label: 'Copy folder path', run: () => copyText(it.installDir, 'Folder path copied') } : null,
      it.customName ? { label: `Reset name to "${it.name}"`, run: () => { api.updateItem(id, { customName: null }); showToast(`Back to ${it.name}`); } } : null,
      it.kind === 'game' ? { label: 'Find guides online', run: () => api.openExternal(`https://duckduckgo.com/?q=${encodeURIComponent(`${displayName(it)} guide`)}`) } : null,
      it.steamAppId ? { label: 'Steam store page', run: () => openStore(`https://store.steampowered.com/app/${it.steamAppId}`, 'steam', it.steamAppId) } : null,
    ].filter(Boolean);
    const sep = menu.querySelector('.sep');
    const mk = (i) => { const b = h('button', { class: 'menu-item', onclick: () => { document.querySelector('#menuRoot .menu')?.remove(); i.run(); } }, i.label); return b; };
    const frag = [h('div', { class: 'sep' }), ...extra.map(mk)];
    if (sep) sep.before(...frag); else menu.append(...frag);
    // Keep it on screen after growing.
    const r = menu.getBoundingClientRect();
    if (r.bottom > innerHeight - 8) menu.style.top = `${Math.max(8, innerHeight - r.height - 8)}px`;
  };

  // ===== Categories: play something random from a category =====
  const baseCatMenu = window.categoryMenu;
  window.categoryMenu = (id, pos) => {
    baseCatMenu(id, pos);
    const menu = document.querySelector('#menuRoot .menu');
    const c = S.cats.get(id);
    if (!menu || !c) return;
    const ids = new Set([id, ...(typeof descendants === 'function' ? descendants(id) : [])]);
    const games = S.lib.items.filter((it) => ids.has(it.categoryId) && !it.hidden && (it.installed || it.manual));
    const b = h('button', { class: 'menu-item', disabled: !games.length, onclick: () => { menu.remove(); const g = games[Math.floor(Math.random() * games.length)]; showToast(`Launching ${displayName(g)}`); launch(g.id); } }, `Play something random (${games.length})`);
    menu.prepend(b, h('div', { class: 'sep' }));
  };

  // ===== Toasts: hover keeps them, and they can be clicked =====
  const baseToast = window.showToast;
  window.showToast = (text, kind = 'info', onClick) => {
    // 0.35.0: a { label, run } action becomes a button on the toast (handled by the toast itself).
    if (onClick && typeof onClick === 'object') { baseToast(text, kind, onClick); return; }
    baseToast(text, kind);
    const t = [...document.querySelectorAll('#toasts .toast')].reverse().find((x) => x.dataset.text === text);
    if (!t || t.dataset.plus) return;
    t.dataset.plus = '1';
    const restart = () => { clearTimeout(t._t); t._t = setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 2200); };
    t.addEventListener('mouseenter', () => clearTimeout(t._t));
    t.addEventListener('mouseleave', restart);
    if (onClick) { t.classList.add('clickable'); t.addEventListener('click', () => { t.remove(); onClick(); }); }
  };

  // ===== Details: more stats, achievement filters, next and previous game =====
  const baseDetails = window.openDetails;
  window.openDetails = (id) => {
    baseDetails(id);
    const it = S.byId.get(id);
    const panel = document.querySelector('.details-modal');
    if (!it || !panel) return;
    PLUS.detailsId = id;
    const statsRow = panel.querySelector('.det-stats');
    // Where this game ranks among your most played.
    if (it.kind === 'game' && it.minutes) {
      const rank = S.lib.items.filter((x) => x.kind === 'game' && !x.hidden && (x.minutes || 0) > it.minutes).length + 1;
      const kicker = panel.querySelector('.det-kicker');
      if (kicker && rank <= 25) kicker.append(` · your #${rank} most played`);
    }
    // Sessions Crimson Vault saw: how many, the longest, and this week.
    api.sessions().then((list) => {
      const mine = (list || []).filter((x) => x.id === id);
      if (!mine.length || !statsRow || !statsRow.isConnected) return;
      const longest = Math.max(...mine.map((x) => x.e - x.s)) / 60000;
      const week = mine.filter((x) => x.e > Date.now() - 7 * 86400000).reduce((a, x) => a + (x.e - Math.max(x.s, Date.now() - 7 * 86400000)), 0) / 60000;
      const stat = (label, v) => h('div', { class: 'stat' }, h('div', { class: 'stat-v' }, v), h('div', { class: 'stat-l' }, label));
      statsRow.append(stat('Sessions', String(mine.length)), stat('Longest session', fmtHours(longest) || `${Math.round(longest)} min`), week >= 1 ? stat('This week', fmtHours(week) || `${Math.round(week)} min`) : null);
      if (mine.some((x) => x.console)) statsRow.append(stat('On Xbox', fmtHours(mine.filter((x) => x.console).reduce((a, x) => a + (x.e - x.s), 0) / 60000) || 'under an hour'));
    }).catch(() => {});
    // Achievement filter: all, unlocked, locked; newest unlocks first.
    const achBox = panel.querySelector('.ach');
    if (achBox) {
      const addFilter = () => {
        const list = achBox.querySelector('.ach-list');
        if (!list || achBox.querySelector('.ach-filter')) return;
        const rows = [...list.children];
        const draw = (mode) => {
          for (const r of rows) r.hidden = mode === 'got' ? !r.classList.contains('got') : mode === 'locked' ? r.classList.contains('got') : false;
          const sorted = mode === 'got' ? rows.slice().sort((a, b) => (Date.parse(b.querySelector('.ach-when').textContent) || 0) - (Date.parse(a.querySelector('.ach-when').textContent) || 0)) : rows;
          list.append(...sorted);
          seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
        };
        const got = rows.filter((r) => r.classList.contains('got')).length;
        const seg = h('div', { class: 'seg ach-filter' }, [['all', `All ${rows.length}`], ['got', `Unlocked ${got}`], ['locked', `Locked ${rows.length - got}`]].map(([m, n]) => h('button', { 'data-m': m, onclick: () => draw(m) }, n)));
        list.before(seg);
        draw('all');
      };
      new MutationObserver((_, ob) => { if (achBox.querySelector('.ach-list')) { addFilter(); ob.disconnect(); } }).observe(achBox, { childList: true });
    }
    // How play time is counted for this game (some games leave programs running in the background).
    const top = panel.querySelector('.det-info');
    if (top && it.kind === 'game' && it.installed) {
      const cur = (it.meta && it.meta.countMode) || 'auto';
      const seg = h('div', { class: 'seg det-count' }, [['auto', 'Automatic'], ['window', 'Only with its window open'], ['any', 'Any of its programs']].map(([k, n]) => h('button', { class: cur === k ? 'on' : '', onclick: (ev) => { api.updateItem(id, { countMode: k }); seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === ev.currentTarget)); showToast(k === 'any' ? 'Counts whenever any of its programs runs' : k === 'window' ? 'Counts only while its window is open' : 'Automatic: counts while its window is open'); } }, n)));
      top.append(h('div', { class: 'det-countrow' }, h('span', { class: 'help' }, 'Counts as playing:'), seg));
    }
    // Hint for the next and previous keys.
    if (top) top.append(h('div', { class: 'det-keys help' }, '[ and ] for the previous and next game · Enter to play'));
  };
  // [ and ] move to the previous and next game in the grid; Enter plays.
  document.addEventListener('keydown', (e) => {
    const panel = document.querySelector('.details-modal');
    if (!panel || isTyping() || e.ctrlKey || e.altKey) return;
    if (e.key === '[' || e.key === ']') {
      const ids = [...document.querySelectorAll('#grid .card')].map((c) => c.dataset.id);
      const i = ids.indexOf(PLUS.detailsId);
      if (i < 0 || ids.length < 2) return;
      e.preventDefault();
      const next = ids[(i + (e.key === ']' ? 1 : -1) + ids.length) % ids.length];
      const close = S.modals[S.modals.length - 1];
      if (close) close();
      setTimeout(() => window.openDetails(next), 20);
    } else if (e.key === 'Enter' && document.activeElement && !document.activeElement.closest('button, a, input')) {
      e.preventDefault();
      const close = S.modals[S.modals.length - 1]; if (close) close();
      launch(PLUS.detailsId);
    }
  });

  // ===== Cards: a tooltip with hours and when you last played =====
  document.addEventListener('mouseover', (e) => {
    const card = e.target.closest && e.target.closest('.card[data-id]');
    if (!card || card.dataset.tip === String(S.lib.items.length)) return;
    const it = S.byId.get(card.dataset.id);
    if (!it) return;
    card.title = [displayName(it), it.minutes ? `${fmtHours(it.minutes)} played` : 'Not played yet', it.lastPlayed ? `last played ${timeAgo(it.lastPlayed).toLowerCase()}` : null, notInstalled(it) ? 'not installed' : null].filter(Boolean).join(' · ');
    card.dataset.tip = String(S.lib.items.length);
  });
  // Middle click on a card plays it.
  document.addEventListener('auxclick', (e) => {
    const card = e.button === 1 && e.target.closest && e.target.closest('.card[data-id]');
    if (card) { e.preventDefault(); launch(card.dataset.id); }
  });

  // ===== Keyboard shortcuts =====
  document.addEventListener('keydown', (e) => {
    if (S.modals.length || isTyping() || document.querySelector('.game, .spin, .palette')) return;
    const id = typeof focusedCardId === 'function' ? focusedCardId() : null;
    // F2 renames, Delete hides, Ctrl+D favorites the focused card.
    if (id && e.key === 'F2') { e.preventDefault(); renameItem(id); return; }
    if (id && e.key === 'Delete') { e.preventDefault(); const it = S.byId.get(id); undoable(id, { hidden: true }, `${displayName(it)} hidden`); return; }
    if (id && e.ctrlKey && e.key.toLowerCase() === 'd') { e.preventDefault(); const it = S.byId.get(id); undoable(id, { favorite: !it.favorite }, it.favorite ? 'Removed from favorites' : 'Added to favorites'); return; }
    // Ctrl+1 to Ctrl+9 jump to the main pages.
    if (e.ctrlKey && !e.shiftKey && /^[1-9]$/.test(e.key)) { const p = PAGE_KEYS[Number(e.key) - 1]; if (p) { e.preventDefault(); setView({ type: p[0] }); } return; }
    // Ctrl+, opens Settings.
    if (e.ctrlKey && e.key === ',') { e.preventDefault(); openSettings(); return; }
    // Alt+Left goes back.
    if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); goBack(); return; }
    // ? shows every shortcut.
    if (e.key === '?') { e.preventDefault(); shortcutSheet(); }
  });
  // The mouse's back button goes back too.
  window.addEventListener('mouseup', (e) => { if (e.button === 3 && !S.modals.length) { e.preventDefault(); goBack(); } });
  // Ctrl and + / - / 0 zoom the whole app, and it is remembered.
  const applyZoom = (z) => { z = Math.max(0.6, Math.min(1.6, Math.round(z * 10) / 10)); prefs.set('uiZoom', z); if (api.setZoom) api.setZoom(z); return z; };
  if (api.setZoom && prefs.get('uiZoom', 1) !== 1) api.setZoom(prefs.get('uiZoom', 1));
  document.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || e.altKey) return;
    if (e.key === '=' || e.key === '+') { e.preventDefault(); showToast(`Zoom ${Math.round(applyZoom(prefs.get('uiZoom', 1) + 0.1) * 100)}%`); }
    else if (e.key === '-') { e.preventDefault(); showToast(`Zoom ${Math.round(applyZoom(prefs.get('uiZoom', 1) - 0.1) * 100)}%`); }
    else if (e.key === '0') { e.preventDefault(); applyZoom(1); showToast('Zoom 100%'); }
  });

  // ===== The window title follows the page =====
  const baseSetView = window.setView;
  window.setView = (v, ...rest) => {
    const r = baseSetView(v, ...rest);
    try { document.title = `${typeof viewTitle === 'function' ? viewTitle() : ''} · Crimson Vault`.replace(/^ · /, ''); } catch {}
    return r;
  };

  // ===== Home: today's play time, a clock you can switch, favorites first =====
  const baseHub = window.renderHub;
  window.renderHub = (...a) => {
    const r = baseHub(...a);
    const head = document.querySelector('#hubView .hub-greet, #hubView .hub-top');
    const clock = document.getElementById('hubClock');
    if (clock && !clock.dataset.plus) {
      clock.dataset.plus = '1';
      clock.title = 'Click to switch 12 and 24 hour time';
      clock.style.cursor = 'pointer';
      clock.addEventListener('click', () => { prefs.set('clock24', !prefs.get('clock24', false)); clock.textContent = plusClock(); });
      clock.textContent = plusClock();
    }
    if (head && !head.querySelector('.hub-today')) {
      api.sessions().then((list) => {
        const from = new Date(); from.setHours(0, 0, 0, 0);
        const m = (list || []).filter((x) => x.e > from.getTime()).reduce((a, x) => a + (x.e - Math.max(x.s, from.getTime())), 0) / 60000;
        const sub = document.querySelector('#hubView .hub-date, #hubView .hub-sub');
        if (m >= 1 && sub && !sub.querySelector('.hub-today')) sub.append(h('span', { class: 'hub-today' }, ` · ${fmtHours(m) || `${Math.round(m)} min`} played today`));
      }).catch(() => {});
    }
    return r;
  };
  setInterval(() => { const c = document.getElementById('hubClock'); if (c && c.dataset.plus) c.textContent = plusClock(); }, 15000);

  // ===== Friends on Home: favorites first, and how many more are online =====
  const baseSide = window.hubSide;
  if (baseSide) window.hubSide = (online, playing) => {
    const favs = new Set(prefs.get('favFriends', []));
    const byFav = (a, b) => (favs.has(friendKey(b)) - favs.has(friendKey(a)));
    const el = baseSide(online.slice().sort(byFav), playing.slice().sort(byFav));
    const total = new Set([...playing, ...online]).size;
    const head = el.querySelector('.hub-friends .count');
    if (head && total > 5) head.textContent = `${online.length} online · ${total - 5} more`;
    return el;
  };

  // ===== Palette (Ctrl+K): your anime and every Settings section too =====
  window.plusPalActions = () => [
    { label: 'Keyboard shortcuts', hint: '?', ic: 'keyboard', run: () => shortcutSheet() },
    ...['Connections', 'Look', 'App', 'Alerts', 'Phone remote', 'Quality of life', 'Health'].map((sec) => ({ label: `Settings: ${sec}`, hint: 'Settings', ic: 'gear', run: () => { openSettings(); setTimeout(() => { const l = [...document.querySelectorAll('#settingsView .section-label')].find((x) => x.textContent.trim().toLowerCase() === sec.toLowerCase()); if (l) l.scrollIntoView({ block: 'start' }); }, 120); } })),
    ...((S.anime && S.anime.entries) || []).filter((e) => e.status === 'CURRENT' || e.status === 'PLANNING').slice(0, 60).map((e) => ({ label: e.title, hint: `Anime · ${e.status === 'CURRENT' ? 'Watching' : 'Planned'}`, ic: 'tv', run: () => openAnimeDetails(e) })),
  ];

  // ===== News: read posts dim, and the header counts the unread =====
  const read = () => new Set(prefs.get('newsRead', []));
  const baseNewsCard = window.newsCard;
  window.newsCard = (n) => {
    const el = baseNewsCard(n);
    if (read().has(n.url)) el.classList.add('read');
    return el;
  };
  const baseOpenNews = window.openNews;
  window.openNews = (n) => {
    const r = read(); r.add(n.url); prefs.set('newsRead', [...r].slice(-400));
    document.querySelectorAll('.news-card').forEach((c) => { if (c.querySelector('.news-title') && c.querySelector('.news-title').textContent === n.title) c.classList.add('read'); });
    return baseOpenNews(n);
  };

  // ===== Free games: mark one as claimed so it stops showing =====
  const baseFree = window.freeCard;
  window.freeCard = (f) => {
    const claimed = new Set(prefs.get('freeClaimed', []));
    const el = baseFree(f);
    if (claimed.has(f.url)) { el.hidden = true; return el; }
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openMenu([
        { label: 'Open store page', run: () => openStore(f.url, f.store) },
        { label: 'I claimed it, hide it', run: () => { const c = new Set(prefs.get('freeClaimed', [])); c.add(f.url); prefs.set('freeClaimed', [...c].slice(-300)); el.hidden = true; showToast(`${f.title} hidden`); } },
        { label: 'Copy link', run: () => copyText(f.url, 'Link copied') },
      ], { x: e.clientX, y: e.clientY });
    });
    el.title = `${f.title} · right click to mark as claimed`;
    return el;
  };
  // Wishlist deals: right click to copy the link or open in the browser.
  document.addEventListener('contextmenu', (e) => {
    const w = e.target.closest && e.target.closest('.wish');
    if (!w) return;
    e.preventDefault();
    const name = w.querySelector('.wish-name, .wish-title, b');
    openMenu([
      { label: 'Open', run: () => w.click() },
      { label: 'Search price history', run: () => api.openExternal(`https://isthereanydeal.com/search/?q=${encodeURIComponent(name ? name.textContent : '')}`) },
    ], { x: e.clientX, y: e.clientY });
  });

  // ===== Statistics: streak, longest session, platforms, Xbox and anime, export =====
  const baseStats = window.renderStats;
  window.renderStats = async (...a) => {
    await baseStats(...a);
    const box = $('#statsView');
    if (!box || box.querySelector('.st-plus')) return;
    const sessions = (await api.sessions().catch(() => [])) || [];
    const DAY = 86400000;
    const dayOf = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const days = new Set(sessions.map((x) => dayOf(x.s)));
    let streak = 0;
    for (let d = dayOf(Date.now()); days.has(d) || (streak === 0 && d === dayOf(Date.now())); d -= DAY) { if (days.has(d)) streak++; else if (streak === 0) continue; else break; if (streak > 3650) break; }
    let best = 0, run = 0, prev = 0;
    for (const d of [...days].sort((x, y) => x - y)) { run = prev && d - prev <= DAY * 1.5 ? run + 1 : 1; best = Math.max(best, run); prev = d; }
    const longest = sessions.reduce((m, x) => (x.e - x.s > m.e - m.s ? x : m), { s: 0, e: 0 });
    const lg = longest.e ? S.byId.get(longest.id) : null;
    const consoleMin = sessions.filter((x) => x.console).reduce((t, x) => t + (x.e - x.s), 0) / 60000;
    const animeMin = ((S.anime && S.anime.entries) || []).reduce((t, e) => t + ((e.progress || 0) + (e.repeat || 0) * (e.episodes || 0)) * (e.duration || 24), 0);
    const tile = (label, value, sub, go) => h(go ? 'button' : 'div', { class: 'st-tile', onclick: go || null }, h('div', { class: 'st-v' }, value), h('div', { class: 'st-l' }, label), sub ? h('div', { class: 'st-s' }, sub) : null);
    const exportBtn = h('button', { class: 'btn', onclick: () => exportSessions(sessions) }, icon('download'), 'Export play history');
    box.append(h('div', { class: 'st-plus' },
      h('div', { class: 'st-tiles' },
        tile('Play streak', `${streak} ${streak === 1 ? 'day' : 'days'}`, best > 1 ? `best ${best} days in a row` : 'days in a row with play'),
        tile('Longest session', longest.e ? fmtHours((longest.e - longest.s) / 60000) || `${Math.round((longest.e - longest.s) / 60000)} min` : '-', lg ? `${displayName(lg)} · ${new Date(longest.s).toLocaleDateString()}` : 'tracked from now on', lg ? () => openDetails(lg.id) : null),
        consoleMin >= 1 ? tile('On Xbox', fmtHours(consoleMin) || `${Math.round(consoleMin)} min`, 'console and remote play', () => setView({ type: 'remoteplay' })) : null,
        animeMin ? tile('Anime watched', `${Math.round(animeMin / 60).toLocaleString()} hrs`, `${animeIn('completed').length} shows completed`, () => setView({ type: 'anime' })) : null),
      h('div', { class: 'row', style: { justifyContent: 'flex-end', marginTop: '6px' } }, exportBtn)));
  };

  // ===== Friends: sort, last seen, collapsible offline, Steam messages, games in common =====
  const baseFriends = window.renderFriendsPage;
  window.renderFriendsPage = (force) => {
    baseFriends(force);
    const box = $('#friendsView');
    if (!box || box.querySelector('.fr-sortbar') || !S.friends.configured) return;
    const tools = box.querySelector('.fr-tools');
    if (tools) {
      const sort = prefs.get('friendSort', 'name');
      tools.append(h('div', { class: 'seg fr-sortbar' }, [['name', 'A to Z'], ['recent', 'Just started']].map(([k, n]) => h('button', { class: sort === k ? 'on' : '', onclick: () => { prefs.set('friendSort', k); renderFriendsPage(true); } }, n))));
      if (sort === 'recent') for (const grid of box.querySelectorAll('.friends-grid2')) {
        const cards = [...grid.children];
        const since = (c) => { const p = (S.friends.people || []).find((x) => x.name === (c.querySelector('.fc-name span') || {}).textContent); return p && typeof friendSince === 'function' ? friendSince(p) : 0; };
        cards.sort((a, b) => since(b) - since(a)).forEach((c) => grid.append(c));
      }
    }
    // Offline friends fold away (remembered).
    const offTitle = [...box.querySelectorAll('.section-title')].find((t) => /^Offline/.test(t.textContent));
    if (offTitle) {
      const grid = offTitle.nextElementSibling;
      const folded = prefs.get('friendsOfflineFolded', false);
      if (grid) grid.hidden = folded;
      offTitle.classList.add('foldable');
      offTitle.prepend(h('span', { class: 'fold-ic' + (folded ? '' : ' open') }, icon('chevronRight')));
      offTitle.addEventListener('click', () => { prefs.set('friendsOfflineFolded', !prefs.get('friendsOfflineFolded', false)); renderFriendsPage(true); });
      // What offline friends were last seen playing.
      if (grid) for (const card of grid.querySelectorAll('.fcard')) {
        const name = (card.querySelector('.fc-name span') || {}).textContent;
        const p = (S.friends.people || []).find((x) => x.name === name);
        const last = p && historyOf(p)[0];
        const st = card.querySelector('.fc-text');
        if (last && st && /offline/i.test(st.textContent)) st.textContent = `Played ${last.game} ${timeAgo(last.last || last.at).toLowerCase()}`;
      }
    }
  };
  const baseProfile = window.openFriendProfile;
  window.openFriendProfile = (p) => {
    baseProfile(p);
    const body = document.querySelector('.fp-modal .fp');
    if (!body) return;
    // Message a Steam friend straight from here.
    const steam = (p.accounts || []).find((a) => a.platform === 'steam' && /^steam:\d+$/.test(a.key));
    const accs = body.querySelector('.fp-accs');
    if (steam && accs) accs.append(h('button', { class: 'btn', onclick: () => api.openUrl(`steam://friends/message/${steam.key.split(':')[1]}`) }, icon('chat'), 'Message on Steam'));
    // Games you both have, with covers.
    const seen = [...new Map(historyOf(p).map((x) => [norm(x.game), gameFromActivity(x.game)]).filter(([, it]) => it)).values()];
    if (seen.length) {
      const help = [...body.querySelectorAll('.help')].find((x) => /You both have/.test(x.textContent));
      const row = h('div', { class: 'fp-common' }, seen.slice(0, 8).map((it) => h('button', { class: 'fp-common-it', title: displayName(it), onclick: () => { const c = S.modals[S.modals.length - 1]; if (c) c(); setTimeout(() => openDetails(it.id), 30); } }, artFor(it))));
      if (help) help.replaceWith(h('h3', { class: 'section-title' }, `Games you both have · ${seen.length}`), row);
      else body.append(h('h3', { class: 'section-title' }, `Games you both have · ${seen.length}`), row);
    }
  };

  // ===== Guide: your next anime episode on the guide's home tab =====
  const baseGuideHome = window.guideHome;
  if (baseGuideHome) window.guideHome = (...a) => {
    const el = baseGuideHome(...a);
    const w = S.anime && S.anime.configured ? animeIn('watching').filter((e) => e.next && e.next.at > Date.now()).sort((x, y) => x.next.at - y.next.at)[0] : null;
    const row = w ? h('button', { class: 'gd-row gd-anime', onclick: () => { if (typeof closeGuide === 'function') closeGuide(); setView({ type: 'anime' }); setTimeout(() => openAnimeDetails(w), 80); } }, icon('tv'), h('span', {}, h('b', {}, w.title), h('small', {}, `Episode ${w.next.episode} in ${untilText(w.next.at)}`))) : null;
    if (row && Array.isArray(el)) el.splice(el.length - 1, 0, h('div', { class: 'gd-sec', style: '--d:1' }, h('div', { class: 'gd-label' }, 'Next episode'), row));
    return el;
  };

  // ===== App commands from the tray and alerts =====
  if (api.onCommand) api.onCommand((c) => { if (c === 'anime') setView({ type: 'anime' }); });

  // ===== Settings: back up and restore, highlight matches, remember the section =====
  const baseSettingsPage = window.showSettingsPage;
  window.showSettingsPage = (o) => {
    baseSettingsPage(o);
    const box = $('#settingsView');
    const search = box && box.querySelector('.set-search');
    if (search && !search.dataset.plus) {
      search.dataset.plus = '1';
      search.addEventListener('input', () => {
        const q = search.value.trim().toLowerCase();
        box.querySelectorAll('.field label, .field .toggle-row b, .field .tr-text b').forEach((el) => el.classList.toggle('set-hit', !!q && el.textContent.toLowerCase().includes(q)));
      });
    }
    // Back to the section you were reading last time.
    const last = prefs.get('settingsSection', '');
    if (last) setTimeout(() => { const l = [...box.querySelectorAll('.section-label')].find((x) => x.textContent === last); if (l && S.view.type === 'settings') l.scrollIntoView({ block: 'start' }); }, 60);
    const content = $('#content');
    const remember = () => { if (S.view.type !== 'settings') return; const on = box.querySelector('.set-nav-btn.on span'); if (on) prefs.set('settingsSection', on.textContent); };
    content.removeEventListener('scroll', PLUS.rememberSec || (() => {}));
    PLUS.rememberSec = remember;
    content.addEventListener('scroll', remember, { passive: true });
  };

  // ===== Reduce motion (Settings, Look) =====
  document.body.classList.toggle('calm', prefs.get('reduceMotion', false));

  // ===== What's new, once after each update =====
  setTimeout(() => {
    const v = S.version;
    if (!v) return;
    const seen = prefs.get('seenVersion', '');
    if (seen && seen !== v && WHATS_NEW[v]) whatsNew(v, seen);
    prefs.set('seenVersion', v);
  }, 2500);
});

// ---------- the clock ----------
function plusClock() { return new Date().toLocaleTimeString([], prefs.get('clock24', false) ? { hour: '2-digit', minute: '2-digit', hour12: false } : { hour: 'numeric', minute: '2-digit' }); }

// ---------- keyboard shortcut sheet ----------
function shortcutSheet() {
  const rows = [
    ['Everywhere', [['Ctrl+K', 'find anything'], ['Ctrl+F or /', 'search'], ['G', 'open the guide'], ['Ctrl+Alt+G', 'the guide from anywhere, even minimized'], ['Ctrl+1 to 9', 'Home, Library, Deals, Stats, Social, Anime, Arcade, Surprise me, Remote Play'], ['Ctrl+,', 'Settings'], ['Alt+Left or mouse back', 'go back'], ['Ctrl + / - / 0', 'zoom in, out, reset'], ['F11', 'full screen'], ['F5', 'scan launchers'], ['Ctrl+Z', 'undo the last change'], ['?', 'this list']]],
    ['A game card', [['Enter', 'details'], ['Middle click', 'play'], ['F2', 'rename'], ['Ctrl+D', 'favorite'], ['Delete', 'hide (with undo)'], ['Shift or Ctrl click', 'select several']]],
    ['Game details', [['Enter', 'play'], ['[ and ]', 'previous and next game'], ['Esc', 'close']]],
    ['Anime', [['/', 'search'], ['+ and -', 'one episode more or less (signed in)'], ['W', 'watch on your first site']]],
    ['Arcade', [['Esc or P', 'pause'], ['Switching windows', 'pauses the game']]],
  ];
  openModal({
    title: 'Keyboard shortcuts',
    cls: 'keys-modal',
    body: h('div', { class: 'keys-grid' }, rows.map(([title, list]) => h('div', { class: 'keys-sec' }, h('h3', { class: 'section-title' }, title), list.map(([k, d]) => h('div', { class: 'keys-row' }, h('span', { class: 'keys-k' }, k.split(' or ').map((x, i) => [i ? ' or ' : '', h('kbd', {}, x)]).flat()), h('span', {}, d)))))),
    actions: [{ label: 'Close', primary: true }],
  });
}

// ---------- play history as a spreadsheet file ----------
function exportSessions(sessions) {
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [['Game', 'Started', 'Ended', 'Minutes', 'Where'].map(esc).join(',')];
  for (const x of sessions.slice().sort((a, b) => a.s - b.s)) {
    const it = S.byId.get(x.id);
    rows.push([it ? displayName(it) : x.id, new Date(x.s).toLocaleString(), new Date(x.e).toLocaleString(), Math.round((x.e - x.s) / 60000), x.console ? 'Xbox' : 'PC'].map(esc).join(','));
  }
  const blob = new Blob([`﻿${rows.join('\r\n')}`], { type: 'text/csv' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `crimson-vault-play-history-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  showToast(`Exported ${sessions.length} sessions`);
}

// ---------- back up and restore your settings ----------
async function exportBackup() {
  const local = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); local[k] = localStorage.getItem(k); }
  const data = { app: 'Crimson Vault', version: S.version, at: new Date().toISOString(), settings: await api.backupSettings(), prefs: local };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `crimson-vault-backup-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  showToast('Backup saved (no passwords or sign ins are in it)');
}
function importBackup() {
  const input = h('input', { type: 'file', accept: '.json,application/json' });
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0];
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch { showToast('That file is not a Crimson Vault backup', 'error'); return; }
    if (!data || data.app !== 'Crimson Vault') { showToast('That file is not a Crimson Vault backup', 'error'); return; }
    if (!(await confirmBox('Restore this backup?', `From ${new Date(data.at).toLocaleString()}. Your settings and page preferences are replaced. Your library and sign ins are not touched.`, 'Restore'))) return;
    if (data.prefs) for (const [k, v] of Object.entries(data.prefs)) { try { localStorage.setItem(k, v); } catch {} }
    if (data.settings) await api.restoreSettings(data.settings);
    showToast('Restored. Reloading…');
    setTimeout(() => location.reload(), 900);
  });
  input.click();
}

// ---------- what's new ----------
const WHATS_NEW = {
  '0.39.0': ['Phone remote: the tab row is now one button at the top. Tap it for a grid of every page with live details (the game you are playing, the song on, episodes airing today), or swipe left and right to change pages', 'Arcade on the phone: swipe controls. Swipe to move, keep your finger down to keep going and slide to turn, tap for A (which rotates in Blocks), with B, X, Y, Back and Menu below. Buttons switches to the D pad layout, and the phone remembers your pick', 'The phone remote uses your accent color from the app', 'The phone shows the page you are on in its tab title, and covers load as you scroll', 'Escape closes an open filter panel on the Anime and Manga pages'],
  '0.38.0': ['Phone remote: an Anime tab with your AniList list (watching, plan to watch, paused, completed), next episodes, search, +1 and -1 episodes, and Watch on PC or on the phone', 'Roll an anime and Roll a game on the phone, or Spin on the PC for the big reel on your screen'],
  '0.37.1': ['Phone remote: fixed Music & sound taking over the whole screen and freezing the page (since 0.34.0)', 'Phone remote sliders: touch anywhere on the bar and drag; the page no longer redraws under your finger'],
  '0.37.0': ['Two monitors (Settings, Two monitors): Crimson Vault arranges your screens. Discord and other apps you pick open on the monitor and part of it you choose, the Vault stays where you want it, and a second Vault screen fills the rest with your Discord call, friends, alerts and what is playing', 'A picture of your monitors shows what goes where; Arrange now puts everything in place'],
  '0.36.0': ['Anime and Manga: one clean search bar with Genres, Tags, Format or Type, Year and Sort buttons. Include a genre or tag with one click, leave it out with two; what is on shows as chips you can remove', 'Anime: the genre and tag rows and the stats strip are gone, and Surprise me is a button', 'Manga: Go to site and Add series are buttons, so the page starts with your list', 'Statistics is split into Overview, Games, Anime and Music tabs'],
  '0.35.1': ['Arcade Random game never picks the game you just played', 'Ctrl+Shift+S syncs with your other PCs right away'],
  '0.35.0': ['52 improvements: the manga reader remembers your page and zoom, can mute, copy the link and zoom from its bar; Statistics days open with everything you did; toasts get buttons; library backups you can restore from Settings', 'The phone remote: refresh, a lost connection banner that reconnects by itself, a search clear button, your last tab, a scroll strip on the trackpad, reverse scroll, a random Arcade game and gentle haptics', 'Plus Arcade sorting and a random game, a streak on Home, Store search when the library has no match, finding changes in What\'s new, and more'],
  '0.34.0': ['Play the Arcade from your phone: the phone remote has an Arcade tab; pick a game and it opens on your PC, with your phone as the controller (D pad, A, B, X, Y, Back and Menu)', 'Hold a direction to keep moving, slide your finger between buttons like a real pad, and the phone buzzes on each press'],
  '0.33.0': ['Sync between your PCs (Settings, Sync): pair your laptop once with a code, and your history and statistics, music, anime and manga, favorites, names, notes, ratings, categories and preferences stay in step over your home network or Tailscale', 'Sign ins, keys and install folders never leave the PC', 'Statistics adds up every PC without counting anything twice', 'One time transfer by file for a PC that cannot reach this one', 'A sync light in the top bar shows when your PCs last synced'],
  '0.32.5': ['Anime page: every genre and tag in the tab you are on, with how many shows have it. Click one (like Isekai) to see only those, click again or Clear filter to go back', 'The search box finds tags too'],
  '0.32.4': ['Themes now reach the guide too, in the app and over games: Tiles is a squared frosted slab, Wave a pane of blue glass, Fusion lets your last game glow through, and Blueprint is a drawing sheet with corner marks', 'Changing the theme or accent in the app updates the guide over games right away'],
  '0.32.3': ['Fixed: the manga reader (and the Xbox Remote Play stream) sat off to one side when the app was zoomed in or out', 'The reader page now fills its whole panel, edge to edge'],
  '0.32.2': ['Five themes: Classic, Tiles, Wave, Fusion and Blueprint, in Settings, Look and in the guide', 'New accent colors: Emerald, Violet, Azure, Pink and Gold', 'The manga reader is a panel on the right of the window (a quarter of it; drag the edge to resize) that stays while you use the rest of the app', 'Go to: open any reading site straight away, and a switch for sites that update AniList themselves', "What's new lists every release, newest first, with full notes from GitHub, and marks the ones you skipped"],
  '0.32.1': ['Manga opens inside the main window now, on the Manga page, with a reader bar: back, forward, reload, the chapter you are on, mark it read, full screen, open in your browser or pop it out', 'Go back to your list and the page stays open: Continue reading takes you right back', 'Prefer a separate window or your browser? Choose under Reading sites, Read opens'],
  '0.32.0': ['A Manga page for manga, manhwa and manhua, from your AniList list, with filters by type, genre and tag', 'Read opens the series on an official reader (WEBTOON, MANGA Plus, VIZ and more), or on your own link, in a reader window that saves your chapter to AniList', 'Your reading list on the phone remote: read on the PC or the phone, and move chapters', 'Reading time in Statistics'],
  '0.31.0': ['Statistics: hover any day for its date and time played, watched and listened', 'A year calendar, a daily chart for 7, 30 or 90 days, streaks, records, when you play and your average week', 'Anime in Statistics: hours, episodes, your shows with genres and tags, and sorting and filtering by them (like Isekai)', 'Your settings, sign ins and key binds now survive updates: backups, a preferences mirror and a saved sign in key put them back if an update loses them'],
  '0.30.4': ['Lyrics stay in time: they follow the exact song position instead of a rounded one, so lines no longer lag up to a second', 'Lyrics match the right song: title, artist and length are all checked, covers, karaoke and live versions are skipped, and songs with several artists or "(feat. ...)" are found more often'],
  '0.30.3': ['Ubisoft hours: a failed read now waits a day before trying again (it used to retry on every library rescan), and a Ubisoft sign out stops it until you sign in again'],
  '0.30.2': ['Discord works out of the box: games, music and anime now have built in Application IDs, so there is nothing to paste. Your own ID in Settings still takes over if you set one'],
  '0.30.1': ['Phone remote: song covers now show for every song, including ones whose cover Crimson Vault looks up because the player gives none'],
  '0.30.0': ['Phone remote: a Mouse tab with a trackpad (tap to click, two fingers to scroll or right click, hold then drag to select) and a keyboard that types on your PC, plus keys like Enter, Esc, arrows, Alt+Tab, Copy and Paste', 'Off by default: turn on Mouse and keyboard under Phone remote in Settings'],
  '0.29.0': ['Phone remote: the Music tab is now Music & sound, with a slider and mute for every SteelSeries Sonar channel, chat mix, and Windows volume up, down and mute'],
  '0.28.0': ['Phone remote: a Music tab with the cover, progress, play, pause, next and previous, plus a mini player with skip on the Library tab', 'Phone remote away from home: turn on Tailscale in Settings to use it on mobile data, with its own QR code'],
  '0.27.0': ['Settings: Save and Undo changes stay pinned to the bottom of the window, and the bar lights up the moment you change something', 'Alerts: the count and Clear stay pinned at the top of the list'],
  '0.26.0': ['Anime you watch on your sites in a browser shows on Discord as Watching: the show, the episode (of how many), its AniList cover and a View on AniList button', 'The last 3 episodes you watched are saved', 'Music on Discord says which play of the song this is, how many songs from the album you have heard, and your plays of the artist', 'Games on Discord show hours played and your session count this week', 'With nothing going on, your status rotates through what you watched, your song on repeat this month and your last game'],
  '0.25.0': ['Capture card: a Sharpen slider that crisps up soft capture card edges on your graphics card, with no added delay', 'Pixel exact (N) shows every capture pixel on one screen pixel, even with Windows display scaling', 'A 1080p 30 option, which some cards send uncompressed and sharper', 'The capture picture is never rescaled before it reaches the screen'],
  '0.24.0': ['Capture card: play a console through your USB HDMI capture card from the Xbox Remote Play page, in its own window with sound, almost no delay, and full screen', 'Picks the capture card and its sound by itself, with 1080p 60 up to 4K 60', 'Capture card time counts on the Stats page with Remote Play'],
  '0.23.0': ['Xbox Remote Play now counts on the Stats page: total streamed, this week, longest session, the last 14 days, and the games you streamed most'],
  '0.22.1': ['Store pictures show for every game: newer Steam games keep theirs at different addresses, and the Store now uses the ones Steam gives', 'A Store tile on the home screen', 'Steam Deck and other hardware no longer show up in the game rows'],
  '0.22.0': ['New Store page in the sidebar: browse what is on sale, top sellers, new releases and coming soon, or search any game on Steam', 'Open any game to see its Steam price next to the lowest official store and keyshop prices, with Loaded, Instant Gaming and All offers buttons', 'Games you already own are marked Owned and open your copy'],
  '0.21.0': ['Game pages show where to buy: the lowest official store and keyshop prices from GG.deals, with lowest ever prices', 'Loaded and Instant Gaming buttons on every game page open that store\'s search', 'Add a free GG.deals key in Settings, Connections to turn prices on'],
  '0.20.0': ['The guide refit: smoked glass with a crimson light along its edge, calmer cards, a live equalizer on the song, pulsing rings on whoever is talking, and clean focus outlines for the controller', 'Songs on repeat now count every play, not just the first', 'Pairs with cards jump to the exact Settings section and flash it', 'Speaking rings in the call card can no longer stick', 'Old release notes moved to CHANGELOG.md so the README front page is short', 'Leftover settings from the removed Discord tab are cleaned up'],
  '0.19.1': ['Fixed Connect voice failing with a redirect_uri error. Add http://127.0.0.1 under OAuth2, Redirects in your Discord application, save, and press Connect voice again.'],
  '0.19.0': ['The Discord tab is gone; it was a whole second copy of Discord eating memory', 'In its place: your voice call on the guide Home, read from the Discord desktop app. Who is in it, a green ring around whoever is talking, and Mute, Deafen and Leave buttons that work, even from the overlay in a game', 'Set up once in Settings, Connections: paste the client secret and press Connect voice, then click Allow inside Discord'],
  '0.18.7': ['The guide only shows downloads that are actually moving; paused, queued and abandoned installs no longer sit there', 'Friend profiles open over the guide instead of closing it (this also fixes the overlay losing the profile)', 'Launchers page: a Pairs with section for Sonar, music, Discord, AniList, Xbox console, the phone remote and lyrics', 'Alerts: dismiss one alert with its x, and Clear follows the filter you picked', 'Settings: matches are highlighted and counted, the section list narrows while you search, Enter jumps to the first match, and Ctrl+F searches settings while you are there'],
  '0.18.6': ['Fixed: the full screen music view froze on the song it opened with. Title, cover, colors and lyrics now follow every song change.'],
  '0.18.5': ['Music on Discord like Spotify: the song, album art and a progress bar show as Listening, separately from the game you are playing', 'Your music on the Stats page: top artists and songs, play counts and time listening, kept on this PC only', 'Discord presence for the Arcade, Xbox console play, Remote Play streaming, Surprise me rolls and the page you are browsing', 'Guide: roll a game or an anime from Home, an On Xbox card, click the music bar to seek, alert filters, live clock, and it remembers your last tab', 'Quick settings: lyrics and Discord toggles'],
  '0.18.4': ['Lyrics are now opt in: off by default, and the app explains where they come from (LRCLIB) before turning them on', 'Keys, tokens and sign ins in library.json are now encrypted with your Windows account', 'The app exe is hardened: no code injection through Node flags, cookies encrypted, app only loads its own code', 'New PRIVACY.md and TERMS.md explain exactly what the app reads, stores and sends', 'The project is now MIT licensed'],
  '0.18.3': ['The guide opens from your controller anywhere: the Xbox button, or View + Menu together', 'The controller works in the guide overlay even without focus', 'Fixed the guide overlay closing the instant it opened', 'Open the guide from the tray icon too', 'A warning if another app already owns the guide shortcut'],
  '0.18.2': ['The guide has a Sound tab: every Sonar channel, mute, chat mix and Classic or Streamer mode', 'Ctrl+Alt+G opens the guide over anything, even with Crimson Vault minimized or in the tray (change it in Settings)'],
  '0.17.0': ['Watch sites for anime: your own list of sites, exact pages when AniList knows them, searches otherwise', 'Keyboard shortcuts everywhere (press ? to see them)', 'Zoom with Ctrl and + or -', 'Statistics: play streak, longest session, Xbox and anime hours, export to a spreadsheet', 'Friends: sort by who just started, Steam messages, games you both have', 'Arcade: auto pause, hints, Vault Words hard mode and Copy result', 'Back up and restore your settings', 'And dozens of smaller fixes and touches'],
};
// 0.32.2: What's new is a scrollable list of every release, newest first. Releases you have not seen
// yet are marked, so a skipped update is not missed. Full notes come from GitHub (the README and
// CHANGELOG.md); without a connection, the short notes built into the app are shown.
const semver = (v) => String(v || '0.0.0').split('.').map((n) => Number(n) || 0);
const newerThan = (a, b) => { const x = semver(a), y = semver(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
function mdLite(text) {
  // Just what the release notes use: headings in bold, bullet lists, **bold** and `code`.
  const inline = (t) => {
    const out = [];
    const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\([^)]+\)/g;
    let last = 0, m;
    while ((m = re.exec(t))) { if (m.index > last) out.push(t.slice(last, m.index)); out.push(m[1] ? h('b', {}, m[1]) : m[2] ? h('code', {}, m[2]) : m[3]); last = re.lastIndex; }
    if (last < t.length) out.push(t.slice(last));
    return out;
  };
  const blocks = [];
  let list = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { list = null; continue; }
    const li = /^[-*]\s+(.*)/.exec(line) || /^\d+\.\s+(.*)/.exec(line);
    if (li) { if (!list) { list = h('ul', {}); blocks.push(list); } list.append(h('li', {}, inline(li[1]))); continue; }
    list = null;
    if (/^#{3,}\s/.test(line)) blocks.push(h('h4', {}, inline(line.replace(/^#+\s*/, ''))));
    else if (/^\*\*[^*]+\*\*$/.test(line)) blocks.push(h('h4', {}, line.replace(/\*\*/g, '')));
    else blocks.push(h('p', {}, inline(line)));
  }
  return blocks;
}
function whatsNew(v, seen) {
  const local = Object.keys(WHATS_NEW).sort((a, b) => newerThan(b, a)).map((k) => ({ v: k, title: '', items: WHATS_NEW[k] }));
  const list = h('div', { class: 'wn-list' });
  const status = h('div', { class: 'help wn-status' }, h('span', { class: 'spinner' }), 'Loading the full notes from GitHub');
  const card = (r, i) => {
    const unseen = !!seen && newerThan(r.v, seen) > 0 && newerThan(r.v, v) <= 0;
    const el = h('details', { class: 'wn-rel' + (unseen ? ' unseen' : '') + (r.v === v ? ' current' : ''), open: i === 0 || unseen },
      h('summary', {}, h('b', {}, r.v), r.title ? h('span', {}, r.title) : null, r.v === v ? h('i', { class: 'wn-tag' }, 'This version') : unseen ? h('i', { class: 'wn-tag new' }, 'New to you') : null),
      h('div', { class: 'wn-body' }, r.body ? mdLite(r.body) : h('ul', {}, (r.items || []).map((t) => h('li', {}, t)))));
    return el;
  };
  const draw = (rels) => { list.replaceChildren(...rels.filter((r) => newerThan(r.v, v) <= 0).map(card)); };
  draw(local);
  const missed = seen ? local.filter((r) => newerThan(r.v, seen) > 0 && newerThan(r.v, v) <= 0).length : 0;
  openModal({
    title: `What's new in ${v}`,
    cls: 'wn-modal',
    body: h('div', {}, (() => {
      // 0.35.0: find a change in any release.
      const f = h('input', { class: 'text-input wn-find', type: 'search', placeholder: 'Find a change, like lyrics or Sync', spellcheck: 'false' });
      f.addEventListener('keydown', (e) => e.stopPropagation());
      f.addEventListener('input', () => { const q = f.value.trim().toLowerCase(); for (const c of list.children) { const hit = !q || c.textContent.toLowerCase().includes(q); c.hidden = !hit; if (q && hit) c.open = true; } });
      return f;
    })(), missed > 1 ? h('div', { class: 'wn-missed' }, `You skipped ${missed - 1} ${missed - 1 === 1 ? 'update' : 'updates'} since you last opened Crimson Vault. They are marked below.`) : null, status, list),
    actions: [{ label: 'Open on GitHub', left: true, run: () => { api.openExternal('https://github.com/Cade4537/library-app/blob/main/CHANGELOG.md'); return false; } }, { label: 'Nice', primary: true }],
  });
  if (!api.changelog) { status.remove(); return; }
  api.changelog().then((r) => {
    if (!list.isConnected) return;
    if (!r || !r.ok || !r.releases.length) { status.replaceChildren('Showing the short notes. Connect to the internet for the full ones.'); return; }
    status.remove();
    // Full notes where GitHub has them, the short built in notes for anything older.
    const byV = new Map(r.releases.map((x) => [x.v, x]));
    const merged = [...r.releases, ...local.filter((x) => !byV.has(x.v))].sort((a, b) => newerThan(b.v, a.v));
    draw(merged);
  }).catch(() => status.replaceChildren('Showing the short notes. Connect to the internet for the full ones.'));
}

// ---------- extra Settings rows (added to Settings, App) ----------
function plusSettings() {
  return [
    h('div', { class: 'field' }, h('label', {}, 'Release notes'), h('div', { class: 'help' }, 'Every update, newest first, with full notes from GitHub.'), h('button', { class: 'btn', onclick: () => whatsNew(S.version, '') }, icon('sparkle'), "What's new")),
    h('div', { class: 'field' }, toggleRow('Reduce animations', 'Fewer moving effects across the app', prefs.get('reduceMotion', false), (v) => { prefs.set('reduceMotion', v); document.body.classList.toggle('calm', v); })),
    h('div', { class: 'field' }, toggleRow('Pause arcade games when you switch windows', 'So the clock and the action wait for you', prefs.get('arcadeAutoPause', true), (v) => prefs.set('arcadeAutoPause', v))),
    h('div', { class: 'field' }, h('label', {}, 'Zoom'), h('div', { class: 'row' }, [0.8, 0.9, 1, 1.1, 1.25].map((z) => h('button', { class: 'chip' + (prefs.get('uiZoom', 1) === z ? ' on' : ''), onclick: (e) => { prefs.set('uiZoom', z); if (api.setZoom) api.setZoom(z); e.currentTarget.parentNode.querySelectorAll('.chip').forEach((c) => c.classList.remove('on')); e.currentTarget.classList.add('on'); } }, `${Math.round(z * 100)}%`))), h('div', { class: 'help' }, 'Ctrl and + or - also zoom, Ctrl+0 resets.')),
    h('div', { class: 'field' }, h('label', {}, 'Backup'), h('div', { class: 'row', style: { gap: '8px' } }, h('button', { class: 'btn', onclick: exportBackup }, icon('download'), 'Back up settings'), h('button', { class: 'btn', onclick: importBackup }, icon('refresh'), 'Restore a backup')), h('div', { class: 'help' }, 'Saves your settings and page preferences to a file. Passwords, keys and sign ins are never included.')),
    h('div', { class: 'field' }, h('label', {}, 'Keyboard'), h('button', { class: 'btn', onclick: shortcutSheet }, icon('keyboard'), 'Keyboard shortcuts')),
  ];
}
