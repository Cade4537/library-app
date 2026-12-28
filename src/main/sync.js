// 0.33.0: Sync between your PCs (a "profile" with no server and no password).
//
// Two PCs are paired once with a short code. After that, while both are on and can reach each other
// over your home network or Tailscale (never the open internet), each sends the other its own history
// every few minutes: play sessions and daily totals, music, anime and manga, plus your library edits
// (favorites, names, notes, ratings, hidden, status, categories) and your preferences (theme, key
// binds, reading and watch sites). Sign ins, keys, install folders and other per PC settings never
// leave the PC.
//
// History is kept per PC: each PC's own numbers are stored under that PC, and Statistics adds them
// up. Nothing is ever counted twice, however often they sync. Library edits and preferences go by
// "newest change wins".

const http = require('http');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const { isTailscale, lanAddresses, tailscaleAddress } = require('./remote');

const PORT = 47393;
const LIMIT = 60 * 1024 * 1024;
const EVERY = 5 * 60 * 1000;
const SYNC_FIELDS = ['customName', 'favorite', 'hidden', 'notes', 'rating', 'status'];
// Preferences that belong to one PC (window sizes, this screen's zoom) stay put.
const LOCAL_PREFS = /^(lib\.(readerDockW|uiZoom|seenVersion|size|sideCollapsed|capture.*|pad.*|tv.*)|cv\..*)$/;

const isPrivate = (ip) => { const v = String(ip || '').replace(/^::ffff:/, ''); return /^10\./.test(v) || /^192\.168\./.test(v) || /^172\.(1[6-9]|2\d|3[01])\./.test(v) || v === '127.0.0.1' || v === '::1'; };
const allowed = (ip) => isPrivate(ip) || isTailscale(ip);
const token = () => crypto.randomBytes(24).toString('base64url');
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(crypto.randomBytes(8), (b) => CODE_ABC[b % CODE_ABC.length]).join('');

