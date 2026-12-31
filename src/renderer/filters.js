/* global h, icon, prefs, norm */
// 0.36.0: advanced search for the Anime and Manga pages, laid out like a reading site's browse page:
// one bar with the search box and a button per filter (Genres, Tags, Format, Year, Sort). Each opens a
// small panel. Genres and tags can be included (click once) or left out (click twice). What is on
// shows as removable chips under the bar, so the page itself stays clean.

// Which panel is open, so it stays open while the page redraws behind it.
let ADV_OPEN = null;
const ADV_DEFAULT = { inc: [], exc: [], match: 'all', format: '', yFrom: 0, yTo: 0 };
function advState(key) { return { ...ADV_DEFAULT, ...(prefs.get(`${key}Adv`, {}) || {}) }; }
function advSave(key, st) { prefs.set(`${key}Adv`, { inc: st.inc, exc: st.exc, match: st.match, format: st.format, yFrom: st.yFrom, yTo: st.yTo }); }
const advId = (x) => `${x.t}:${x.n}`;
const advHas = (list, t, n) => list.some((x) => x.t === t && x.n === n);
function advActive(st) { return st.inc.length + st.exc.length + (st.format ? 1 : 0) + (st.yFrom || st.yTo ? 1 : 0); }

// Does one show or series pass the filters? fields: { genres, tags, format, year }
function advMatch(st, e, q) {
  const has = (x) => (x.t === 'g' ? e.genres || [] : e.tags || []).includes(x.n);
  if (st.inc.length && !(st.match === 'any' ? st.inc.some(has) : st.inc.every(has))) return false;
  if (st.exc.some(has)) return false;
  if (st.format && e.format !== st.format) return false;
  if (st.yFrom && (e.year || 0) < st.yFrom) return false;
  if (st.yTo && (!e.year || e.year > st.yTo)) return false;
  if (q) {
    const w = norm(q);
    if (!(norm(e.title).includes(w) || norm(e.romaji || '').includes(w) || (e.genres || []).some((g) => norm(g).includes(w)) || (e.tags || []).some((g) => norm(g).includes(w)))) return false;
  }
  return true;
}

