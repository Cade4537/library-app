const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DEFAULT_TREE } = require('./categorize');

const DEFAULT_SETTINGS = {
  steamGridDbKey: '',
  ggDealsKey: '',
  ggDealsRegion: 'us',
  curseforgeInstancesPath: '',
  includeApps: true,
  musicEnabled: true,
  musicAnyApp: false,
  steamApiKey: '',
  steamId: '',
  gogOwned: true,
  openXblKey: '',
  steamFamily: false,
  ubisoftOwned: true,
  genreSort: true,
  steamCollections: false,
};

const ITEM_PATCH_FIELDS = ['customName', 'favorite', 'hidden', 'categoryId', 'kind', 'ungrouped', 'suiteMain', 'status', 'notes', 'rating', 'launchOpts', 'unmerged'];

const newId = () => crypto.randomUUID();

// 0.18.4: keys, tokens and sign ins are encrypted on disk with Windows' own protection for your
// account (Electron safeStorage, which uses DPAPI). Another Windows user, or a copy of the file on
// another PC, cannot read them. Everything else in library.json stays plain so it is easy to back up.
const SECRET_FIELD = /^(steamGridDbKey|ggDealsKey|steamApiKey|openXblKey|xboxLive|epicAuth|anilistAuth)$|token|password|cookie|secret/i;
let vault = null;
try {
  const { safeStorage } = require('electron');
  if (safeStorage) vault = safeStorage;
} catch {}
const canEncrypt = () => { try { return !!(vault && vault.isEncryptionAvailable()); } catch { return false; } };
function sealSettings(settings) {
  if (!canEncrypt()) return settings;
  const out = { ...settings };
  for (const [k, v] of Object.entries(settings)) {
    if (!SECRET_FIELD.test(k) || v === '' || v == null || (v && v.$enc)) continue;
    try { out[k] = { $enc: vault.encryptString(JSON.stringify(v)).toString('base64') }; } catch {}
  }
  return out;
}
function openSettings(settings, sealed) {
  for (const [k, v] of Object.entries(settings)) {
    if (!v || typeof v !== 'object' || typeof v.$enc !== 'string') continue;
    // Not readable right now: use the default, but keep the locked copy (0.31.0) so it is written back
    // unchanged and works again once the key is back, instead of being lost for good.
    try { settings[k] = JSON.parse(vault.decryptString(Buffer.from(v.$enc, 'base64'))); } catch { settings[k] = DEFAULT_SETTINGS[k] !== undefined ? DEFAULT_SETTINGS[k] : null; if (sealed) sealed[k] = v; }
  }
  return settings;
}

class Store {
  constructor(file) {
    this.file = file;
    this.data = null;
    this.onChange = () => {};
    this._timer = null;
    this._backedUp = false;
    this.sealed = {}; // secrets that could not be unlocked this time, kept as they were
    this.unreadable = [];
    this.guard = null;
    this.restoredFrom = '';
  }

  load() {
    let d = null;
    try { d = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch {}
    // 0.31.0: an unreadable or missing library.json is replaced by the newest good backup, never by
    // an empty library. A damaged file is kept aside, not overwritten.
    if (!d || typeof d !== 'object' || !d.items) {
      const b = this.guard && this.guard.newestLibraryBackup(this.file);
      if (b) {
        try { if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file.replace(/\.json$/, `.damaged-${Date.now()}.json`)); } catch {}
        d = b.data; this.restoredFrom = path.basename(b.file);
      }
    }
    if (!d || typeof d !== 'object') d = {};
    d.version = 1;
    d.items = d.items && typeof d.items === 'object' ? d.items : {};
    d.settings = openSettings({ ...DEFAULT_SETTINGS, ...(d.settings || {}) }, this.sealed);
    this.unreadable = Object.keys(this.sealed);
    d.coverEpoch = d.coverEpoch || 1;
    d.ensuredPaths = Array.isArray(d.ensuredPaths) ? d.ensuredPaths : [];
    if (!d.migrations) d.migrations = {};
    if (!d.migrations.noCollections) { d.settings.steamCollections = false; d.migrations.noCollections = true; }
    this.data = d;
    if (!Array.isArray(d.categories)) {
      d.categories = [];
      this.createTree(DEFAULT_TREE, null);
    }
  }

  changed() {
    this.saveSoon();
    this.onChange();
  }

