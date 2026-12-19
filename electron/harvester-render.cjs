// T17 Image Harvester — optional JavaScript rendering of pages that build their content with scripts.
// A hidden, sandboxed window in its own in-memory session loads the page; every request it makes
// passes the same SSRF policy as the rest of the harvester, images / media / fonts are not
// downloaded, pop-ups, downloads and permission prompts are refused, and the window is destroyed
// after each page. It does not log in, fill forms or solve CAPTCHAs.
'use strict';
const { BrowserWindow, session } = require('electron');
const dns = require('node:dns').promises;
const net = require('node:net');
const { checkUrl, ipAllowed } = require('../harvester/net-policy.cjs');
const { USER_AGENT } = require('../harvester/fetcher.cjs');

const BLOCK_TYPES = new Set(['image', 'media', 'font', 'object', 'ping', 'cspReport', 'webSocket']);

const SCROLL = `new Promise(res => { let y = 0, n = 0; const step = () => { y += innerHeight * 0.9; scrollTo(0, y); n++;
  if (y >= document.documentElement.scrollHeight || n > 25) { scrollTo(0, 0); setTimeout(res, 300); } else setTimeout(step, 120); }; step(); })`;

const COLLECT = `(() => {
  const out = new Set(), base = document.baseURI;
  const add = u => { try { if (u && !/^(blob|about|javascript):/i.test(u)) out.add(new URL(u, base).href); } catch (e) {} };
  for (const i of document.images) { add(i.currentSrc); add(i.src); }
  const all = document.querySelectorAll('body *');
  for (let k = 0; k < all.length && k < 6000; k++) {
    const bg = getComputedStyle(all[k]).backgroundImage;
    if (bg && bg !== 'none') for (const m of bg.matchAll(/url\\(["']?([^"')]+)["']?\\)/g)) add(m[1]);
  }
  return { html: document.documentElement.outerHTML.slice(0, 8000000), url: location.href, images: [...out].slice(0, 3000) };
})()`;

function createRenderer(policy) {
  const ses = session.fromPartition('t17-harvester-render'); // no "persist:" -> memory only
  ses.setUserAgent(USER_AGENT + ' (render)');
  ses.setPermissionRequestHandler((wc, perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', e => e.preventDefault());
  const dnsCache = new Map();
  ses.webRequest.onBeforeRequest(async (d, cb) => {
    const u = d.url;
    if (/^(data|blob|about|devtools):/i.test(u)) return cb({});
    if (BLOCK_TYPES.has(d.resourceType)) return cb({ cancel: true });
    const chk = checkUrl(u, policy);
    if (!chk.ok) return cb({ cancel: true });
    const host = chk.url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host)) return cb({});
    try {
      let ok = dnsCache.get(host);
      if (ok === undefined) { const addrs = await dns.lookup(host, { all: true }); ok = addrs.length > 0 && addrs.every(a => ipAllowed(a.address, policy)); dnsCache.set(host, ok); }
      cb(ok ? {} : { cancel: true });
    } catch (e) { cb({ cancel: true }); }
  });

  let chain = Promise.resolve();
  function render(url, opts) {
    const job = chain.then(() => renderOne(url, opts || {}));
    chain = job.catch(() => {});
    return job;
  }

  async function renderOne(url, opts) {
    const timeoutMs = opts.timeoutMs || 25000;
    const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, images: false, webgl: false, plugins: false, spellcheck: false, backgroundThrottling: false, autoplayPolicy: 'user-gesture-required' } });
    const wc = win.webContents;
    wc.setAudioMuted(true);
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    let loaded = false;
    wc.on('will-navigate', e => { if (loaded) e.preventDefault(); });
    const onAbort = () => { if (!win.isDestroyed()) win.destroy(); };
    if (opts.signal) opts.signal.addEventListener('abort', onAbort, { once: true });
    let timer;
    try {
      const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error('Hết thời gian dựng trang JavaScript'), { code: 'ETIMEOUT' })), timeoutMs); });
      await Promise.race([wc.loadURL(url), timeout]);
      loaded = true;
      await Promise.race([wc.executeJavaScript(SCROLL, true), timeout]);
      await new Promise(r => setTimeout(r, 800));
      return await Promise.race([wc.executeJavaScript(COLLECT, true), timeout]);
    } catch (e) {
      if (opts.signal && opts.signal.aborted) throw Object.assign(new Error('Đã dừng'), { code: 'ESTOPPED' });
      throw Object.assign(new Error('Không dựng được trang: ' + e.message), { code: e.code || 'ERENDER' });
    } finally {
      clearTimeout(timer);
      if (opts.signal) opts.signal.removeEventListener('abort', onAbort);
      if (!win.isDestroyed()) win.destroy();
    }
  }
  return { render };
}

module.exports = { createRenderer };
