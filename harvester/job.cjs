// T17 Image Harvester — one harvest session: crawl pages, collect image candidates, fetch and
// identify them (cache + SHA-256 de-duplication), apply filters, and save the chosen images.
// The job is plain Node (no Electron) so it can be tested with a local HTTP server.
'use strict';
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const { fetchUrl, FetchError } = require('./fetcher.cjs');
const { checkUrl, normalizeUrl } = require('./net-policy.cjs');
const { extractHtml, extractCss } = require('./extract.cjs');
const { compileRobots, ALLOW_ALL, DENY_ALL } = require('./robots.cjs');
const { probeImage } = require('./probe.cjs');
const { normalize } = require('./config.cjs');
const filters = require('./filters.cjs');
const naming = require('./naming.cjs');

const TRANSIENT = new Set(['ETIMEOUT', 'ENET', 'ECONNRESET', 'EABORT', 'EREAD', 'ECONNREFUSED', 'EAI_AGAIN', 'EHTTP5', 'EHTTP429']);
const sleep = (ms, signal) => new Promise(res => { const t = setTimeout(res, ms); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true }); });
const newId = () => crypto.randomBytes(6).toString('hex');

function hostKey(u) { try { return new URL(u).host.toLowerCase(); } catch (e) { return ''; } }
function bareHost(h) { return h.toLowerCase().replace(/^www\./, ''); }

/** Is `url` inside the crawl scope that starts at `root`? */
function inScope(url, root, scope) {
  let a, b;
  try { a = new URL(url); b = new URL(root); } catch (e) { return false; }
  if (scope === 'page') return normalizeUrl(a.href) === normalizeUrl(b.href);
  const ha = bareHost(a.hostname), hb = bareHost(b.hostname);
  if (scope === 'subdomains') return ha === hb || ha.endsWith('.' + hb);
  if (ha !== hb) return false;
  if (scope === 'folder') {
    const dir = b.pathname.slice(0, b.pathname.lastIndexOf('/') + 1);
    return a.pathname.startsWith(dir);
  }
  return true; // domain
}

function decodeDataUri(uri, max) {
  const m = /^data:([^,;]*)((?:;[^,;]*)*?)(;base64)?,(.*)$/is.exec(uri);
  if (!m) return null;
  if (m[4].length > max * 1.4 + 16) return null;
  try { return m[3] ? Buffer.from(m[4], 'base64') : Buffer.from(decodeURIComponent(m[4]), 'utf8'); } catch (e) { return null; }
}

class HarvestJob extends EventEmitter {
  /**
   * deps: {cacheDir, policy (tests only), renderPage(url,{timeoutMs,signal}) optional, now() optional}
   */
  constructor(config, deps, saved) {
    super();
    this.deps = deps || {};
    this.cacheDir = this.deps.cacheDir;
    const s = saved || {};
    this.id = s.id || (new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + newId());
    this.createdAt = s.createdAt || new Date().toISOString();
    this.config = normalize(config || s.config);
    this.status = !s.status ? 'idle' : ['running', 'downloading', 'stopping'].includes(s.status) ? 'interrupted' : s.status;
    this.pages = s.pages || [];
    this.images = s.images || [];
    this.log = (s.log || []).slice(-200);
    this.fetchedBytes = s.fetchedBytes || 0;
    this.savedBytes = s.savedBytes || 0;
    for (const p of this.pages) if (p.status === 'fetching') p.status = 'queued';
    for (const im of this.images) { if (im.status === 'fetching') im.status = 'queued'; if (im.download && im.download.status === 'saving') im.download.status = 'queued'; }
    this.pageIndex = new Map(this.pages.map((p, i) => [p.key, i]));
    this.imageIndex = new Map(this.images.map((im, i) => [im.key, i]));
    this.shaIndex = new Map();
    for (const im of this.images) if (im.sha && !im.duplicateOf && !this.shaIndex.has(im.sha)) this.shaIndex.set(im.sha, im.id);
    this.robots = new Map();
    this.hostNext = new Map();
    this.active = 0;
    this.controller = null;
    this.mode = null;          // 'scan' | 'download' while running
    this.dirty = new Set();
    this.speed = { bytes: 0, since: Date.now(), rate: 0 };
    this.downloadQueue = [];
  }

