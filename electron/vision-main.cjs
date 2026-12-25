// T17 Semantic Vision — Electron main-process glue: storage location, AI Module Manager IPC,
// the t17m:// protocol that serves verified model files to the inference workers, and the
// network guard that keeps the app window offline.
'use strict';
const { app, ipcMain, protocol, dialog, net, session, shell, utilityProcess } = require('electron');
const fs = require('node:fs'); const path = require('node:path');
const { VisionManager, resolveLocation, saveScene, loadScene } = require('./vision/manager.cjs');

const SCHEME = 't17m';
const privilegedSchemes = [{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }];
const TYPES = { '.js': 'text/javascript', '.cjs': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.txt': 'text/plain' };

let manager = null, location = null, getWin = () => null;
const net$ = { blocked: 0, other: 0, urls: [] }; // other = main-process requests (only user-started downloads)

function exeDir() { return process.env.PORTABLE_EXECUTABLE_DIR || (app.isPackaged ? path.dirname(app.getPath('exe')) : process.env.T17_EXE_DIR || null); }
function open() {
  location = resolveLocation({ exeDir: exeDir(), userData: app.getPath('userData') });
  manager = new VisionManager({ root: location.root, seed: location.seed, appVersion: app.getVersion(), fetchBytes, findLocalPack, log: m => console.log('[vision]', m) });
  manager.on(ev => { if (['disabled', 'uninstalled', 'installed', 'broken'].includes(ev.type)) natStop(ev.type); const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('vision:event', ev); });
}

// Offline installers shipped with the release: <exe dir>/model-packs or the folder next to it (dist/release layout).
// Only the exact catalog id + version is looked up; the pack is still checked against the catalog SHA-256.
function findLocalPack(c) {
  const name = c.id + '-' + c.version + (c.platforms ? '-' + manager.platform : '') + '.t17model', dirs = [];
  const ex = exeDir(); if (ex) dirs.push(path.join(ex, 'model-packs'), path.join(ex, '..', 'model-packs'));
  if (location) dirs.push(path.join(location.root, 'Packs'));
  if (!app.isPackaged) dirs.push(path.join(__dirname, '..', '.cache', 'packs'));
  for (const d of dirs) { const f = path.join(d, name); try { if (fs.statSync(f).isFile()) return fs.readFileSync(f); } catch (e) { /* not there */ } }
  return null;
}

// Downloads run only after the user presses Install/Update; hosts are checked by the manager and
// redirects must stay on HTTPS.
async function fetchBytes(url, { maxBytes, onProgress }) {
  const res = await net.fetch(url, { redirect: 'follow', cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' khi tải ' + url);
  if (!/^https:/.test(res.url || url)) throw new Error('Chuyển hướng không an toàn');
  const len = +res.headers.get('content-length') || 0; if (len && len > maxBytes) throw new Error('Tệp lớn hơn khai báo');
  const reader = res.body.getReader(); const parts = []; let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; n += value.length; if (n > maxBytes) { reader.cancel(); throw new Error('Tệp lớn hơn khai báo'); } parts.push(Buffer.from(value)); onProgress && onProgress(n); }
  return Buffer.concat(parts);
}

function guardNetwork(win) {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (d, cb) => {
    const fromApp = win && !win.isDestroyed() && d.webContentsId === win.webContents.id;
    if (fromApp) { net$.blocked++; if (net$.urls.length < 50) net$.urls.push(d.url); } else net$.other++;
    cb({ cancel: !!fromApp });
  });
}

