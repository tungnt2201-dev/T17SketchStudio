// T17 Image Harvester — session history on disk (JSON files under the app's data folder).
// Sessions are written atomically (tmp + rename) so a crash never leaves a half-written file;
// a session that was running when the app closed is reported as "interrupted" and can be resumed.
'use strict';
const fsp = require('node:fs/promises');
const path = require('node:path');

const ID_RE = /^[0-9]{14}-[0-9a-f]{12}$/;

class SessionStore {
  constructor(dir) { this.dir = dir; this.timers = new Map(); }

  file(id) {
    if (!ID_RE.test(String(id))) throw new Error('Mã phiên không hợp lệ');
    return path.join(this.dir, id + '.json');
  }

  async save(job) {
    await fsp.mkdir(this.dir, { recursive: true });
    const f = this.file(job.id), tmp = f + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(job.toJSON()), 'utf8');
    await fsp.rename(tmp, f);
  }

  /** save at most once per `ms` while a job keeps changing */
  saveSoon(job, ms) {
    if (this.timers.has(job.id)) return;
    this.timers.set(job.id, setTimeout(() => { this.timers.delete(job.id); this.save(job).catch(() => {}); }, ms || 1500));
  }

  async flush(job) { const t = this.timers.get(job.id); if (t) { clearTimeout(t); this.timers.delete(job.id); } await this.save(job); }

  async load(id) { return JSON.parse(await fsp.readFile(this.file(id), 'utf8')); }

  async remove(id) { await fsp.unlink(this.file(id)).catch(e => { if (e.code !== 'ENOENT') throw e; }); }

  async list() {
    let names = [];
    try { names = await fsp.readdir(this.dir); } catch (e) { return []; }
    const out = [];
    for (const n of names) {
      if (!n.endsWith('.json') || !ID_RE.test(n.slice(0, -5))) continue;
      try {
        const s = JSON.parse(await fsp.readFile(path.join(this.dir, n), 'utf8'));
        const images = s.images || [];
        out.push({
          id: s.id, createdAt: s.createdAt, updatedAt: s.updatedAt,
          status: s.status === 'running' || s.status === 'downloading' || s.status === 'stopping' ? 'interrupted' : s.status,
          sources: (s.config && s.config.sources && s.config.sources.urls || []).slice(0, 3),
          pages: (s.pages || []).length, images: images.length,
          saved: images.filter(i => i.download && (i.download.status === 'done' || i.download.status === 'exists')).length
        });
      } catch (e) { /* skip unreadable file */ }
    }
    return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 100);
  }
}

module.exports = { SessionStore, ID_RE };
