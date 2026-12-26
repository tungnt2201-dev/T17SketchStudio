// T17 Sketch Studio — crash recovery store (main process, plain Node: tested in tests/recovery.test.cjs).
// While work is unsaved the page hands over its state every so often. Each running app has its own folder:
//   <root>/<time>-<pid>/project.json   state (same document as project.json inside a .t17proj)
//   <root>/<time>-<pid>/files/<name>   original photos and PDFs, written once: only the state is rewritten
//   <root>/<time>-<pid>/alive          touched every few seconds, tells a crashed session from a running one
// The folder is removed when the work is saved, discarded, or the app closes normally. Whatever is still there
// at the next start belongs to a session that ended badly.
'use strict';
const fs = require('node:fs'), path = require('node:path');
const BEAT_MS = 10000, STALE_MS = 45000, MAX_AGE_MS = 30 * 86400e3, MAX_KEPT = 5;
const okName = n => typeof n === 'string' && /^[\w-][\w.-]{0,119}$/.test(n);
const okId = n => typeof n === 'string' && /^\d+-\d+$/.test(n);
const pidRuns = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

class RecoveryStore {
  constructor(root, opt = {}) { this.root = root; this.pid = opt.pid || process.pid; this.runs = opt.pidRuns || pidRuns; this.last = 0; this.rotate(); }
  // start a new session folder; the previous one (if any) counts as crashed from now on
  rotate() { this.last = Math.max(Date.now(), this.last + 1); this.own = this.last + '-' + this.pid; }
  dir(id) { return path.join(this.root, id || this.own); }
  startBeat() { this.timer = setInterval(() => this.beat(), BEAT_MS); if (this.timer.unref) this.timer.unref(); }
  beat() { const d = this.dir(); if (fs.existsSync(d)) try { fs.writeFileSync(path.join(d, 'alive'), ''); } catch (e) { /* next beat */ } }
  // {doc: JSON text, files: [{name, data}] new files only, keep: every file name the state refers to}
  save({ doc, files = [], keep = [] }) {
    if (typeof doc !== 'string' || !doc || ![...files.map(f => f.name), ...keep].every(okName)) throw new Error('Dữ liệu tự lưu không hợp lệ');
    const d = this.dir(), fd = path.join(d, 'files'); fs.mkdirSync(fd, { recursive: true }); this.beat();
    for (const f of files) this.write(path.join(fd, f.name), Buffer.from(f.data));
    const missing = keep.filter(n => !fs.existsSync(path.join(fd, n)));
    if (missing.length) return { missing }; // the page sends these again; the older state stays valid
    this.write(path.join(d, 'project.json'), doc);
    const used = new Set(keep); for (const n of fs.readdirSync(fd)) if (!used.has(n)) fs.rmSync(path.join(fd, n), { force: true });
    return { missing: [] };
  }
  write(p, data) { const t = p + '.tmp'; const h = fs.openSync(t, 'w'); try { fs.writeFileSync(h, data); fs.fsyncSync(h); } finally { fs.closeSync(h); } fs.renameSync(t, p); }
  clear() { fs.rmSync(this.dir(), { recursive: true, force: true }); }
  drop(id) { if (okId(id) && !this.alive(id)) fs.rmSync(this.dir(id), { recursive: true, force: true }); }
  alive(id) {
    if (id === this.own) return true; const pid = +id.split('-')[1]; if (pid === this.pid || !this.runs(pid)) return false;
    try { return Date.now() - fs.statSync(path.join(this.dir(id), 'alive')).mtimeMs < STALE_MS; } catch (e) { return false; } // a reused pid does not touch the file
  }
  // sessions that ended without saving, newest first; also throws away empty, very old and surplus ones
  list() {
    let ids = []; try { ids = fs.readdirSync(this.root).filter(okId); } catch (e) { return []; }
    const out = [];
    for (const id of ids) {
      if (this.alive(id)) continue;
      try {
        const p = path.join(this.dir(id), 'project.json'), st = fs.statSync(p), d = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (Date.now() - st.mtimeMs > MAX_AGE_MS) throw new Error('old');
        out.push({ id, time: st.mtimeMs, name: String(d.name || ''), path: d.recovery && d.recovery.path || null, images: (d.images || []).map(x => String(x.name)), pages: d.pdf && d.pdf.doc && d.pdf.doc.pages ? d.pdf.doc.pages.length : 0 });
      } catch (e) { this.drop(id); }
    }
    out.sort((a, b) => b.time - a.time); for (const x of out.splice(MAX_KEPT)) this.drop(x.id);
    return out;
  }
  load(id) {
    if (!okId(id)) throw new Error('Bản tự lưu không hợp lệ');
    const d = this.dir(id), fd = path.join(d, 'files');
    return { doc: fs.readFileSync(path.join(d, 'project.json'), 'utf8'), files: fs.readdirSync(fd).filter(okName).map(name => ({ name, data: new Uint8Array(fs.readFileSync(path.join(fd, name))) })) };
  }
}
module.exports = { RecoveryStore, STALE_MS };
