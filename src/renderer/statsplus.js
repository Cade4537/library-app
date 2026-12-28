/* global api, h, prefs, S, fmtHours, displayName, openDetails, DAY, dayStart, showToast */
// 0.31.0: Statistics, part two. Games, anime and music side by side: a year calendar and a daily
// chart you can hover for the date and the time played, watched and listened; streaks, records and
// when you play; and your anime with its genres and tags, to sort and filter by (like Isekai).

const SP_COLORS = { g: 'var(--accent)', a: '#a78bfa', m: '#2dd4bf', r: '#fbbf24' };
const SP_NAMES = { g: 'Played', a: 'Watched', m: 'Listened', r: 'Read' };
const SP_KEYS = ['g', 'a', 'm', 'r'];
const spKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function spMin(m) {
  m = Math.round(m || 0);
  if (!m) return '0 min';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}
const spDay = (d) => (d ? (d.g || 0) + (d.a || 0) + (d.m || 0) + (d.r || 0) : 0);
const spDate = (t, long) => new Date(t).toLocaleDateString(undefined, long ? { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' });

// One floating tooltip for the whole page: shows right away (no browser title delay).
function spTip() {
  let tip = document.querySelector('.sp-tip');
  if (!tip) { tip = h('div', { class: 'sp-tip', role: 'tooltip' }); document.body.append(tip); }
  return tip;
}
function spHover(el, content) {
  const show = (e) => {
    const tip = spTip();
    tip.replaceChildren(...content());
    tip.classList.add('on');
    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth, ht = tip.offsetHeight;
    let x = r.left + r.width / 2 - w / 2;
    x = Math.max(8, Math.min(window.innerWidth - w - 8, x));
    let y = r.top - ht - 8;
    if (y < 8) y = r.bottom + 8;
    tip.style.left = `${x}px`; tip.style.top = `${y}px`;
    void e;
  };
  const hide = () => spTip().classList.remove('on');
  el.addEventListener('mouseenter', show);
  if (el.classList.contains('sp-cell') || el.classList.contains('sp-dcol')) el.addEventListener('click', () => { hide(); if (el._day && typeof spDayModal === 'function') spDayModal(el._day.t, el._day.d); });
  el.addEventListener('focus', show);
  el.addEventListener('mouseleave', hide);
  el.addEventListener('blur', hide);
  el.tabIndex = 0;
}
// What the tooltip says about one day.
function spDayTip(t, d) {
  const rows = SP_KEYS.map((k) => h('div', { class: 'sp-tr' }, h('i', { style: { background: SP_COLORS[k] } }), h('span', {}, SP_NAMES[k]), h('b', {}, spMin(d && d[k]))));
  const eps = d && d.e ? h('div', { class: 'sp-tsub' }, `${d.e} ${d.e === 1 ? 'episode' : 'episodes'} of anime`) : null;
  const top = typeof spTopGame === 'function' && d && d.g >= 1 ? spTopGame(t) : null;
  return [h('div', { class: 'sp-th' }, spDate(t, true)), ...rows, eps, top ? h('div', { class: 'sp-tsub' }, `Most played: ${top}`) : null, h('div', { class: 'sp-tsub sp-hint' }, 'Click for the whole day')].filter(Boolean);
}

// Days in a row with anything played, watched or listened, ending today (or yesterday).
function spStreaks(days) {
  const active = (t) => spDay(days[spKey(t)]) >= 1;
  let cur = 0;
  let t = dayStart(Date.now());
  if (!active(t)) t -= DAY;
  while (active(t)) { cur++; t -= DAY; }
  const keys = Object.keys(days).filter((k) => spDay(days[k]) >= 1).sort();
  let best = 0, run = 0, prev = null;
  for (const k of keys) {
    const at = new Date(`${k}T12:00:00`).getTime();
    run = prev != null && Math.round((at - prev) / DAY) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = at;
  }
  return { cur, best: Math.max(best, cur) };
}

const SP_RANGES = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, 'Year']];

