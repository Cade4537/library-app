// 0.37.0: Two monitors. Crimson Vault arranges your screens: the app windows you choose (Discord, say)
// go to a monitor and part of it, the Vault itself stays where you want it, and a second Vault screen
// (the guide, pinned: your Discord call, friends, alerts, now playing) fills the space you give it.
// Windows does not let one app hold another's window safely, so the Vault places them side by side.

const path = require('path');
const { BrowserWindow, screen } = require('electron');

const REGIONS = ['full', 'left', 'right', 'left2', 'right1', 'left1', 'right2', 'top', 'bottom'];
const DEFAULT = { on: false, vault: { monitor: -1, region: 'full' }, side: { on: true, monitor: 0, region: 'right1' }, rules: [{ proc: 'Discord', label: 'Discord', monitor: 0, region: 'left2' }] };

function regionRect(a, region) {
  const W = a.width, H = a.height;
  const r = { x: a.x, y: a.y, width: W, height: H };
  if (region === 'left') r.width = Math.floor(W / 2);
  else if (region === 'right') { r.x = a.x + Math.floor(W / 2); r.width = W - Math.floor(W / 2); }
  else if (region === 'left2') r.width = Math.floor((W * 2) / 3);
  else if (region === 'right1') { r.x = a.x + Math.floor((W * 2) / 3); r.width = W - Math.floor((W * 2) / 3); }
  else if (region === 'left1') r.width = Math.floor(W / 3);
  else if (region === 'right2') { r.x = a.x + Math.floor(W / 3); r.width = W - Math.floor(W / 3); }
  else if (region === 'top') r.height = Math.floor(H / 2);
  else if (region === 'bottom') { r.y = a.y + Math.floor(H / 2); r.height = H - Math.floor(H / 2); }
  return r;
}

class Workspace {
  // d: { store, getWindow(), getPad(), preload, page, sendTo, log }
  constructor(d) { this.d = d; this.side = null; this.timer = null; }
  get cfg() {
    const s = this.d.store.data.settings;
    if (!s.workspace || typeof s.workspace !== 'object') s.workspace = JSON.parse(JSON.stringify(DEFAULT));
    return s.workspace;
  }
  displays() {
    const prim = screen.getPrimaryDisplay().id;
    const list = screen.getAllDisplays().slice().sort((a, b) => a.bounds.x - b.bounds.x);
    return list.map((x, i) => ({
      i, id: x.id, primary: x.id === prim, w: Math.round(x.size.width * x.scaleFactor), h: Math.round(x.size.height * x.scaleFactor),
      label: list.length === 2 ? (i === 0 ? 'Left monitor' : 'Right monitor') : `Monitor ${i + 1}`, area: x.workArea,
    }));
  }
  state() { return { ...this.cfg, displays: this.displays().map(({ area, ...rest }) => rest), sideOpen: !!(this.side && !this.side.isDestroyed()) }; }

  set(patch) {
    const c = this.cfg;
    if ('on' in patch) c.on = !!patch.on;
    const spot = (v) => ({ monitor: Math.max(-1, Math.min(8, Number(v.monitor))), region: REGIONS.includes(v.region) ? v.region : 'full' });
    if (patch.vault) c.vault = spot(patch.vault);
    if (patch.side) c.side = { on: !!patch.side.on, ...spot(patch.side) };
    if (Array.isArray(patch.rules)) c.rules = patch.rules.slice(0, 20).map((r) => ({ proc: String(r.proc || '').replace(/\.exe$/i, '').replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 60), label: String(r.label || r.proc || '').slice(0, 40), ...spot(r) })).filter((r) => r.proc);
    this.d.store.changed();
    this.apply(true);
    return this.state();
  }

  start() { this.apply(false); }
  stop() { clearInterval(this.timer); this.timer = null; this.closeSide(); }

  // Arrange everything. force: also windows that were placed before (the Arrange now button).
  apply(force) {
    const c = this.cfg;
    clearInterval(this.timer); this.timer = null;
    if (!c.on) { this.closeSide(); return; }
    const ds = this.displays();
    // The second Vault screen.
    if (c.side.on && ds.length > 1 && ds[c.side.monitor]) this.openSide(regionRect(ds[c.side.monitor].area, c.side.region));
    else this.closeSide();
    // The Vault itself.
    const win = this.d.getWindow();
    if (win && !win.isDestroyed() && c.vault.monitor >= 0 && ds[c.vault.monitor]) {
      const r = regionRect(ds[c.vault.monitor].area, c.vault.region);
      if (win.isMaximized()) win.unmaximize();
      win.setBounds(r);
      if (c.vault.region === 'full') win.maximize();
    }
    this.placeApps(force);
    // New windows (an app you open later) are placed as they appear.
    this.timer = setInterval(() => this.placeApps(false), 6000);
  }
  placeApps(force) {
    const pad = this.d.getPad();
    if (!pad || !pad.place) return;
    for (const r of this.cfg.rules) pad.place(r.proc, r.monitor, r.region, force);
  }

  openSide(r) {
    if (this.side && !this.side.isDestroyed()) { this.side.setBounds(r); return; }
    this.side = new BrowserWindow({
      ...r, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, show: false, backgroundColor: '#0d0d10', title: 'Crimson Vault side screen',
      webPreferences: { preload: this.d.preload, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    this.side.loadFile(this.d.page, { query: { side: '1' } });
    this.side.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//i.test(url)) require('electron').shell.openExternal(url); return { action: 'deny' }; });
    this.side.webContents.on('will-navigate', (e) => e.preventDefault());
    this.side.once('ready-to-show', () => { if (this.side) this.side.showInactive(); });
    this.side.on('closed', () => { this.side = null; });
  }
  closeSide() { if (this.side && !this.side.isDestroyed()) this.side.close(); this.side = null; }
  sideWindow() { return this.side && !this.side.isDestroyed() ? this.side : null; }
}

module.exports = { Workspace, REGIONS, regionRect };
