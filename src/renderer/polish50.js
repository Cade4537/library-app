/* global api, S, $, h, icon, prefs, showToast, setView, renderArcade, ARCADE, openGame, timeAgo, isTyping, mgDockShow, spMin, spDate, spKey, DAY, dayStart, displayName, fmtHours */
// 0.35.0: a round of polish across the app. Each block says what it does.

document.addEventListener('DOMContentLoaded', () => {
  // ----- Toasts are read out by screen readers -----
  const toasts = $('#toasts');
  if (toasts) { toasts.setAttribute('aria-live', 'polite'); toasts.setAttribute('aria-relevant', 'additions'); }

  // ----- Icon only buttons get a name for screen readers (from their tooltip) -----
  const label = (root) => {
    for (const b of root.querySelectorAll ? root.querySelectorAll('button:not([aria-label])') : []) {
      if (b.title && !b.textContent.trim()) b.setAttribute('aria-label', b.title);
    }
  };
  label(document.body);
  new MutationObserver((muts) => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) label(n); }).observe(document.body, { childList: true, subtree: true });

  // ----- Moving backgrounds (Wave, Fusion) rest while the window is hidden or in the background -----
  const idle = () => document.body.classList.toggle('app-idle', document.hidden || !document.hasFocus());
  document.addEventListener('visibilitychange', idle);
  window.addEventListener('blur', idle);
  window.addEventListener('focus', idle);

  // ----- Episodes moved from the phone remote: refresh the Anime page -----
  if (api.onAnimeChanged) api.onAnimeChanged(() => { if (typeof loadAnime === 'function') loadAnime(true); });

  // ----- Back online: sync with your other PCs right away -----
  window.addEventListener('online', () => { if (api.syncOnline) api.syncOnline(); });

  // ----- Keys: Ctrl+M shows or hides the manga reader; / searches on the Manga page -----
  document.addEventListener('keydown', (e) => {
    if (S.modals && S.modals.length) return;
    const typing = typeof isTyping === 'function' ? isTyping() : /INPUT|TEXTAREA|SELECT/.test(document.activeElement && document.activeElement.tagName);
    if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'm' && S.reader && S.reader.open) {
      e.preventDefault(); e.stopPropagation();
      if (typeof mgDockShow === 'function') mgDockShow(!!S.readerHidden);
      return;
    }
    if (!typing && e.key === '/' && S.view && S.view.type === 'manga') {
      const f = document.querySelector('#mangaView .adv-q');
      if (f) { e.preventDefault(); e.stopPropagation(); f.focus(); f.select(); }
      return;
    }
    // Ctrl+Shift+S syncs with your other PCs now.
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 's' && api.syncNow && S.sync && S.sync.enabled) {
      e.preventDefault();
      api.syncNow().then(() => showToast('Synced with your other PCs')).catch(() => {});
      return;
    }
    // Statistics: 1 to 4 switch the range (7 days, 30 days, 90 days, year).
    if (!typing && !e.ctrlKey && !e.altKey && S.view && S.view.type === 'stats' && /^[1-4]$/.test(e.key) && window.SP_REDRAW) {
      e.preventDefault();
      prefs.set('statsRange', [7, 30, 90, 365][Number(e.key) - 1]);
      window.SP_REDRAW();
    }
  }, true);

  // ----- Home: the clock shows the full date on hover; your activity streak beside today's time -----
  const baseHub = window.renderHub;
  if (typeof baseHub === 'function') {
    window.renderHub = (...a) => {
      const r = baseHub(...a);
      const clock = document.getElementById('hubClock');
      if (clock) clock.title = `${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}. Click to switch 12 and 24 hour time`;
      hubStreak();
      return r;
    };
  }

  // ----- Arcade: a random game, and sort by name or by what you played last -----
  const baseArc = window.renderArcade;
  if (typeof baseArc === 'function') {
    window.renderArcade = (...a) => {
      const sort = prefs.get('arcadeSort', 'default');
      const order = ARCADE.slice();
      if (sort !== 'default') {
        const last = prefs.get('arcadeLast', {});
        ARCADE.sort(sort === 'az' ? (x, y) => x.name.localeCompare(y.name) : (x, y) => (last[y.id] || 0) - (last[x.id] || 0));
      }
      const r = baseArc(...a);
      ARCADE.splice(0, ARCADE.length, ...order);
      const head = document.querySelector('#arcadeView .arc-head');
      if (head && !head.querySelector('.arc-rand')) {
        head.append(
          h('button', { class: 'chip arc-rand', onclick: () => { const last = Object.entries(prefs.get('arcadeLast', {})).sort((x, y) => y[1] - x[1])[0]; const pool = ARCADE.filter((g) => !last || g.id !== last[0]); openGame(pool[Math.floor(Math.random() * pool.length)].id); } }, icon('dice'), 'Random game'),
          h('select', { class: 'text-input arc-sort', 'aria-label': 'Sort games', onchange: (ev) => { prefs.set('arcadeSort', ev.target.value); window.renderArcade(); } },
            [['default', 'Our order'], ['recent', 'Played last'], ['az', 'A to Z']].map(([k, n]) => h('option', { value: k, selected: k === sort }, n))));
      }
      return r;
    };
  }
});