// The top of the page: the range, totals for it, and a CSV export.
function spSummary(days, sessions, onRange) {
  window.SP_SESS = sessions; window.SP_REDRAW = onRange;
  const range = prefs.get('statsRange', 30);
  const today = dayStart(Date.now());
  const list = Array.from({ length: range }, (_, i) => { const t = today - (range - 1 - i) * DAY; return { t, d: days[spKey(t)] || null }; });
  const sum = (k) => list.reduce((a, x) => a + ((x.d && x.d[k]) || 0), 0);
  const prevSum = (k) => Array.from({ length: range }, (_, i) => days[spKey(today - (range * 2 - 1 - i) * DAY)]).reduce((a, d) => a + ((d && d[k]) || 0), 0);
  const change = (k) => { const a = sum(k), b = prevSum(k); if (!b) return a ? 'new this period' : 'nothing yet'; const p = Math.round(((a - b) / b) * 100); return `${p >= 0 ? '+' : ''}${p}% vs the ${range} days before`; };
  const st = spStreaks(days);
  const activeDays = list.filter((x) => spDay(x.d) >= 1).length;
  const tile = (label, value, sub, color) => h('div', { class: 'st-tile sp-tile' }, color ? h('i', { class: 'sp-sw', style: { background: color } }) : null, h('div', { class: 'st-v' }, value), h('div', { class: 'st-l' }, label), h('div', { class: 'st-s' }, sub));
  const exportCsv = () => {
    const rows = [['Date', 'Minutes played', 'Minutes watched', 'Anime episodes', 'Minutes listened', 'Minutes read']];
    for (const k of Object.keys(days).sort()) { const d = days[k]; rows.push([k, Math.round(d.g || 0), Math.round(d.a || 0), d.e || 0, Math.round(d.m || 0), Math.round(d.r || 0)]); }
    const a = h('a', { href: URL.createObjectURL(new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' })), download: `crimson-vault-activity-${spKey(Date.now())}.csv` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    showToast('Saved your daily activity as a CSV file');
  };
  return h('div', { class: 'sp-summary' },
    h('div', { class: 'sp-bar' },
      h('div', { class: 'seg', role: 'tablist', 'aria-label': 'Time range' }, SP_RANGES.map(([n, label]) => h('button', { class: n === range ? 'on' : '', role: 'tab', 'aria-selected': String(n === range), onclick: () => { prefs.set('statsRange', n); onRange(); } }, label))),
      h('div', { class: 'row', style: { gap: '6px' } },
        h('button', { class: 'btn ghost', title: 'A short summary of this range, to paste anywhere', onclick: () => {
          const txt = `My last ${range} days in Crimson Vault: ${spMin(sum('g'))} played, ${spMin(sum('a'))} of anime, ${spMin(sum('m'))} of music, ${spMin(sum('r'))} reading. Best streak ${st.best} days.`;
          navigator.clipboard.writeText(txt).then(() => showToast('Summary copied')).catch(() => showToast('Could not copy', 'error'));
        } }, icon('copy'), 'Copy summary'),
        h('button', { class: 'btn ghost', onclick: exportCsv, title: 'Every day Crimson Vault has, as a spreadsheet' }, 'Export CSV'))),
    h('div', { class: 'st-tiles' },
      tile('Played', spMin(sum('g')), change('g'), SP_COLORS.g),
      tile('Watched', spMin(sum('a')), `${list.reduce((a, x) => a + ((x.d && x.d.e) || 0), 0)} episodes · ${change('a')}`, SP_COLORS.a),
      tile('Listened', spMin(sum('m')), change('m'), SP_COLORS.m),
      tile('Read', spMin(sum('r')), change('r'), SP_COLORS.r),
      tile('Streak', `${st.cur} ${st.cur === 1 ? 'day' : 'days'}`, `best ${st.best} · active ${activeDays} of ${range} days`)));
}

// A year of days as small squares, like a contribution calendar. Hover a day for its numbers.
function spCalendar(days) {
  const mode = prefs.get('statsCal', 'all');
  const val = (d) => (!d ? 0 : mode === 'all' ? spDay(d) : d[mode] || 0);
  const today = dayStart(Date.now());
  const start = today - 52 * 7 * DAY - new Date(today).getDay() * DAY;
  const cells = [];
  for (let t = start; t <= today; t += DAY) cells.push({ t: dayStart(t + DAY / 2), d: days[spKey(t + DAY / 2)] || null });
  const peak = Math.max(60, ...cells.map((c) => val(c.d)));
  const level = (v) => (v < 1 ? 0 : v < peak * 0.15 ? 1 : v < peak * 0.35 ? 2 : v < peak * 0.65 ? 3 : 4);
  const color = mode === 'all' ? 'var(--accent)' : SP_COLORS[mode];
  const grid = h('div', { class: 'sp-cal' });
  const months = h('div', { class: 'sp-months' });
  let lastMonth = -1;
  cells.forEach((c, i) => {
    const el = h('span', { class: `sp-cell l${level(val(c.d))}` + (c.t === today ? ' today' : ''), 'aria-label': `${spDate(c.t, true)}: ${SP_KEYS.map((k) => `${SP_NAMES[k].toLowerCase()} ${spMin(c.d && c.d[k])}`).join(', ')}` });
    el._day = c;
    spHover(el, () => spDayTip(c.t, c.d));
    grid.append(el);
    const m = new Date(c.t).getMonth();
    if (i % 7 === 0 && m !== lastMonth) { lastMonth = m; months.append(h('span', { style: { gridColumn: String(Math.floor(i / 7) + 1) } }, new Date(c.t).toLocaleDateString(undefined, { month: 'short' }))); }
  });
  const total = cells.reduce((a, c) => a + val(c.d), 0);
  const card = h('div', { class: 'st-card' },
    h('div', { class: 'sec-head' }, h('h3', { class: 'section-title' }, 'Your year'),
      h('span', { class: 'count' }, `${spMin(total)} in the last 12 months`),
      h('div', { class: 'seg sp-segs', style: { marginLeft: 'auto' } }, [['all', 'All'], ['g', 'Games'], ['a', 'Anime'], ['m', 'Music'], ['r', 'Reading']].map(([k, label]) => h('button', { class: k === mode ? 'on' : '', onclick: () => { prefs.set('statsCal', k); card.replaceWith(spCalendar(days)); } }, label)))),
    h('div', { class: 'sp-calwrap' }, months, grid),
    h('div', { class: 'sp-legend' }, 'Less', [0, 1, 2, 3, 4].map((l) => h('span', { class: `sp-cell l${l}` })), 'More'));
  card.style.setProperty('--c', color);
  const cols = Math.ceil(cells.length / 7);
  grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`; months.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  return card;
}

// Each day of the range as a stacked bar: games, anime and music.
function spDaily(days) {
  const range = prefs.get('statsRange', 30);
  const n = Math.min(range, 90);
  const today = dayStart(Date.now());
  const list = Array.from({ length: n }, (_, i) => { const t = today - (n - 1 - i) * DAY; return { t, d: days[spKey(t)] || null }; });
  const peak = Math.max(60, ...list.map((x) => spDay(x.d)));
  const label = (t, i) => (n <= 14 ? new Date(t).toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2) : (i % Math.ceil(n / 10) === 0 ? spDate(t) : ''));
  return h('div', { class: 'st-card' },
    h('div', { class: 'sec-head' }, h('h3', { class: 'section-title' }, n === range ? `Last ${n} days` : 'Last 90 days'),
      h('span', { class: 'sp-key' }, SP_KEYS.map((k) => h('span', {}, h('i', { style: { background: SP_COLORS[k] } }), { g: 'Games', a: 'Anime', m: 'Music', r: 'Reading' }[k])))),
    h('div', { class: 'sp-days', style: { gridTemplateColumns: `repeat(${n}, 1fr)` } }, list.map((x, i) => {
      const col = h('div', { class: 'sp-dcol' + (x.t === today ? ' today' : '') },
        h('div', { class: 'sp-stack' }, ['r', 'm', 'a', 'g'].map((k) => ((x.d && x.d[k]) >= 0.5 ? h('span', { style: { height: `${(x.d[k] / peak) * 100}%`, background: SP_COLORS[k] } }) : null))),
        h('i', {}, label(x.t, i)));
      col._day = x;
      spHover(col, () => spDayTip(x.t, x.d));
      return col;
    })));
}

// When you play (hour of the day, from game sessions) and which weekdays are busiest (all three).
function spPatterns(days, sessions) {
  const hours = new Array(24).fill(0);
  for (const s of sessions) {
    let t = s.s;
    while (t < s.e) { const d = new Date(t); const next = Math.min(s.e, new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime()); hours[d.getHours()] += (next - t) / 60000; t = next; }
  }
  const wd = Array.from({ length: 7 }, () => ({ g: 0, a: 0, m: 0, r: 0, n: 0 }));
  const today = dayStart(Date.now());
  for (let i = 0; i < 84; i++) { const t = today - i * DAY; const d = days[spKey(t)]; const w = wd[new Date(t).getDay()]; w.n++; if (d) { w.g += d.g || 0; w.a += d.a || 0; w.m += d.m || 0; w.r += d.r || 0; } }
  const hPeak = Math.max(1, ...hours);
  const wPeak = Math.max(1, ...wd.map((w) => (w.g + w.a + w.m + w.r) / Math.max(1, w.n)));
  const hourName = (i) => new Date(2000, 0, 1, i).toLocaleTimeString(undefined, { hour: 'numeric' });
  const best = hours.indexOf(Math.max(...hours));
  const hourCols = hours.map((m, i) => { const c = h('div', { class: 'sp-hcol' }, h('span', { style: { height: `${Math.max(m ? 4 : 0, (m / hPeak) * 100)}%` } }), h('i', {}, i % 6 === 0 ? hourName(i) : '')); spHover(c, () => [h('div', { class: 'sp-th' }, `${hourName(i)} to ${hourName((i + 1) % 24)}`), h('div', { class: 'sp-tr' }, h('span', {}, 'Played in total'), h('b', {}, spMin(m)))]); return c; });
  const order = [1, 2, 3, 4, 5, 6, 0];
  const wdRows = order.map((i) => {
    const w = wd[i]; const n = Math.max(1, w.n);
    const name = new Date(2024, 0, 7 + i).toLocaleDateString(undefined, { weekday: 'short' });
    const row = h('div', { class: 'sp-wrow' }, h('span', { class: 'sp-wl' }, name),
      h('span', { class: 'sp-wtrack' }, SP_KEYS.map((k) => h('span', { style: { width: `${((w[k] / n) / wPeak) * 100}%`, background: SP_COLORS[k] } }))),
      h('span', { class: 'sp-wv' }, spMin((w.g + w.a + w.m + w.r) / n)));
    spHover(row, () => [h('div', { class: 'sp-th' }, `${new Date(2024, 0, 7 + i).toLocaleDateString(undefined, { weekday: 'long' })}, average over 12 weeks`), ...SP_KEYS.map((k) => h('div', { class: 'sp-tr' }, h('i', { style: { background: SP_COLORS[k] } }), h('span', {}, SP_NAMES[k]), h('b', {}, spMin(w[k] / n))))]);
    return row;
  });
  return h('div', { class: 'st-grid' },
    h('div', { class: 'st-card' }, h('div', { class: 'sec-head' }, h('h3', { class: 'section-title' }, 'When you play'), sessions.length ? h('span', { class: 'count' }, `most often around ${hourName(best)}`) : null),
      sessions.length ? h('div', { class: 'sp-hours' }, hourCols) : h('div', { class: 'loading' }, 'Play a game and your hours show up here.')),
    h('div', { class: 'st-card' }, h('div', { class: 'sec-head' }, h('h3', { class: 'section-title' }, 'Your week, on average'), h('span', { class: 'count' }, 'last 12 weeks')), h('div', { class: 'sp-week' }, wdRows)));
}

// Personal bests and a few counts.
function spRecords(days, sessions) {
  const big = { k: '', v: 0 };
  for (const [k, d] of Object.entries(days)) if (spDay(d) > big.v) { big.k = k; big.v = spDay(d); }
  const longest = sessions.reduce((a, s) => ((s.e - s.s) > (a ? a.e - a.s : 0) ? s : a), null);
  const avg = sessions.length ? sessions.reduce((a, s) => a + (s.e - s.s), 0) / sessions.length / 60000 : 0;
  const games = S.lib.items.filter((it) => it.kind === 'game' && !it.hidden);
  const backlog = games.filter((it) => it.installed && !it.minutes && !it.lastPlayed).length;
  const firstPlays = new Map();
  for (const s of sessions) if (!firstPlays.has(s.id) || firstPlays.get(s.id) > s.s) firstPlays.set(s.id, s.s);
  const newThisMonth = [...firstPlays.values()].filter((t) => t >= new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime()).length;
  const rec = (label, value, sub, go) => h(go ? 'button' : 'div', { class: 'sp-rec', onclick: go || null }, h('b', {}, value), h('span', {}, label), sub ? h('i', {}, sub) : null);
  const longIt = longest && S.byId.get(longest.id);
  return h('div', { class: 'st-card' }, h('h3', { class: 'section-title' }, 'Records'),
    h('div', { class: 'sp-recs' },
      rec('biggest day', big.v ? spMin(big.v) : 'None yet', big.k ? spDate(new Date(`${big.k}T12:00:00`).getTime(), true) : ''),
      rec('longest session', longest ? spMin((longest.e - longest.s) / 60000) : 'None yet', longIt ? displayName(longIt) : '', longIt ? () => openDetails(longIt.id) : null),
      rec('average session', avg ? spMin(avg) : 'None yet', `${sessions.length} sessions tracked`),
      rec('new games this month', String(newThisMonth), 'played for the first time'),
      rec('installed, never played', String(backlog), backlog ? 'your backlog' : 'nothing waiting')));
}

// ---------- Anime: what you watch, with genres and tags to sort and filter by ----------
async function spAnime(box) {
  const card = h('div', { class: 'st-card sp-anime' }, h('h3', { class: 'section-title' }, 'Anime'), h('div', { class: 'loading' }, h('span', { class: 'spinner' }), 'Loading'));
  box.append(card);
  const [tracked, al] = await Promise.all([api.statsAnime().catch(() => []), api.animeList(false).catch(() => null)]);
  if (!card.isConnected) return;
  // One list: shows Crimson Vault saw you watch, joined with your AniList list when connected.
  const byKey = new Map();
  for (const x of tracked || []) byKey.set(x.id ? `al:${x.id}` : `raw:${x.name.toLowerCase()}`, { ...x, seen: true, status: '', score: 0, progress: 0 });
  for (const e of (al && al.entries) || []) {
    if (!e.mediaId) continue;
    const k = `al:${e.mediaId}`;
    const prev = byKey.get(k);
    const alMin = (e.progress || 0) * (e.duration || 24);
    byKey.set(k, {
      ...(prev || { seen: false, n: 0, eps: 0, min: 0, first: e.startedAt || 0, last: e.updatedAt || 0 }),
      id: e.mediaId, name: e.title, cover: e.cover || (prev && prev.cover) || '', url: e.url, format: e.format, year: e.year,
      genres: e.genres && e.genres.length ? e.genres : (prev && prev.genres) || [], tags: e.tags && e.tags.length ? e.tags : (prev && prev.tags) || [],
      total: e.episodes || 0, status: e.status || '', score: e.score || 0, progress: e.progress || 0, alMin,
      last: Math.max((prev && prev.last) || 0, e.updatedAt || 0),
    });
  }
  const shows = [...byKey.values()].map((x) => ({ ...x, epsWatched: Math.max(x.eps || 0, x.progress || 0), minutes: Math.max(x.min || 0, x.alMin || 0) }))
    .filter((x) => x.epsWatched || x.minutes || x.seen);
  if (!shows.length) {
    card.replaceChildren(h('h3', { class: 'section-title' }, 'Anime'),
      h('div', { class: 'help' }, 'Watch anime on one of your watch sites (Anime page, Watch sites) while Crimson Vault is open, or connect AniList on the Anime page, and your shows show up here with their genres and tags.'));
    return;
  }
  const count = (field) => { const m = new Map(); for (const s of shows) for (const g of s[field] || []) { const c = m.get(g) || { n: 0, min: 0, eps: 0 }; c.n++; c.min += s.minutes; c.eps += s.epsWatched; m.set(g, c); } return [...m].sort((a, b) => b[1].min - a[1].min || b[1].n - a[1].n); };
  const genres = count('genres');
  const tags = count('tags');
  const st = { filter: prefs.get('statsAnimeFilter', null), sort: prefs.get('statsAnimeSort', 'time'), q: '' };
  const totalMin = shows.reduce((a, s) => a + s.minutes, 0);
  const totalEps = shows.reduce((a, s) => a + s.epsWatched, 0);
  const tile = (label, value, sub) => h('div', { class: 'st-tile' }, h('div', { class: 'st-v' }, value), h('div', { class: 'st-l' }, label), sub ? h('div', { class: 'st-s' }, sub) : null);
  const listBox = h('div', { class: 'sp-shows' });
  const chipsG = h('div', { class: 'st-chips' });
  const chipsT = h('div', { class: 'st-chips' });
  const genreBars = h('div', { class: 'st-bars' });
  const filterLabel = h('span', { class: 'count' });
  const peak = Math.max(1, ...genres.map(([, c]) => c.min));
  const SORTS = { time: 'Most watched', recent: 'Recently watched', eps: 'Most episodes', score: 'Your score', az: 'A to Z', year: 'Newest' };
  const draw = () => {
    prefs.set('statsAnimeFilter', st.filter); prefs.set('statsAnimeSort', st.sort);
    const has = (s) => !st.filter || (s[st.filter.type] || []).includes(st.filter.name);
    const q = st.q.toLowerCase();
    const list = shows.filter((s) => has(s) && (!q || s.name.toLowerCase().includes(q)));
    const by = { time: (a, b) => b.minutes - a.minutes, recent: (a, b) => (b.last || 0) - (a.last || 0), eps: (a, b) => b.epsWatched - a.epsWatched, score: (a, b) => (b.score || 0) - (a.score || 0) || b.minutes - a.minutes, az: (a, b) => a.name.localeCompare(b.name), year: (a, b) => (b.year || 0) - (a.year || 0) }[st.sort];
    list.sort(by);
    const pick = (type, name) => { st.filter = st.filter && st.filter.type === type && st.filter.name === name ? null : { type, name }; draw(); };
    const chip = (type, [name, c]) => h('button', { class: 'chip sp-chip' + (st.filter && st.filter.type === type && st.filter.name === name ? ' on' : ''), title: `${c.n} ${c.n === 1 ? 'show' : 'shows'}, ${spMin(c.min)}`, onclick: () => pick(type, name) }, name, h('i', {}, String(c.n)));
    chipsG.replaceChildren(...genres.map((g) => chip('genres', g)));
    chipsT.replaceChildren(...tags.slice(0, 40).map((t) => chip('tags', t)));
    genreBars.replaceChildren(...genres.slice(0, 8).map(([name, c]) => h('button', { class: 'st-bar' + (st.filter && st.filter.name === name ? ' on' : ''), onclick: () => pick('genres', name), title: `${name}: ${spMin(c.min)}, ${c.eps} episodes` },
      h('span', { class: 'st-bl' }, name), h('span', { class: 'st-track' }, h('span', { style: { width: `${Math.max(2, (c.min / peak) * 100)}%`, background: SP_COLORS.a } })), h('span', { class: 'st-bv' }, spMin(c.min)))));
    const fMin = list.reduce((a, s) => a + s.minutes, 0);
    filterLabel.textContent = st.filter ? `${list.length} ${list.length === 1 ? 'show' : 'shows'} tagged ${st.filter.name} · ${spMin(fMin)}` : `${list.length} shows`;
    listBox.replaceChildren(...(list.length ? list.slice(0, 60).map((s) => h('button', { class: 'sp-show', onclick: () => { if (s.url) api.openExternal(s.url); }, title: s.url ? 'Open on AniList' : s.name },
      h('div', { class: 'sp-cover' }, s.cover ? h('img', { src: s.cover, alt: '', loading: 'lazy', onerror: (ev) => ev.target.replaceWith(h('span', {}, s.name.slice(0, 1))) }) : h('span', {}, s.name.slice(0, 1))),
      h('div', { class: 'sp-sinfo' },
        h('b', {}, s.name),
        h('span', {}, [s.epsWatched ? `${s.epsWatched}${s.total ? ` of ${s.total}` : ''} ${s.epsWatched === 1 && !s.total ? 'episode' : 'episodes'}` : '', s.minutes ? spMin(s.minutes) : '', s.score ? `scored ${s.score}` : '', s.status ? s.status.toLowerCase() : ''].filter(Boolean).join(' · ')),
        h('div', { class: 'sp-stags' }, [...(s.genres || []).slice(0, 3), ...(s.tags || []).slice(0, 2)].map((g) => h('i', {}, g)))))) : [h('div', { class: 'loading' }, 'No shows match.')]));
  };
  const sortSel = h('select', { class: 'input sp-in', onchange: (e) => { st.sort = e.target.value; draw(); }, 'aria-label': 'Sort shows' }, Object.entries(SORTS).map(([k, v]) => h('option', { value: k, selected: k === st.sort }, v)));
  const search = h('input', { class: 'input sp-in', type: 'search', placeholder: 'Find a show', oninput: (e) => { st.q = e.target.value; draw(); } });
  card.replaceChildren(
    h('div', { class: 'sec-head' }, h('h3', { class: 'section-title' }, 'Anime'), h('span', { class: 'count' }, al && al.configured ? 'from what you watched here and your AniList list' : 'from what you watched here')),
    h('div', { class: 'st-tiles', style: { margin: '0 0 14px' } },
      tile('Hours watched', spMin(totalMin), al && al.configured ? 'AniList episodes counted at their length' : 'while Crimson Vault was open'),
      tile('Episodes', totalEps.toLocaleString(), `across ${shows.length} shows`),
      tile('Top genre', genres[0] ? genres[0][0] : 'None yet', genres[0] ? spMin(genres[0][1].min) : ''),
      tile('Top tag', tags[0] ? tags[0][0] : 'None yet', tags[0] ? `${tags[0][1].n} shows` : '')),
    h('div', { class: 'st-grid' },
      h('div', {}, h('h3', { class: 'section-title' }, 'Hours by genre'), genreBars),
      h('div', {}, h('h3', { class: 'section-title' }, 'Genres'), chipsG, h('h3', { class: 'section-title', style: { marginTop: '12px' } }, 'Tags'), chipsT)),
    h('div', { class: 'sec-head', style: { marginTop: '16px' } }, h('h3', { class: 'section-title' }, 'Your shows'), filterLabel,
      h('div', { class: 'sp-tools' }, search, sortSel, h('button', { class: 'btn ghost sp-btn', onclick: () => { st.filter = null; draw(); } }, 'Clear filter'))),
    listBox);
  draw();
}
