// Phone remote: a small web app served on your home network. Open it on your phone to browse
// the library, start games on this PC, install owned games, and manage storage for installed games.
// Pairing uses a secret link (shown as a QR code in Settings). Only devices on your own network
// (private addresses) can connect, and every request must carry the secret.
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = 47820;

// Compares secrets without leaking how much matched.
function safeEq(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}
// Only plain IP addresses or localhost may be used to reach the remote. This blocks web pages
// that point their own domain name at your PC (DNS rebinding) from talking to it.
function hostOk(host) {
  const h = String(host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  return h === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || /^[0-9a-f:]+$/i.test(h);
}
const fails = new Map(); // ip -> { n, until }

// Your PC's address on the home network. Virtual adapters (Hyper-V, WSL, VirtualBox, VMware,
// VPNs) also have private addresses, but a phone can't reach them, so they go last.
const VIRTUAL = /vethernet|virtual|vmware|vbox|hyper-v|wsl|loopback|tailscale|zerotier|hamachi|radmin|nordlynx|wireguard|tap|tun|docker|bluetooth/i;
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || !isPrivate(a.address) || /^169\.254\./.test(a.address)) continue;
      let score = 0;
      if (VIRTUAL.test(name)) score -= 10;
      if (/wi-?fi|wlan|wireless|ethernet/i.test(name)) score += 2;
      if (/^192\.168\./.test(a.address)) score += 1;
      if (/^192\.168\.56\./.test(a.address)) score -= 10; // VirtualBox host only
      out.push({ ip: a.address, score });
    }
  }
  return out.sort((x, y) => y.score - x.score).map((x) => x.ip);
}
// 0.28.0: Tailscale, a free private network that links your own devices anywhere (phone on mobile
// data, at a friend's). Its addresses (100.64.0.0/10 and fd7a:115c:a1e0::/48) can only be reached by
// devices signed in to your Tailscale account, so the remote stays private, just not tied to Wi-Fi.
// Off unless you turn it on. Nothing is ever opened to the open internet.
function isTailscale(ip) {
  const v = String(ip || '').replace(/^::ffff:/, '').toLowerCase();
  const m = /^100\.(\d{1,3})\./.exec(v);
  if (m) { const b = +m[1]; return b >= 64 && b <= 127; }
  return /^fd7a:115c:a1e0:/.test(v);
}
function tailscaleAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if ((a.family === 'IPv4' || a.family === 4) && isTailscale(a.address)) return a.address;
  }
  return null;
}
function isPrivate(ip) {
  const v = String(ip || '').replace(/^::ffff:/, '');
  return /^10\./.test(v) || /^192\.168\./.test(v) || /^172\.(1[6-9]|2\d|3[01])\./.test(v) || v === '127.0.0.1' || v === '::1' || /^169\.254\./.test(v);
}

class RemoteServer {
  // api: { library(), launch(id), install(id), uninstall(id), drives(), status() }
  constructor(store, api) {
    this.store = store;
    this.api = api;
    this.server = null;
    this.error = null;
  }

  get token() {
    const s = this.store.data.settings;
    if (!s.remoteToken) { s.remoteToken = crypto.randomBytes(18).toString('base64url'); this.store.changed(); }
    return s.remoteToken;
  }

  info() {
    const ips = lanAddresses();
    const ts = this.store.data.settings.remoteTailscale ? tailscaleAddress() : null;
    return {
      on: !!this.server, port: PORT, ips, url: ips.length ? `http://${ips[0]}:${PORT}/?t=${this.token}` : null, error: this.error,
      tailscale: !!this.store.data.settings.remoteTailscale, tsIp: ts, tsUrl: ts ? `http://${ts}:${PORT}/?t=${this.token}` : null,
    };
  }

  newToken() { this.store.data.settings.remoteToken = crypto.randomBytes(18).toString('base64url'); this.store.changed(); return this.info(); }