  /* ---------------- public API ---------------- */
  summary() {
    const c = (list, f) => list.reduce((n, x) => n + (f(x) ? 1 : 0), 0);
    const now = Date.now(), dt = (now - this.speed.since) / 1000;
    if (dt >= 1) { this.speed.rate = Math.round(this.speed.bytes / dt); this.speed.bytes = 0; this.speed.since = now; }
    const dl = this.images.filter(i => i.download);
    return {
      id: this.id, createdAt: this.createdAt, status: this.status, mode: this.mode,
      pages: { total: this.pages.length, done: c(this.pages, p => p.status === 'done'), error: c(this.pages, p => p.status === 'error'), queued: c(this.pages, p => p.status === 'queued'), skipped: c(this.pages, p => p.status === 'skipped') },
      images: { total: this.images.length, ready: c(this.images, i => i.status === 'ready'), error: c(this.images, i => i.status === 'error'), queued: c(this.images, i => i.status === 'queued'), skipped: c(this.images, i => i.status === 'skipped'), duplicates: c(this.images, i => !!i.duplicateOf), matched: c(this.images, i => !i.hidden && i.status === 'ready' && this.match(i).pass === true), hidden: c(this.images, i => !!i.hidden) },
      downloads: { total: dl.length, done: c(dl, i => i.download.status === 'done' || i.download.status === 'exists'), error: c(dl, i => i.download.status === 'error'), queued: c(dl, i => i.download.status === 'queued' || i.download.status === 'saving'), bytes: this.savedBytes },
      fetchedBytes: this.fetchedBytes, speed: this.speed.rate, sources: this.config.sources.urls.slice(0, 5), active: this.active
    };
  }

  match(im) { return filters.evaluate(im, this.config.filters); }

  publicImage(im) {
    const m = this.match(im);
    return { id: im.id, url: im.url, pageUrl: im.pageUrl, pageTitle: im.pageTitle, alt: im.alt, title: im.title, context: im.context, via: im.via, status: im.status, error: im.error, sha: im.sha, bytes: im.bytes, width: im.width, height: im.height, ext: im.ext, mime: im.mime, duplicateOf: im.duplicateOf, cached: !!im.cached, hidden: !!im.hidden, pass: m.pass, reasons: m.reasons, download: im.download || null };
  }

  /** changes since the last call (for the UI) */
  drainChanges() {
    const ids = [...this.dirty]; this.dirty.clear();
    return ids.map(id => this.images.find(i => i.id === id)).filter(Boolean).map(i => this.publicImage(i));
  }

  /** hide images from the gallery (Delete) or bring them back (undo); files already saved are untouched */
  setHidden(ids, hidden) {
    const set = new Set(ids);
    let n = 0;
    for (const im of this.images) if (set.has(im.id) && !!im.hidden !== !!hidden) { im.hidden = !!hidden || undefined; this.dirty.add(im.id); n++; }
    return n;
  }

  setFilters(f) { this.config.filters = normalize(Object.assign({}, this.config, { filters: f })).filters; }
  setDownload(d) { this.config.download = normalize(Object.assign({}, this.config, { download: d })).download; }

  toJSON() {
    return { id: this.id, createdAt: this.createdAt, updatedAt: new Date().toISOString(), status: this.status, config: this.config, pages: this.pages, images: this.images, log: this.log.slice(-200), fetchedBytes: this.fetchedBytes, savedBytes: this.savedBytes };
  }

  /** Start (or continue) scanning. Resolves when the scan finishes, is paused or stopped. */
  async start() {
    if (this.mode) return;
    if (!this.pages.length) {
      const errors = [];
      for (const raw of this.config.sources.urls) {
        const chk = checkUrl(raw, this.deps.policy);
        if (!chk.ok) { errors.push(raw + ': ' + chk.reason); continue; }
        this.addPage(chk.url.href, 0, chk.url.href, 'source');
      }
      for (const e of errors) this.note('error', e);
      if (!this.pages.length) { this.status = 'done'; this.emit('changed'); throw new Error(errors[0] || 'Chưa có URL hợp lệ'); }
    }
    return this.run('scan');
  }