// opts: { key, items, query, onQuery(q), placeholder, formats: [[value, label]], years: bool,
//         sorts: [[value, label]], sort, onSort(v), onChange(), total (count shown) }
function advBar(opts) {
  const st = advState(opts.key);
  const changed = () => { advSave(opts.key, st); opts.onChange(); };
  const count = (field) => { const m = new Map(); for (const e of opts.items) for (const g of e[field] || []) m.set(g, (m.get(g) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); };
  const genres = count('genres'), tags = count('tags');
  let openPanel = null;
  const close = () => { ADV_OPEN = null; if (openPanel) { openPanel.remove(); openPanel = null; } document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', onEsc, true); };
  // Escape closes an open panel before anything else sees it.
  const onEsc = (e) => { if (e.key === 'Escape' && openPanel) { e.preventDefault(); e.stopPropagation(); close(); } };
  const outside = (e) => {
    if (!openPanel || !openPanel.isConnected) { document.removeEventListener('pointerdown', outside, true); return; }
    if (!openPanel.contains(e.target) && !e.target.closest('.adv-pill')) close();
  };
  const panel = (pill, build, keep) => {
    const again = openPanel && openPanel._pill === pill;
    close();
    if (again && !keep) return;
    ADV_OPEN = { key: opts.key, k: pill.dataset.k };
    const p = h('div', { class: 'adv-panel', role: 'dialog' });
    p._pill = pill;
    build(p);
    pill.parentNode.append(p);
    const r = pill.getBoundingClientRect(), pr = pill.parentNode.getBoundingClientRect();
    p.style.left = `${Math.max(0, Math.min(r.left - pr.left, pr.width - p.offsetWidth))}px`;
    openPanel = p;
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    document.addEventListener('keydown', onEsc, true);
  };
  // Click once to include, twice to leave out, a third time to clear.
  const triChip = (t, n, c) => {
    const inc = advHas(st.inc, t, n), exc = advHas(st.exc, t, n);
    return h('button', { class: 'adv-chip' + (inc ? ' inc' : exc ? ' exc' : ''), title: inc ? 'Included. Click to leave it out' : exc ? 'Left out. Click to clear' : 'Click to include', onclick: (ev) => {
      ev.stopPropagation();
      st.inc = st.inc.filter((x) => !(x.t === t && x.n === n)); st.exc = st.exc.filter((x) => !(x.t === t && x.n === n));
      if (!inc && !exc) st.inc.push({ t, n }); else if (inc) st.exc.push({ t, n });
      changed();
    } }, inc ? icon('check') : exc ? icon('close') : null, n, h('i', {}, String(c)));
  };
  const listPanel = (t, rows, label) => (p) => {
    const find = h('input', { class: 'text-input adv-find', type: 'search', placeholder: `Find a ${label}`, spellcheck: 'false' });
    find.addEventListener('keydown', (e) => e.stopPropagation());
    const grid = h('div', { class: 'adv-grid' });
    const draw = () => { const w = find.value.trim().toLowerCase(); grid.replaceChildren(...rows.filter(([n]) => !w || n.toLowerCase().includes(w)).slice(0, 120).map(([n, c]) => triChip(t, n, c))); };
    p._redraw = draw;
    find.addEventListener('input', draw);
    p.append(h('div', { class: 'adv-ph' }, h('b', {}, label === 'tag' ? 'Tags' : 'Genres'),
      h('div', { class: 'seg sm-seg' }, [['all', 'Match all'], ['any', 'Match any']].map(([k, n]) => h('button', { class: st.match === k ? 'on' : '', onclick: (ev) => { ev.stopPropagation(); st.match = k; changed(); ev.target.parentNode.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === ev.target)); } }, n)))),
    h('div', { class: 'help' }, 'Click once to include, twice to leave out.'), ...(rows.length > 24 ? [find] : []), grid);
    draw();
    setTimeout(() => { if (rows.length > 24) find.focus(); }, 30);
  };
  const pill = (label, n, build, k) => {
    const b = h('button', { class: 'adv-pill' + (n ? ' on' : ''), 'data-k': k || label }, label, n ? h('i', {}, String(n)) : null, icon('chevronDown'));
    b.onclick = () => panel(b, build);
    // Reopen the panel that was open before the page redrew.
    if (ADV_OPEN && ADV_OPEN.key === opts.key && ADV_OPEN.k === (k || label)) setTimeout(() => { if (b.isConnected) panel(b, build, true); }, 0);
    return b;
  };
  const nG = st.inc.filter((x) => x.t === 'g').length + st.exc.filter((x) => x.t === 'g').length;
  const nT = st.inc.filter((x) => x.t === 't').length + st.exc.filter((x) => x.t === 't').length;

  const search = h('input', { class: 'text-input adv-q', type: 'search', placeholder: opts.placeholder || 'Search', value: opts.query || '', spellcheck: 'false' });
  search.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { search.value = ''; opts.onQuery(''); } });
  search.addEventListener('input', () => opts.onQuery(search.value));

  const pills = [];
  if (genres.length) pills.push(pill('Genres', nG, listPanel('g', genres, 'genre'), 'genres'));
  if (tags.length) pills.push(pill('Tags', nT, listPanel('t', tags, 'tag'), 'tags'));
  if (opts.formats && opts.formats.length) pills.push(pill(st.format ? (opts.formats.find((f) => f[0] === st.format) || [0, 'Format'])[1] : opts.formatLabel || 'Format', st.format ? 1 : 0, (p) => {
    p.append(h('div', { class: 'adv-ph' }, h('b', {}, opts.formatLabel || 'Format')), h('div', { class: 'adv-list' }, [['', 'Any'], ...opts.formats].map(([v, n]) => h('button', { class: 'adv-opt' + (st.format === v ? ' on' : ''), onclick: () => { st.format = v; close(); changed(); } }, n))));
  }, 'format'));
  if (opts.years) {
    const yrs = [...new Set(opts.items.map((e) => e.year).filter(Boolean))].sort((a, b) => b - a);
    if (yrs.length) pills.push(pill(st.yFrom || st.yTo ? `${st.yFrom || 'Any'} to ${st.yTo || 'now'}` : 'Year', st.yFrom || st.yTo ? 1 : 0, (p) => {
      const sel = (v, on) => h('select', { class: 'text-input', onchange: (e) => on(Number(e.target.value)) }, h('option', { value: '0' }, 'Any'), yrs.map((y) => h('option', { value: String(y), selected: y === v }, String(y))));
      p.append(h('div', { class: 'adv-ph' }, h('b', {}, 'Year')), h('div', { class: 'row adv-years' }, 'From', sel(st.yFrom, (v) => { st.yFrom = v; changed(); }), 'to', sel(st.yTo, (v) => { st.yTo = v; changed(); })));
    }, 'year'));
  }
  if (opts.sorts) pills.push(pill(`Sort: ${(opts.sorts.find((s) => s[0] === opts.sort) || opts.sorts[0])[1]}`, 0, (p) => {
    p.append(h('div', { class: 'adv-ph' }, h('b', {}, 'Sort by')), h('div', { class: 'adv-list' }, opts.sorts.map(([v, n]) => h('button', { class: 'adv-opt' + (opts.sort === v ? ' on' : ''), onclick: () => { close(); opts.onSort(v); } }, n))));
  }, 'sort'));
  const any = advActive(st);
  const clear = () => { st.inc = []; st.exc = []; st.format = ''; st.yFrom = 0; st.yTo = 0; changed(); };
  const active = any ? h('div', { class: 'adv-active' },
    ...st.inc.map((x) => h('button', { class: 'adv-tag inc', title: 'Remove', onclick: () => { st.inc = st.inc.filter((y) => advId(y) !== advId(x)); changed(); } }, x.n, icon('close'))),
    ...st.exc.map((x) => h('button', { class: 'adv-tag exc', title: 'Remove', onclick: () => { st.exc = st.exc.filter((y) => advId(y) !== advId(x)); changed(); } }, `Not ${x.n}`, icon('close'))),
    st.format ? h('button', { class: 'adv-tag', onclick: () => { st.format = ''; changed(); } }, (opts.formats.find((f) => f[0] === st.format) || [0, st.format])[1], icon('close')) : null,
    st.yFrom || st.yTo ? h('button', { class: 'adv-tag', onclick: () => { st.yFrom = 0; st.yTo = 0; changed(); } }, `${st.yFrom || 'Any'} to ${st.yTo || 'now'}`, icon('close')) : null,
    opts.total != null ? h('span', { class: 'adv-count' }, `${opts.total} ${opts.total === 1 ? 'result' : 'results'}`) : null,
    h('button', { class: 'link-btn', onclick: clear }, 'Clear all')) : null;
  return h('div', { class: 'adv' },
    h('div', { class: 'adv-bar' }, h('div', { class: 'adv-qwrap' }, icon('search'), search), ...pills),
    active);
}
