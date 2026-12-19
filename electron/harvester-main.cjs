// T17 Image Harvester — Electron main-process bridge: IPC handlers, dialogs, image preview protocol,
// session history. All network and file work happens here; the page only sees the API in preload.cjs.
'use strict';
const { app, ipcMain, dialog, protocol, shell, BrowserWindow } = require('electron');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { HarvestJob } = require('../harvester/job.cjs');
const { SessionStore } = require('../harvester/store.cjs');
const { normalize, defaults } = require('../harvester/config.cjs');
const { parseUrlList } = require('../harvester/extract.cjs');
const { probeImage } = require('../harvester/probe.cjs');
const { isInside } = require('../harvester/naming.cjs');

const SCHEME = 't17h';

/** passed to protocol.registerSchemesAsPrivileged in main.cjs (that call is allowed only once) */
const privilegedSchemes = [{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: false, corsEnabled: false, stream: false } }];

function setup(getWindow) {
  const base = path.join(app.getPath('userData'), 'harvester');
  const cacheDir = path.join(base, 'cache'), store = new SessionStore(path.join(base, 'sessions')), cfgFile = path.join(base, 'last-config.json');
  // automated smoke tests only: allow the local test site on 127.0.0.1. Never active in the packaged exe.
  const policy = !app.isPackaged && process.env.T17_HARVESTER_TEST_LOOPBACK === '1' ? { allowPrivate: true } : undefined;
  let renderer = null;
  const renderPage = (url, opts) => { if (!renderer) renderer = require('./harvester-render.cjs').createRenderer(policy); return renderer.render(url, opts); };
  let job = null, ticker = null, pendingLog = [];

  // preview images: t17h://img/<sha256>  (only cache files, only hex names -> no traversal)
  protocol.handle(SCHEME, async req => {
    try {
      const u = new URL(req.url);
      const sha = u.pathname.replace(/^\//, '');
      if (u.hostname !== 'img' || !/^[0-9a-f]{64}$/.test(sha)) return new Response('bad request', { status: 400 });
      const data = await fsp.readFile(path.join(cacheDir, sha.slice(0, 2), sha));
      const info = probeImage(data);
      if (!info) return new Response('not an image', { status: 415 });
      return new Response(data, { headers: { 'Content-Type': info.mime, 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'max-age=3600' } });
    } catch (e) { return new Response('not found', { status: 404 }); }
  });

  const send = (ch, payload) => { const w = getWindow(); if (w && !w.isDestroyed()) w.webContents.send(ch, payload); };
  function attach(j) {
    if (job) job.removeAllListeners();
    job = j;
    j.on('changed', () => store.saveSoon(j, 1500));
    j.on('log', l => pendingLog.push(l));
    j.on('finished', () => store.flush(j).catch(() => {}));
    clearInterval(ticker);
    ticker = setInterval(() => {
      if (!job) return;
      const images = job.drainChanges();
      if (!images.length && !pendingLog.length && !job.mode && !job._lastBusy) return;
      job._lastBusy = !!job.mode;
      send('harvester:event', { summary: job.summary(), images, log: pendingLog.splice(0) });
    }, 300);
  }
  const fullState = () => job ? { summary: job.summary(), images: job.images.map(i => job.publicImage(i)), log: job.log.slice(-150), config: job.config } : null;
  const needJob = () => { if (!job) throw new Error('Chưa có phiên quét nào'); return job; };
  const runBg = p => { p.catch(e => { pendingLog.push({ t: new Date().toISOString(), level: 'error', text: e.message }); }); };

  const trusted = e => {
    const w = getWindow();
    if (!w || e.sender !== w.webContents) return false;
    const url = e.senderFrame && e.senderFrame.url || '';
    return url.startsWith('file:') && url.endsWith('/index.html');
  };
  const handle = (ch, fn) => ipcMain.handle('harvester:' + ch, async (e, ...args) => {
    if (!trusted(e)) throw new Error('Yêu cầu không hợp lệ');
    return fn(...args);
  });

  handle('init', async () => {
    let last = null;
    try { last = normalize(JSON.parse(await fsp.readFile(cfgFile, 'utf8'))); } catch (e) { /* first run */ }
    const d = defaults();
    if (!last) { last = d; last.download.root = path.join(app.getPath('pictures'), 'T17 Harvester'); }
    return { config: last, state: fullState(), sessions: await store.list() };
  });
  handle('saveConfig', async cfg => { const c = normalize(cfg); await fsp.mkdir(base, { recursive: true }); await fsp.writeFile(cfgFile, JSON.stringify(c, null, 1)); return c; });
  handle('start', async cfg => {
    if (job && job.mode) throw new Error('Một phiên đang chạy — hãy dừng phiên đó trước');
    const c = normalize(cfg);
    if (!c.sources.urls.length) throw new Error('Hãy nhập ít nhất một URL');
    const j = new HarvestJob(c, { cacheDir, renderPage, policy });
    attach(j);
    runBg(j.start());
    return fullState();
  });
  handle('pause', async () => { needJob().pause(); return job.summary(); });
  handle('stop', async () => { needJob().stop(); return job.summary(); });
  handle('resume', async () => { runBg(needJob().resume()); return job.summary(); });
  handle('retry', async () => { runBg(needJob().retry()); return job.summary(); });
  handle('setFilters', async f => { const j = needJob(); j.setFilters(f); store.saveSoon(j); return fullState(); });
  handle('setDownload', async d => { const j = needJob(); j.setDownload(d); store.saveSoon(j); return j.config.download; });
  handle('download', async (ids, d) => {
    const j = needJob();
    if (d) j.setDownload(d);
    if (ids !== 'matched' && !(Array.isArray(ids) && ids.every(x => typeof x === 'string'))) throw new Error('Danh sách ảnh không hợp lệ');
    await fsp.mkdir(j.config.download.root, { recursive: true });
    const p = j.download(ids);
    runBg(p);
    return j.summary();
  });
  handle('state', async () => fullState());
  handle('removeImages', async (ids, hidden) => {
    if (!Array.isArray(ids) || !ids.every(x => typeof x === 'string')) throw new Error('Danh sách ảnh không hợp lệ');
    const j = needJob(); const n = j.setHidden(ids, hidden !== false); store.saveSoon(j); return { changed: n, summary: j.summary() };
  });
  handle('sessions', async () => store.list());
  handle('openSession', async id => {
    if (job && job.mode) throw new Error('Một phiên đang chạy — hãy dừng phiên đó trước');
    if (job) await store.flush(job).catch(() => {});
    const saved = await store.load(id);
    attach(new HarvestJob(null, { cacheDir, renderPage, policy }, saved));
    return fullState();
  });
  handle('deleteSession', async id => { if (job && job.id === id) { if (job.mode) throw new Error('Phiên đang chạy'); job.removeAllListeners(); job = null; } await store.remove(id); return store.list(); });
  handle('readImage', async id => { const r = await needJob().readCached(id); return { data: new Uint8Array(r.data), mime: r.mime, name: r.name.base + '.' + r.name.ext }; });
  handle('pickFolder', async current => {
    const r = await dialog.showOpenDialog(getWindow(), { title: 'Chọn thư mục lưu ảnh', defaultPath: typeof current === 'string' && current ? current : app.getPath('pictures'), properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('importList', async () => {
    const r = await dialog.showOpenDialog(getWindow(), { title: 'Nhập danh sách URL', filters: [{ name: 'Danh sách URL', extensions: ['txt', 'csv', 'tsv'] }], properties: ['openFile'] });
    if (r.canceled) return null;
    const st = await fsp.stat(r.filePaths[0]);
    if (st.size > 5 * 1048576) throw new Error('Tệp danh sách quá lớn (tối đa 5 MB)');
    return parseUrlList(await fsp.readFile(r.filePaths[0], 'utf8'));
  });
  handle('exportConfig', async cfg => {
    const r = await dialog.showSaveDialog(getWindow(), { title: 'Xuất cấu hình', defaultPath: 't17-harvester-config.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled) return null;
    await fsp.writeFile(r.filePath, JSON.stringify(normalize(cfg), null, 2), 'utf8');
    return r.filePath;
  });
  handle('importConfig', async () => {
    const r = await dialog.showOpenDialog(getWindow(), { title: 'Nhập cấu hình', filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
    if (r.canceled) return null;
    const st = await fsp.stat(r.filePaths[0]);
    if (st.size > 2 * 1048576) throw new Error('Tệp cấu hình quá lớn');
    let raw; try { raw = JSON.parse(await fsp.readFile(r.filePaths[0], 'utf8')); } catch (e) { throw new Error('Tệp không phải JSON hợp lệ'); }
    return normalize(raw);
  });
  handle('showFile', async id => {
    const j = needJob(), im = j.images.find(i => i.id === id);
    if (!im || !im.download || !im.download.path || !isInside(im.download.root, im.download.path)) throw new Error('Ảnh chưa được lưu');
    shell.showItemInFolder(im.download.path);
    return true;
  });
  handle('openRoot', async () => {
    const j = needJob(), root = j.config.download.root;
    if (!root || !path.isAbsolute(root)) throw new Error('Chưa chọn thư mục');
    await fsp.mkdir(root, { recursive: true });
    return shell.openPath(root);
  });
  handle('cacheInfo', async () => ({ bytes: await dirSize(cacheDir) }));
  handle('clearCache', async () => {
    if (job && job.mode) throw new Error('Phiên đang chạy');
    await fsp.rm(cacheDir, { recursive: true, force: true });
    if (job) for (const im of job.images) im.cached = false;
    return { bytes: 0 };
  });

  app.on('before-quit', () => { if (job) { try { require('node:fs').writeFileSync(path.join(base, 'sessions', job.id + '.json'), JSON.stringify(job.toJSON())); } catch (e) { /* best effort */ } } });
}

async function dirSize(dir) {
  let total = 0;
  let entries = [];
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { return 0; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) total += await dirSize(p);
    else { try { total += (await fsp.stat(p)).size; } catch (x) { /* ignore */ } }
  }
  return total;
}

module.exports = { privilegedSchemes, setup, SCHEME };