  /** Save images. ids: array of image ids, or 'matched' for every image that passes the filters. */
  async download(ids) {
    if (this.mode) throw new Error('Phiên đang chạy — hãy tạm dừng hoặc chờ quét xong');
    const root = this.config.download.root;
    if (!root || !path.isAbsolute(root)) throw new Error('Hãy chọn thư mục đích (đường dẫn tuyệt đối)');
    const list = ids === 'matched' ? this.images.filter(i => !i.hidden && i.status === 'ready' && this.match(i).pass === true) : this.images.filter(i => ids.includes(i.id) && i.status === 'ready');
    for (const im of list) if (!im.download || im.download.status === 'error' || im.download.root !== root) { im.download = { status: 'queued', root }; this.dirty.add(im.id); }
    if (!list.length) throw new Error('Không có ảnh nào để tải (ảnh phải quét xong và đạt bộ lọc)');
    return this.run('download');
  }

  pause() { if (this.mode) { this.pausing = true; this.status = 'paused'; this.note('info', 'Đã tạm dừng'); this.emit('changed'); } }

  stop() {
    if (!this.mode) { if (this.status === 'paused') { this.status = 'stopped'; this.emit('changed'); } return; }
    this.stopping = true; this.status = 'stopping';
    if (this.controller) this.controller.abort();
    this.emit('changed');
  }

  async resume() {
    if (this.mode) return;
    const pendingDl = this.images.some(i => i.download && i.download.status === 'queued');
    const pendingScan = this.pages.some(p => p.status === 'queued') || this.images.some(i => i.status === 'queued');
    if (pendingScan) return this.run('scan');
    if (pendingDl) return this.run('download');
    this.status = 'done'; this.emit('changed');
  }

  /** Put failed pages / images / downloads back in the queue and continue. */
  async retry() {
    if (this.mode) return;
    let n = 0;
    for (const p of this.pages) if (p.status === 'error') { p.status = 'queued'; p.error = ''; p.attempts = 0; n++; }
    for (const im of this.images) {
      if (im.status === 'error') { im.status = 'queued'; im.error = ''; im.attempts = 0; this.dirty.add(im.id); n++; }
      if (im.download && im.download.status === 'error') { im.download.status = 'queued'; im.download.error = ''; this.dirty.add(im.id); n++; }
    }
    this.note('info', 'Thử lại ' + n + ' mục lỗi');
    return this.resume();
  }

  /** bytes of a cached image (for the gallery / Sketch Studio) */
  async readCached(id) {
    const im = this.images.find(i => i.id === id);
    if (!im || !im.sha) throw new Error('Ảnh chưa được tải về bộ nhớ đệm');
    return { data: await fsp.readFile(this.cachePath(im.sha)), mime: im.mime, name: naming.nameFromUrl(im.url, im.ext) };
  }

  /* ---------------- internals ---------------- */
  note(level, text) { this.logSeq = Math.max(this.logSeq || 0, this.log.length ? this.log[this.log.length - 1].n || 0 : 0) + 1; this.log.push({ n: this.logSeq, t: new Date().toISOString(), level, text: String(text).slice(0, 400) }); if (this.log.length > 400) this.log.splice(0, 200); this.emit('log', this.log[this.log.length - 1]); }

  addPage(url, depth, root, via) {
    let key; try { key = normalizeUrl(url); } catch (e) { return; }
    if (this.pageIndex.has(key)) return;
    if (this.pages.length >= this.config.sources.maxPages) { if (!this.maxPagesNoted) { this.note('warn', 'Đã đạt giới hạn ' + this.config.sources.maxPages + ' trang'); this.maxPagesNoted = true; } return; }
    this.pageIndex.set(key, this.pages.length);
    this.pages.push({ key, url, depth, root, via, status: 'queued' });
  }

