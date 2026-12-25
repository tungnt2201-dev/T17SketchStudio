// T17 Semantic Vision — AI Module Manager (main process, plain Node; no Electron import so it is testable).
// Owns the model storage: install / reinstall / update / enable / disable / uninstall / verify / move.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const catalog = require('./catalog.cjs');
const P = require('./pack.cjs');
const { readTarGz, PackError } = require('./zip.cjs');

const GROUPS = { 't17.runtime.mediapipe': 'core-face', 't17.face-vision': 'core-face', 't17.runtime.tesseract': 'core-ocr', 't17.ocr-lang.vie': 'core-ocr', 't17.ocr-lang.eng': 'core-ocr', 't17.text-vision': 'core-ocr' };
const LICENSE_DIR = path.join(__dirname, 'licenses');

/* ---------------- storage location ---------------- */
// Portable Workspace: <exe folder>/Data when it exists and is writable. Otherwise the user profile.
// A location.json pointer in the default root lets the user move models elsewhere.
function writable(dir) { try { fs.mkdirSync(dir, { recursive: true }); const p = path.join(dir, '.t17-write-test-' + process.pid); fs.writeFileSync(p, 'ok'); fs.unlinkSync(p); return true; } catch (e) { return false; } }
function resolveLocation({ exeDir, userData }) {
  let mode = 'profile', base = path.join(userData, 'Data'), seed = null;
  if (exeDir) { const d = path.join(exeDir, 'Data'); if (fs.existsSync(d) && fs.statSync(d).isDirectory()) { if (writable(d)) { mode = 'portable'; base = d; } else seed = d; } }
  let root = base, custom = false;
  try {
    const ptr = JSON.parse(fs.readFileSync(path.join(base, 'Config', 'location.json'), 'utf8'));
    if (ptr && typeof ptr.root === 'string' && path.isAbsolute(ptr.root) && fs.existsSync(ptr.root) && writable(ptr.root)) { root = ptr.root; custom = true; }
  } catch (e) { /* no pointer */ }
  // seed: a read-only Data folder next to the exe (e.g. under Program Files): its pre-installed
  // modules are copied once into the writable location instead of being used in place.
  return { mode: custom ? 'custom' : mode, base, root, seed };
}

/* ---------------- helpers ---------------- */
function rmrf(p) { fs.rmSync(p, { recursive: true, force: true, maxRetries: 3 }); }
function dirSize(p) { let n = 0; if (!fs.existsSync(p)) return 0; for (const e of fs.readdirSync(p, { withFileTypes: true })) { const q = path.join(p, e.name); if (e.isDirectory()) n += dirSize(q); else if (e.isFile()) n += fs.statSync(q).size; } return n; }
function hashFile(p) { const h = crypto.createHash('sha256'); const fd = fs.openSync(p, 'r'); const b = Buffer.allocUnsafe(1 << 20); try { let r; while ((r = fs.readSync(fd, b, 0, b.length, null)) > 0) h.update(b.subarray(0, r)); } finally { fs.closeSync(fd); } return h.digest('hex'); }
function writeJsonAtomic(file, obj) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.tmp-' + process.pid; fs.writeFileSync(tmp, JSON.stringify(obj, null, 2)); fs.renameSync(tmp, file); }
function err(code, msg, extra) { const e = new PackError(code, msg); if (extra) Object.assign(e, extra); return e; }

