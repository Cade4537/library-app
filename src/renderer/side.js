/* global api, S, h, icon, prefs, openGuide, renderGuide, fillEl, showToast */
// 0.37.0: Two monitors. The second Vault screen (this page with ?side=1) is the guide, pinned open and
// filling its part of a monitor: your Discord call, friends, alerts, now playing. Pages, details and
// settings open in the main window. Settings, Two monitors (at the bottom) sets it all up.

const SIDE = !!(window.library && window.library.isSide);
if (SIDE) {
  document.documentElement.classList.add('overlay-mode', 'side-mode');
  document.addEventListener('DOMContentLoaded', () => document.body.classList.add('overlay-mode', 'side-mode'));
}

document.addEventListener('DOMContentLoaded', () => {
  if (!SIDE) return;
  // The main window sends notifications, saves alerts and shows What's new; never twice.
  window.friendAlerts = () => {};
  window.pushAlert = () => {};
  window.whatsNew = () => {};
  const setPref = prefs.set;
  prefs.set = (k, v) => { if (k !== 'seenVersion') setPref(k, v); };
  // The guide stays open here.
  window.closeGuide = () => false;
  const forward = (name, cmd) => {
    const real = window[name];
    if (typeof real !== 'function') return;
    window[name] = (...a) => { const c = cmd(...a); if (!c) return real(...a); api.sideCommand(c); return undefined; };
  };
  forward('setView', (v) => (v && typeof v === 'object' ? { view: v } : null));
  forward('openDetails', (id) => (id ? { details: id } : null));
  forward('openSettings', () => ({ settings: true }));
  setTimeout(() => { openGuide(); }, 300);
  // Keep it fresh: the guide redraws with live updates; this also redraws every half minute.
  setInterval(() => { if (typeof renderGuide === 'function' && !document.querySelector('#modalRoot .modal-back')) renderGuide(); }, 30000);
});

