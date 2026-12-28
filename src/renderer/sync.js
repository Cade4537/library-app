/* global api, S, $, h, icon, prefs, fillEl, showToast, toggleRow, openSettings, applyTheme, applyAccent, render, timeAgo, confirmBox */
// 0.33.0: Settings, Sync: link this PC to your others (like your laptop) through your home network or
// Tailscale. History, library edits and preferences sync; sign ins and keys never leave the PC.


function syncAgo(t) { return t ? (typeof timeAgo === 'function' ? timeAgo(t).toLowerCase() : new Date(t).toLocaleString()) : 'never'; }

function syncSettings() {
  if (!S.sync) S.sync = { enabled: false, peers: [] };
  const box = h('div', { class: 'sy' });
  const draw = (st) => {
    if (st) S.sync = st;
    const s = S.sync;
    const toggle = toggleRow('Sync with my other PCs', 'Play history and statistics, music, anime and manga, favorites, names, notes, ratings, categories and your preferences. Never sign ins, keys or install folders.', !!s.enabled, async (v) => draw(await api.syncSet(v)));
    if (!s.enabled) { fillEl(box, toggle); return; }
    const prof = h('input', { class: 'text-input', value: s.profile || '', placeholder: 'Your profile name, like Caden', maxlength: '40', spellcheck: 'false' });
    const dev = h('input', { class: 'text-input', value: s.deviceName || '', placeholder: 'This PC, like Desktop', maxlength: '40', spellcheck: 'false' });
    const saveNames = async () => draw(await api.syncNames(prof.value.trim(), dev.value.trim()));
    for (const i of [prof, dev]) { i.addEventListener('keydown', (e) => e.stopPropagation()); i.addEventListener('change', saveNames); }
    const addr = h('input', { class: 'text-input', placeholder: 'Other PC address, like 100.101.102.103', spellcheck: 'false' });
    const code = h('input', { class: 'text-input sy-code-in', placeholder: 'Code', maxlength: '9', spellcheck: 'false' });
    for (const i of [addr, code]) i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') doPair(); });
    const pairBtn = h('button', { class: 'btn primary' }, icon('link'), 'Pair');
    const doPair = async () => {
      if (!addr.value.trim() || !code.value.trim()) { showToast('Type the other PC\'s address and the code it shows', 'error'); return; }
      pairBtn.disabled = true; pairBtn.textContent = 'Pairing';
      const r = await api.syncPair(addr.value.trim(), code.value.trim());
      pairBtn.disabled = false;
      if (!r.ok) { showToast(r.error, 'error'); draw(); return; }
      showToast(r.synced ? `Paired with ${r.name} and synced` : `Paired with ${r.name}. ${r.error || ''}`);
      draw(await api.syncState());
    };
    pairBtn.onclick = doPair;
    const c = s.code;
    const mine = s.addresses || [];
    fillEl(box,
      toggle,
      s.error ? h('div', { class: 'note err' }, s.error) : null,
      h('div', { class: 'row sy-names' },
        h('div', { class: 'field' }, h('label', {}, 'Profile'), prof),
        h('div', { class: 'field' }, h('label', {}, 'This PC'), dev)),
      h('div', { class: 'sy-cols' },
        h('div', { class: 'sy-card' },
          h('b', {}, 'Let another PC pair with this one'),
          h('div', { class: 'help' }, 'On the other PC, type one of these addresses and the code.'),
          h('div', { class: 'sy-addrs' }, mine.length ? mine.map((a) => h('button', { class: 'chip', title: 'Copy', onclick: () => { navigator.clipboard.writeText(a).catch(() => {}); showToast(`Copied ${a}`); } }, a === s.tailscale ? 'Tailscale ' : 'Home network ', h('code', {}, a))) : h('span', { class: 'help' }, 'No network found.')),
          c ? h('div', { class: 'sy-code', title: 'Click to copy', onclick: () => { navigator.clipboard.writeText(c.code).catch(() => {}); showToast('Code copied'); } }, h('span', {}, c.code.slice(0, 4)), h('span', {}, c.code.slice(4)), h('i', { class: 'sy-left', 'data-until': String(c.until) }, `works for ${Math.max(1, Math.round((c.until - Date.now()) / 60000))} min, once`))
            : h('button', { class: 'btn', onclick: async () => draw(await api.syncCode()) }, icon('sparkle'), 'Show a pairing code')),
        h('div', { class: 'sy-card' },
          h('b', {}, 'Pair with another PC'),
          h('div', { class: 'help' }, 'Turn on Sync there, press Show a pairing code, then type what it shows here.'),
          h('div', { class: 'row', style: { gap: '8px' } }, addr, code, pairBtn))),
      h('div', { class: 'sy-peers' },
        h('div', { class: 'sec-head' }, h('h3', { class: 'section-title' }, 'Paired PCs'),
          s.peers.length ? h('button', { class: 'btn', disabled: !!s.busy, onclick: async () => { draw(await api.syncNow()); showToast('Synced'); } }, icon('refresh'), s.busy ? 'Syncing' : 'Sync now') : null),
        s.peers.length ? s.peers.map((p) => h('div', { class: 'sy-peer' },
          h('span', { class: 'sy-dot' + (p.error ? ' off' : p.lastSync ? ' on' : '') }),
          h('div', { class: 'sy-pi' }, h('b', {}, p.name), h('span', {}, p.error ? `${p.error} · last synced ${syncAgo(p.lastSync)}` : `Synced ${syncAgo(p.lastSync)}${p.lastAddr ? ` · ${p.lastAddr}` : ''}${p.lastChanges ? ` · ${p.lastChanges} library ${p.lastChanges === 1 ? 'change' : 'changes'} came in` : ''}`)),
          h('button', { class: 'btn', title: 'Copy everything to that PC now: history, library edits, and your preferences even if theirs are newer', onclick: async () => { const r = await api.syncSend(p.id); showToast(r.ok ? `Sent everything to ${p.name}` : r.error, r.ok ? 'info' : 'error'); draw(await api.syncState()); } }, 'Send everything'),
          h('button', { class: 'icon-btn', title: 'Unpair', onclick: async () => { const ok = typeof confirmBox === 'function' ? await confirmBox(`Unpair ${p.name}?`, 'Its history stays here; nothing new comes in.', 'Unpair') : true; if (ok) draw(await api.syncRemove(p.id)); } }, icon('close'))))
          : h('div', { class: 'help' }, 'No PCs paired yet.')),
      h('div', { class: 'sy-card' },
        h('b', {}, 'One time transfer, by file'),
        h('div', { class: 'help' }, 'For a PC that cannot reach this one: save a file here, open it there (Import), and everything comes across once. The file holds no sign ins or keys.'),
        h('div', { class: 'row', style: { gap: '8px' } },
          h('button', { class: 'btn', onclick: async () => { const r = await api.syncExport(); if (r.ok) showToast('Saved the transfer file', 'info', { label: 'Show', run: () => api.showFile(r.file) }); } }, icon('download'), 'Save transfer file'),
          h('button', { class: 'btn', onclick: async () => { const r = await api.syncImport(); if (r.ok) showToast(`Brought in everything from ${r.from || 'that PC'}`); else if (r.error) showToast(r.error, 'error'); } }, icon('folder'), 'Import a file'))),
      h('div', { class: 'help' }, 'Both PCs need Crimson Vault open with Sync on. Away from home, both need Tailscale signed in to the same account. If Windows asks, allow Crimson Vault on private networks.'));
  };
  draw();
  api.syncState().then(draw).catch(() => {});
  // The pairing code's minutes count down on their own.
  const tick = setInterval(() => { if (!box.isConnected) { clearInterval(tick); return; } const el = box.querySelector('.sy-left'); if (!el) return; const left = Number(el.dataset.until) - Date.now(); if (left <= 0) { api.syncState().then(draw); return; } el.textContent = `works for ${Math.max(1, Math.round(left / 60000))} min, once`; }, 20000);
  return [h('div', { class: 'section-label' }, 'Sync'), h('div', { class: 'field' }, box), ...(typeof workspaceSettings === 'function' ? workspaceSettings() : []), ...dataSettings()];
}