  start() {
    if (this.server) return this.info();
    this.error = null;
    const srv = http.createServer((req, res) => this.handle(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch {} }));
    srv.on('error', (e) => { this.error = e.code === 'EADDRINUSE' ? `Port ${PORT} is busy` : e.message; this.server = null; });
    srv.listen(PORT, '0.0.0.0');
    srv.keepAliveTimeout = 5000;
    srv.headersTimeout = 10000;
    srv.requestTimeout = 20000;
    srv.maxHeadersCount = 40;
    this.server = srv;
    return this.info();
  }

  stop() {
    if (this.server) { this.server.close(); this.server.closeAllConnections && this.server.closeAllConnections(); }
    this.server = null;
  }

  fail(ip) {
    const f = fails.get(ip) || { n: 0, until: 0, first: Date.now() };
    if (Date.now() - f.first > 10 * 60 * 1000) { f.n = 0; f.first = Date.now(); }
    if (++f.n >= 15) { f.until = Date.now() + 10 * 60 * 1000; f.n = 0; f.first = Date.now(); }
    fails.set(ip, f);
    if (fails.size > 200) fails.delete(fails.keys().next().value);
  }

  authed(req) {
    const t = this.token;
    const cookie = String(req.headers.cookie || '').split(';').map((x) => x.trim()).find((x) => x.startsWith('cv_t='));
    let given = req.headers['x-cv-token'] || '';
    if (!given && cookie) { try { given = decodeURIComponent(cookie.slice(5)); } catch { given = ''; } }
    return safeEq(given, t);
  }

  send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...extra });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }

  async handle(req, res) {
    const ip = String(req.socket.remoteAddress || '');
    const viaTs = isTailscale(ip) && !!this.store.data.settings.remoteTailscale;
    if (!isPrivate(ip) && !viaTs) return this.send(res, 403, { error: 'Only your home network (or your Tailscale, if turned on) can use this.' });
    if (!hostOk(req.headers.host)) return this.send(res, 403, { error: 'Open this with the address shown in Crimson Vault.' });
    // Too many wrong codes from one device: wait 10 minutes.
    const f = fails.get(ip);
    if (f && f.until > Date.now()) return this.send(res, 429, { error: 'Too many tries. Wait a few minutes.' });
    const url = new URL(req.url, 'http://x');
    // Pairing: the QR link carries the secret once; it is kept in a cookie after that.
    if (url.pathname === '/' && url.searchParams.get('t')) {
      if (!safeEq(url.searchParams.get('t'), this.token)) { this.fail(ip); return this.send(res, 403, '<h3 style="font-family:sans-serif">This pairing link is old. Scan the QR code in Crimson Vault again.</h3>', 'text/html; charset=utf-8'); }
      return this.send(res, 302, '', 'text/plain', { Location: '/', 'Set-Cookie': `cv_t=${encodeURIComponent(this.token)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict` });
    }
    if (!this.authed(req)) {
      if (req.headers['x-cv-token'] || /cv_t=/.test(String(req.headers.cookie || ''))) this.fail(ip);
      if (url.pathname === '/') return this.send(res, 401, PAIR_PAGE, 'text/html; charset=utf-8');
      return this.send(res, 401, { error: 'Not paired' });
    }
    if (url.pathname === '/') return this.send(res, 200, PHONE_PAGE, 'text/html; charset=utf-8', { 'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https:; style-src 'unsafe-inline'; script-src 'unsafe-inline'" });
    if (url.pathname.startsWith('/cover/')) {
      const id = decodeURIComponent(url.pathname.slice(7));
      const it = this.store.data.items[id];
      if (!it || !it.cover || !fs.existsSync(it.cover)) return this.send(res, 404, '');
      res.writeHead(200, { 'Content-Type': /\.png$/i.test(it.cover) ? 'image/png' : 'image/jpeg', 'Cache-Control': 'private, max-age=86400' });
      return fs.createReadStream(it.cover).pipe(res);
    }
    if (url.pathname === '/api/library' && req.method === 'GET') return this.send(res, 200, await this.api.library());
    if (url.pathname === '/api/drives' && req.method === 'GET') return this.send(res, 200, await this.api.drives());
    if (url.pathname === '/api/status' && req.method === 'GET') return this.send(res, 200, await this.api.status());
    // Music: what is playing, and play, pause and skip.
    if (url.pathname === '/api/media' && req.method === 'GET') return this.send(res, 200, this.api.media ? await this.api.media(url.searchParams.get('k') || '') : { active: false });
    const mc = url.pathname.match(/^\/api\/media\/(toggle|next|prev)$/);
    if (mc && req.method === 'POST') { if (this.api.mediaCommand) this.api.mediaCommand(mc[1]); return this.send(res, 200, { ok: true }); }
    // Your accent color from the app, so the phone matches it.
    if (url.pathname === '/api/look' && req.method === 'GET') return this.send(res, 200, this.api.look ? this.api.look() : {});
    // Anime: your list, episodes, watching on the PC, and the reel on the PC screen.
    if (url.pathname === '/api/anime' && req.method === 'GET') return this.send(res, 200, this.api.anime ? await this.api.anime() : { configured: false, entries: [] });
    const an = url.pathname.match(/^\/api\/anime\/(next|prev|watch)\/(\d{1,9})$/);
    if (an && req.method === 'POST') {
      if (an[1] === 'watch') return this.send(res, 200, this.api.animeWatch ? await this.api.animeWatch(an[2]) : { ok: false });
      return this.send(res, 200, this.api.animeStep ? await this.api.animeStep(an[2], an[1] === 'next' ? 1 : -1) : { ok: false });
    }
    const sp = url.pathname.match(/^\/api\/spin\/(game|anime)$/);
    if (sp && req.method === 'POST') return this.send(res, 200, this.api.spin ? this.api.spin(sp[1]) : { ok: false });
    // Arcade: open a game on the PC and use the phone as its controller.
    if (url.pathname === '/api/arcade' && req.method === 'GET') return this.send(res, 200, this.api.arcade ? await this.api.arcade() : { games: [] });
    const ao = url.pathname.match(/^\/api\/arcade\/open\/([a-z0-9]{1,20})$/);
    if (ao && req.method === 'POST') return this.send(res, 200, this.api.arcadeOpen ? this.api.arcadeOpen(ao[1]) : { ok: false });
    if (url.pathname === '/api/arcade/close' && req.method === 'POST') return this.send(res, 200, this.api.arcadeClose ? this.api.arcadeClose() : { ok: false });
    if (url.pathname === '/api/pad' && req.method === 'POST') return this.send(res, 200, this.api.pad ? this.api.pad(url.searchParams.get('m')) : { ok: false });
    // Reading list (manga, manhwa, manhua).
    if (url.pathname === '/api/manga' && req.method === 'GET') return this.send(res, 200, this.api.manga ? await this.api.manga() : { configured: false, entries: [] });
    const mo = url.pathname.match(/^\/api\/manga\/(open|next|prev)\/(\d{1,9})$/);
    if (mo && req.method === 'POST') {
      if (!this.api.mangaOpen) return this.send(res, 200, { ok: false });
      return this.send(res, 200, mo[1] === 'open' ? await this.api.mangaOpen(mo[2]) : await this.api.mangaStep(mo[2], mo[1] === 'next' ? 1 : -1));
    }
    // Mouse and keyboard.
    if (url.pathname === '/api/input' && req.method === 'GET') return this.send(res, 200, { on: this.api.inputOn ? this.api.inputOn() : false });
    const im = url.pathname.match(/^\/api\/input\/(move|click|scroll|text|key)$/);
    if (im && req.method === 'POST') {
      // 0.35.0: at most 120 inputs a second, so a bad connection replaying requests cannot flood the PC.
      const sec = Math.floor(Date.now() / 1000);
      if (this.inSec !== sec) { this.inSec = sec; this.inCount = 0; }
      if (++this.inCount > 120) return this.send(res, 429, { ok: false });
      const q = Object.fromEntries([...url.searchParams].map(([k, v]) => [k, String(v).slice(0, 220)]));
      return this.send(res, 200, this.api.input ? this.api.input(im[1], q) : { ok: false });
    }
    // Sound: Sonar channels and Windows volume.
    if (url.pathname === '/api/sound' && req.method === 'GET') return this.send(res, 200, this.api.sound ? await this.api.sound() : { sonar: null, system: false });
    const sm = url.pathname.match(/^\/api\/sound\/(volume|mute|chatmix|system)$/);
    if (sm && req.method === 'POST') {
      const q = Object.fromEntries([...url.searchParams].map(([k, v]) => [k, String(v).slice(0, 40)]));
      return this.send(res, 200, this.api.soundSet ? await this.api.soundSet(sm[1], q) : { ok: false });
    }
    const m = url.pathname.match(/^\/api\/(launch|install|uninstall)\/(.+)$/);
    if (m && req.method === 'POST') {
      const id = decodeURIComponent(m[2]);
      if (!this.store.data.items[id]) return this.send(res, 404, { error: 'Not found' });
      return this.send(res, 200, await this.api[m[1]](id));
    }
    return this.send(res, 404, { error: 'Not found' });
  }
}

const PAIR_PAGE = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Crimson Vault</title>
<body style="margin:0;background:#0a0a0b;color:#eee;font-family:system-ui,Segoe UI,sans-serif;display:grid;place-items:center;height:100vh;text-align:center;padding:24px">
<div><div style="font-size:44px">💎</div><h2>Not paired yet</h2><p style="color:#999">On your PC, open Crimson Vault > Settings > Phone remote and scan the QR code with this phone.</p></div></body>`;

// The phone app: one page, no outside files.
const PHONE_PAGE = String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0a0a0b"><title>Crimson Vault</title>
<style>
:root{--bg:#0a0a0b;--p:#141417;--p2:#1d1d21;--line:#2a2a30;--t:#f2f2f4;--m:#9b9ba3;--a:#e11d2e;--a2:#ff3b4b}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}html,body{margin:0;background:var(--bg);color:var(--t);font:15px/1.4 system-ui,'Segoe UI',sans-serif}
header{position:sticky;top:0;z-index:5;background:linear-gradient(var(--bg) 70%,transparent);padding:14px 16px 10px;padding-top:max(14px,env(safe-area-inset-top))}
.brand{display:flex;align-items:center;gap:8px;font-weight:800;letter-spacing:.14em;font-size:12px;text-transform:uppercase;color:var(--m)}
.gem{width:18px;height:16px;background:linear-gradient(160deg,#ff5a64,#a3101e);clip-path:polygon(18% 0,82% 0,100% 33%,50% 100%,0 33%)}
.tabs{display:flex;gap:6px;margin-top:12px}.tabs button{white-space:nowrap;flex:1;height:38px;border-radius:10px;border:1px solid var(--line);background:var(--p);color:var(--m);font-weight:700}
.tabs button.on{background:var(--a);border-color:var(--a);color:#fff}
.tabs{display:none}
.tbtn{display:flex;align-items:center;gap:10px;width:100%;height:48px;margin-top:12px;padding:0 14px;border-radius:14px;border:1px solid var(--line);background:var(--p);color:var(--t);font-weight:800;font-size:16px}
.tbtn .ti{width:30px;height:30px;border-radius:9px;background:var(--a);display:grid;place-items:center;font-size:16px}.tbtn .tv{margin-left:auto;color:var(--m);font-size:13px;font-weight:600}
.tmenu{position:fixed;inset:0;z-index:60;background:rgba(0,0,0,.6);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);display:flex;align-items:flex-start;justify-content:center;padding:70px 14px 14px}
.tmenu[hidden]{display:none}.tgrid{width:100%;max-width:520px;display:grid;grid-template-columns:1fr 1fr;gap:10px}
.tgrid button{display:flex;flex-direction:column;align-items:flex-start;gap:8px;padding:14px;border-radius:16px;border:1px solid var(--line);background:#141418;color:var(--t);text-align:left;min-height:92px}
.tgrid button .ti{width:36px;height:36px;border-radius:11px;background:var(--p2);display:grid;place-items:center;font-size:19px}.tgrid button.on{border-color:var(--a)}.tgrid button.on .ti{background:var(--a)}
.tgrid button b{font-size:15px}.tgrid button span{color:var(--m);font-size:12px;line-height:1.3}
.bar{display:flex;gap:8px;margin-top:10px}input{flex:1;height:40px;border-radius:10px;border:1px solid var(--line);background:var(--p);color:var(--t);padding:0 12px;font-size:15px}
.seg{display:flex;gap:6px;margin-top:10px;overflow-x:auto}.seg button{flex:none;height:32px;padding:0 12px;border-radius:999px;border:1px solid var(--line);background:var(--p);color:var(--m);font-weight:600}
.seg button.on{background:#fff;color:#000}
main{padding:6px 16px 90px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:12px}
.card{position:relative;border:0;padding:0;background:none;color:inherit;text-align:left}
.art{aspect-ratio:2/3;border-radius:10px;overflow:hidden;background:var(--p2);position:relative;box-shadow:0 6px 16px rgba(0,0,0,.4)}
.art img{width:100%;height:100%;object-fit:cover;display:block}
.art .ini{position:absolute;inset:0;display:grid;place-items:center;font-size:30px;font-weight:800;color:rgba(255,255,255,.5);background:linear-gradient(155deg,#5a1622,#1a0a0d)}
.card.ni .art{filter:grayscale(.8) brightness(.6)}.tag{position:absolute;left:6px;bottom:6px;font-size:10px;font-weight:800;padding:2px 6px;border-radius:5px;background:rgba(0,0,0,.75)}
.tag.run{background:#3ddc84;color:#06210f}.name{font-size:12px;margin-top:6px;color:#d4d4da;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sheet{position:fixed;inset:0;z-index:20;background:rgba(0,0,0,.6);display:none;align-items:flex-end}.sheet.on{display:flex}
.sheet .in{width:100%;background:var(--p);border-radius:18px 18px 0 0;padding:18px 16px;padding-bottom:max(18px,env(safe-area-inset-bottom));animation:up .25s ease-out}
@keyframes up{from{transform:translateY(40px);opacity:0}}
.sh-top{display:flex;gap:14px}.sh-art{width:90px;flex:none}.sh-name{font-size:20px;font-weight:800}.sh-sub{color:var(--m);font-size:13px;margin-top:4px}
.btns{display:flex;flex-direction:column;gap:8px;margin-top:16px}.btn{height:48px;border-radius:12px;border:1px solid var(--line);background:var(--p2);color:var(--t);font-size:16px;font-weight:700}
.btn.pri{background:var(--a);border-color:var(--a);color:#fff}.btn.dan{color:#ff8f99;border-color:#4a2229;background:transparent}
.drive{background:var(--p);border:1px solid var(--line);border-radius:14px;padding:14px;margin-bottom:10px}.drive b{font-size:16px}
.meter{height:8px;border-radius:5px;background:var(--p2);overflow:hidden;margin:8px 0 6px}.meter span{display:block;height:100%;background:linear-gradient(90deg,var(--a),var(--a2))}
.row{display:flex;align-items:center;gap:12px;padding:10px;border-radius:12px;background:var(--p);border:1px solid var(--line);margin-bottom:8px}
.row .thumb{width:40px;flex:none}.row .tx{flex:1;min-width:0}.row .tx div:first-child{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.row .tx div+div{color:var(--m);font-size:12px}
.row button{height:34px;padding:0 12px;border-radius:9px;border:1px solid #4a2229;background:transparent;color:#ff8f99;font-weight:700}
.now{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:linear-gradient(90deg,rgba(61,220,132,.18),transparent);border:1px solid rgba(61,220,132,.35);margin-bottom:12px}
.toast{position:fixed;left:16px;right:16px;bottom:max(16px,env(safe-area-inset-bottom));background:#1d1d21;border:1px solid var(--line);border-left:3px solid var(--a);padding:12px 14px;border-radius:12px;opacity:0;transform:translateY(20px);transition:.25s;z-index:30}
.toast.on{opacity:1;transform:none}.empty{color:var(--m);text-align:center;padding:40px 10px}
h3{font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--m);margin:18px 0 8px}
.mini{display:flex;align-items:center;gap:10px;padding:8px 8px 8px 10px;border-radius:12px;background:var(--p);border:1px solid var(--line);margin-bottom:12px}
.mini img,.mini .na{width:40px;height:40px;border-radius:7px;object-fit:cover;flex:none;background:var(--p2)}
.mini .tx{flex:1;min-width:0}.mini .tx div:first-child{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.mini .tx div+div{color:var(--m);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ic{width:44px;height:44px;flex:none;border-radius:50%;border:0;background:var(--p2);color:var(--t);display:grid;place-items:center}
.ic svg{width:20px;height:20px;fill:currentColor}.ic.big{width:72px;height:72px;background:#fff;color:#000}.ic.big svg{width:30px;height:30px}
.player{display:grid;gap:18px;justify-items:center;text-align:center;padding-top:10px}
.cover{width:min(78vw,340px);aspect-ratio:1;border-radius:16px;overflow:hidden;background:var(--p2);box-shadow:0 20px 50px rgba(0,0,0,.6)}
.cover img{width:100%;height:100%;object-fit:cover;display:block}
.ptitle{font-size:21px;font-weight:800;max-width:90vw}.partist{color:var(--m);margin-top:4px}
.prog{width:min(84vw,360px);height:5px;border-radius:3px;background:var(--p2);overflow:hidden}.prog span{display:block;height:100%;background:var(--a)}
.times{width:min(84vw,360px);display:flex;justify-content:space-between;color:var(--m);font-size:12px;margin-top:-12px;font-variant-numeric:tabular-nums}
.ctl{display:flex;align-items:center;gap:22px}
.snd{margin-top:26px;text-align:left;width:100%}
.ch{display:grid;grid-template-columns:42px 64px 1fr 40px;align-items:center;gap:10px;padding:8px 10px;border-radius:12px;background:var(--p);border:1px solid var(--line);margin-bottom:8px}
.ch.off{opacity:.55}.ch .ic{width:42px;height:42px}.ch .ic.on{background:rgba(225,29,46,.25);color:#ff8f99}
.ch b{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ch span{text-align:right;color:var(--m);font-size:13px;font-variant-numeric:tabular-nums}
input[type=range]{-webkit-appearance:none;appearance:none;height:34px;border-radius:4px;background:linear-gradient(90deg,var(--c,var(--a)) var(--v,50%),var(--p2) var(--v,50%)) 0 50%/100% 6px no-repeat;border:0;padding:0;margin:0;touch-action:none}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.5)}
.sysv{display:flex;gap:10px;align-items:center}.sysv .btn{flex:1;height:48px}
.modes{display:flex;gap:6px;margin-bottom:10px}.modes button{flex:1;height:36px;border-radius:10px;border:1px solid var(--line);background:var(--p);color:var(--m);font-weight:700}.modes button.on{background:#fff;color:#000}
.note2{color:var(--m);font-size:12.5px;margin:6px 2px 10px}
.roll{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 12px}.roll button{height:44px;border-radius:12px;border:1px solid var(--line);background:var(--p);color:var(--t);font-weight:700;font-size:14px}.roll .pri{background:var(--a);border-color:var(--a);color:#fff}
.an-seg{display:flex;gap:6px;overflow-x:auto;margin:0 0 10px}.an-seg button{flex:none;height:34px;padding:0 12px;border-radius:999px;border:1px solid var(--line);background:var(--p);color:var(--t);font-weight:600;font-size:13px}.an-seg button.on{background:var(--t);color:#000}
.an-pick{display:flex;gap:14px;padding:14px;border-radius:16px;background:linear-gradient(135deg,rgba(225,29,46,.25),var(--p));border:1px solid var(--a);margin-bottom:12px}.an-pick img{width:84px;height:120px;border-radius:10px;object-fit:cover}.an-pick b{font-size:17px}
.an-pick .ri{flex:1;display:flex;flex-direction:column;gap:5px;min-width:0}.an-pick .rs{color:var(--m);font-size:12.5px}
.an-pick .ph{width:84px;height:120px;border-radius:10px;background:var(--p2);flex:none}.an-pick .rb{display:flex;gap:6px;margin-top:auto;flex-wrap:wrap}.an-pick .rb button,.an-pick .rb a{height:34px;padding:0 12px;border-radius:9px;border:1px solid var(--line);background:var(--p2);color:var(--t);font-weight:700;font-size:13px;display:inline-flex;align-items:center;text-decoration:none}.an-pick .rb .go{background:var(--a);border-color:var(--a);color:#fff}
.ag{display:grid;grid-template-columns:1fr 1fr;gap:8px}.ag button{text-align:left;padding:12px;border-radius:14px;border:1px solid var(--line);background:var(--p);color:var(--t);display:flex;flex-direction:column;gap:3px;min-height:86px}
.ag b{font-size:14.5px}.ag span{color:var(--m);font-size:12px;line-height:1.3}.ag i{font-style:normal;color:var(--a);font-size:11.5px;margin-top:auto}
.gpad{position:fixed;inset:0;z-index:50;background:#0b0b0d;display:flex;flex-direction:column;touch-action:none;user-select:none;-webkit-user-select:none}
.gpad-top{display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid var(--line);width:100%;box-sizing:border-box}.gpad-top b{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gpad-top button{height:34px;padding:0 12px;border-radius:9px;border:1px solid var(--line);background:var(--p2);color:var(--t);font-weight:700}
.gpad-body{flex:1;display:flex;align-items:center;justify-content:space-between;padding:14px 18px;gap:12px}
.dpad{position:relative;width:min(44vw,210px);aspect-ratio:1}
.dpad button,.abxy button,.mid button{position:absolute;border:1px solid #2a2a30;background:#1c1c21;color:#e6e6ea;font-weight:800;font-size:18px;touch-action:none}
.dpad button{width:34%;height:34%;border-radius:12px}.dpad .u{left:33%;top:0}.dpad .d{left:33%;bottom:0}.dpad .l{left:0;top:33%}.dpad .r{right:0;top:33%}
.abxy{position:relative;width:min(44vw,210px);aspect-ratio:1}.abxy button{width:36%;height:36%;border-radius:50%;font-size:20px}
.abxy .a{left:32%;bottom:0;background:#1f6f3a;border-color:#2e9c55}.abxy .b{right:0;top:32%;background:#7a1f26;border-color:#b02a35}.abxy .x{left:0;top:32%;background:#1f4b85;border-color:#2c6bc0}.abxy .y{left:32%;top:0;background:#7a6214;border-color:#b08d1c}
.mid{position:relative;width:110px;height:60px;flex:none}.mid button{width:48px;height:34px;border-radius:999px;font-size:12px;top:13px}.mid .v{left:0}.mid .m{right:0}
.gpad button.on{filter:brightness(1.6);transform:scale(.95)}
.gpad-top button.on{background:var(--a);border-color:var(--a);color:#fff}
.gswipe{flex:1;margin:10px 12px;border-radius:18px;border:1px dashed #33333a;background:radial-gradient(120% 90% at 50% 30%,#18181d,#0f0f12);display:grid;place-items:center;position:relative;touch-action:none;color:#4a4a52;font-size:13px;text-align:center;padding:16px}
.gswipe i{position:absolute;font-style:normal;font-size:64px;color:var(--a);opacity:.9}
.gbtns{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;padding:0 12px 14px}.gbtns button{height:58px;border-radius:14px;border:1px solid #2a2a30;background:#1c1c21;color:#e6e6ea;font-weight:800;font-size:16px;display:flex;flex-direction:column;align-items:center;justify-content:center;touch-action:none}
.gbtns button small{font-size:9.5px;font-weight:600;color:var(--m);margin-top:2px}
.gpad-hint{text-align:center;color:var(--m);font-size:12px;padding:0 14px 12px}
@media (orientation:portrait){.gpad-body{flex-direction:column;justify-content:center;gap:28px}.ctl-row{display:flex;width:100%;justify-content:space-between;align-items:center}}
.rd{display:flex;gap:12px;padding:10px;border-radius:14px;background:var(--p);border:1px solid var(--line);margin-bottom:8px}.rd img,.rd .ph{width:58px;height:82px;border-radius:8px;object-fit:cover;background:var(--p2);flex:none}
.rd .ri{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}.rd b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rd .rs{color:var(--m);font-size:12.5px}
.rd .rb{display:flex;gap:6px;margin-top:auto;flex-wrap:wrap}.rd .rb button,.rd .rb a{height:34px;padding:0 12px;border-radius:9px;border:1px solid var(--line);background:var(--p2);color:var(--t);font-weight:700;font-size:13px;display:inline-flex;align-items:center;text-decoration:none}
.rd .rb .go{background:var(--a);border-color:var(--a);color:#fff}
.pad{position:relative;height:min(52vh,420px);border-radius:18px;background:radial-gradient(120% 90% at 50% 0%,#1d1d21,#111114);border:1px solid var(--line);touch-action:none;user-select:none;-webkit-user-select:none;display:flex!important;align-items:center;justify-content:center;color:#3a3a42;font-size:13px;text-align:center;padding:20px}
.pad.act{border-color:rgba(225,29,46,.5)}
.mb{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.mb button{height:52px;border-radius:12px;border:1px solid var(--line);background:var(--p2);color:var(--t);font-weight:700;font-size:15px}
.mb button:active,.keys button:active{background:#34343b}
.kb{display:flex;gap:8px;margin-top:14px}.kb input{flex:1}
.keys{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:8px}.keys button{height:42px;border-radius:10px;border:1px solid var(--line);background:var(--p);color:var(--t);font-weight:700;font-size:13px}
.spd{display:flex;align-items:center;gap:10px;margin-top:12px;color:var(--m);font-size:13px}.spd input[type=range]{flex:1}
.brand{display:flex;align-items:center}.rf{margin-left:auto;width:34px;height:34px;border-radius:10px;border:1px solid var(--line);background:var(--p);color:var(--t);font-size:17px}
.rf.spin{animation:rfs .8s linear infinite}@keyframes rfs{to{transform:rotate(360deg)}}
.off{margin:8px 0 0;padding:8px 12px;border-radius:10px;background:#3a2a0c;color:#ffd27a;font-size:13px}
.bar{position:relative}.qx{position:absolute;right:8px;top:50%;transform:translateY(-50%);width:28px;height:28px;border-radius:50%;border:0;background:var(--p2);color:var(--t);font-size:18px;line-height:1}
.strip{position:absolute;right:0;top:0;bottom:0;width:38px;border-left:1px dashed var(--line);border-radius:0 18px 18px 0;display:flex;align-items:center;justify-content:center;color:#3a3a42;font-size:11px;writing-mode:vertical-rl}
</style></head><body>
<header><div class="brand"><span class="gem"></span>Crimson Vault<button id="rf" class="rf" aria-label="Refresh">↻</button></div><div id="off" class="off" hidden>Lost the connection to your PC. Trying again…</div>
<button class="tbtn" id="tbtn" aria-haspopup="true"><span class="ti" id="tbi">▦</span><span id="tbl">Library</span><span class="tv">All pages ▾</span></button>
<div class="tmenu" id="tmenu" hidden><div class="tgrid" id="tgrid"></div></div>
<div class="tabs"><button data-tab="lib" class="on">Library</button><button data-tab="mus">Music &amp; sound</button><button data-tab="ani" id="aniTab" hidden>Anime</button><button data-tab="arc">Arcade</button><button data-tab="read" id="readTab" hidden>Reading</button><button data-tab="pad" id="padTab" hidden>Mouse</button><button data-tab="sto">Storage</button></div>
<div id="libBar"><div class="bar"><input id="q" placeholder="Search your games" autocomplete="off" enterkeyhint="search"><button id="qx" class="qx" aria-label="Clear" hidden>×</button></div>
<div class="seg" id="seg"><button data-f="installed" class="on">Installed</button><button data-f="owned">Not installed</button><button data-f="recent">Recent</button><button data-f="fav">Favorites</button><button data-f="apps">Apps</button></div></div>
</header>
<main id="main"></main>
<div class="sheet" id="sheet"><div class="in" id="sheetIn"></div></div>
<div class="toast" id="toast"></div>
<script>
let lib=[],tab='lib',filter='installed',q='',status={},mus={active:false},artKey='',artSrc='';
const IC={prev:'<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',next:'<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>',play:'<svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z"/></svg>',pause:'<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>'};
let snd=null,sndBusy=0,sndMix='monitoring';
const CH_COL={master:'#fff',game:'#3ddc84',chat:'#5865f2',media:'#ff9f43',aux:'#a29bfe',mic:'#ff4d6d'};
async function loadSound(){if(Date.now()-sndBusy<1500)return;try{snd=await api('/api/sound')}catch(e){snd=null}}
const sndPost=(kind,params)=>fetch('/api/sound/'+kind+'?'+new URLSearchParams(params),{method:'POST'}).then((r)=>r.json()).then((r)=>{if(r&&r.ok===false&&r.error)toast(r.error)}).catch(()=>{});
let volT=0;
function soundHtml(){if(!snd)return'';const s=snd.sonar;let h='<div class="snd"><h3>Sound</h3>';
 if(s&&s.ok!==false&&s.channels){const stream=s.mode==='stream';const mixes=stream?Object.keys(s.mixes||{}):[];if(stream&&!mixes.includes(sndMix))sndMix=mixes[0]||'monitoring';
  if(stream&&mixes.length>1)h+='<div class="modes">'+mixes.map((k)=>'<button data-mix="'+esc(k)+'" class="'+(k===sndMix?'on':'')+'">'+esc((s.mixes||{})[k]||k)+'</button>').join('')+'</div>';
  h+=s.channels.map((c)=>{const v=(stream?(c.mixes||{})[sndMix]:c.classic)||{volume:0,muted:false};const pct=Math.round(v.volume*100);return'<div class="ch'+(v.muted?' off':'')+'" style="--c:'+(CH_COL[c.id]||'#fff')+'"><button class="ic'+(v.muted?' on':'')+'" data-mute="'+esc(c.id)+'" data-m="'+(v.muted?0:1)+'" aria-label="'+(v.muted?'Unmute ':'Mute ')+esc(c.label)+'">'+(v.muted?'✕':'♪')+'</button><b>'+esc(c.label)+'</b><input type="range" min="0" max="100" value="'+pct+'" style="--v:'+pct+'%" data-vol="'+esc(c.id)+'" aria-label="'+esc(c.label)+' volume"><span>'+pct+'</span></div>'}).join('');
  if(s.chatMix){const b=Math.round(s.chatMix.balance*100);h+='<div class="ch" style="--c:#fff;grid-template-columns:64px 1fr 64px"><b>Game</b><input type="range" min="-100" max="100" value="'+b+'" style="--v:'+((b+100)/2)+'%" data-chatmix="1" aria-label="Chat mix"><b style="text-align:right">Chat</b></div>'}
  h+='<div class="note2">SteelSeries Sonar on your PC</div>'}
 else if(snd.sonarError)h+='<div class="note2">'+esc(snd.sonarError)+'</div>';
 if(snd.system)h+='<div class="sysv"><button class="btn" data-sys="down">Volume −</button><button class="btn" data-sys="mute">Mute</button><button class="btn" data-sys="up">Volume +</button></div><div class="note2">Windows volume, like the keys on a keyboard</div>';
 return h+'</div>'}
function wireSound(){document.querySelectorAll('[data-vol]').forEach((r)=>{r.oninput=()=>{sndBusy=Date.now();r.style.setProperty('--v',r.value+'%');r.nextElementSibling.textContent=r.value;clearTimeout(volT);volT=setTimeout(()=>sndPost('volume',{id:r.dataset.vol,v:(r.value/100).toFixed(2),mix:sndMix,mode:snd.sonar.mode}),120)}});
 document.querySelectorAll('[data-chatmix]').forEach((r)=>{r.oninput=()=>{sndBusy=Date.now();r.style.setProperty('--v',((+r.value+100)/2)+'%');clearTimeout(volT);volT=setTimeout(()=>sndPost('chatmix',{b:(r.value/100).toFixed(2)}),120)}});
 document.querySelectorAll('[data-mute]').forEach((b)=>b.onclick=async()=>{sndBusy=0;await sndPost('mute',{id:b.dataset.mute,m:b.dataset.m,mix:sndMix,mode:snd.sonar.mode});await loadSound();render()});
 document.querySelectorAll('[data-mix]').forEach((b)=>b.onclick=()=>{sndMix=b.dataset.mix;render()});
 document.querySelectorAll('[data-sys]').forEach((b)=>b.onclick=()=>sndPost('system',{k:b.dataset.sys}))}
// ---------- Anime ----------
let anime=null,aniSeg=localStorage.getItem('cvAniSeg')||'CURRENT',aniPick=null,aniQ='';
async function loadAnime(){try{anime=await api('/api/anime')}catch(e){anime=null}$('#aniTab').hidden=!(anime&&anime.configured)}
const ANI_SEGS=[['CURRENT','Watching'],['PLANNING','Plan to watch'],['PAUSED','Paused'],['COMPLETED','Completed']];
function aniCard(e,big){const left=e.episodes?Math.max(0,e.episodes-e.progress):0;
 const nx=e.next?' · ep '+e.next.episode+' '+(e.next.at-Date.now()<86400000?'today':'in '+Math.ceil((e.next.at-Date.now())/86400000)+' d'):'';
 return '<div class="'+(big?'an-pick':'rd')+'">'+(e.cover?'<img src="'+esc(e.cover)+'" alt="" loading="lazy">':'<div class="ph"></div>')+'<div class="ri"><b>'+esc(e.title)+'</b><span class="rs">'+(e.progress?'Ep '+e.progress:'Not started')+(e.episodes?' of '+e.episodes:'')+(left&&e.progress?' · '+left+' left':'')+esc(nx)+'</span>'+(big&&e.genres.length?'<span class="rs">'+esc(e.genres.join(', '))+'</span>':'')+
 '<div class="rb"><button class="go" data-aw="'+e.id+'">Watch on PC</button><a href="'+esc(e.link)+'" target="_blank" rel="noopener noreferrer">On phone</a>'+(anime.canEdit?'<button data-as="prev" data-id="'+e.id+'">−1</button><button data-as="next" data-id="'+e.id+'">+1</button>':'')+(big?'<button data-reroll="1">Again</button>':'')+'</div></div></div>'}
function renderAnimeTab(){
 const a=anime;
 if(!a||!a.configured){$('#main').innerHTML='<div class="note2">Connect AniList on the Anime page in Crimson Vault to see your anime here.</div>';return}
 if(a.error){$('#main').innerHTML='<div class="note2">'+esc(a.error)+'</div>';return}
 const st=(e)=>e.status==='REPEATING'?'CURRENT':e.status;
 const w=aniQ.toLowerCase();
 const list=a.entries.filter((e)=>st(e)===aniSeg&&(!w||e.title.toLowerCase().includes(w)||e.genres.some((g)=>g.toLowerCase().includes(w))));
 if(aniSeg==='CURRENT')list.sort((x,y)=>((y.next&&y.next.at<Date.now()+86400000)?1:0)-((x.next&&x.next.at<Date.now()+86400000)?1:0));
 $('#main').innerHTML='<div class="roll"><button class="pri" id="rollA">Roll an anime</button><button id="spinA">Spin on the PC</button></div>'+
  (aniPick?aniCard(aniPick,true):'')+
  '<div class="an-seg">'+ANI_SEGS.map(([k,n])=>'<button data-seg="'+k+'" class="'+(k===aniSeg?'on':'')+'">'+n+' '+a.entries.filter((e)=>st(e)===k).length+'</button>').join('')+'</div>'+
  '<div class="bar" style="margin-bottom:10px"><input id="aq" placeholder="Find a show or genre" value="'+esc(aniQ)+'" autocomplete="off" enterkeyhint="search"></div>'+
  (list.length?list.slice(0,80).map((e)=>aniCard(e,false)).join(''):'<div class="note2">Nothing here.</div>');
 document.querySelectorAll('[data-seg]').forEach((b)=>b.onclick=()=>{aniSeg=b.dataset.seg;localStorage.setItem('cvAniSeg',aniSeg);renderAnimeTab()});
 const aq=$('#aq');aq.oninput=()=>{aniQ=aq.value;const pos=aq.selectionStart;renderAnimeTab();const n=$('#aq');n.focus();n.setSelectionRange(pos,pos)};aq.onkeydown=(e)=>{if(e.key==='Enter')aq.blur()};
 // Roll: from Plan to watch (or Watching, if that is empty), like the PC's Surprise me.
 const roll=()=>{let pool=a.entries.filter((e)=>e.status==='PLANNING');if(!pool.length)pool=a.entries.filter((e)=>st(e)==='CURRENT');if(!pool.length){toast('Nothing to roll yet');return}let p;do{p=pool[Math.floor(Math.random()*pool.length)]}while(pool.length>1&&aniPick&&p.id===aniPick.id);aniPick=p;buzz(20);renderAnimeTab();window.scrollTo({top:0,behavior:'smooth'})};
 $('#rollA').onclick=roll;const rr=document.querySelector('[data-reroll]');if(rr)rr.onclick=roll;
 $('#spinA').onclick=async()=>{buzz();const x=await fetch('/api/spin/anime',{method:'POST'}).then((r)=>r.json()).catch(()=>({}));toast(x.ok?'Spinning on your PC':'Could not reach the PC')};
 document.querySelectorAll('[data-aw]').forEach((b)=>b.onclick=async()=>{buzz();const x=await fetch('/api/anime/watch/'+b.dataset.aw,{method:'POST'}).then((r)=>r.json()).catch(()=>({}));toast(x.ok?'Opened on '+x.site+' on your PC':(x.error||'Could not open it'))});
 document.querySelectorAll('[data-as]').forEach((b)=>b.onclick=async()=>{buzz();const x=await fetch('/api/anime/'+b.dataset.as+'/'+b.dataset.id,{method:'POST'}).then((r)=>r.json()).catch(()=>({}));if(!x.ok){toast(x.error||'Could not save');return}for(const e of anime.entries)if(String(e.id)===b.dataset.id){e.progress=x.progress;if(x.status)e.status=x.status}if(aniPick&&String(aniPick.id)===b.dataset.id)aniPick.progress=x.progress;renderAnimeTab()});
}
// ---------- Arcade: the phone as the controller ----------
let arcade=null;
async function loadArcade(){try{arcade=await api('/api/arcade')}catch(e){arcade=null}}
function renderArcadeTab(){
 const a=arcade;
 if(!a||!a.games||!a.games.length){$('#main').innerHTML='<div class="note2">Open Crimson Vault on your PC to play its Arcade from here.</div>';return}
 $('#main').innerHTML='<div class="note2">The game plays on your PC screen; your phone becomes the controller.</div><button class="btn pri" id="agr" style="width:100%;margin-bottom:10px">Random game</button><div class="ag">'+a.games.map((g)=>'<button data-ag="'+esc(g.id)+'"><b>'+esc(g.name)+'</b><span>'+esc(g.sub)+'</span><i>'+esc(g.bestLabel)+': '+esc(g.best)+'</i></button>').join('')+'</div>';
 const rb=$('#agr');if(rb)rb.onclick=()=>{const bs=[...document.querySelectorAll('[data-ag]')];if(bs.length)bs[Math.floor(Math.random()*bs.length)].click()};
 document.querySelectorAll('[data-ag]').forEach((b)=>b.onclick=async()=>{buzz();const x=await fetch('/api/arcade/open/'+b.dataset.ag,{method:'POST'}).then((q)=>q.json()).catch(()=>({}));if(!x.ok){toast('Could not open it');return}openController(b.querySelector('b').textContent)});
}
// Buttons send which are held (as one number) when it changes, and again every 400 ms while held.
const BITS={a:0,b:1,x:2,y:3,view:8,menu:9,up:12,down:13,left:14,right:15};
let padMask=0,padBeat=0,padSending=false,padQ=[];
// Every change is sent in order, so even a quick tap (down then up) reaches the PC.
function padSend(){if(padQ[padQ.length-1]!==padMask||!padSending)padQ.push(padMask);padNext()}
function padNext(){if(padSending||!padQ.length)return;padSending=true;const m=padQ.shift();fetch('/api/pad?m='+m,{method:'POST'}).catch(()=>{}).finally(()=>{padSending=false;padNext()})}
// 0.39.0: two ways to play. Swipe (the default): swipe in a direction to move, keep your finger
// down to keep moving (and turn by sliding the other way), tap to press A; buttons below for the rest.
// Buttons: the D pad and A, B, X, Y as before. Every press goes straight to the game on the PC.
function openController(name){
 const mode=localStorage.getItem('cvPadMode')||'swipe';
 const el=document.createElement('div');el.className='gpad'+(mode==='swipe'?' swipe':'');
 el.innerHTML='<div class="gpad-top"><b>'+esc(name)+'</b><button data-mode="1">'+(mode==='swipe'?'Buttons':'Swipe')+'</button><button data-q="1">Quit</button><button data-x="1">Done</button></div>'+
  (mode==='swipe'
   ?'<div class="gswipe" id="gswipe"><span>Swipe to move. Hold to keep going. Tap for A, which also rotates in Blocks.</span><i id="gdir"></i></div>'+
    '<div class="gbtns"><button data-b="b">B</button><button data-b="x">X</button><button data-b="y">Y</button><button data-b="view">Back</button><button data-b="menu">Menu</button></div>'
   :'<div class="gpad-body"><div class="dpad"><button class="u" data-b="up">▲</button><button class="l" data-b="left">◀</button><button class="r" data-b="right">▶</button><button class="d" data-b="down">▼</button></div>'+
    '<div class="mid"><button class="v" data-b="view">Back</button><button class="m" data-b="menu">Menu</button></div>'+
    '<div class="abxy"><button class="y" data-b="y">Y</button><button class="x" data-b="x">X</button><button class="b" data-b="b">B</button><button class="a" data-b="a">A</button></div></div>'+
    '<div class="gpad-hint">A to start and jump, B to go back, Menu to pause. Turn your phone sideways for room.</div>');
 document.body.appendChild(el);
 const held=new Map();
 const recompute=()=>{let m=0;held.forEach((b)=>{m|=1<<BITS[b]});if(m!==padMask){const pressed=m&~padMask;padMask=m;padSend();if(pressed&&navigator.vibrate)navigator.vibrate(12)}el.querySelectorAll('[data-b]').forEach((x)=>x.classList.toggle('on',!!(padMask&(1<<BITS[x.dataset.b]))))};
 // Buttons: each finger is tracked, and sliding a finger onto another button moves the press there.
 const at=(e)=>{const t=document.elementFromPoint(e.clientX,e.clientY);return t&&t.closest&&t.closest('[data-b]')?t.closest('[data-b]').dataset.b:null};
 el.addEventListener('pointerdown',(e)=>{if(e.target.closest('#gswipe'))return;const b=at(e);if(!b)return;e.preventDefault();held.set(e.pointerId,b);recompute()});
 el.addEventListener('pointermove',(e)=>{if(!held.has(e.pointerId)||held.get(e.pointerId).startsWith('sw:'))return;const b=at(e);if(b&&b!==held.get(e.pointerId)){held.set(e.pointerId,b);recompute()}});
 const up=(e)=>{const v=held.get(e.pointerId);if(v&&v.startsWith('sw:'))return;if(held.delete(e.pointerId))recompute()};
 el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);
 el.addEventListener('contextmenu',(e)=>e.preventDefault());
 // Swipe zone.
 const zone=el.querySelector('#gswipe');
 if(zone){let sx=0,sy=0,t0=0,dir=null,pid=null;const arrow={up:'▲',down:'▼',left:'◀',right:'▶'};
  const setDir=(d)=>{dir=d;if(d)held.set('sw',d);else held.delete('sw');recompute();el.querySelector('#gdir').textContent=d?arrow[d]:''};
  zone.addEventListener('pointerdown',(e)=>{e.preventDefault();zone.setPointerCapture(e.pointerId);pid=e.pointerId;sx=e.clientX;sy=e.clientY;t0=Date.now();setDir(null)});
  zone.addEventListener('pointermove',(e)=>{if(e.pointerId!==pid)return;const dx=e.clientX-sx,dy=e.clientY-sy;if(Math.hypot(dx,dy)<26)return;
   const d=Math.abs(dx)>Math.abs(dy)?(dx>0?'right':'left'):(dy>0?'down':'up');
   // Turning: a new direction releases the old one, and the start point moves so you can keep steering.
   if(d!==dir){if(dir){held.delete('sw');recompute()}setDir(d)}sx=e.clientX;sy=e.clientY});
  const end=(e)=>{if(e.pointerId!==pid)return;pid=null;if(!dir&&Date.now()-t0<300){held.set('tap','a');recompute();setTimeout(()=>{held.delete('tap');recompute()},70)}setDir(null)};
  zone.addEventListener('pointerup',end);zone.addEventListener('pointercancel',end);}
 el.querySelector('[data-mode]').onclick=()=>{localStorage.setItem('cvPadMode',mode==='swipe'?'pad':'swipe');done();openController(name)};
 padBeat=setInterval(()=>{if(padMask)padSend()},400);
 const done=()=>{held.clear();recompute();clearInterval(padBeat);el.remove()};
 el.querySelector('[data-x]').onclick=done;
 el.querySelector('[data-q]').onclick=()=>{fetch('/api/arcade/close',{method:'POST'}).catch(()=>{});done()};
 document.addEventListener('visibilitychange',()=>{if(document.hidden){held.clear();recompute()}});
}
// ---------- Reading ----------
let reading=null;
async function loadReading(){try{reading=await api('/api/manga')}catch(e){reading=null}$('#readTab').hidden=!(reading&&reading.configured)}
function renderReading(){
 const r=reading;
 if(!r||!r.configured){$('#main').innerHTML='<div class="note2">Connect AniList on the Anime page in Crimson Vault to see your reading list here.</div>';return}
 if(r.error){$('#main').innerHTML='<div class="note2">'+esc(r.error)+'</div>';return}
 const now=r.entries.filter((e)=>e.status!=='PLANNING'),plan=r.entries.filter((e)=>e.status==='PLANNING');
 const card=(e)=>'<div class="rd">'+(e.cover?'<img src="'+esc(e.cover)+'" alt="">':'<div class="ph"></div>')+'<div class="ri"><b>'+esc(e.title)+'</b><span class="rs">'+esc(e.kind)+' · '+(e.progress?'Chapter '+e.progress:'Not started')+(e.chapters?' of '+e.chapters:'')+'</span>'+
  '<div class="rb"><button class="go" data-ro="'+e.id+'">Read on PC</button><a href="'+esc(e.link)+'" target="_blank" rel="noopener noreferrer">On phone</a>'+(r.canEdit?'<button data-rs="prev" data-id="'+e.id+'">−1</button><button data-rs="next" data-id="'+e.id+'">+1</button>':'')+'</div></div></div>';
 $('#main').innerHTML=(now.length?'<div class="note2">Reading</div>'+now.map(card).join(''):'')+(plan.length?'<div class="note2">Plan to read</div>'+plan.map(card).join(''):'')+(!now.length&&!plan.length?'<div class="note2">Nothing on your reading list yet.</div>':'');
 document.querySelectorAll('[data-ro]').forEach((b)=>b.onclick=async()=>{const x=await fetch('/api/manga/open/'+b.dataset.ro,{method:'POST'}).then((q)=>q.json()).catch(()=>({}));toast(x.ok?'Opened on your PC':(x.error||'Could not open it'))});
 document.querySelectorAll('[data-rs]').forEach((b)=>b.onclick=async()=>{buzz();const x=await fetch('/api/manga/'+b.dataset.rs+'/'+b.dataset.id,{method:'POST'}).then((q)=>q.json()).catch(()=>({}));if(!x.ok){toast(x.error||'Could not save');return}const e=reading.entries.find((y)=>String(y.id)===b.dataset.id);if(e){e.progress=x.progress;if(e.status==='PLANNING')e.status='CURRENT'}renderReading()});
}
// ---------- Mouse and keyboard ----------
let inputOn=false,speed=+(localStorage.getItem('cvSpeed')||1.6);
async function loadInput(){try{inputOn=(await api('/api/input')).on}catch(e){inputOn=false}$('#padTab').hidden=!inputOn;if(!inputOn&&tab==='pad'){tab='lib';document.querySelectorAll('.tabs button').forEach((x)=>x.classList.toggle('on',x.dataset.tab==='lib'));if(typeof tabLabel==='function')tabLabel()}}
const inPost=(kind,params)=>fetch('/api/input/'+kind+'?'+new URLSearchParams(params),{method:'POST'}).then((r)=>r.json()).then((r)=>{if(r&&r.ok===false&&r.error)toast(r.error)}).catch(()=>{});
// Moves are added up and sent about 40 times a second, so a slow network never queues them.
let acc={x:0,y:0},sending=false,scrollAcc=0;
function flushMove(){if(sending||(!Math.round(acc.x)&&!Math.round(acc.y)))return;const x=Math.round(acc.x),y=Math.round(acc.y);acc.x-=x;acc.y-=y;sending=true;fetch('/api/input/move?x='+x+'&y='+y,{method:'POST'}).catch(()=>{}).finally(()=>{sending=false;flushMove()})}
setInterval(flushMove,25);
function renderPad(){
 $('#main').innerHTML='<div class="pad" id="pad"><span style="pointer-events:none">Drag to move. Tap to click.<br>Two fingers: drag to scroll, tap to right click.<br>Hold, then drag, to select or move things.</span><div class="strip" id="strip">scroll</div></div>'+
 '<div class="mb"><button data-mc="l">Left click</button><button data-mc="r">Right click</button></div>'+
 '<div class="spd">Speed <input type="range" min="0.6" max="4" step="0.1" value="'+speed+'" id="spd"><label style="display:flex;gap:6px;align-items:center;white-space:nowrap"><input type="checkbox" id="rev"'+(localStorage.getItem('cvRev')==='1'?' checked':'')+'>Reverse scroll</label></div>'+
 '<div class="kb"><input id="kbIn" placeholder="Type here to type on the PC" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"><button class="btn" style="height:40px;padding:0 14px" data-k="enter">Enter</button></div>'+
 '<div class="keys">'+[['backspace','⌫'],['esc','Esc'],['tab','Tab'],['win','Start'],['left','←'],['up','↑'],['down','↓'],['right','→'],['alt+tab','Alt+Tab'],['ctrl+c','Copy'],['ctrl+v','Paste'],['f11','F11'],['space','Space'],['alt+f4','Alt+F4'],['win+d','Desktop'],['delete','Del']].map((k)=>'<button data-k="'+k[0]+'">'+k[1]+'</button>').join('')+'</div>';
 const pad=$('#pad');const pts=new Map();const rev=()=>localStorage.getItem('cvRev')==='1'?-1:1;
 // The strip on the right edge scrolls with one finger.
 const strip=$('#strip');let sy=null,sacc=0;strip.addEventListener('pointerdown',(e)=>{e.stopPropagation();strip.setPointerCapture(e.pointerId);sy=e.clientY;sacc=0});
 strip.addEventListener('pointermove',(e)=>{if(sy==null)return;e.stopPropagation();sacc+=(sy-e.clientY);sy=e.clientY;const st=Math.trunc(sacc/24);if(st){sacc-=st*24;inPost('scroll',{v:st*rev(),h:0})}});
 const sup=(e)=>{e.stopPropagation();sy=null};strip.addEventListener('pointerup',sup);strip.addEventListener('pointercancel',sup);let start=0,moved=0,multi=false,lastMid=null,holdT=0,dragging=false;
 pad.addEventListener('pointerdown',(e)=>{pad.setPointerCapture(e.pointerId);pts.set(e.pointerId,{x:e.clientX,y:e.clientY});pad.classList.add('act');
  if(pts.size===1){start=Date.now();moved=0;multi=false;holdT=setTimeout(()=>{if(moved<8){dragging=true;inPost('click',{b:'ld'});if(navigator.vibrate)navigator.vibrate(15)}},450)}
  else{multi=true;clearTimeout(holdT);const a=[...pts.values()];lastMid=(a[0].y+a[1].y)/2}});
 pad.addEventListener('pointermove',(e)=>{const p=pts.get(e.pointerId);if(!p)return;const dx=e.clientX-p.x,dy=e.clientY-p.y;p.x=e.clientX;p.y=e.clientY;moved+=Math.abs(dx)+Math.abs(dy);
  if(pts.size>=2){const a=[...pts.values()];const mid=(a[0].y+a[1].y)/2;scrollAcc+=(lastMid-mid);lastMid=mid;const steps=Math.trunc(scrollAcc/28);if(steps){scrollAcc-=steps*28;inPost('scroll',{v:steps*rev(),h:0})}return}
  if(moved>8)clearTimeout(holdT);
  // Faster finger, farther pointer: like a laptop trackpad.
  const v=Math.hypot(dx,dy);const k=speed*(1+Math.min(v,30)/18);acc.x+=dx*k;acc.y+=dy*k});
 const up=(e)=>{if(!pts.has(e.pointerId))return;pts.delete(e.pointerId);clearTimeout(holdT);
  if(pts.size===0){pad.classList.remove('act');const quick=Date.now()-start<250&&moved<10;
   if(dragging){dragging=false;inPost('click',{b:'lu'})}
   else if(multi&&Date.now()-start<350&&moved<30)inPost('click',{b:'r'});
   else if(!multi&&quick)inPost('click',{b:'l'});
   multi=false;scrollAcc=0}};
 pad.addEventListener('pointerup',up);pad.addEventListener('pointercancel',up);
 document.querySelectorAll('[data-mc]').forEach((b)=>b.onclick=()=>inPost('click',{b:b.dataset.mc}));
 document.querySelectorAll('.keys [data-k],.kb [data-k]').forEach((b)=>b.onclick=()=>inPost('key',{k:b.dataset.k}));
 $('#spd').oninput=(e)=>{speed=+e.target.value;localStorage.setItem('cvSpeed',speed)};
 $('#rev').onchange=(e)=>localStorage.setItem('cvRev',e.target.checked?'1':'0');
 // Typing: what you type goes to the PC as you type it; Backspace on an empty box still deletes there.
 const kb=$('#kbIn');let prev='';
 kb.addEventListener('input',()=>{const v=kb.value;if(v.startsWith(prev)){const add=v.slice(prev.length);if(add)inPost('text',{t:add})}else{let common=0;while(common<v.length&&common<prev.length&&v[common]===prev[common])common++;for(let i=0;i<prev.length-common;i++)inPost('key',{k:'backspace'});const add=v.slice(common);if(add)inPost('text',{t:add})}prev=v;if(v.length>60){kb.value='';prev=''}});
 kb.addEventListener('keydown',(e)=>{if(e.key==='Enter'){e.preventDefault();inPost('key',{k:'enter'});kb.value='';prev=''}else if(e.key==='Backspace'&&!kb.value){inPost('key',{k:'backspace'})}});
}
const mmss=(s)=>{s=Math.max(0,Math.round(s||0));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};
async function loadMusic(){try{const r=await api('/api/media?k='+encodeURIComponent(artKey));if(r.art){artSrc=r.art;artKey=r.artKey}else if(!r.artKey){artSrc='';artKey=''}mus=r;mus.at=Date.now()}catch(e){mus={active:false}}}
async function cmd(c){await fetch('/api/media/'+c,{method:'POST'});if(c==='toggle'&&mus.active){mus.playing=!mus.playing;render()}setTimeout(async()=>{await loadMusic();render()},c==='toggle'?400:900)}
function miniHtml(){if(!mus.active)return'';return'<div class="mini">'+(artSrc?'<img src="'+artSrc+'">':'<div class="na"></div>')+'<div class="tx"><div>'+esc(mus.title)+'</div><div>'+esc(mus.artist)+'</div></div><button class="ic" data-c="toggle" aria-label="'+(mus.playing?'Pause':'Play')+'">'+(mus.playing?IC.pause:IC.play)+'</button><button class="ic" data-c="next" aria-label="Next song">'+IC.next+'</button></div>'}
function renderMusic(){if(!mus.active){$('#main').innerHTML='<div class="empty">Nothing is playing on your PC.<br>Start a song in Apple Music, Spotify or your browser.</div>'+soundHtml();wire();wireSound();return}
 const pos=mus.playing?Math.min(mus.dur||1e9,(mus.pos||0)+(Date.now()-mus.at)/1000):(mus.pos||0);
 $('#main').innerHTML='<div class="player"><div class="cover">'+(artSrc?'<img src="'+artSrc+'">':'')+'</div><div><div class="ptitle">'+esc(mus.title)+'</div><div class="partist">'+esc([mus.artist,mus.album].filter(Boolean).join(' · '))+'</div></div>'+(mus.dur?'<div class="prog"><span style="width:'+Math.min(100,pos/mus.dur*100)+'%"></span></div><div class="times"><span>'+mmss(pos)+'</span><span>'+mmss(mus.dur)+'</span></div>':'')+'<div class="ctl"><button class="ic" data-c="prev" aria-label="Previous song">'+IC.prev+'</button><button class="ic big" data-c="toggle" aria-label="'+(mus.playing?'Pause':'Play')+'">'+(mus.playing?IC.pause:IC.play)+'</button><button class="ic" data-c="next" aria-label="Next song">'+IC.next+'</button></div>'+soundHtml()+'</div>';wire();wireSound()}
function wire(){document.querySelectorAll('[data-c]').forEach((b)=>b.onclick=()=>{buzz();cmd(b.dataset.c)})}
const $=(s)=>document.querySelector(s);
const esc=(s)=>String(s==null?'':s).replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtB=(n)=>{if(!n)return'';const u=['B','KB','MB','GB','TB'];let i=0;while(n>=1024&&i<4){n/=1024;i++}return n.toFixed(n<10&&i>2?1:0)+' '+u[i]};
const hrs=(m)=>!m?'':m<60?m+' min':(m/60).toFixed(m<600?1:0)+' hrs';
const toast=(t)=>{const e=$('#toast');e.textContent=t;e.classList.add('on');clearTimeout(e._t);e._t=setTimeout(()=>e.classList.remove('on'),2600)};
const api=async(p,m='GET')=>{let r;try{r=await fetch(p,{method:m})}catch(e){$('#off').hidden=false;throw e}$('#off').hidden=true;if(r.status===401){location.reload();throw 0}return r.json()};
const buzz=(ms)=>{if(navigator.vibrate)navigator.vibrate(ms||10)};
// Sliders: touch anywhere on the bar and drag; the page does not redraw while a finger is on one.
let slideAt=0;const sliding=()=>Date.now()-slideAt<1200;
(()=>{let cur=null;
 const setFrom=(r,x)=>{const b=r.getBoundingClientRect();const min=+r.min||0,max=+(r.max||100),st=+r.step||1;let v=min+Math.max(0,Math.min(1,(x-b.left-13)/(b.width-26)))*(max-min);v=Math.round(v/st)*st;if(String(v)!==r.value){r.value=v;r.dispatchEvent(new Event('input',{bubbles:true}))}};
 document.addEventListener('pointerdown',(e)=>{const r=e.target;if(!(r instanceof HTMLInputElement)||r.type!=='range')return;e.preventDefault();cur=r;slideAt=Date.now()+60000;try{r.setPointerCapture(e.pointerId)}catch(_){}setFrom(r,e.clientX)},{passive:false});
 document.addEventListener('pointermove',(e)=>{if(!cur)return;e.preventDefault();setFrom(cur,e.clientX)},{passive:false});
 const end=()=>{if(!cur)return;cur.dispatchEvent(new Event('change',{bubbles:true}));cur=null;slideAt=Date.now()};
 document.addEventListener('pointerup',end);document.addEventListener('pointercancel',end);})();
const art=(it)=>it.cover?'<img loading="lazy" src="/cover/'+encodeURIComponent(it.id)+'">':'<div class="ini">'+esc((it.name.match(/[A-Za-z0-9]/)||['?'])[0])+'</div>';
async function load(){lib=await api('/api/library');status=await api('/api/status');await loadMusic();await loadInput();await loadReading();await loadArcade();await loadAnime();if(tab!=='pad'&&!document.querySelector('.gpad')&&!sliding()&&!(document.activeElement&&document.activeElement.id==='aq'))render()}
function list(){let l=lib.filter((it)=>!it.hidden);
 if(filter==='installed')l=l.filter((it)=>it.installed&&it.kind==='game');
 else if(filter==='owned')l=l.filter((it)=>!it.installed&&it.owned&&it.kind==='game');
 else if(filter==='recent')l=l.filter((it)=>it.lastPlayed).sort((a,b)=>b.lastPlayed-a.lastPlayed).slice(0,40);
 else if(filter==='fav')l=l.filter((it)=>it.favorite);
 else if(filter==='apps')l=l.filter((it)=>it.kind!=='game'&&it.installed);
 if(q){const w=q.toLowerCase();l=l.filter((it)=>it.name.toLowerCase().includes(w))}
 if(filter!=='recent')l.sort((a,b)=>a.name.localeCompare(b.name));return l}
function render(){$('#libBar').style.display=tab==='lib'?'':'none';
 if(tab==='sto')return renderStorage();
 if(tab==='mus')return renderMusic();
 if(tab==='pad')return renderPad();
 if(tab==='read')return renderReading();
 if(tab==='arc')return renderArcadeTab();
 if(tab==='ani')return renderAnimeTab();
 const l=list();const run=lib.find((it)=>it.running);
 $('#main').innerHTML=miniHtml()+'<div class="roll"><button class="pri" id="rollG">Roll a game</button><button id="spinG">Spin on the PC</button></div>'+(run?'<div class="now"><b>Playing now</b> '+esc(run.name)+'</div>':'')+(l.length?'<div class="grid">'+l.map((it)=>'<button class="card'+(!it.installed&&it.owned?' ni':'')+'" data-id="'+esc(it.id)+'"><div class="art">'+art(it)+(it.running?'<span class="tag run">Playing</span>':!it.installed&&it.owned?'<span class="tag">Not installed</span>':'')+'</div><div class="name">'+esc(it.name)+'</div></button>').join('')+'</div>':'<div class="empty">Nothing here</div>');
 document.querySelectorAll('.card').forEach((c)=>c.onclick=()=>openSheet(c.dataset.id));wire();
 // Roll a game: picks from your installed games (or what your search shows) and opens it here.
 $('#rollG').onclick=()=>{const pool=(q?list():lib.filter((it)=>it.kind==='game'&&it.installed));if(!pool.length){toast('No installed games to roll');return}buzz(20);openSheet(pool[Math.floor(Math.random()*pool.length)].id)};
 $('#spinG').onclick=async()=>{buzz();const x=await fetch('/api/spin/game',{method:'POST'}).then((r)=>r.json()).catch(()=>({}));toast(x.ok?'Spinning on your PC':'Could not reach the PC')};}
function openSheet(id){const it=lib.find((x)=>x.id===id);if(!it)return;
 const ni=!it.installed&&it.owned;
 $('#sheetIn').innerHTML='<div class="sh-top"><div class="sh-art"><div class="art">'+art(it)+'</div></div><div><div class="sh-name">'+esc(it.name)+'</div><div class="sh-sub">'+esc([it.sourceName,hrs(it.minutes),it.size?fmtB(it.size):''].filter(Boolean).join(' · '))+'</div></div></div><div class="btns">'+
 (ni?'<button class="btn pri" data-a="install">Install on PC</button>':'<button class="btn pri" data-a="launch">'+(it.kind==='game'?'Play on PC':'Open on PC')+'</button>')+
 (it.installed&&it.kind==='game'?'<button class="btn dan" data-a="uninstall">Uninstall…</button>':'')+'<button class="btn" data-a="close">Close</button></div>';
 $('#sheet').classList.add('on');
 $('#sheetIn').querySelectorAll('[data-a]').forEach((b)=>b.onclick=()=>act(it,b.dataset.a))}
async function act(it,a){if(a==='close')return $('#sheet').classList.remove('on');buzz(15);
 if(a==='uninstall'&&!confirm('Uninstall '+it.name+' from your PC? The launcher on the PC may ask to confirm too.'))return;
 $('#sheet').classList.remove('on');const r=await api('/api/'+a+'/'+encodeURIComponent(it.id),'POST');
 toast(r.ok?(r.message||(a==='launch'?'Starting '+it.name+' on your PC':a==='install'?'Opening the install on your PC':'Uninstall started')):(r.error||'Something went wrong'));setTimeout(load,2500)}
async function renderStorage(){const d=await api('/api/drives');const inst=lib.filter((it)=>it.installed&&it.kind==='game'&&it.size).sort((a,b)=>b.size-a.size);
 $('#main').innerHTML='<h3>Drives</h3>'+(d||[]).map((x)=>'<div class="drive"><b>'+esc(x.id)+'</b> '+esc(x.label||'')+'<div class="meter"><span style="width:'+Math.round((1-x.free/x.size)*100)+'%"></span></div>'+fmtB(x.free)+' free of '+fmtB(x.size)+'</div>').join('')+
 '<h3>Installed games by size</h3>'+(inst.length?inst.map((it)=>'<div class="row"><div class="thumb"><div class="art">'+art(it)+'</div></div><div class="tx"><div>'+esc(it.name)+'</div><div>'+fmtB(it.size)+' · '+esc(it.drive||'')+'</div></div><button data-id="'+esc(it.id)+'">Uninstall</button></div>').join(''):'<div class="empty">No sizes yet</div>');
 document.querySelectorAll('.row button').forEach((b)=>b.onclick=()=>act(lib.find((x)=>x.id===b.dataset.id),'uninstall'))}
// 0.39.0: the tabs are a guide style menu: one button shows where you are and opens a grid of pages.
const TAB_INFO={lib:['▦','Your games, play and install'],mus:['♪','What is playing, volume and Sonar'],ani:['✦','Your anime, episodes and rolls'],arc:['◆','Play the Arcade with your phone'],read:['❏','Your manga and reading'],pad:['✥','Trackpad and keyboard for the PC'],sto:['▤','Drives and free space']};
function tabLabel(){setTimeout(()=>{document.title='Crimson Vault · '+($('#tbl').textContent||'Remote')},0);const b=document.querySelector('.tabs button[data-tab="'+tab+'"]');$('#tbl').textContent=b?b.textContent:'Library';$('#tbi').textContent=(TAB_INFO[tab]||['▦'])[0]}
function openTabs(){const g=$('#tgrid');g.innerHTML=[...document.querySelectorAll('.tabs button')].filter((b)=>!b.hidden).map((b)=>{const i=(TAB_INFO[b.dataset.tab]||['•','']).slice();const k=b.dataset.tab;
  if(k==='lib'){const r=lib.find((it)=>it.running);if(r)i[1]='Playing '+r.name}
  if(k==='mus'&&mus&&mus.active&&mus.title)i[1]=(mus.playing?'Playing ':'Paused: ')+mus.title;
  if(k==='ani'&&anime&&anime.entries){const n=anime.entries.filter((e)=>e.next&&e.next.at-Date.now()<86400000).length;if(n)i[1]=n+(n===1?' episode airs':' episodes air')+' today'}
  return'<button data-go="'+b.dataset.tab+'" class="'+(b.dataset.tab===tab?'on':'')+'"><span class="ti">'+i[0]+'</span><b>'+esc(b.textContent)+'</b><span>'+esc(i[1])+'</span></button>'}).join('');
 g.querySelectorAll('[data-go]').forEach((x)=>x.onclick=()=>{$('#tmenu').hidden=true;const t=document.querySelector('.tabs button[data-tab="'+x.dataset.go+'"]');if(t)t.click()});$('#tmenu').hidden=false;buzz()}
$('#tbtn').onclick=openTabs;
fetch('/api/look').then((r)=>r.json()).then((l)=>{if(l&&/^#[0-9a-f]{6}$/i.test(l.accent||'')){document.documentElement.style.setProperty('--a',l.accent);document.documentElement.style.setProperty('--a2',l.accent)}}).catch(()=>{});$('#tmenu').onclick=(e)=>{if(e.target.id==='tmenu')$('#tmenu').hidden=true};
// Swipe left or right on the page to go to the next or previous page.
(()=>{let sx=0,sy=0,st=0;document.addEventListener('touchstart',(e)=>{const t=e.touches[0];sx=t.clientX;sy=t.clientY;st=Date.now()},{passive:true});
 document.addEventListener('touchend',(e)=>{const t=e.changedTouches[0];const dx=t.clientX-sx,dy=t.clientY-sy;if(Date.now()-st>500||Math.abs(dx)<80||Math.abs(dy)>50)return;if(document.querySelector('.gpad')||tab==='pad'||!$('#tmenu').hidden||(e.target.closest&&e.target.closest('input,.pad,.grid,.an-seg,.ag')))return;
 const vis=[...document.querySelectorAll('.tabs button')].filter((b)=>!b.hidden);const i=vis.findIndex((b)=>b.dataset.tab===tab);const n=vis[i+(dx<0?1:-1)];if(n){n.click();buzz()}},{passive:true})})();
document.querySelectorAll('.tabs button').forEach((b)=>b.onclick=async()=>{tab=b.dataset.tab;try{localStorage.setItem('cvTab',tab)}catch(e){}tabLabel();window.scrollTo({top:0});if(tab==='mus')await loadSound();document.querySelectorAll('.tabs button').forEach((x)=>x.classList.toggle('on',x===b));render()});
// The tab you used last opens again next time.
try{const t=localStorage.getItem('cvTab');const b=t&&document.querySelector('.tabs button[data-tab="'+t+'"]');if(b&&t!=='pad'&&t!=='read'&&t!=='ani'){tab=t;document.querySelectorAll('.tabs button').forEach((x)=>x.classList.toggle('on',x===b))}}catch(e){}
tabLabel();
$('#rf').onclick=async()=>{$('#rf').classList.add('spin');buzz();try{await load()}catch(e){}$('#rf').classList.remove('spin')};
$('#qx').onclick=()=>{$('#q').value='';q='';$('#qx').hidden=true;render();$('#q').focus()};
$('#q').addEventListener('keydown',(e)=>{if(e.key==='Enter')e.target.blur()});
document.querySelectorAll('#seg button').forEach((b)=>b.onclick=()=>{filter=b.dataset.f;document.querySelectorAll('#seg button').forEach((x)=>x.classList.toggle('on',x===b));render()});
$('#q').oninput=(e)=>{q=e.target.value.trim();$('#qx').hidden=!e.target.value;render()};$('#sheet').onclick=(e)=>{if(e.target.id==='sheet')$('#sheet').classList.remove('on')};
load().catch(()=>{});setInterval(()=>{if(document.visibilityState==='visible')load().catch(()=>{})},20000);
setInterval(()=>{if(!$('#off').hidden)load().catch(()=>{})},4000);
// Music refreshes quickly while you look at it; the progress bar moves in between.
setInterval(async()=>{if(document.visibilityState!=='visible')return;if(tab==='mus'){if(sliding())return;await loadMusic();await loadSound();if(!sliding()&&!(document.activeElement&&document.activeElement.type==='range'))render()}else if(tab==='lib'){const was=mus.title+mus.playing;await loadMusic();if(was!==mus.title+mus.playing)render()}},3000);
setInterval(()=>{if(tab==='mus'&&mus.playing&&document.visibilityState==='visible'){const s=document.querySelector('.prog span'),t=document.querySelector('.times span');if(s&&mus.dur){const p=Math.min(mus.dur,(mus.pos||0)+(Date.now()-mus.at)/1000);s.style.width=Math.min(100,p/mus.dur*100)+'%';if(t)t.textContent=mmss(p)}}},1000);
</script></body></html>`;

module.exports = { RemoteServer, lanAddresses, tailscaleAddress, isTailscale, PORT };
