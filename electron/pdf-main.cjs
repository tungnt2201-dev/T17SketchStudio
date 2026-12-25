// T17 Sketch Studio — PDF Studio in the main process: "save as" and "save many files into a folder".
// The page builds the bytes itself; this side only asks where and writes, and only into places the user picked.
'use strict';
const { app, ipcMain, dialog, shell } = require('electron');
const fs = require('node:fs'); const path = require('node:path');
const { writeAtomic } = require('./project-main.cjs');

const TYPES = { pdf: 'Tài liệu PDF', png: 'Ảnh PNG', jpg: 'Ảnh JPG', txt: 'Văn bản' };
let getWin = () => null, lastDir = null; const dirs = new Set(), written = new Set();
const ext = n => path.extname(String(n)).slice(1).toLowerCase();
function cleanName(n) {
  const e = ext(n); if (!TYPES[e]) throw new Error('Loại tệp không hỗ trợ');
  let b = path.basename(String(n), path.extname(String(n))).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 120) || 'tai-lieu';
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(b)) b = '_' + b;
  return { base: b, ext: e };
}
const toBuf = b => { const x = Buffer.from(b || []); if (!x.length) throw new Error('Tệp rỗng'); return x; };

const H = {
  // {name, bytes} -> {path} | null (cancelled)
  async save(o) {
    const n = cleanName(o && o.name), bytes = toBuf(o.bytes);
    const r = await dialog.showSaveDialog(getWin(), { title: 'Xuất ' + TYPES[n.ext], defaultPath: path.join(lastDir || app.getPath('documents'), n.base + '.' + n.ext), filters: [{ name: TYPES[n.ext], extensions: [n.ext] }] });
    if (r.canceled || !r.filePath) return null;
    let p = r.filePath; if (ext(p) !== n.ext) p += '.' + n.ext;
    writeAtomic(p, bytes); lastDir = path.dirname(p); written.add(p); return { path: p };
  },
  async pickDir() {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Chọn thư mục để lưu các tệp', defaultPath: lastDir || app.getPath('documents'), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    lastDir = r.filePaths[0]; dirs.add(lastDir); return lastDir;
  },
  // Never overwrites: a name already taken gets " (2)", " (3)"…
  async write(o) {
    if (!o || !dirs.has(o.dir)) throw new Error('Thư mục chưa được chọn');
    const n = cleanName(o.name), bytes = toBuf(o.bytes); let p = path.join(o.dir, n.base + '.' + n.ext);
    for (let k = 2; fs.existsSync(p) && k < 10000; k++) p = path.join(o.dir, n.base + ' (' + k + ').' + n.ext);
    writeAtomic(p, bytes); written.add(p); return { path: p };
  },
  show(p) { if (written.has(p)) shell.showItemInFolder(p); return true; }
};
function setup(winGetter) {
  getWin = winGetter;
  for (const [k, fn] of Object.entries(H)) ipcMain.handle('pdf:' + k, async (_e, ...a) => { try { return { ok: true, value: await fn(...a) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } });
}
module.exports = { setup, cleanName };