// 0.35.0: Settings, Your data: the library backups Crimson Vault keeps, and the reader's sign ins.
function dataSettings() {
  const list = h('div', { class: 'bk-list' }, h('div', { class: 'help' }, 'Loading'));
  const draw = (items) => {
    if (!items.length) { list.replaceChildren(h('div', { class: 'help' }, 'No backups yet. The first one is made the next time Crimson Vault starts.')); return; }
    list.replaceChildren(...items.slice(0, 12).map((b) => h('div', { class: 'bk-row' },
      h('div', {}, h('b', {}, b.name.replace(/^library-|\.json$/g, '').replace('before-restore-', 'before a restore, ').replace('before-', 'before version ')), h('span', {}, `${new Date(b.at).toLocaleString()} · ${(b.size / 1024).toFixed(0)} KB`)),
      h('button', { class: 'btn', onclick: async () => {
        const ok = typeof confirmBox === 'function' ? await confirmBox('Restore this backup?', 'Your library, play history and settings go back to how they were then, and Crimson Vault restarts. A copy of how things are now is kept, so you can undo this.', 'Restore and restart') : true;
        if (!ok) return;
        const r = await api.backupsRestore(b.name);
        if (!r.ok) showToast(r.error || 'Could not restore it', 'error');
      } }, 'Restore'))));
  };
  if (api.backupsList) api.backupsList().then(draw).catch(() => draw([]));
  return [h('div', { class: 'section-label' }, 'Your data'),
    h('div', { class: 'field' }, h('label', {}, 'Library backups'), h('div', { class: 'help' }, 'A copy of your library is kept every day (the last 7) and before every update. If something goes wrong, put one back.'), list),
    h('div', { class: 'field' }, h('label', {}, 'Reader sign ins'), h('div', { class: 'help' }, 'Signs you out of every site you used in the manga reader and clears its saved pages.'),
      h('button', { class: 'btn', onclick: async () => { const r = await api.readerClear(); showToast(r.ok ? 'Cleared the reader' : r.error, r.ok ? 'info' : 'error'); } }, icon('close'), 'Clear the reader'))];
}