class VisionManager {
  // opts: {root, appVersion, platform, fetchBytes(url,{maxBytes,onProgress}), log}
  constructor(opts) {
    this.opts = opts; this.root = opts.root; this.appVersion = opts.appVersion || '0.0.0'; this.platform = opts.platform || P.platformKey();
    this.verifiedThisSession = new Set(); this.listeners = new Set();
    for (const d of ['Models', 'Config', 'Cache', 'Projects']) fs.mkdirSync(path.join(this.root, d), { recursive: true });
    this.cleanupStaging();
    this.registry = this.loadRegistry();
    if (opts.seed && !this.registry.seeded) this.importSeed(opts.seed);
    this.scanPreinstalled();
  }
  get regFile() { return path.join(this.root, 'Config', 'modules.json'); }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(ev) { for (const f of this.listeners) { try { f(ev); } catch (e) { /* listener errors never break the manager */ } } }
  loadRegistry() {
    try { const r = JSON.parse(fs.readFileSync(this.regFile, 'utf8')); if (r && r.schemaVersion === 1 && r.modules && typeof r.modules === 'object') return r; } catch (e) { /* new or unreadable */ }
    return { schemaVersion: 1, modules: {} };
  }
  saveRegistry() { writeJsonAtomic(this.regFile, this.registry); }
  cleanupStaging() { const m = path.join(this.root, 'Models'); for (const n of fs.readdirSync(m)) if (n.startsWith('.staging-') || n.startsWith('.trash-')) rmrf(path.join(m, n)); }
  modDir(rec) { return path.join(this.root, rec.dir); }
  readManifest(rec) { return JSON.parse(fs.readFileSync(path.join(this.modDir(rec), 'manifest.json'), 'utf8')); }

  importSeed(seedRoot) {
    const src = path.join(seedRoot, 'Models'); let n = 0;
    if (fs.existsSync(src)) for (const g of fs.readdirSync(src, { withFileTypes: true })) {
      if (!g.isDirectory() || g.name.startsWith('.')) continue;
      for (const d of fs.readdirSync(path.join(src, g.name), { withFileTypes: true })) {
        const to = path.join(this.root, 'Models', g.name, d.name);
        if (d.isDirectory() && !fs.existsSync(to)) { fs.cpSync(path.join(src, g.name, d.name), to, { recursive: true, dereference: false, filter: p => !fs.lstatSync(p).isSymbolicLink() }); n++; }
      }
    }
    this.registry.seeded = true; this.saveRegistry(); return n;
  }
  // Modules copied next to the exe (release layout) are registered on first start after a full hash check.
  scanPreinstalled() {
    const models = path.join(this.root, 'Models'); let changed = false;
    const known = new Set(Object.values(this.registry.modules).map(r => r.dir));
    for (const g of fs.readdirSync(models, { withFileTypes: true })) {
      if (!g.isDirectory() || g.name.startsWith('.')) continue;
      for (const d of fs.readdirSync(path.join(models, g.name), { withFileTypes: true })) {
        if (!d.isDirectory()) continue; const rel = path.posix.join('Models', g.name, d.name); if (known.has(rel)) continue;
        const mf = path.join(models, g.name, d.name, 'manifest.json'); if (!fs.existsSync(mf)) continue;
        try {
          const m = P.validateManifest(JSON.parse(fs.readFileSync(mf, 'utf8')), { appVersion: this.appVersion, platform: this.platform });
          if (this.registry.modules[m.id]) continue;
          const problems = this.checkFiles(path.join(models, g.name, d.name), m);
          if (problems.length) { this.opts.log && this.opts.log('skip preinstalled ' + rel + ': ' + problems.join('; ')); continue; }
          const trust = P.trustOf(m, this.platform); if (trust.level === 'tampered') continue;
          this.registry.modules[m.id] = { version: m.version, enabled: true, dir: rel, installedAt: new Date().toISOString(), source: 'bundled', trust: trust.level };
          changed = true;
        } catch (e) { this.opts.log && this.opts.log('skip preinstalled ' + rel + ': ' + e.message); }
      }
    }
    if (changed) this.saveRegistry();
  }
  checkFiles(dir, m) {
    const problems = [];
    for (const f of m.files) {
      const p = path.join(dir, 'files', ...f.path.split('/'));
      if (!fs.existsSync(p)) { problems.push('thiếu ' + f.path); continue; }
      const st = fs.lstatSync(p); if (!st.isFile()) { problems.push('không phải tệp thường: ' + f.path); continue; }
      if (st.size !== f.size) { problems.push('sai kích thước ' + f.path); continue; }
      if (hashFile(p) !== f.sha256) problems.push('sai SHA-256 ' + f.path);
    }
    return problems;
  }