  addImage(c, page) {
    let key;
    if (c.url.startsWith('data:')) key = 'data:' + crypto.createHash('sha1').update(c.url).digest('hex');
    else { try { key = normalizeUrl(c.url); } catch (e) { return; } }
    const idx = this.imageIndex.get(key);
    if (idx !== undefined) { const im = this.images[idx]; if (!im.alt && c.alt) { im.alt = c.alt; this.dirty.add(im.id); } return; }
    if (!c.url.startsWith('data:')) {
      const chk = checkUrl(c.url, this.deps.policy);
      if (!chk.ok) return;
      if (this.config.sources.imageHosts === 'scope' && !inScope(c.url, page.root, this.config.sources.scope === 'page' ? 'domain' : this.config.sources.scope)) return;
    } else if (c.url.length > this.config.limits.maxImageMB * 1.4 * 1048576) return;
    if (this.images.length >= this.config.limits.maxImages) { if (!this.maxImagesNoted) { this.note('warn', 'Đã đạt giới hạn ' + this.config.limits.maxImages + ' ảnh'); this.maxImagesNoted = true; } return; }
    const im = { id: newId(), key, url: c.url, pageUrl: page.url, pageTitle: page.title || '', alt: c.alt || '', title: c.title || '', context: c.context || '', via: c.via, status: 'queued' };
    this.imageIndex.set(key, this.images.length);
    this.images.push(im);
    this.dirty.add(im.id);
  }

  cachePath(sha) { return path.join(this.cacheDir, sha.slice(0, 2), sha); }

  async robotsFor(url) {
    const u = new URL(url), origin = u.origin;
    if (!this.robots.has(origin)) {
      this.robots.set(origin, (async () => {
        try {
          const r = await fetchUrl(origin + '/robots.txt', { maxBytes: 512 * 1024, timeoutMs: 10000, policy: this.deps.policy, accept: 'text/plain', signal: this.controller && this.controller.signal });
          if (r.status >= 200 && r.status < 300) return compileRobots(r.body.toString('utf8'));
          if (r.status >= 400 && r.status < 500) return ALLOW_ALL;
          this.note('warn', 'robots.txt của ' + origin + ' trả lỗi ' + r.status + ' — tạm coi là cấm quét');
          return DENY_ALL;
        } catch (e) {
          if (e.code === 'ESTOPPED') { this.robots.delete(origin); throw e; }
          this.note('warn', 'Không đọc được robots.txt của ' + origin + ' (' + e.message + ') — bỏ qua trang này');
          return DENY_ALL;
        }
      })());
    }
    return this.robots.get(origin);
  }

  async politeFetch(url, opts) {
    const r = await this.robotsFor(url);
    const u = new URL(url);
    if (!r.allowed(u.pathname + u.search)) throw new FetchError(r.unreachable ? 'Không truy cập được robots.txt — không quét' : 'robots.txt không cho phép', 'EROBOTS');
    const host = hostKey(url);
    const delay = Math.max(this.config.limits.perHostDelayMs, r.delay ? Math.min(30, r.delay) * 1000 : 0);
    for (;;) {
      const now = Date.now(), next = this.hostNext.get(host) || 0;
      if (next <= now) { this.hostNext.set(host, now + delay); break; }
      await sleep(next - now, this.controller.signal);
      if (this.controller.signal.aborted) throw new FetchError('Đã dừng', 'ESTOPPED');
    }
    const res = await fetchUrl(url, Object.assign({ policy: this.deps.policy, signal: this.controller.signal, timeoutMs: this.config.limits.timeoutSec * 1000, onProgress: n => { this.speed.bytes += n; } }, opts));
    if (res.status === 429 || res.status === 503) {
      const ra = parseInt(res.headers['retry-after'], 10);
      const wait = Math.min(60, Number.isFinite(ra) ? ra : 5) * 1000;
      this.hostNext.set(host, Date.now() + wait);
      throw new FetchError('Máy chủ yêu cầu giảm tốc (' + res.status + ')', 'EHTTP429');
    }
    if (res.status === 401 || res.status === 403) throw new FetchError('Không có quyền truy cập (' + res.status + ') — không vượt qua giới hạn của website', 'EDENIED', res.status);
    if (res.status >= 500) throw new FetchError('Lỗi máy chủ ' + res.status, 'EHTTP5', res.status);
    if (res.status < 200 || res.status >= 300) throw new FetchError('HTTP ' + res.status, 'EHTTP', res.status);
    return res;
  }

