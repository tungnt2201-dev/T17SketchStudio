// T17 Sketch Studio — project files (.t17proj) in the main process: save / open dialogs, atomic writes,
// the recent-projects list and the "unsaved changes" question when the window closes.
// The page builds and reads the file bytes itself (project.js); this side only touches the disk.
'use strict';
const { app, ipcMain, dialog } = require('electron');
const fs = require('node:fs'); const path = require('node:path');
const { RecoveryStore } = require('./recovery.cjs');

const EXT = 't17proj', MAX_BYTES = 2 * 1024 ** 3, RECENT_MAX = 12;
let getWin = () => null, dirty = false, closing = false, store = null;

function defaultDir() {
  const d = path.join(app.getPath('documents'), 'T17 Sketch Studio', 'Projects');
  try { fs.mkdirSync(d, { recursive: true }); } catch (e) { return app.getPath('documents'); }
  return d;
}
const recentFile = () => path.join(app.getPath('userData'), 'recent-projects.json');
function readRecent() { try { const a = JSON.parse(fs.readFileSync(recentFile(), 'utf8')); return Array.isArray(a) ? a.filter(x => x && typeof x.path === 'string') : []; } catch (e) { return []; } }
function addRecent(p) {
  const list = readRecent().filter(x => path.resolve(x.path) !== path.resolve(p));
  list.unshift({ path: p, name: path.basename(p, '.' + EXT), time: Date.now() });
  try { fs.mkdirSync(path.dirname(recentFile()), { recursive: true }); fs.writeFileSync(recentFile(), JSON.stringify(list.slice(0, RECENT_MAX))); } catch (e) { /* not fatal */ }
}
const isProject = p => typeof p === 'string' && path.isAbsolute(p) && path.extname(p).toLowerCase() === '.' + EXT;

// Write next to the target, then rename: a crash or a full disk never leaves a half-written project.
function writeAtomic(p, bytes) {
  const tmp = p + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, bytes);
  try { fs.renameSync(tmp, p); } catch (e) { try { fs.copyFileSync(tmp, p); } finally { try { fs.unlinkSync(tmp); } catch (_) {} } }
}

const H = {
  defaultDir: () => defaultDir(),
  // {bytes, path?, name?, saveAs?} -> {path} | null (cancelled)
  async save(o) {
    o = o || {}; const bytes = Buffer.from(o.bytes || []);
    if (!bytes.length || bytes.length > MAX_BYTES) throw new Error('Dữ liệu dự án không hợp lệ');
    let p = !o.saveAs && isProject(o.path) ? o.path : null;
    if (!p) {
      const name = String(o.name || 'Du an').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').slice(0, 80) || 'Du an';
      const start = isProject(o.path) ? path.join(path.dirname(o.path), name + '.' + EXT) : path.join(defaultDir(), name + '.' + EXT);
      const r = await dialog.showSaveDialog(getWin(), { title: o.saveAs ? 'Lưu dự án thành…' : 'Lưu kết quả (dự án T17)', defaultPath: start, filters: [{ name: 'Dự án T17 Sketch Studio', extensions: [EXT] }] });
      if (r.canceled || !r.filePath) return null;
      p = r.filePath; if (path.extname(p).toLowerCase() !== '.' + EXT) p += '.' + EXT;
    }
    writeAtomic(p, bytes); addRecent(p);
    return { path: p, name: path.basename(p, '.' + EXT), bytes: bytes.length };
  },
  // {path?} -> {path, name, bytes} | null
  async open(o) {
    let p = o && isProject(o.path) ? o.path : null;
    if (!p) {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Mở dự án T17', defaultPath: defaultDir(), filters: [{ name: 'Dự án T17 Sketch Studio', extensions: [EXT] }], properties: ['openFile'] });
      if (r.canceled || !r.filePaths[0]) return null; p = r.filePaths[0];
    }
    const st = fs.statSync(p); if (st.size > MAX_BYTES) throw new Error('Tệp dự án quá lớn');
    const buf = fs.readFileSync(p); addRecent(p);
    return { path: p, name: path.basename(p, '.' + EXT), bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  },
  recent: () => readRecent().map(x => Object.assign({}, x, { exists: fs.existsSync(x.path) })),
  clearRecent() { try { fs.writeFileSync(recentFile(), '[]'); } catch (e) {} return true; },
  setDirty(on) { dirty = !!on; return true; },
  // {title, message, detail} -> 0 save, 1 discard, 2 cancel
  async ask(o) {
    o = o || {};
    const r = await dialog.showMessageBox(getWin(), { type: 'warning', title: o.title || 'T17 Sketch Studio', message: o.message || 'Có thay đổi chưa lưu', detail: o.detail || '', buttons: ['Lưu', 'Không lưu', 'Hủy'], defaultId: 0, cancelId: 2, noLink: true });
    return r.response;
  },
  // crash recovery (recovery.cjs)
  autosave: o => store.save(o || {}),
  autosaveClear() { store.clear(); return true; },
  recoveryList: () => store.list(),
  recoveryLoad: id => store.load(id),
  recoveryDrop(id) { store.drop(id); return true; },
  closeNow() { closing = true; const w = getWin(); if (w && !w.isDestroyed()) w.close(); return true; }
};

function setup(winGetter) {
  getWin = winGetter; store = new RecoveryStore(path.join(app.getPath('userData'), 'recovery')); store.startBeat();
  for (const [k, fn] of Object.entries(H)) ipcMain.handle('project:' + k, async (_e, ...args) => {
    try { return { ok: true, value: await fn(...args) }; } catch (err) { return { ok: false, error: String(err && err.message || err) }; }
  });
}
// The page process died (out of memory, driver fault): keep its last autosave and start the page again, which offers it.
let lastCrash = 0;
function onPageGone(win, details) {
  if (details.reason === 'clean-exit' || win.isDestroyed()) return;
  store.rotate(); dirty = false; const again = Date.now() - lastCrash < 20000; lastCrash = Date.now();
  if (!again) win.webContents.reload(); // crashing right after a reload: do not loop
}
// The window asks before closing with unsaved work: Save (the page saves, then closes), Don't save, Cancel.
function guardClose(win) {
  win.webContents.on('render-process-gone', (_e, d) => onPageGone(win, d));
  win.on('closed', () => { try { store.clear(); } catch (e) { /* offered again at the next start */ } }); // closed normally: saved or discarded
  win.on('close', e => {
    if (closing || !dirty) return;
    e.preventDefault();
    const r = dialog.showMessageBoxSync(win, { type: 'warning', title: 'T17 Sketch Studio', message: 'Bạn có muốn lưu kết quả trước khi đóng?', detail: 'Nếu không lưu, các vùng đã vẽ, thông số đã chỉnh và lịch sử hoàn tác sẽ mất.', buttons: ['Lưu', 'Không lưu', 'Hủy'], defaultId: 0, cancelId: 2, noLink: true });
    if (r === 1) { closing = true; win.close(); }
    else if (r === 0) win.webContents.send('project:event', { type: 'saveAndClose' });
  });
}
module.exports = { setup, guardClose, writeAtomic, EXT };