function serve(req) {
  let u; try { u = new URL(req.url); } catch (e) { return new Response('bad url', { status: 400 }); }
  const [, mid, ...rest] = u.pathname.split('/');
  let f = null;
  if (u.host === 'lang' && mid && !rest.length) f = manager && manager.resolveLanguage(decodeURIComponent(mid));
  else if (u.host === 'm' && mid && rest.length) f = manager && manager.resolveFile(decodeURIComponent(mid), rest.map(decodeURIComponent).join('/'));
  if (!f) return new Response('module not available', { status: 403, headers: { 'access-control-allow-origin': '*' } });
  return new Response(fs.readFileSync(f.path), { headers: { 'content-type': TYPES[path.extname(f.path).toLowerCase()] || 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}

// Native OCR host (SenOCR-Vi): one utility process, started on first use, stopped after 3 idle minutes, on
// Cancel and whenever a module changes. Model paths go from here to the host; the page only sends pixels.
const NATIVE_IDLE_MS = 180000;
let nat = null; // {proc, job, waits: Map(job -> {resolve,reject,progress}), key, idle}
function natStop(why) {
  if (!nat) return; const n = nat; nat = null; clearTimeout(n.idle);
  try { n.proc.kill(); } catch (e) { /* already gone */ }
  for (const [, w] of n.waits) w.reject(Object.assign(new Error(why === 'cancel' ? 'Đã hủy' : 'Tiến trình OCR đã dừng'), { code: why === 'cancel' ? 'cancelled' : 'stopped' }));
}
function natStart() {
  if (nat) return nat;
  const proc = utilityProcess.fork(path.join(__dirname, 'vision', 'native-ocr-host.cjs'), [], { serviceName: 'T17 OCR (SenOCR-Vi)', stdio: 'pipe' });
  const n = { proc, job: 0, waits: new Map(), key: null, idle: null };
  proc.stdout && proc.stdout.on('data', d => console.log('[ocr-host]', String(d).trim()));
  proc.stderr && proc.stderr.on('data', d => console.warn('[ocr-host]', String(d).trim()));
  proc.on('message', m => {
    const w = n.waits.get(m.job); if (!w) return;
    if (m.type === 'progress') { w.progress && w.progress(m); return; }
    n.waits.delete(m.job); if (m.type === 'error') w.reject(new Error(m.error)); else w.resolve(m);
  });
  proc.on('exit', code => { if (nat === n) { nat = null; for (const [, w] of n.waits) w.reject(new Error('Tiến trình OCR dừng bất thường (mã ' + code + ')')); } });
  nat = n; return n;
}
function natCall(n, msg, progress) { return new Promise((resolve, reject) => { const job = ++n.job; n.waits.set(job, { resolve, reject, progress }); msg.job = job; n.proc.postMessage(msg); }); }
async function nativeOcr({ moduleId, width, height, data, options } = {}) {
  const plan = manager.nativePlan(moduleId);
  if (!(width > 0 && height > 0) || !data || data.length !== width * height * 4) throw new Error('Ảnh không hợp lệ');
  const n = natStart(); clearTimeout(n.idle);
  try {
    const key = plan.id + '@' + plan.version + '|' + plan.runtime.id + '@' + plan.runtime.version;
    let loadMs = 0;
    if (n.key !== key) { const r = await natCall(n, { type: 'load', key, runtimeDir: plan.runtime.dir, files: plan.files, threads: 4 }); loadMs = r.ms; n.key = key; }
    const w = getWin();
    const res = await natCall(n, { type: 'run', image: { width, height, data }, options: options || {} },
      p => { if (w && !w.isDestroyed()) w.webContents.send('vision:event', { type: 'native-progress', id: moduleId, done: p.done, total: p.total }); });
    return { moduleId: plan.id, version: plan.version, task: plan.task, detections: res.detections, meta: res.meta, ms: res.ms, loadMs, delegate: res.delegate };
  } finally { if (nat === n) n.idle = setTimeout(() => { if (nat === n && !n.waits.size) natStop('idle'); }, NATIVE_IDLE_MS); }
}

const wrap = fn => async (_e, ...a) => { try { return { ok: true, value: await fn(...a) } } catch (e) { return { ok: false, error: e.message, code: e.code, file: e.file, missing: e.missing, dependents: e.dependents, trust: e.trust, manifest: e.manifest && { id: e.manifest.id, name: e.manifest.name, version: e.manifest.version, type: e.manifest.type, license: e.manifest.license, developer: e.manifest.developer } } } };

// Spell-check dictionaries are the only thing Chromium downloads on its own (from Google): stop it
// before any window exists, so the app makes no network request at all unless the user installs a model.
function noBackgroundDownloads() {
  const s = session.defaultSession;
  try { s.setSpellCheckerEnabled(false); } catch (e) { /* not supported */ }
  try { s.setSpellCheckerDictionaryDownloadURL('file:///t17-offline-no-dictionaries/'); } catch (e) { /* macOS uses the OS spell checker */ }
  try { s.setSpellCheckerLanguages([]); } catch (e) { /* macOS */ }
}

function setup(winGetter) {
  getWin = winGetter; noBackgroundDownloads(); open();
  protocol.handle(SCHEME, serve);
  const H = {
    list: () => manager.list(),
    location: () => Object.assign({}, location, manager.usage(), { exeDir: exeDir() }),
    install: id => manager.installFromCatalog(id),
    update: id => manager.downloadOne(require('./vision/catalog.cjs').get(id)),
    installFile: async ({ allowUnverified = false, file } = {}) => {
      let p = file;
      if (!p) { const r = await dialog.showOpenDialog(getWin(), { title: 'Chọn gói model (.t17model)', filters: [{ name: 'T17 model pack', extensions: ['t17model', 'zip'] }], properties: ['openFile'] }); if (r.canceled || !r.filePaths[0]) return null; p = r.filePaths[0]; }
      const st = fs.statSync(p); if (st.size > 1280 * 2 ** 20) throw new Error('Tệp quá lớn');
      try { return manager.installPack(fs.readFileSync(p), { allowUnverified }); } catch (e) { e.file = p; if (e.code === 'unverified') e.message += ' [' + p + ']'; throw Object.assign(e, { manifest: e.manifest }); }
    },
    setEnabled: (id, on, opts) => manager.setEnabled(id, on, opts),
    uninstall: id => manager.uninstall(id),
    uninstallAll: () => manager.uninstallAll(),
    verify: id => manager.verify(id),
    clearCache: () => manager.clearCache(),
    plan: id => manager.taskPlan(id),
    saveScene: (key, scene) => saveScene(location.root, key, scene),
    loadScene: key => loadScene(location.root, key),
    exportJson: async (name, text) => {
      const r = await dialog.showSaveDialog(getWin(), { title: 'Xuất dữ liệu Semantic', defaultPath: String(name || 'semantic').replace(/[^\w.\- ]+/g, '_') + '.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (r.canceled || !r.filePath) return null; fs.writeFileSync(r.filePath, String(text)); return r.filePath;
    },
    importJson: async () => {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Nhập dữ liệu Semantic (.json)', filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
      if (r.canceled || !r.filePaths[0]) return null; if (fs.statSync(r.filePaths[0]).size > 20 * 2 ** 20) throw new Error('Tệp quá lớn'); return fs.readFileSync(r.filePaths[0], 'utf8');
    },
    moveStorage: async () => {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Chọn thư mục mới để lưu model', properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      const to = path.join(r.filePaths[0], 'T17SketchStudio-Data');
      const res = VisionManager.moveStorage(location.root, to);
      fs.mkdirSync(path.join(location.base, 'Config'), { recursive: true });
      fs.writeFileSync(path.join(location.base, 'Config', 'location.json'), JSON.stringify({ root: to }));
      open(); return Object.assign(res, { location });
    },
    resetStorage: () => { const f = path.join(location.base, 'Config', 'location.json'); if (location.mode === 'custom' && fs.existsSync(f)) { VisionManager.moveStorage(location.root, location.base); fs.unlinkSync(f); open(); } return location; },
    openFolder: () => shell.openPath(location.root),
    netStats: () => Object.assign({}, net$),
    nativeOcr: req => nativeOcr(req),
    nativeCancel: () => { const busy = !!(nat && nat.waits.size); natStop('cancel'); return busy; },
    memory: () => app.getAppMetrics().map(m => ({ type: m.type, pid: m.pid, workingSetKB: m.memory.workingSetSize, peakKB: m.memory.peakWorkingSetSize }))
  };
  for (const [k, fn] of Object.entries(H)) ipcMain.handle('vision:' + k, wrap(fn));
}

module.exports = { setup, guardNetwork, privilegedSchemes, get manager() { return manager; } };