// Days in a row with any play, anime, music or reading (from Statistics), shown on Home.
let streakCache = { at: 0, n: 0 };
async function hubStreak() {
  const sub = document.querySelector('#hubView .hub-date, #hubView .hub-sub');
  if (!sub || sub.querySelector('.hub-streak') || !api.statsDays) return;
  if (Date.now() - streakCache.at > 5 * 60 * 1000) {
    try {
      const days = await api.statsDays();
      const key = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
      const tot = (d) => (d ? (d.g || 0) + (d.a || 0) + (d.m || 0) + (d.r || 0) : 0);
      let t = new Date(); t.setHours(12, 0, 0, 0); t = t.getTime();
      if (tot(days[key(t)]) < 1) t -= 86400000;
      let n = 0;
      while (tot(days[key(t)]) >= 1 && n < 3650) { n++; t -= 86400000; }
      streakCache = { at: Date.now(), n };
    } catch { return; }
  }
  const again = document.querySelector('#hubView .hub-date, #hubView .hub-sub');
  if (streakCache.n >= 2 && again && !again.querySelector('.hub-streak')) again.append(h('span', { class: 'hub-streak', title: 'Days in a row you played, watched, listened or read' }, ` · ${streakCache.n} day streak`));
}

// ---------- Statistics: click a day for everything you did that day ----------
function spDayModal(t, d) {
  if (typeof openModal !== 'function') return;
  const from = dayStart(t), to = from + DAY;
  const byGame = new Map();
  for (const s of window.SP_SESS || []) {
    if (s.e <= from || s.s >= to) continue;
    const m = (Math.min(s.e, to) - Math.max(s.s, from)) / 60000;
    const it = S.byId.get(s.id);
    const name = it ? displayName(it) : s.name || 'A game from another PC';
    const o = byGame.get(name) || { m: 0, n: 0, first: s.s, pc: s.pc };
    o.m += m; o.n++; o.first = Math.min(o.first, s.s); byGame.set(name, o);
  }
  const rows = [...byGame].sort((a, b) => b[1].m - a[1].m);
  const line = (label, v) => h('div', { class: 'sp-dm-row' }, h('span', {}, label), h('b', {}, v));
  openModal({
    title: spDate(t, true),
    body: h('div', { class: 'sp-dm' },
      line('Played', spMin(d && d.g)), line('Watched', `${spMin(d && d.a)}${d && d.e ? ` · ${d.e} ${d.e === 1 ? 'episode' : 'episodes'}` : ''}`), line('Listened', spMin(d && d.m)), line('Read', spMin(d && d.r)),
      rows.length ? h('h4', {}, 'Games that day') : null,
      rows.map(([name, o]) => h('div', { class: 'sp-dm-game' }, h('b', {}, name), h('span', {}, `${spMin(o.m)} · ${o.n} ${o.n === 1 ? 'session' : 'sessions'} · from ${new Date(o.first).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}${o.pc ? ` · on ${o.pc}` : ''}`)))),
    actions: [{ label: 'Close', primary: true }],
  });
}
// The game played most on a day, for the hover details.
function spTopGame(t) {
  const from = dayStart(t), to = from + DAY;
  const m = new Map();
  for (const s of window.SP_SESS || []) { if (s.e <= from || s.s >= to) continue; const k = s.id; m.set(k, (m.get(k) || 0) + (Math.min(s.e, to) - Math.max(s.s, from)) / 60000); }
  const top = [...m].sort((a, b) => b[1] - a[1])[0];
  if (!top) return null;
  const it = S.byId.get(top[0]);
  return `${it ? displayName(it) : 'A game'} · ${spMin(top[1])}`;
}

// ---------- 0.36.0: Statistics in tabs: Overview, Games, Anime, Music ----------
// The page used to be one long scroll. Each card is sorted into a tab (cards that load later too).
const ST_TABS = [['overview', 'Overview'], ['games', 'Games'], ['anime', 'Anime'], ['music', 'Music']];
function stSecOf(el) {
  if (el.classList.contains('st-tabs')) return 'all';
  if (el.classList.contains('sp-summary') || el.classList.contains('st-recap')) return 'overview';
  if (el.querySelector('.sp-cal, .sp-days, .sp-week')) return 'overview';
  if (el.classList.contains('sp-anime') || el.querySelector('.sp-anime')) return 'anime';
  const t = el.querySelector(':scope > .section-title, :scope > .sec-head .section-title');
  if (t && /^Music/.test(t.textContent)) return 'music';
  return 'games';
}
function stApply() {
  const box = document.getElementById('statsView');
  if (!box) return;
  const tab = prefs.get('statsTab', 'overview');
  const mark = (el) => { const sec = el.dataset.sec || (el.dataset.sec = stSecOf(el)); el.classList.toggle('st-off', sec !== 'all' && sec !== tab); };
  for (const el of box.children) {
    if (el.classList.contains('sp-top')) { for (const c of el.children) mark(c); el.classList.toggle('st-off', ![...el.children].some((c) => !c.classList.contains('st-off'))); }
    else mark(el);
  }
  const bar = box.querySelector('.st-tabs');
  if (bar) bar.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
}
document.addEventListener('DOMContentLoaded', () => {
  const box = document.getElementById('statsView');
  if (!box) return;
  const ensureBar = () => {
    if (box.querySelector(':scope > .st-tabs') || !box.children.length) return;
    const bar = h('div', { class: 'st-tabs seg', role: 'tablist' }, ST_TABS.map(([k, n]) => h('button', { 'data-t': k, role: 'tab', onclick: () => { prefs.set('statsTab', k); stApply(); document.getElementById('content').scrollTop = 0; } }, n)));
    box.prepend(bar);
  };
  let busy = false;
  new MutationObserver(() => { if (busy) return; busy = true; requestAnimationFrame(() => { ensureBar(); stApply(); busy = false; }); }).observe(box, { childList: true, subtree: true });
});