  /* ---------- queries ---------- */
  installed(id) { return this.registry.modules[id] || null; }
  dependentsOf(id, { enabledOnly = false } = {}) {
    const out = [];
    for (const [mid, rec] of Object.entries(this.registry.modules)) {
      if (mid === id || (enabledOnly && !rec.enabled)) continue;
      try { const m = this.readManifest(rec); if (m.dependencies.some(d => d.id === id)) out.push(mid); } catch (e) { /* unreadable manifest: ignore */ }
    }
    return out;
  }
  depsOf(id) {
    const rec = this.installed(id); if (rec) { try { return this.readManifest(rec).dependencies.map(d => d.id); } catch (e) { return []; } }
    const c = catalog.get(id); return c ? c.dependencies.slice() : [];
  }
  list() {
    const ids = new Set([...catalog.MODULES.map(m => m.id), ...Object.keys(this.registry.modules)]);
    const out = [];
    for (const id of ids) {
      const c = catalog.get(id), rec = this.installed(id); let m = null;
      if (rec) { try { m = this.readManifest(rec); } catch (e) { m = null; } }
      const src = m || (c && Object.assign({}, c, { files: P.filesFor(c, this.platform) }));
      const deps = (m ? m.dependencies.map(d => d.id) : c ? c.dependencies : []);
      const state = rec ? (rec.broken ? 'broken' : rec.enabled ? 'enabled' : 'disabled') : (c && c.status === 'planned' ? 'planned' : 'available');
      out.push({
        id, name: src.name, description: src.description || '', type: src.type, kind: src.kind || (c && c.kind), tier: (c && c.tier) || src.tier || 'optional', runtime: src.runtime,
        developer: src.developer || '', license: src.license || '', version: rec ? rec.version : null, catalogVersion: c ? c.version : null,
        status: rec ? 'installed' : (c && c.status === 'planned' ? 'planned' : 'available'), state,
        updateAvailable: !!(rec && c && c.status !== 'planned' && P.cmpVersion(c.version, rec.version) > 0),
        dependencies: deps, dependents: rec ? this.dependentsOf(id) : [], trust: rec ? rec.trust : (c ? 'catalog' : null), source: rec ? rec.source : null,
        downloadBytes: c ? (c.downloadBytes || 0) : null, payloadBytes: (src.files || []).reduce((s, f) => s + f.size, 0),
        diskBytes: rec ? dirSize(this.modDir(rec)) : 0, dir: rec ? rec.dir : null, installedAt: rec ? rec.installedAt : null,
        sources: c ? [...new Set(P.filesFor(c, this.platform).flatMap(f => f.source ? (f.source.parts ? f.source.parts.map(x => x.url.replace(/\.part\d+$/, '')) : [f.source.url]) : []).filter(Boolean))] : [],
        supported: c ? P.supports(c, this.platform) : true,
        files: (src.files || []).map(f => ({ path: f.path, size: f.size, sha256: f.sha256, role: f.role })), sha256: m ? m.sha256 : (c ? P.contentDigest(c.files) : ''),
        task: c ? c.task : undefined, config: src.config, broken: rec ? !!rec.broken : false
      });
    }
    const order = { core: 0, optional: 1 }, korder = { model: 0, data: 1, runtime: 2 };
    return out.sort((a, b) => (order[a.tier] - order[b.tier]) || (korder[a.kind] - korder[b.kind]) || a.name.localeCompare(b.name));
  }
  usage() {
    const models = path.join(this.root, 'Models');
    return { root: this.root, modelsBytes: dirSize(models), cacheBytes: dirSize(path.join(this.root, 'Cache')), projectsBytes: dirSize(path.join(this.root, 'Projects')) };
  }

