// T17 Image Harvester — network safety policy (SSRF guard).
// Every URL the harvester touches goes through checkUrl() first, and every DNS answer goes
// through ipAllowed() (see fetcher.cjs), so a public hostname that resolves to a private
// address (DNS rebinding) is refused at connect time as well.
'use strict';
const net = require('node:net');

const MAX_URL_LENGTH = 4096;
const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.intranet', '.lan', '.home.arpa', '.corp'];
const BLOCKED_HOSTS = new Set(['localhost', 'localhost.localdomain', 'ip6-localhost', 'ip6-loopback', 'metadata', 'metadata.google.internal']);

function ipv4ToInt(ip) {
  const p = ip.split('.').map(Number);
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}
const V4_BLOCKS = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
].map(([b, n]) => [ipv4ToInt(b), n]);

function isPrivateV4(ip) {
  const v = ipv4ToInt(ip);
  return V4_BLOCKS.some(([b, n]) => ((v ^ b) >>> (32 - n)) === 0);
}

function expandV6(ip) {
  let s = ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const m = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (m) { const v = ipv4ToInt(m[2]); s = m[1] + (v >>> 16).toString(16) + ':' + (v & 0xffff).toString(16); }
  const halves = s.split('::');
  if (halves.length > 2) return [];
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const parts = halves.length === 2 ? head.concat(Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), tail) : head;
  return parts.map(x => parseInt(x, 16) || 0);
}

function isPrivateV6(ip) {
  const w = expandV6(ip);
  if (w.length !== 8) return true;
  if (w.every(x => x === 0)) return true;                       // ::
  if (w.slice(0, 7).every(x => x === 0) && w[7] === 1) return true; // ::1
  if (w.slice(0, 5).every(x => x === 0) && w[5] === 0xffff) {     // ::ffff:a.b.c.d
    return isPrivateV4([w[6] >> 8, w[6] & 255, w[7] >> 8, w[7] & 255].join('.'));
  }
  if (w.slice(0, 6).every(x => x === 0)) return true;           // ::a.b.c.d (deprecated compat)
  if (w[0] === 0x64 && w[1] === 0xff9b) return true;            // NAT64
  if ((w[0] & 0xfe00) === 0xfc00) return true;                  // fc00::/7 unique local
  if ((w[0] & 0xffc0) === 0xfe80) return true;                  // fe80::/10 link local
  if ((w[0] & 0xffc0) === 0xfec0) return true;                  // site local (deprecated)
  if ((w[0] & 0xff00) === 0xff00) return true;                  // multicast
  if (w[0] === 0x2001 && w[1] === 0x0db8) return true;          // documentation
  if (w[0] === 0x2002) return true;                             // 6to4 can tunnel to private v4
  if (w[0] === 0x2001 && w[1] === 0) return true;               // Teredo
  return false;
}

/** true when an IP address is publicly routable (allowed as a fetch target). */
function ipAllowed(ip, opts) {
  if (opts && opts.allowPrivate) return true;
  const fam = net.isIP(String(ip).replace(/^\[|\]$/g, ''));
  if (opts && opts.allowLoopback && ((fam === 4 && ip.startsWith('127.')) || (fam === 6 && /^\[?::1\]?$/.test(ip)))) return true; // tests only
  if (fam === 4) return !isPrivateV4(ip);
  if (fam === 6) return !isPrivateV6(ip);
  return false;
}

/**
 * Validate a URL string. Returns {ok:true,url:URL} or {ok:false,reason}.
 * opts.allowPrivate is only for the automated tests (local HTTP server); the UI never sets it.
 */
function checkUrl(input, opts) {
  opts = opts || {};
  if (typeof input !== 'string') return { ok: false, reason: 'URL không hợp lệ' };
  const s = input.trim();
  if (!s || s.length > MAX_URL_LENGTH) return { ok: false, reason: 'URL rỗng hoặc quá dài' };
  if (/[\u0000-\u001f\u007f]/.test(s)) return { ok: false, reason: 'URL chứa ký tự điều khiển' };
  let u;
  try { u = new URL(s); } catch (e) { return { ok: false, reason: 'URL không đúng định dạng' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: 'Chỉ hỗ trợ http và https (' + u.protocol + ' bị chặn)' };
  if (u.username || u.password) return { ok: false, reason: 'URL chứa tên đăng nhập / mật khẩu bị chặn' };
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return { ok: false, reason: 'URL thiếu tên miền' };
  if (u.port) {
    const p = +u.port;
    if (!(p === 80 || p === 443 || (p >= 1024 && p <= 65535))) return { ok: false, reason: 'Cổng ' + p + ' bị chặn' };
  }
  const bare = host.replace(/^\[|\]$/g, '');
  if (net.isIP(bare)) {
    if (!ipAllowed(bare, opts)) return { ok: false, reason: 'Địa chỉ nội bộ / riêng tư bị chặn (' + bare + ')' };
  } else if (!opts.allowPrivate) {
    if (BLOCKED_HOSTS.has(host) || BLOCKED_HOST_SUFFIXES.some(x => host.endsWith(x))) return { ok: false, reason: 'Tên máy nội bộ bị chặn (' + host + ')' };
    if (!host.includes('.')) return { ok: false, reason: 'Tên miền không đầy đủ (' + host + ')' };
  }
  return { ok: true, url: u };
}

/** Normalise a URL for de-duplication: drop the fragment, default ports, sort nothing else. */
function normalizeUrl(u) {
  const x = new URL(String(u));
  x.hash = '';
  if ((x.protocol === 'http:' && x.port === '80') || (x.protocol === 'https:' && x.port === '443')) x.port = '';
  x.hostname = x.hostname.toLowerCase();
  return x.href;
}

module.exports = { checkUrl, ipAllowed, normalizeUrl, isPrivateV4, isPrivateV6, MAX_URL_LENGTH };
