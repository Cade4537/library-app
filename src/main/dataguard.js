// 0.31.0: keeps your settings, sign ins and preferences through updates and crashes.
//
// What could go wrong before: the installer closes Crimson Vault to update it. If it had to force
// the app closed, the browser parts of Electron could lose their last writes: "Local State" (which
// holds the key that unlocks your saved sign ins) and "Local Storage" (your key binds, layout and
// other preferences). A lost key meant every sign in reset; a lost Local Storage meant default prefs.
//
// What this does:
// 1. Keeps a copy of "Local State" while it works, and puts it back before Electron reads it if the
//    real one has gone missing or lost its key.
// 2. Mirrors your preferences (Local Storage) to prefs-mirror.json and fills back any that vanish.
// 3. Keeps dated copies of library.json (the last 7 days, plus one before each update).
// 4. Saves everything and flushes Electron's storage before an update installs.

const fs = require('fs');
const path = require('path');

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}
const hasKey = (j) => !!(j && j.os_crypt && j.os_crypt.encrypted_key);

class DataGuard {
  constructor(userData) {
    this.dir = userData;
    this.backups = path.join(userData, 'backups');
    this.mirrorFile = path.join(userData, 'prefs-mirror.json');
    this.restored = [];
  }

  // Before the app is ready: put "Local State" back if it lost the key to your sign ins.
  restoreLocalState() {
    const real = path.join(this.dir, 'Local State');
    const copy = path.join(this.backups, 'Local State');
    const saved = readJson(copy);
    if (!hasKey(saved)) return false;
    const now = readJson(real);
    if (hasKey(now)) return false;
    try {
      if (fs.existsSync(real)) fs.copyFileSync(real, path.join(this.backups, `Local State.broken-${Date.now()}`));
      fs.copyFileSync(copy, real);
      this.restored.push('sign ins');
      return true;
    } catch { return false; }
  }

  // After sign ins were read fine: remember this "Local State" as the good one.
  backupLocalState() {
    try {
      const real = path.join(this.dir, 'Local State');
      const j = readJson(real);
      if (!hasKey(j)) return;
      const copy = path.join(this.backups, 'Local State');
      const prev = readJson(copy);
      // Only the key matters; do not rewrite the copy when it is the same key.
      if (prev && prev.os_crypt && prev.os_crypt.encrypted_key === j.os_crypt.encrypted_key) return;
      fs.mkdirSync(this.backups, { recursive: true });
      writeAtomic(copy, JSON.stringify({ os_crypt: j.os_crypt }));
    } catch {}
  }

  // A dated copy of library.json once a day (7 kept), and one before each new version.
  backupLibrary(file, version, lastVersion) {
    try {
      if (!fs.existsSync(file) || !readJson(file)) return;
      fs.mkdirSync(this.backups, { recursive: true });
      const d = new Date();
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const daily = path.join(this.backups, `library-${day}.json`);
      if (!fs.existsSync(daily)) fs.copyFileSync(file, daily);
      if (lastVersion && lastVersion !== version) {
        const before = path.join(this.backups, `library-before-${version}.json`);
        if (!fs.existsSync(before)) fs.copyFileSync(file, before);
      }
      const list = (dir, re) => fs.readdirSync(dir).filter((n) => re.test(n)).sort();
      for (const n of list(this.backups, /^library-\d{4}-\d{2}-\d{2}\.json$/).slice(0, -7)) fs.rmSync(path.join(this.backups, n), { force: true });
      for (const n of list(this.backups, /^library-before-.*\.json$/).sort((a, b) => fs.statSync(path.join(this.backups, a)).mtimeMs - fs.statSync(path.join(this.backups, b)).mtimeMs).slice(0, -5)) fs.rmSync(path.join(this.backups, n), { force: true });
    } catch {}
  }

  // Newest readable copy of library.json, for when the real one cannot be read.
  newestLibraryBackup(file) {
    const cands = [file.replace(/\.json$/, '.backup.json')];
    try {
      if (fs.existsSync(this.backups)) {
        const names = fs.readdirSync(this.backups).filter((n) => /^library-.*\.json$/.test(n));
        names.sort((a, b) => fs.statSync(path.join(this.backups, b)).mtimeMs - fs.statSync(path.join(this.backups, a)).mtimeMs);
        cands.push(...names.map((n) => path.join(this.backups, n)));
      }
    } catch {}
    for (const c of cands) { const j = readJson(c); if (j && typeof j === 'object' && j.items) return { file: c, data: j }; }
    return null;
  }

  // ---------- preferences (the window's Local Storage) ----------
  mirrorGet() { const j = readJson(this.mirrorFile); return j && typeof j === 'object' ? j : {}; }
  mirrorSet(obj) {
    if (!obj || typeof obj !== 'object') return;
    const keys = Object.keys(obj);
    // A sudden empty Local Storage is the thing this guards against, so it never replaces a full mirror.
    const prev = this.mirrorGet();
    if (keys.length < 3 && Object.keys(prev).length > 10) return;
    const clean = {};
    for (const k of keys.slice(0, 2000)) { const v = obj[k]; if (typeof v === 'string' && v.length < 200000) clean[k] = v; }
    const text = JSON.stringify(clean);
    if (this.lastMirror === undefined) { try { this.lastMirror = fs.readFileSync(this.mirrorFile, 'utf8'); } catch { this.lastMirror = ''; } }
    if (text === this.lastMirror) return false;
    this.lastMirror = text;
    try { writeAtomic(this.mirrorFile, text); } catch {}
    return true; // changed: Sync uses this to know your preferences are newer
  }

  // Writes Electron's storage to disk now (cookies for sign ins, Local Storage).
  flush(session) {
    try { session.defaultSession.flushStorageData(); } catch {}
    for (const p of ['persist:anilist', 'persist:capture', 'persist:epic', 'persist:reader', 'persist:steamstore', 'persist:ubisoft', 'persist:xbox']) {
      try { session.fromPartition(p).flushStorageData(); } catch {}
    }
  }
}

module.exports = { DataGuard };
