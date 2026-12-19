// T17 Image Harvester — guarded HTTP(S) client.
// - only http/https, every redirect hop re-validated by net-policy
// - DNS answers checked at connect time (blocks DNS rebinding to private ranges)
// - hard limits: timeout, response size (after decompression), redirect count
'use strict';
const http = require('node:http');
const https = require('node:https');
const dns = require('node:dns');
const zlib = require('node:zlib');
const { checkUrl, ipAllowed } = require('./net-policy.cjs');

const USER_AGENT = 'T17ImageHarvester/0.4 (desktop; respects robots.txt)';

class FetchError extends Error {
  constructor(message, code, status) { super(message); this.code = code || 'EFETCH'; if (status) this.status = status; }
}

function guardedLookup(policy) {
  return (hostname, options, cb) => {
    if (typeof options === 'function') { cb = options; options = {}; }
    dns.lookup(hostname, { all: true, verbatim: true }, (err, addrs) => {
      if (err) return cb(err);
      if (!addrs.length) return cb(new FetchError('Không phân giải được tên miền', 'ENOTFOUND'));
      const bad = addrs.find(a => !ipAllowed(a.address, policy));
      if (bad) return cb(new FetchError('Tên miền trỏ về địa chỉ nội bộ (' + bad.address + ') — bị chặn', 'EBLOCKED'));
      if (options && options.all) cb(null, addrs);
      else cb(null, addrs[0].address, addrs[0].family);
    });
  };
}

function decoderFor(enc) {
  enc = String(enc || '').toLowerCase().trim();
  if (enc === 'gzip' || enc === 'x-gzip') return zlib.createGunzip();
  if (enc === 'deflate') return zlib.createInflate();
  if (enc === 'br') return zlib.createBrotliDecompress();
  return null;
}

function once(url, o, policy) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const headers = Object.assign({
      'User-Agent': USER_AGENT,
      'Accept': o.accept || '*/*',
      'Accept-Encoding': 'gzip, deflate, br',
      'Accept-Language': 'vi,en;q=0.8'
    }, o.headers || {});
    let settled = false, total = 0;
    const done = (fn, v) => { if (!settled) { settled = true; clearTimeout(timer); fn(v); } };
    const req = lib.request(url, { method: 'GET', headers, lookup: guardedLookup(policy), timeout: o.timeoutMs }, res => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        return done(resolve, { redirect: res.headers.location, status });
      }
      const len = +res.headers['content-length'];
      if (len && len > o.maxBytes) { done(reject, new FetchError('Tệp vượt giới hạn dung lượng (' + Math.round(len / 1024) + ' KB)', 'ETOOBIG')); res.destroy(); return; }
      if (o.onHeaders) {
        const veto = o.onHeaders(status, res.headers);
        if (veto) { done(reject, veto); res.destroy(); return; }
      }
      const dec = decoderFor(res.headers['content-encoding']);
      const stream = dec ? res.pipe(dec) : res;
      const chunks = [];
      stream.on('data', c => {
        total += c.length;
        if (o.onProgress) o.onProgress(c.length);
        if (total > o.maxBytes) { done(reject, new FetchError('Tệp vượt giới hạn dung lượng', 'ETOOBIG')); res.destroy(); if (dec) dec.destroy(); return; }
        chunks.push(c);
      });
      stream.on('end', () => done(resolve, { status, headers: res.headers, body: Buffer.concat(chunks), url: url.href }));
      stream.on('error', e => done(reject, new FetchError('Lỗi giải nén / đọc dữ liệu: ' + e.message, 'EREAD')));
      res.on('aborted', () => done(reject, new FetchError('Kết nối bị ngắt', 'EABORT')));
    });
    const timer = setTimeout(() => { req.destroy(new FetchError('Hết thời gian chờ (' + Math.round(o.timeoutMs / 1000) + ' giây)', 'ETIMEOUT')); }, o.timeoutMs);
    req.on('timeout', () => req.destroy(new FetchError('Hết thời gian chờ', 'ETIMEOUT')));
    req.on('error', e => done(reject, e instanceof FetchError ? e : new FetchError(e.message, e.code || 'ENET')));
    if (o.signal) {
      if (o.signal.aborted) req.destroy(new FetchError('Đã dừng', 'ESTOPPED'));
      else o.signal.addEventListener('abort', () => req.destroy(new FetchError('Đã dừng', 'ESTOPPED')), { once: true });
    }
    req.end();
  });
}

/**
 * fetchUrl(url, {maxBytes, timeoutMs, maxRedirects, accept, signal, policy, onHeaders, onProgress})
 * Resolves {status, headers, body:Buffer, url:finalUrl}. Rejects FetchError on any policy/limit failure.
 * Non-2xx responses resolve normally (callers decide), except that bodies are still size-limited.
 */
async function fetchUrl(input, opts) {
  const o = Object.assign({ maxBytes: 20 * 1024 * 1024, timeoutMs: 20000, maxRedirects: 5 }, opts || {});
  const policy = o.policy || {};
  let current = String(input);
  for (let hop = 0; hop <= o.maxRedirects; hop++) {
    const chk = checkUrl(current, policy);
    if (!chk.ok) throw new FetchError(chk.reason, 'EBLOCKED');
    if (o.allowUrl) { const why = o.allowUrl(chk.url); if (why) throw new FetchError(why, 'EROBOTS'); }
    const r = await once(chk.url, o, policy);
    if (!r.redirect) return r;
    current = new URL(r.redirect, chk.url).href;
  }
  throw new FetchError('Quá nhiều lần chuyển hướng', 'EREDIRECT');
}

module.exports = { fetchUrl, FetchError, USER_AGENT };