  async processPage(p) {
    const cfg = this.config.sources;
    let html, finalUrl = p.url, extra = [];
    if (cfg.renderJs && this.deps.renderPage) {
      const rr = await this.robotsFor(p.url), u = new URL(p.url);
      if (!rr.allowed(u.pathname + u.search)) throw new FetchError('robots.txt không cho phép', 'EROBOTS');
      const r = await this.deps.renderPage(p.url, { timeoutMs: this.config.limits.timeoutSec * 1000 + 8000, signal: this.controller.signal, policy: this.deps.policy });
      html = r.html; finalUrl = r.url || p.url; extra = r.images || [];
    } else {
      const res = await this.politeFetch(p.url, { maxBytes: this.config.limits.maxPageMB * 1048576, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
        onHeaders: (st, h) => { const ct = String(h['content-type'] || ''); if (st >= 200 && st < 300 && ct && !/html|xml|text\/plain/i.test(ct)) { return /^image\//i.test(ct) ? Object.assign(new FetchError('Đây là tệp ảnh', 'EISIMAGE'), {}) : new FetchError('Không phải trang HTML (' + ct.split(';')[0] + ')', 'ENOTHTML'); } return null; } });
      this.fetchedBytes += res.body.length;
      html = res.body.toString('utf8'); finalUrl = res.url;
    }
    const ex = extractHtml(html, finalUrl, { srcset: cfg.srcset });
    p.title = ex.title;
    p.finalUrl = finalUrl;
    for (const u of extra) ex.images.push({ url: u, alt: '', title: '', context: '', via: 'rendered' });
    let n = 0;
    for (const c of ex.images) { const before = this.images.length; this.addImage(c, p); n += this.images.length - before; }
    if (cfg.includeCss) {
      for (const css of ex.stylesheets.slice(0, 20)) {
        try { n += await this.processCss(css, p, 0); } catch (e) { if (e.code === 'ESTOPPED') throw e; this.note('warn', 'CSS ' + css + ': ' + e.message); }
      }
    }
    p.images = n;
    if (cfg.scope !== 'page' && p.depth < cfg.depth) {
      for (const l of ex.links) if (inScope(l, p.root, cfg.scope)) this.addPage(l, p.depth + 1, p.root, 'link');
    }
    if (cfg.followFrames) for (const f of ex.frames) if (inScope(f, p.root, cfg.scope === 'page' ? 'domain' : cfg.scope)) this.addPage(f, p.depth, p.root, 'frame');
  }

  async processCss(url, page, level) {
    const key = 'css:' + url;
    this.cssSeen = this.cssSeen || new Set();
    if (this.cssSeen.has(key)) return 0;
    this.cssSeen.add(key);
    if (!checkUrl(url, this.deps.policy).ok) return 0;
    const res = await this.politeFetch(url, { maxBytes: 2 * 1048576, accept: 'text/css,*/*;q=0.1' });
    this.fetchedBytes += res.body.length;
    const ex = extractCss(res.body.toString('utf8'), res.url);
    let n = 0;
    for (const c of ex.images) { const b = this.images.length; this.addImage(Object.assign(c, { context: page.title || '' }), page); n += this.images.length - b; }
    if (level < 1) for (const imp of ex.imports.slice(0, 10)) { try { n += await this.processCss(imp, page, level + 1); } catch (e) { if (e.code === 'ESTOPPED') throw e; } }
    return n;
  }

  async processImage(im) {
    if (!filters.worthFetching(im, this.config.filters)) { im.status = 'skipped'; im.error = this.match(im).reasons.join('; '); return; }
    if (this.fetchedBytes > this.config.limits.maxTotalMB * 1048576) { im.status = 'skipped'; im.error = 'Đã đạt giới hạn tổng dung lượng'; return; }
    const max = this.config.limits.maxImageMB * 1048576;
    let buf;
    if (im.url.startsWith('data:')) {
      buf = decodeDataUri(im.url, max);
      if (!buf) throw new FetchError('Ảnh nhúng (data URI) không hợp lệ hoặc quá lớn', 'EINVALID');
    } else {
      const res = await this.politeFetch(im.url, { maxBytes: max, accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        onHeaders: (st, h) => /text\/html/i.test(String(h['content-type'] || '')) && st >= 200 && st < 300 ? new FetchError('Máy chủ trả về trang HTML, không phải ảnh', 'EINVALID') : null });
      buf = res.body;
      im.finalUrl = res.url !== im.url ? res.url : undefined;
      im.contentType = String(res.headers['content-type'] || '').split(';')[0].slice(0, 80);
    }
    const info = probeImage(buf);
    if (!info) throw new FetchError('Không phải tệp ảnh hợp lệ', 'EINVALID');
    this.fetchedBytes += buf.length;
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    Object.assign(im, { sha, bytes: buf.length, width: info.width, height: info.height, ext: info.ext, mime: info.mime, fetched: true, fetchedAt: new Date().toISOString() });
    // the copy found first on the site (not the one that finished downloading first) stays the original
    const first = this.shaIndex.get(sha);
    const order = id => this.imageIndex.get(this.images.find(x => x.id === id).key);
    if (!first || first === im.id) this.shaIndex.set(sha, im.id);
    else if (order(im.id) > order(first)) im.duplicateOf = first;
    else {
      this.shaIndex.set(sha, im.id);
      for (const o of this.images) if (o.sha === sha && o.id !== im.id) { o.duplicateOf = im.id; this.dirty.add(o.id); }
    }
    const file = this.cachePath(sha);
    try { await fsp.access(file); }
    catch (e) {
      await fsp.mkdir(path.dirname(file), { recursive: true });
      const tmp = file + '.' + newId() + '.tmp';
      await fsp.writeFile(tmp, buf);
      await fsp.rename(tmp, file).catch(async () => { await fsp.unlink(tmp).catch(() => {}); });
    }
    im.cached = true;
    im.status = 'ready';
  }

  async saveImage(im) {
    const d = this.config.download, root = path.resolve(im.download.root || d.root);
    let buf;
    try { buf = await fsp.readFile(this.cachePath(im.sha)); }
    catch (e) {
      // cache was cleared: fetch again (still polite / guarded)
      const res = await this.politeFetch(im.url, { maxBytes: this.config.limits.maxImageMB * 1048576 });
      buf = res.body;
      const sha = crypto.createHash('sha256').update(buf).digest('hex');
      if (sha !== im.sha) { const info = probeImage(buf); if (!info) throw new FetchError('Không phải tệp ảnh hợp lệ', 'EINVALID'); Object.assign(im, { sha, bytes: buf.length, width: info.width, height: info.height, ext: info.ext, mime: info.mime }); }
    }
    const now = this.deps.now ? this.deps.now() : new Date();
    const name = naming.fileName({ url: im.finalUrl || im.url, ext: im.ext, date: now }, d);
    const dir = naming.targetDir(root, im.finalUrl || im.url, d.mode, name.length);
    const r = await naming.writeUnique(root, dir, name, buf, { collision: d.collision, sha: im.sha });
    const savedAt = new Date();
    im.download = { status: r.existed ? 'exists' : 'done', root, path: r.path, rel: path.relative(root, r.path), savedAt: savedAt.toISOString(), savedLocal: localIso(savedAt) };
    this.savedBytes += r.existed ? 0 : buf.length;
    this.speed.bytes += buf.length;
    if (d.writeMetadata && !r.existed) {
      const line = JSON.stringify({ file: im.download.rel.split(path.sep).join('/'), source: im.url, finalUrl: im.finalUrl, page: im.pageUrl, pageTitle: im.pageTitle, alt: im.alt, width: im.width, height: im.height, bytes: im.bytes, type: im.ext, sha256: im.sha, savedAt: im.download.savedLocal, session: this.id }) + '\n';
      await fsp.appendFile(path.join(root, 't17-harvester-metadata.jsonl'), line, 'utf8');
    }
  }

  nextTask() {
    if (this.mode === 'download') {
      const im = this.images.find(i => i.download && i.download.status === 'queued');
      if (im) { im.download.status = 'saving'; return { kind: 'save', item: im }; }
      return null;
    }
    // alternate between images and pages so the gallery fills while crawling continues
    this.turn = (this.turn || 0) + 1;
    const img = () => { const im = this.images.find(i => i.status === 'queued'); if (im) { im.status = 'fetching'; return { kind: 'image', item: im }; } return null; };
    const page = () => { const p = this.pages.find(x => x.status === 'queued'); if (p) { p.status = 'fetching'; return { kind: 'page', item: p }; } return null; };
    return this.turn % 3 === 0 ? (page() || img()) : (img() || page());
  }

  async runTask(t) {
    const it = t.item;
    try {
      if (t.kind === 'page') { await this.processPage(it); it.status = 'done'; it.error = ''; }
      else if (t.kind === 'image') { await this.processImage(it); if (it.status === 'fetching') it.status = 'ready'; it.error = it.status === 'skipped' ? it.error : ''; }
      else await this.saveImage(it);
    } catch (e) {
      const code = e.code || 'ERR';
      if (code === 'ESTOPPED' || (this.controller && this.controller.signal.aborted)) {
        if (t.kind === 'save') it.download.status = 'queued'; else it.status = 'queued';
      } else if (t.kind === 'page' && code === 'EISIMAGE') {
        it.status = 'done'; this.addImage({ url: it.url, alt: '', title: '', context: '', via: 'source' }, it);
      } else if (TRANSIENT.has(code) && (it.attempts || 0) < this.config.limits.retries) {
        it.attempts = (it.attempts || 0) + 1;
        if (t.kind === 'save') it.download.status = 'queued'; else it.status = 'queued';
        await sleep(1500 * it.attempts, this.controller.signal);
      } else if (t.kind === 'save') {
        it.download.status = 'error'; it.download.error = e.message;
        this.note('error', 'Lưu ' + it.url + ': ' + e.message);
      } else {
        it.status = code === 'EROBOTS' ? 'skipped' : 'error'; it.error = e.message;
        if (t.kind === 'page') this.note(code === 'EROBOTS' ? 'warn' : 'error', it.url + ': ' + e.message);
      }
    }
    if (t.kind !== 'page') this.dirty.add(it.id);
    this.emit('changed');
  }

  async run(mode) {
    this.mode = mode; this.pausing = false; this.stopping = false;
    this.status = mode === 'download' ? 'downloading' : 'running';
    this.controller = new AbortController();
    this.emit('changed');
    const limit = this.config.limits.concurrency;
    await new Promise(resolve => {
      const pump = () => {
        if (this.pausing || this.stopping) { if (!this.active) resolve(); return; }
        while (this.active < limit) {
          const t = this.nextTask();
          if (!t) break;
          this.active++;
          this.runTask(t).finally(() => { this.active--; pump(); });
        }
        if (!this.active) resolve();
      };
      pump();
    });
    this.mode = null; this.controller = null;
    if (this.stopping) { this.status = 'stopped'; this.note('info', 'Đã dừng'); }
    else if (this.pausing) this.status = 'paused';
    else {
      this.status = 'done';
      const s = this.summary();
      this.note('info', mode === 'scan' ? 'Quét xong: ' + s.pages.done + ' trang, ' + s.images.ready + ' ảnh đọc được, ' + s.images.matched + ' ảnh đạt bộ lọc' : 'Tải xong: ' + s.downloads.done + ' ảnh' + (s.downloads.error ? ', ' + s.downloads.error + ' lỗi' : ''));
    }
    this.emit('changed');
    this.emit('finished', mode);
  }
}

function localIso(d) {
  const p = n => String(n).padStart(2, '0'), off = -d.getTimezoneOffset(), sign = off >= 0 ? '+' : '-';
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + sign + p(Math.floor(Math.abs(off) / 60)) + ':' + p(Math.abs(off) % 60);
}

module.exports = { HarvestJob, inScope, decodeDataUri, localIso };