  saveSoon() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.saveNow(), 400);
  }

  saveNow() {
    clearTimeout(this._timer);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const sealedNow = sealSettings(this.data.settings);
      // A secret that could not be unlocked stays locked as it was, unless you signed in again since.
      for (const [k, v] of Object.entries(this.sealed)) {
        const cur = this.data.settings[k];
        if (cur === '' || cur == null || cur === DEFAULT_SETTINGS[k]) sealedNow[k] = v; else delete this.sealed[k];
      }
      const text = JSON.stringify({ ...this.data, settings: sealedNow }, null, 1);
      // The backup is the last good copy, written the same (encrypted) way.
      if (!this._backedUp && fs.existsSync(this.file)) {
        const prev = (() => { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return null; } })();
        // Copied as it is: its secrets are already locked, and unlocking them here could lose some.
        if (prev && typeof prev === 'object' && prev.items) fs.writeFileSync(this.file.replace(/\.json$/, '.backup.json'), JSON.stringify(prev, null, 1));
        this._backedUp = true;
      }
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, text);
      fs.renameSync(tmp, this.file);
    } catch (e) {
      console.error('Saving library failed', e);
    }
  }

  // ---------- categories ----------
  createTree(nodes, parentId) {
    for (const node of nodes) {
      const [name, children] = Array.isArray(node) ? node : [node, []];
      const c = this.addCategory(name, parentId);
      this.createTree(children, c.id);
    }
  }

  cat(id) {
    return this.data.categories.find((c) => c.id === id) || null;
  }

  addCategory(name, parentId = null) {
    const siblings = this.data.categories.filter((c) => c.parentId === parentId);
    const c = { id: newId(), name: String(name).trim() || 'New category', parentId, order: siblings.length };
    this.data.categories.push(c);
    return c;
  }

  renameCategory(id, name) {
    const c = this.cat(id);
    if (c && String(name).trim()) c.name = String(name).trim();
  }

  deleteCategory(id) {
    const c = this.cat(id);
    if (!c) return;
    for (const ch of this.data.categories) if (ch.parentId === id) ch.parentId = c.parentId;
    for (const it of Object.values(this.data.items)) if (it.categoryId === id) it.categoryId = c.parentId;
    this.data.categories = this.data.categories.filter((x) => x.id !== id);
    this.reorder(c.parentId);
  }

  isDescendant(id, ancestorId) {
    let cur = this.cat(id);
    while (cur) {
      if (cur.id === ancestorId) return true;
      cur = cur.parentId ? this.cat(cur.parentId) : null;
    }
    return false;
  }

  moveCategory(id, newParentId, beforeId = null) {
    const c = this.cat(id);
    if (!c) return false;
    if (newParentId && this.isDescendant(newParentId, id)) return false; // no loops
    const oldParent = c.parentId;
    c.parentId = newParentId || null;
    const sibs = this.data.categories.filter((x) => x.parentId === c.parentId && x.id !== id).sort((a, b) => a.order - b.order);
    const idx = beforeId ? sibs.findIndex((s) => s.id === beforeId) : -1;
    if (idx >= 0) sibs.splice(idx, 0, c); else sibs.push(c);
    sibs.forEach((s, i) => (s.order = i));
    this.reorder(oldParent);
    return true;
  }

  reorder(parentId) {
    this.data.categories
      .filter((x) => x.parentId === parentId)
      .sort((a, b) => a.order - b.order)
      .forEach((s, i) => (s.order = i));
  }

  rootOf(id) {
    let cur = this.cat(id);
    while (cur && cur.parentId) cur = this.cat(cur.parentId);
    return cur;
  }

  // Resolves "Apps/Creative/Photography" to the deepest category that still exists.
  resolveCategoryPath(p) {
    if (!p) return null;
    let parent = null;
    let found = null;
    for (const part of p.split('/')) {
      const c = this.data.categories.find((x) => x.parentId === parent && x.name.toLowerCase() === part.toLowerCase());
      if (!c) break;
      found = c.id;
      parent = c.id;
    }
    return found;
  }

  // 0.33.0: a category's full path ("Games/Shooters"), and the reverse, creating what is missing.
  categoryPath(id) {
    const parts = [];
    let c = this.cat(id);
    for (let i = 0; c && i < 20; i++) { parts.unshift(c.name); c = c.parentId ? this.cat(c.parentId) : null; }
    return parts.join('/');
  }
  makeCategoryPath(p) {
    if (!p) return null;
    let parent = null;
    for (const part of String(p).split('/').slice(0, 8)) {
      let c = this.data.categories.find((x) => x.parentId === parent && x.name.toLowerCase() === part.toLowerCase());
      if (!c) c = this.addCategory(part.slice(0, 60), parent);
      parent = c.id;
    }
    return parent;
  }

  // Creates a category path (like "Apps/Creative/Adobe") the first time a suite needs it.
  // If the user deletes it later it is not recreated.
  ensureCategoryPath(p) {
    if (!p || this.data.ensuredPaths.includes(p)) return;
    this.data.ensuredPaths.push(p);
    let parent = null;
    for (const part of p.split('/')) {
      let c = this.data.categories.find((x) => x.parentId === parent && x.name.toLowerCase() === part.toLowerCase());
      if (!c) c = this.addCategory(part, parent);
      parent = c.id;
    }
  }

  kindForCategory(catId, fallback) {
    const root = this.rootOf(catId);
    if (!root) return fallback;
    if (/^games$/i.test(root.name)) return 'game';
    if (/^apps$/i.test(root.name)) return 'app';
    return fallback;
  }

  // ---------- items ----------
  // owned: games found in account libraries (Steam, GOG) that may or may not be installed.
  // ownedSources: which account libraries were read successfully this time.
  mergeScan(entries, scannedSources, owned = [], ownedSources = new Set()) {
    const now = Date.now();
    const seen = new Set();
    const installedIds = new Set(entries.map((e) => e.id));
    for (const e of entries) if (e.suiteId && e.defaultCategory) this.ensureCategoryPath(e.defaultCategory);
    for (const e of entries) {
      seen.add(e.id);
      const ex = this.data.items[e.id];
      if (ex) {
        // Items the user never moved follow the latest automatic rules.
        if (ex.catAuto !== false && !ex.manual) {
          const cat = this.resolveCategoryPath(e.defaultCategory || (e.kind === 'game' ? 'Games' : 'Apps'));
          if (cat && cat !== ex.categoryId) {
            ex.categoryId = cat;
            ex.kind = this.kindForCategory(cat, ex.kind);
          }
        }
        ex.defaultCategory = e.defaultCategory || (e.kind === 'game' ? 'Games' : 'Apps');
        ex.parentId = e.parentId || null;
        ex.suiteName = e.suiteName || null;
        ex.suiteId = e.suiteId || null;
        Object.assign(ex, {
          name: e.name,
          launch: e.launch,
          installDir: e.installDir || null,
          iconPath: e.iconPath || null,
          steamAppId: e.steamAppId || ex.steamAppId || null,
          coverHint: e.coverHint || null,
          coverHintFit: e.coverHintFit || null,
          meta: { ...(ex.meta || {}), ...(e.meta || {}) },
          installed: true,
          missing: false,
        });
      } else {
        const categoryId = this.resolveCategoryPath(e.defaultCategory || (e.kind === 'game' ? 'Games' : 'Apps'));
        this.data.items[e.id] = {
          id: e.id,
          source: e.source,
          kind: e.kind,
          name: e.name,
          customName: null,
          launch: e.launch,
          installDir: e.installDir || null,
          iconPath: e.iconPath || null,
          steamAppId: e.steamAppId || null,
          coverHint: e.coverHint || null,
          coverHintFit: e.coverHintFit || null,
          meta: e.meta || {},
          installed: true,
          missing: false,
          manual: false,
          categoryId,
          catAuto: true,
          defaultCategory: e.defaultCategory || (e.kind === 'game' ? 'Games' : 'Apps'),
          parentId: e.parentId || null,
          suiteName: e.suiteName || null,
          suiteId: e.suiteId || null,
          ungrouped: false,
          favorite: false,
          hidden: false,
          addedAt: now,
          lastPlayed: 0,
          playCount: 0,
          cover: null,
          coverFit: 'cover',
          coverLocked: false,
          coverTried: 0,
          icon: null,
        };
      }
    }
    const ownedIds = new Set();
    for (const o of owned) {
      ownedIds.add(o.id);
      const ex = this.data.items[o.id];
      if (ex) {
        ex.owned = true;
        if (o.meta) ex.meta = { ...(ex.meta || {}), ...o.meta };
        if (o.lastPlayed && o.lastPlayed > (ex.lastPlayed || 0)) ex.lastPlayed = o.lastPlayed;
        if (!installedIds.has(o.id) && (scannedSources.has(o.source) || !ex.installed)) {
          // Owned but not installed: clicking it opens the store's install page.
          Object.assign(ex, { name: ex.name || o.name, launch: o.launch, installed: false, missing: false });
          if (o.coverHint && !ex.coverHint) ex.coverHint = o.coverHint;
          if (o.steamAppId) ex.steamAppId = o.steamAppId;
        }
        continue;
      }
      const categoryId = this.resolveCategoryPath('Games');
      this.data.items[o.id] = {
        id: o.id, source: o.source, kind: 'game', name: o.name, customName: null,
        launch: o.launch, installDir: null, iconPath: null,
        steamAppId: o.steamAppId || null, coverHint: o.coverHint || null, coverHintFit: o.coverHintFit || null,
        meta: o.meta || {}, installed: false, owned: true, missing: false, manual: false,
        categoryId, catAuto: true, defaultCategory: 'Games', parentId: null, suiteName: null, suiteId: null, ungrouped: false,
        favorite: false, hidden: false, addedAt: now, lastPlayed: o.lastPlayed || 0, playCount: 0,
        cover: null, coverFit: 'cover', coverLocked: false, coverTried: 0, icon: null,
      };
    }
    for (const it of Object.values(this.data.items)) {
      if (it.manual) continue;
      if (ownedSources.has(it.source)) it.owned = ownedIds.has(it.id);
      if (scannedSources.has(it.source) && !seen.has(it.id)) {
        it.installed = false;
        it.missing = !it.owned;
      }
    }
    this.applyPromotions();
  }

  // Moves games the user has not placed into Demos, a Steam collection, or a genre.
  applyAutoCategories(fn) {
    let changed = false;
    for (const it of Object.values(this.data.items)) {
      if (it.manual || it.catAuto === false || it.kind !== 'game') continue;
      if ((it.defaultCategory || 'Games') !== 'Games') continue;
      const target = fn(it);
      if (!target) continue;
      if (target !== 'Games') this.ensureCategoryPath(target);
      const cat = this.resolveCategoryPath(target);
      if (cat && cat !== it.categoryId) { it.categoryId = cat; changed = true; }
    }
    return changed;
  }

  // The user can pick which app in a group is the main one (for example DaVinci Resolve over its tools).
  applyPromotions() {
    const items = Object.values(this.data.items);
    for (const it of items) {
      if (!it.suiteMain || !it.parentId) continue;
      const oldMain = it.parentId;
      for (const other of items) if (other.parentId === oldMain && other !== it) other.parentId = it.id;
      const om = this.data.items[oldMain];
      if (om) { om.parentId = it.id; om.suiteName = it.suiteName; }
      it.parentId = null;
      it.ungrouped = false;
    }
  }

  updateItem(id, patch) {
    const it = this.data.items[id];
    if (!it) return null;
    // 0.33.0: when each field was last changed by you, so Sync knows which PC's change is newer.
    it.edits = it.edits || {};
    for (const k of ITEM_PATCH_FIELDS) {
      if (k in patch) { it[k] = patch[k]; it.edits[k] = Date.now(); }
    }
    if ('categoryId' in patch) it.catAuto = false;
    // How play time is counted: 'window' (only with a window open), 'any' (any of its programs), or automatic.
    if ('countMode' in patch) { it.meta = it.meta || {}; if (patch.countMode === 'window' || patch.countMode === 'any') it.meta.countMode = patch.countMode; else delete it.meta.countMode; }
    if (patch.suiteMain) this.applyPromotions();
    if ('categoryId' in patch && !('kind' in patch)) it.kind = this.kindForCategory(patch.categoryId, it.kind);
    if (it.customName !== null && !String(it.customName || '').trim()) it.customName = null;
    return it;
  }

  addManual({ name, target, type, categoryId, kind }) {
    const id = `manual:${newId()}`;
    const isUrl = type === 'url';
    const it = {
      id,
      source: 'manual',
      kind: kind || this.kindForCategory(categoryId, 'game'),
      name: String(name || '').trim() || path.basename(target, path.extname(target)),
      customName: null,
      launch: isUrl ? { type: 'url', target } : { type: 'path', target },
      installDir: isUrl ? null : path.dirname(target),
      iconPath: isUrl ? null : target,
      steamAppId: null,
      meta: {},
      installed: true,
      missing: false,
      manual: true,
      categoryId: categoryId || null,
      favorite: false,
      hidden: false,
      addedAt: Date.now(),
      lastPlayed: 0,
      playCount: 0,
      cover: null,
      coverFit: 'cover',
      coverLocked: false,
      coverTried: 0,
      icon: null,
    };
    this.data.items[id] = it;
    return it;
  }

  removeItem(id) {
    const it = this.data.items[id];
    if (!it) return;
    if (it.manual) delete this.data.items[id];
    else it.hidden = true; // scanned items would come back on the next scan, so hide them instead
  }
}

module.exports = { Store };