// A small sync light in the top bar while Sync is on with a paired PC.
function syncIndicator() {
  if (!S.sync) S.sync = { enabled: false, peers: [] };
  let b = document.getElementById('syncBtn');
  const s = S.sync || {};
  const show = s.enabled && s.peers && s.peers.length;
  if (!show) { if (b) b.hidden = true; return; }
  if (!b) {
    b = h('button', { id: 'syncBtn', class: 'icon-btn', onclick: () => openSettings('sync') }, icon('refresh'), h('i', { class: 'sy-light' }));
    const anchor = document.getElementById('settingsBtn');
    if (anchor) anchor.parentNode.insertBefore(b, anchor);
  }
  b.hidden = false;
  const newest = Math.max(0, ...s.peers.map((p) => p.lastSync || 0));
  const bad = s.peers.every((p) => p.error);
  b.classList.toggle('busy', !!s.busy);
  b.classList.toggle('bad', !!bad);
  b.title = s.busy ? 'Syncing with your other PCs' : `${bad ? 'Your other PCs are not reachable right now. ' : ''}Last synced ${syncAgo(newest)} (${s.peers.map((p) => p.name).join(', ')})`;
}

document.addEventListener('DOMContentLoaded', () => {
  if (!api.syncState) return;
  api.syncState().then((st) => { S.sync = st || S.sync; syncIndicator(); }).catch(() => {});
  if (api.onSyncState) api.onSyncState((st) => {
    const before = S.sync && S.sync.peers && Math.max(0, ...(S.sync.peers || []).map((p) => p.lastSync || 0));
    S.sync = st; syncIndicator();
    const after = Math.max(0, ...(st.peers || []).map((p) => p.lastSync || 0));
    // Fresh numbers from another PC: redraw Statistics if it is open.
    if (after > before && S.view && S.view.type === 'stats' && typeof renderStats === 'function') renderStats();
  });
  // Preferences that came from another PC: apply the look now; the rest is read as you go.
  window.addEventListener('cv-prefs', () => {
    if (typeof applyTheme === 'function') applyTheme(prefs.get('theme', 'classic'));
    if (typeof applyAccent === 'function') applyAccent(prefs.get('accent', 'crimson'));
    if (typeof render === 'function') render();
  });
  setInterval(syncIndicator, 60 * 1000);
});