// ---------- Settings, Two monitors ----------
const WS_REGIONS = [['full', 'All of it'], ['left', 'Left half'], ['right', 'Right half'], ['left2', 'Left two thirds'], ['right1', 'Right third'], ['left1', 'Left third'], ['right2', 'Right two thirds'], ['top', 'Top half'], ['bottom', 'Bottom half']];
const WS_PRESETS = [['Discord', 'Discord'], ['Spotify', 'Spotify'], ['obs64', 'OBS Studio'], ['chrome', 'Chrome'], ['msedge', 'Edge'], ['firefox', 'Firefox'], ['steamwebhelper', 'Steam'], ['Teams', 'Teams']];
function workspaceSettings() {
  const box = h('div', { class: 'ws' });
  let st = null;
  const save = async (patch) => { st = await api.wsSet(patch); draw(); };
  const monSel = (v, on, allowNone) => h('select', { class: 'text-input ws-sel', onchange: (e) => on(Number(e.target.value)) },
    allowNone ? h('option', { value: '-1', selected: v === -1 }, 'Leave it where it is') : null,
    (st.displays || []).map((d) => h('option', { value: String(d.i), selected: d.i === v }, `${d.label}${d.primary ? ' (main)' : ''} · ${d.w} × ${d.h}`)));
  const regSel = (v, on) => h('select', { class: 'text-input ws-sel', onchange: (e) => on(e.target.value) }, WS_REGIONS.map(([k, n]) => h('option', { value: k, selected: k === v }, n)));
  // A little picture of your monitors with what goes where.
  const map = () => {
    const ds = st.displays || [];
    if (!ds.length) return null;
    const maxW = Math.max(...ds.map((d) => d.w));
    const parts = (i) => {
      const out = [];
      if (st.side.on && st.side.monitor === i) out.push(['Vault side screen', st.side.region, 'side']);
      if (st.vault.monitor === i) out.push(['Crimson Vault', st.vault.region, 'vault']);
      for (const r of st.rules) if (r.monitor === i) out.push([r.label || r.proc, r.region, 'app']);
      return out;
    };
    const pos = { full: [0, 0, 1, 1], left: [0, 0, 0.5, 1], right: [0.5, 0, 0.5, 1], left2: [0, 0, 0.667, 1], right1: [0.667, 0, 0.333, 1], left1: [0, 0, 0.333, 1], right2: [0.333, 0, 0.667, 1], top: [0, 0, 1, 0.5], bottom: [0, 0.5, 1, 0.5] };
    return h('div', { class: 'ws-map' }, ds.map((d) => h('div', { class: 'ws-mon', style: { aspectRatio: `${d.w} / ${d.h}`, height: `${Math.round(150 * (d.w / maxW) ** 0.5)}px` } },
      h('span', { class: 'ws-mlabel' }, `${d.label}${d.primary ? ' · main' : ''}`),
      parts(d.i).map(([n, r, k]) => { const p = pos[r] || pos.full; return h('div', { class: `ws-part ws-${k}`, style: { left: `${p[0] * 100}%`, top: `${p[1] * 100}%`, width: `${p[2] * 100}%`, height: `${p[3] * 100}%` } }, n); }))));
  };
  const draw = () => {
    if (!st) { fillEl(box, h('div', { class: 'help' }, 'Loading')); return; }
    const toggle = toggleRow('Arrange my monitors', 'Crimson Vault puts the apps you choose on the monitor and part of it you pick, keeps itself where you want it, and fills the rest with a second Vault screen: your Discord call, friends, alerts and what is playing.', !!st.on, (v) => save({ on: v }));
    if (!st.on) { fillEl(box, toggle); return; }
    const one = (st.displays || []).length < 2;
    const addName = h('input', { class: 'text-input', placeholder: 'Or type the app\'s program name, like Spotify', spellcheck: 'false' });
    addName.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') add(addName.value.trim()); });
    const add = (proc, label) => { if (!proc) return; if (st.rules.some((r) => r.proc.toLowerCase() === proc.toLowerCase())) { showToast('That app is already on the list'); return; } save({ rules: [...st.rules, { proc, label: label || proc, monitor: 0, region: 'full' }] }); };
    fillEl(box, toggle,
      one ? h('div', { class: 'note' }, 'Only one monitor is connected right now. Everything waits until the second one is back.') : null,
      map(),
      h('div', { class: 'ws-row' }, h('b', {}, 'Vault side screen'),
        h('label', { class: 'ws-check' }, h('input', { type: 'checkbox', checked: !!st.side.on, onchange: (e) => save({ side: { ...st.side, on: e.target.checked } }) }), 'Show it'),
        monSel(st.side.monitor, (v) => save({ side: { ...st.side, monitor: v } })), regSel(st.side.region, (v) => save({ side: { ...st.side, region: v } }))),
      h('div', { class: 'ws-row' }, h('b', {}, 'Crimson Vault'), monSel(st.vault.monitor, (v) => save({ vault: { ...st.vault, monitor: v } }), true), st.vault.monitor >= 0 ? regSel(st.vault.region, (v) => save({ vault: { ...st.vault, region: v } })) : null),
      ...st.rules.map((r, i) => h('div', { class: 'ws-row' }, h('b', { title: `Program: ${r.proc}` }, r.label || r.proc),
        monSel(r.monitor, (v) => { const l = st.rules.slice(); l[i] = { ...r, monitor: v }; save({ rules: l }); }),
        regSel(r.region, (v) => { const l = st.rules.slice(); l[i] = { ...r, region: v }; save({ rules: l }); }),
        h('button', { class: 'icon-btn', title: `Stop arranging ${r.label || r.proc}`, onclick: () => save({ rules: st.rules.filter((_, j) => j !== i) }) }, icon('close')))),
      h('div', { class: 'ws-add' }, h('span', { class: 'help' }, 'Add an app:'),
        WS_PRESETS.filter(([p]) => !st.rules.some((r) => r.proc.toLowerCase() === p.toLowerCase())).map(([p, n]) => h('button', { class: 'chip', onclick: () => add(p, n) }, icon('plus'), n)),
        addName, h('button', { class: 'btn', onclick: () => add(addName.value.trim()) }, 'Add')),
      h('div', { class: 'row', style: { gap: '8px', marginTop: '6px' } },
        h('button', { class: 'btn primary', onclick: async () => { await api.wsArrange(); showToast('Arranged your monitors'); } }, icon('refresh'), 'Arrange now')),
      h('div', { class: 'help' }, 'Apps you add are moved when they open (checked every few seconds) and when you press Arrange now; after that you can move them yourself. Apps that run as administrator cannot be moved. Games choose their own monitor.'));
  };
  draw();
  api.wsState().then((s) => { st = s; draw(); }).catch(() => {});
  return [h('div', { class: 'section-label' }, 'Two monitors'), h('div', { class: 'field' }, box)];
}