// The same game on both PCs: launcher items share an id (like steam:730); your own items match by name.
function itemKey(it) {
  if (!it) return '';
  if (String(it.id).startsWith('manual:')) return `manual:${String(it.customName || it.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;
  return String(it.id);
}

class Sync {
  // d: { store, guard (DataGuard, for the preferences mirror), onPrefs(values), onState(state), onMerged(), log }
  constructor(d) {
    this.d = d;
    this.server = null;
    this.code = null; // { code, until }
    this.busy = false;
    this.timer = null;
    this.fails = new Map();
    this.lastError = '';
  }

  get st() { return this.d.store.data; }
  get s() { return this.st.settings; }
  get enabled() { return !!this.s.syncEnabled; }
  deviceId() { if (!this.st.syncDeviceId) { this.st.syncDeviceId = crypto.randomUUID(); this.d.store.saveSoon(); } return this.st.syncDeviceId; }
  deviceName() { return String(this.s.syncDeviceName || os.hostname() || 'This PC').slice(0, 40); }
  // Peers hold their pairing tokens, so they live in a setting whose name marks it secret (encrypted on disk).
  peers() { return Array.isArray(this.s.syncPeersSecret) ? this.s.syncPeersSecret : []; }
  setPeers(list) { this.s.syncPeersSecret = list; this.d.store.changed(); }
  addresses() { return [tailscaleAddress(), ...lanAddresses()].filter(Boolean); }

  state() {
    return {
      enabled: this.enabled, port: PORT, deviceId: this.deviceId(), deviceName: this.deviceName(), profile: this.s.syncProfileName || '',
      addresses: this.addresses(), tailscale: tailscaleAddress(), listening: !!this.server, error: this.serverError || '',
      code: this.code && this.code.until > Date.now() ? this.code : null, busy: this.busy,
      peers: this.peers().map((p) => ({ id: p.id, name: p.name, addrs: p.addrs, lastSync: p.lastSync || 0, lastAddr: p.lastAddr || '', error: p.error || '', lastChanges: p.lastChanges || 0 })),
    };
  }
  emit() { if (this.d.onState) this.d.onState(this.state()); }

  // ---------- on and off ----------
  start() {
    if (!this.enabled || this.server) return;
    const srv = http.createServer((req, res) => this.handle(req, res).catch((e) => this.send(res, 500, { error: e.message })));
    srv.on('error', (e) => { this.serverError = e.code === 'EADDRINUSE' ? `Port ${PORT} is in use by another program.` : e.message; this.server = null; this.emit(); });
    srv.listen(PORT, '0.0.0.0', () => { this.serverError = ''; this.emit(); });
    this.server = srv;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.syncAll().catch(() => {}), EVERY);
    setTimeout(() => this.syncAll().catch(() => {}), 20 * 1000);
    this.emit();
  }
  stop() {
    clearInterval(this.timer); this.timer = null;
    if (this.server) { try { this.server.close(); } catch {} }
    this.server = null;
    this.emit();
  }
  setEnabled(on) { this.s.syncEnabled = !!on; this.d.store.changed(); if (on) this.start(); else this.stop(); return this.state(); }

  makeCode() { this.code = { code: newCode(), until: Date.now() + 10 * 60 * 1000 }; this.emit(); return this.state(); }

  // ---------- the server ----------
  send(res, code, obj, gz) {
    const body = Buffer.from(JSON.stringify(obj));
    if (gz) { res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }); res.end(zlib.gzipSync(body)); return; }
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(body);
  }
  async body(req) {
    const chunks = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > LIMIT) throw new Error('Too large'); chunks.push(c); }
    let buf = Buffer.concat(chunks);
    if (/gzip/i.test(req.headers['content-encoding'] || '')) buf = zlib.gunzipSync(buf);
    return JSON.parse(buf.toString('utf8') || '{}');
  }
  async handle(req, res) {
    const ip = req.socket.remoteAddress;
    if (!allowed(ip)) return this.send(res, 403, { error: 'Only your own network or Tailscale' });
    const f = this.fails.get(ip) || { n: 0, until: 0 };
    if (f.until > Date.now()) return this.send(res, 429, { error: 'Too many tries. Wait a few minutes.' });
    const bad = () => { f.n++; if (f.n >= 6) { f.until = Date.now() + 10 * 60 * 1000; f.n = 0; } this.fails.set(ip, f); };
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && url.pathname === '/sync/pair') {
      const b = await this.body(req);
      if (!this.code || this.code.until < Date.now() || String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '') !== this.code.code) { bad(); return this.send(res, 403, { error: 'That code is wrong or has run out. Make a new one on the other PC.' }); }
      if (!b.device || !b.device.id || b.device.id === this.deviceId() || typeof b.token !== 'string') return this.send(res, 400, { error: 'Bad request' });
      this.code = null;
      const inTok = token();
      const addrs = [...new Set([String(ip).replace(/^::ffff:/, ''), ...(b.device.addrs || [])])].slice(0, 8);
      const list = this.peers().filter((p) => p.id !== b.device.id);
      list.push({ id: b.device.id, name: String(b.device.name || 'Other PC').slice(0, 40), addrs, out: b.token, in: inTok, paired: Date.now() });
      this.setPeers(list);
      this.emit();
      if (this.d.log) this.d.log(`sync: paired with ${b.device.name}`);
      setTimeout(() => this.syncAll().catch(() => {}), 3000);
      return this.send(res, 200, { device: { id: this.deviceId(), name: this.deviceName(), addrs: this.addresses() }, token: inTok });
    }
    if (req.method === 'POST' && url.pathname === '/sync/exchange') {
      const peer = this.peers().find((p) => p.id === req.headers['x-cv-device'] && p.in && p.in === req.headers['x-cv-sync']);
      if (!peer) { bad(); return this.send(res, 403, { error: 'Not paired' }); }
      const b = await this.body(req);
      this.merge(b, peer);
      peer.lastSync = Date.now(); peer.error = '';
      const a = String(ip).replace(/^::ffff:/, '');
      if (!peer.addrs.includes(a)) peer.addrs = [a, ...peer.addrs].slice(0, 8);
      this.setPeers(this.peers());
      this.emit();
      return this.send(res, 200, this.payload(peer.id), true);
    }
    return this.send(res, 404, { error: 'Not found' });
  }

  // ---------- the client ----------
  async post(addr, path, obj, headers = {}) {
    const host = addr.includes(':') ? `[${addr}]` : addr;
    const body = zlib.gzipSync(Buffer.from(JSON.stringify(obj)));
    const r = await fetch(`http://${host}:${PORT}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', ...headers }, body, signal: AbortSignal.timeout(30000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `The other PC answered ${r.status}`);
    return j;
  }

  // On this PC: type the other PC's address and the code it shows.
  async pair(address, code) {
    if (!this.enabled) this.setEnabled(true);
    const addr = String(address || '').trim().replace(/^https?:\/\//, '').replace(/:\d+$/, '').replace(/[[\]/]/g, '');
    if (!allowed(addr)) return { ok: false, error: 'Use the other PC\'s home network address (like 192.168.1.20) or its Tailscale address (100.x.x.x).' };
    const outForThem = token();
    try {
      const r = await this.post(addr, '/sync/pair', { code, token: outForThem, device: { id: this.deviceId(), name: this.deviceName(), addrs: this.addresses() } });
      const list = this.peers().filter((p) => p.id !== r.device.id);
      list.push({ id: r.device.id, name: String(r.device.name || 'Other PC').slice(0, 40), addrs: [...new Set([addr, ...(r.device.addrs || [])])].slice(0, 8), out: r.token, in: outForThem, paired: Date.now() });
      this.setPeers(list);
      this.emit();
      const s = await this.syncWith(list[list.length - 1], { first: true });
      return { ok: true, name: r.device.name, synced: s.ok, error: s.ok ? '' : s.error };
    } catch (e) {
      return { ok: false, error: /fetch failed|ECONNREFUSED|timeout|abort/i.test(e.message) ? `Could not reach ${addr}. Check that Crimson Vault is open there with Sync on, and that both PCs are on the same network or Tailscale.` : e.message };
    }
  }

  async syncWith(peer, opts = {}) {
    const order = [...peer.addrs].sort((a, b) => (b === peer.lastAddr) - (a === peer.lastAddr) || isTailscale(b) - isTailscale(a));
    let err = '';
    for (const a of order) {
      try {
        const r = await this.post(a, '/sync/exchange', this.payload(peer.id, opts), { 'x-cv-device': this.deviceId(), 'x-cv-sync': peer.out });
        this.merge(r, peer);
        const p = this.peers().find((x) => x.id === peer.id);
        if (p) { p.lastSync = Date.now(); p.lastAddr = a; p.error = ''; this.setPeers(this.peers()); }
        return { ok: true };
      } catch (e) { err = e.message; }
    }
    const p = this.peers().find((x) => x.id === peer.id);
    if (p) { p.error = /fetch failed|ECONNREFUSED|timeout|abort|EHOSTUNREACH/i.test(err) ? 'Not reachable right now' : err; this.setPeers(this.peers()); }
    return { ok: false, error: p ? p.error : err };
  }

  async syncAll() {
    if (!this.enabled || this.busy || !this.peers().length) return;
    this.busy = true; this.emit();
    try { for (const p of this.peers()) await this.syncWith(p); } finally { this.busy = false; this.emit(); }
  }

  removePeer(id) { this.setPeers(this.peers().filter((p) => p.id !== id)); this.emit(); return this.state(); }

  // ---------- what is sent ----------
  // This PC's own history (never what it got from others), so nothing is counted twice.
  ownBucket() {
    const d = this.st;
    const names = {};
    const sessions = [];
    for (const x of (d.sessions || []).slice(-1500)) {
      const it = d.items[x.id];
      const k = it ? itemKey(it) : String(x.id);
      if (it) names[k] = it.customName || it.name;
      sessions.push({ k, s: x.s, e: x.e, c: x.console ? 1 : undefined });
    }
    const days = this.d.localDays ? this.d.localDays() : {};
    const m = d.music || {};
    const a = d.anime || {};
    return {
      deviceId: this.deviceId(), deviceName: this.deviceName(), at: Date.now(),
      sessions, names, days,
      music: { songs: m.songs || {}, artists: m.artists || {}, albums: m.albums || {}, months: m.months || {} },
      anime: { series: a.series || {} },
    };
  }
  meta() {
    const items = {};
    for (const it of Object.values(this.st.items)) {
      if (!it.edits) continue;
      const k = itemKey(it);
      const f = {};
      for (const field of SYNC_FIELDS) if (it.edits[field]) f[field] = [it[field] === undefined ? null : it[field], it.edits[field]];
      if (it.edits.categoryId && it.categoryId) f.category = [this.d.store.categoryPath ? this.d.store.categoryPath(it.categoryId) : '', it.edits.categoryId];
      if (Object.keys(f).length) items[k] = f;
    }
    return items;
  }
  prefs() {
    const all = this.d.guard ? this.d.guard.mirrorGet() : {};
    const values = {};
    for (const [k, v] of Object.entries(all)) if (!LOCAL_PREFS.test(k)) values[k] = v;
    return { at: this.st.prefsAt || 0, values };
  }
  payload(forPeer, opts = {}) {
    const others = Object.values(this.st.syncDevices || {}).filter((b) => b.deviceId !== forPeer);
    return { v: 1, profile: this.s.syncProfileName || '', self: this.ownBucket(), others, meta: this.meta(), prefs: this.prefs(), force: !!opts.force };
  }

  // ---------- what is received ----------
  merge(p, peer) {
    if (!p || p.v !== 1) return;
    const d = this.st;
    if (!d.syncDevices || typeof d.syncDevices !== 'object') d.syncDevices = {};
    const me = this.deviceId();
    for (const b of [p.self, ...(p.others || [])]) {
      if (!b || !b.deviceId || b.deviceId === me) continue;
      const old = d.syncDevices[b.deviceId];
      if (!old || (b.at || 0) > (old.at || 0)) d.syncDevices[b.deviceId] = b;
    }
    if (p.profile && !this.s.syncProfileName) this.s.syncProfileName = String(p.profile).slice(0, 40);
    // Library edits: the newest change wins, field by field.
    const byKey = new Map(Object.values(d.items).map((it) => [itemKey(it), it]));
    let changed = 0;
    for (const [k, f] of Object.entries(p.meta || {})) {
      const it = byKey.get(k);
      if (!it) continue;
      it.edits = it.edits || {};
      for (const field of SYNC_FIELDS) {
        const v = f[field];
        if (!v || !(v[1] > (it.edits[field] || 0))) continue;
        it[field] = v[0]; it.edits[field] = v[1]; changed++;
      }
      if (f.category && f.category[0] && f.category[1] > (it.edits.categoryId || 0)) {
        const id = this.d.store.makeCategoryPath ? this.d.store.makeCategoryPath(f.category[0]) : this.d.store.resolveCategoryPath(f.category[0]);
        if (id) { it.categoryId = id; it.catAuto = false; it.edits.categoryId = f.category[1]; changed++; }
      }
    }
    // Preferences: the PC whose preferences changed last wins (or a one time transfer, always).
    const pr = p.prefs;
    if (pr && pr.values && Object.keys(pr.values).length && (p.force || (pr.at || 0) > (d.prefsAt || 0)) && this.d.onPrefs) {
      d.prefsAt = Math.max(d.prefsAt || 0, pr.at || Date.now());
      this.d.onPrefs(pr.values);
    }
    if (peer && peer.id) { const pp = this.peers().find((x) => x.id === peer.id); if (pp) { pp.lastChanges = changed; pp.lastPrefs = !!(pr && pr.values && (p.force || (pr.at || 0) >= (d.prefsAt || 0))); } }
    this.d.store.changed();
    if (this.d.onMerged) this.d.onMerged({ peer: peer && peer.name, changed });
  }

  // ---------- one time transfer, by file ----------
  exportFile() { return { ...this.payload(null, { force: true }), file: 'crimson-vault-sync', exportedAt: Date.now() }; }
  importFile(obj) {
    if (!obj || obj.file !== 'crimson-vault-sync') return { ok: false, error: 'That is not a Crimson Vault sync file.' };
    this.merge({ ...obj, force: true }, { name: obj.self && obj.self.deviceName });
    return { ok: true, from: obj.self && obj.self.deviceName };
  }
}

module.exports = { Sync, itemKey, PORT };