  /* ---------- install ---------- */
  ctx() { return { appVersion: this.appVersion, platform: this.platform }; }
  // Writes a validated module into Models/ atomically: staging dir -> verify -> rename.
  commit(manifest, files, { license, attribution, source, trust, enabled = true }) {
    const group = GROUPS[manifest.id] || 'optional';
    const rel = path.posix.join('Models', group, manifest.id);
    const final = path.join(this.root, rel), staging = path.join(this.root, 'Models', '.staging-' + crypto.randomBytes(6).toString('hex'));
    fs.mkdirSync(path.join(staging, 'files'), { recursive: true });
    try {
      for (const f of manifest.files) {
        const out = path.join(staging, 'files', ...f.path.split('/'));
        if (!out.startsWith(path.join(staging, 'files') + path.sep)) throw err('path', 'Đường dẫn thoát thư mục: ' + f.path);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, files.get(f.path), { flag: 'wx' });
      }
      fs.writeFileSync(path.join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2));
      if (license) fs.writeFileSync(path.join(staging, 'LICENSE.txt'), license);
      if (attribution) fs.writeFileSync(path.join(staging, 'ATTRIBUTION.txt'), attribution);
      const problems = this.checkFiles(staging, manifest); if (problems.length) throw err('checksum', 'Kiểm tra sau khi ghi thất bại: ' + problems.join('; '));
      fs.mkdirSync(path.dirname(final), { recursive: true });
      const old = this.installed(manifest.id);
      if (fs.existsSync(final)) { const trash = path.join(this.root, 'Models', '.trash-' + crypto.randomBytes(6).toString('hex')); fs.renameSync(final, trash); rmrf(trash); }
      if (old && old.dir !== rel && fs.existsSync(this.modDir(old))) rmrf(this.modDir(old));
      fs.renameSync(staging, final);
    } catch (e) { rmrf(staging); throw e; }
    const prev = this.installed(manifest.id);
    this.registry.modules[manifest.id] = { version: manifest.version, enabled: prev ? prev.enabled && enabled : enabled, dir: rel, installedAt: new Date().toISOString(), source, trust: trust.level };
    this.saveRegistry(); this.verifiedThisSession.delete(manifest.id);
    this.emit({ type: 'installed', id: manifest.id, version: manifest.version });
    return this.list().find(x => x.id === manifest.id);
  }
  missingDeps(manifest) { return manifest.dependencies.filter(d => { const r = this.installed(d.id); return !r || (d.version && !P.satisfies(r.version, d.version)); }).map(d => d.id); }

  // Install from a local .t17model file. allowUnverified must be true for third-party packs.
  installPack(buf, { allowUnverified = false } = {}) {
    const pk = P.openPack(buf, this.ctx());
    if (pk.trust.level !== 'catalog' && !allowUnverified) throw err('unverified', pk.trust.reason + '. Cần xác nhận để cài gói chưa xác minh.', { manifest: pk.manifest, trust: pk.trust });
    const missing = this.missingDeps(pk.manifest);
    if (missing.length) throw err('dependency', 'Thiếu module phụ thuộc: ' + missing.join(', '), { missing });
    const cur = this.installed(pk.manifest.id);
    const res = this.commit(pk.manifest, pk.files, { license: pk.license, attribution: pk.attribution, source: 'pack', trust: pk.trust });
    return Object.assign(res, { replaced: cur ? cur.version : null });
  }

  // Install a catalog module (and its missing dependencies) from the publishers' declared HTTPS sources.
  async installFromCatalog(id, { onProgress, withDeps = true, force = false } = {}) {
    const order = []; const visit = (mid, stack) => {
      if (stack.includes(mid)) throw err('dependency', 'Phụ thuộc vòng: ' + stack.concat(mid).join(' → '));
      const c = catalog.get(mid); if (!c) throw err('notfound', 'Không có trong danh mục: ' + mid);
      if (c.status !== 'available') throw err('planned', c.name + ' đang ở trạng thái Planned, chưa thể cài');
      for (const d of c.dependencies) if (!this.installed(d) || (force && false)) { if (!withDeps) throw err('dependency', 'Thiếu module phụ thuộc: ' + d, { missing: [d] }); visit(d, stack.concat(mid)); }
      if (!order.includes(mid)) order.push(mid);
    };
    visit(id, []);
    const results = [];
    for (const mid of order) {
      if (mid !== id && this.installed(mid)) continue;
      results.push(await this.downloadOne(catalog.get(mid), onProgress));
    }
    return results;
  }
  async downloadOne(c, onProgress) {
    // An offline installer for exactly this catalog version next to the app (release model-packs/) wins over a
    // download; packs distributed only as files (built here from published weights) can only come that way.
    const local = this.opts.findLocalPack ? this.opts.findLocalPack(c) : null;
    if (local) { this.emit({ type: 'progress', id: c.id, phase: 'local', done: 0, total: 1 }); return Object.assign(this.installPack(local), { from: 'local-pack' }); }
    if (!P.supports(c, this.platform)) throw err('incompatible', c.name + ' chưa có cho nền tảng ' + this.platform + ' (chỉ ' + c.platforms.join(', ') + ')');
    const cfiles = P.filesFor(c, this.platform);
    const fetchable = f => f.source && (f.source.url || (Array.isArray(f.source.parts) && f.source.parts.length));
    if (c.localOnly || cfiles.some(f => !fetchable(f))) throw err('localonly', c.name + ' được phát hành dạng tệp ' + c.id + '-' + c.version + '.t17model (thư mục model-packs cạnh app). Bấm "Install from Local File…" và chọn tệp đó.', { file: c.id + '-' + c.version + '.t17model' });
    if (!this.opts.fetchBytes) throw err('offline', 'Chức năng tải không khả dụng');
    const manifest = P.validateManifest(P.catalogManifest(c, this.platform), this.ctx());
    const checkUrl = url => {
      const u = new URL(url);
      if (u.protocol !== 'https:' && !this.opts.allowInsecureForTests) throw err('source', 'Chỉ tải qua HTTPS');
      if (!catalog.ALLOWED_HOSTS.includes(u.hostname) && !this.opts.allowInsecureForTests) throw err('source', 'Nguồn không được khai báo: ' + u.hostname);
    };
    // Each download job: one URL (a whole file, or a tgz holding several members) or a file split in parts.
    const jobs = new Map();
    for (const f of cfiles) {
      if (f.source.parts) { jobs.set('parts:' + f.path, { parts: f.source.parts, list: [f] }); continue; }
      const k = f.source.url; if (!jobs.has(k)) jobs.set(k, { url: k, list: [] }); jobs.get(k).list.push(f);
    }
    const files = new Map(); let done = 0;
    const total = c.downloadBytes || cfiles.reduce((s, f) => s + f.size, 0);
    const get = async (url, maxBytes) => {
      checkUrl(url);
      this.emit({ type: 'progress', id: c.id, phase: 'download', url, done, total });
      const buf = await this.opts.fetchBytes(url, { maxBytes, onProgress: n => { onProgress && onProgress({ id: c.id, done: done + n, total }); this.emit({ type: 'progress', id: c.id, phase: 'download', done: done + n, total }); } });
      done += buf.length; return buf;
    };
    for (const job of jobs.values()) {
      if (job.parts) {
        const f = job.list[0], bufs = [];
        for (const pt of job.parts) {
          const b = await get(pt.url, pt.size + 1024);
          if (b.length !== pt.size || P.sha256(b) !== pt.sha256) throw err('checksum', 'SHA-256 không khớp danh mục cho ' + f.path + ' (phần ' + (bufs.length + 1) + ') — đã hủy cài đặt');
          bufs.push(b);
        }
        files.set(f.path, bufs.length === 1 ? bufs[0] : Buffer.concat(bufs));
        continue;
      }
      const isTgz = job.list.some(f => f.source.member);
      const buf = await get(job.url, isTgz ? 192 * 2 ** 20 : Math.max(...job.list.map(f => f.size)) + 1024);
      if (isTgz) {
        const got = readTarGz(buf, new Set(job.list.map(f => f.source.member)), 512 * 2 ** 20);
        for (const f of job.list) { const b = got.get(f.source.member); if (!b) throw err('source', 'Thiếu ' + f.source.member + ' trong gói nguồn'); files.set(f.path, b); }
      } else files.set(job.list[0].path, buf);
    }
    for (const f of cfiles) { const b = files.get(f.path); if (!b || b.length !== f.size || P.sha256(b) !== f.sha256) throw err('checksum', 'SHA-256 không khớp danh mục cho ' + f.path + ' — đã hủy cài đặt'); }
    const license = fs.readFileSync(path.join(LICENSE_DIR, c.licenseFile || 'Apache-2.0.txt'), 'utf8');
    return this.commit(manifest, files, { license, attribution: manifest.attribution, source: 'download', trust: { level: 'catalog' } });
  }

  /* ---------- enable / disable / uninstall ---------- */
  setEnabled(id, on, { withDeps = false } = {}) {
    const rec = this.installed(id); if (!rec) throw err('notfound', 'Module chưa được cài: ' + id);
    if (on) {
      const deps = this.depsOf(id);
      const missing = deps.filter(d => !this.installed(d)); if (missing.length) throw err('dependency', 'Thiếu module phụ thuộc: ' + missing.join(', '), { missing });
      const off = deps.filter(d => !this.installed(d).enabled);
      if (off.length && !withDeps) throw err('dependency', 'Cần bật trước: ' + off.join(', '), { disabled: off });
      for (const d of off) this.setEnabled(d, true, { withDeps: true });
      if (rec.broken) throw err('broken', 'Module bị lỗi toàn vẹn — hãy cài lại');
    } else {
      const users = this.dependentsOf(id, { enabledOnly: true });
      if (users.length) throw err('inuse', 'Đang được dùng bởi: ' + users.join(', ') + '. Hãy tắt các module đó trước.', { dependents: users });
    }
    rec.enabled = !!on; this.saveRegistry(); this.emit({ type: on ? 'enabled' : 'disabled', id });
    return true;
  }
  uninstall(id) {
    const rec = this.installed(id); if (!rec) throw err('notfound', 'Module chưa được cài: ' + id);
    const users = this.dependentsOf(id);
    if (users.length) throw err('inuse', 'Không thể gỡ: ' + users.join(', ') + ' đang phụ thuộc vào module này', { dependents: users });
    const dir = this.modDir(rec), bytes = dirSize(dir);
    this.emit({ type: 'unloading', id });
    rmrf(dir); rmrf(path.join(this.root, 'Cache', id));
    if (fs.existsSync(dir)) throw err('io', 'Không xóa được thư mục module (tệp đang bị khóa?)');
    const parent = path.dirname(dir); try { if (!fs.readdirSync(parent).length) fs.rmdirSync(parent); } catch (e) { /* not empty */ }
    delete this.registry.modules[id]; this.saveRegistry(); this.verifiedThisSession.delete(id);
    this.emit({ type: 'uninstalled', id, freedBytes: bytes });
    return { id, freedBytes: bytes };
  }
  // Classic Only: removes every module, dependents first.
  uninstallAll() {
    const freed = []; let guard = 0;
    while (Object.keys(this.registry.modules).length && guard++ < 100) {
      const leaf = Object.keys(this.registry.modules).find(id => !this.dependentsOf(id).length);
      if (!leaf) throw err('dependency', 'Không xác định được thứ tự gỡ');
      freed.push(this.uninstall(leaf));
    }
    return { removed: freed.length, freedBytes: freed.reduce((s, x) => s + x.freedBytes, 0) };
  }
  verify(id) {
    const rec = this.installed(id); if (!rec) throw err('notfound', 'Module chưa được cài: ' + id);
    let m, problems = [];
    try { m = P.validateManifest(this.readManifest(rec), this.ctx()); problems = this.checkFiles(this.modDir(rec), m); } catch (e) { problems.push(e.message); }
    const trust = m ? P.trustOf(m, this.platform) : { level: 'unknown' }; if (trust.level === 'tampered') problems.push(trust.reason);
    rec.broken = problems.length > 0; rec.verifiedAt = new Date().toISOString(); this.saveRegistry();
    if (!problems.length) this.verifiedThisSession.add(id); else this.emit({ type: 'broken', id });
    return { id, ok: !problems.length, problems, trust: trust.level, files: m ? m.files.length : 0 };
  }
  clearCache() {
    const c = path.join(this.root, 'Cache'), bytes = dirSize(c);
    for (const n of fs.readdirSync(c)) rmrf(path.join(c, n));
    return { freedBytes: bytes };
  }

  /* ---------- serving files to the inference workers ---------- */
  // Only installed + enabled + intact modules are served, only files their manifest lists.
  // Code files are re-hashed once per session before the first use.
  resolveFile(id, rel) {
    const rec = this.installed(id); if (!rec || !rec.enabled || rec.broken) return null;
    let m; try { m = this.readManifest(rec); } catch (e) { return null; }
    const f = m.files.find(x => x.path === rel); if (!f) return null;
    const p = path.join(this.modDir(rec), 'files', ...rel.split('/'));
    if (!this.verifiedThisSession.has(id)) { const v = this.verify(id); if (!v.ok) return null; }
    return { path: p, size: f.size, sha256: f.sha256 };
  }
  // t17m://lang/<code>.traineddata -> the enabled OCR language module that provides it.
  resolveLanguage(file) {
    const m = /^([a-z]{3}(?:_[a-z]+)?)\.traineddata$/i.exec(file || ''); if (!m) return null;
    for (const [id, r] of Object.entries(this.registry.modules)) {
      if (!r.enabled || r.broken) continue; let mf; try { mf = this.readManifest(r); } catch (e) { continue; }
      if (mf.type === 'ocr-language' && mf.config && mf.config.language === m[1]) return this.resolveFile(id, file);
    }
    return null;
  }
  // Paths the renderer needs to start a task: module + its runtime, as t17m:// URLs.
  taskPlan(id) {
    const rec = this.installed(id); if (!rec || !rec.enabled) throw err('disabled', 'Module chưa được cài hoặc đang tắt: ' + id);
    const m = this.readManifest(rec); const c = catalog.get(id);
    const deps = m.dependencies.map(d => d.id);
    for (const d of deps) { const r = this.installed(d); if (!r || !r.enabled) throw err('dependency', 'Phụ thuộc chưa sẵn sàng: ' + d, { missing: [d] }); }
    const url = (mid, p) => 't17m://m/' + encodeURIComponent(mid) + '/' + p.split('/').map(encodeURIComponent).join('/');
    const filesOf = mid => { const mm = this.readManifest(this.installed(mid)); return Object.fromEntries(mm.files.map(f => [f.role || f.path, url(mid, f.path)])); };
    const plan = { id, version: m.version, task: c && c.task, type: m.type, files: filesOf(id), runtime: null, languages: [] };
    const rtId = catalog.RUNTIMES[m.runtime] && catalog.RUNTIMES[m.runtime].module;
    // model files of module dependencies (e.g. Animal Vision = Object Vision + Magic Select)
    for (const d of deps) { if (d === rtId) continue; let dm; try { dm = this.readManifest(this.installed(d)); } catch (e) { continue; } if (dm.type === 'runtime' || dm.type === 'ocr-language') continue; plan.deps = plan.deps || {}; plan.deps[d] = filesOf(d); }
    if (rtId) { const r = this.installed(rtId); if (!r || !r.enabled) throw err('dependency', 'Runtime chưa sẵn sàng: ' + rtId, { missing: [rtId] }); plan.runtime = { id: rtId, version: r.version, files: filesOf(rtId) }; }
    // Vietnamese word list (optional data pack) for the OCR clean-up step, when installed and enabled.
    if (m.type === 'ocr' || m.type === 'handwriting-ocr') {
      for (const [mid, r] of Object.entries(this.registry.modules)) {
        if (!r.enabled || r.broken) continue; let lm; try { lm = this.readManifest(r); } catch (e) { continue; }
        if (lm.type === 'ocr-lexicon' && lm.files[0]) { plan.lexicon = { module: mid, version: lm.version, language: lm.config && lm.config.language, url: url(mid, lm.files[0].path) }; break; }
      }
    }
    if (m.type === 'ocr') {
      // every installed+enabled OCR language pack (catalog or third-party) can be used
      for (const [mid, r] of Object.entries(this.registry.modules)) {
        if (!r.enabled || r.broken) continue; let lm; try { lm = this.readManifest(r); } catch (e) { continue; }
        if (lm.type !== 'ocr-language') continue;
        const code = (lm.config && lm.config.language) || (lm.files[0] && lm.files[0].path.replace(/\.traineddata$/, ''));
        const file = lm.files.find(f => f.path === code + '.traineddata'); if (!file) continue;
        plan.languages.push({ code, module: mid, base: url(mid, '').replace(/\/$/, ''), required: deps.includes(mid) });
      }
    }
    return plan;
  }

  // Absolute paths for a module that runs in the native host process (runtime 'onnx-native'): never exposed to
  // the renderer. Both modules are hash-verified once per session before their files are used.
  nativePlan(id) {
    const rec = this.installed(id); if (!rec || !rec.enabled) throw err('disabled', 'Module chưa được cài hoặc đang tắt: ' + id);
    const m = this.readManifest(rec), rt = catalog.RUNTIMES[m.runtime];
    if (m.runtime !== 'onnx-native' || !rt) throw err('incompatible', 'Module không chạy bằng runtime native: ' + id);
    const r = this.installed(rt.module); if (!r || !r.enabled) throw err('dependency', 'Runtime chưa sẵn sàng: ' + rt.module, { missing: [rt.module] });
    for (const mid of [rt.module, id]) if (!this.verifiedThisSession.has(mid)) { const v = this.verify(mid); if (!v.ok) throw err('broken', 'Module bị lỗi toàn vẹn — hãy cài lại: ' + mid); }
    const dir = rr => path.join(this.modDir(rr), 'files');
    return { id, version: m.version, type: m.type, task: (catalog.get(id) || {}).task, runtime: { id: rt.module, version: r.version, dir: dir(r) },
      dir: dir(rec), files: Object.fromEntries(m.files.map(f => [f.role || f.path, path.join(dir(rec), ...f.path.split('/'))])) };
  }

  /* ---------- move storage ---------- */
  static moveStorage(fromRoot, toRoot) {
    if (!path.isAbsolute(toRoot)) throw err('path', 'Cần đường dẫn tuyệt đối');
    const a = path.resolve(fromRoot), b = path.resolve(toRoot);
    if (a === b) return { moved: false };
    if (b.startsWith(a + path.sep) || a.startsWith(b + path.sep)) throw err('path', 'Thư mục mới không được nằm trong thư mục cũ (hoặc ngược lại)');
    if (!writable(b)) throw err('io', 'Không có quyền ghi vào ' + b);
    for (const d of ['Models', 'Config', 'Projects']) if (fs.existsSync(path.join(b, d)) && fs.readdirSync(path.join(b, d)).length) throw err('exists', 'Thư mục đích đã có dữ liệu T17 (' + d + ')');
    for (const d of ['Models', 'Config', 'Projects']) { const src = path.join(a, d); if (fs.existsSync(src)) fs.cpSync(src, path.join(b, d), { recursive: true, errorOnExist: true, force: false }); }
    if (dirSize(path.join(a, 'Models')) !== dirSize(path.join(b, 'Models'))) { for (const d of ['Models', 'Config', 'Projects']) rmrf(path.join(b, d)); throw err('io', 'Sao chép không trọn vẹn, đã hủy'); }
    for (const d of ['Models', 'Projects', 'Cache']) rmrf(path.join(a, d));
    const cfg = path.join(a, 'Config'); for (const n of fs.existsSync(cfg) ? fs.readdirSync(cfg) : []) if (n !== 'location.json') rmrf(path.join(cfg, n));
    return { moved: true, from: a, to: b };
  }
}

/* ---------------- semantic scene storage (per image, inside Projects/) ---------------- */
function sceneFile(root, key) { if (!/^[0-9a-f]{64}$/.test(String(key))) throw err('key', 'Khóa ảnh không hợp lệ'); return path.join(root, 'Projects', 'semantic', key + '.json'); }
function saveScene(root, key, scene) { const s = JSON.stringify(scene); if (s.length > 20 * 2 ** 20) throw err('limit', 'Dữ liệu semantic quá lớn'); writeJsonAtomic(sceneFile(root, key), scene); return true; }
function loadScene(root, key) { const f = sceneFile(root, key); if (!fs.existsSync(f)) return null; try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }

module.exports = { VisionManager, resolveLocation, saveScene, loadScene, dirSize, hashFile };
