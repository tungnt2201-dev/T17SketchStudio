// T17 Image Harvester — where and under which name a downloaded image is saved.
//   Mode A "structure": <root>/<domain>/<url folders>/<name>
//   Mode B "flat":      <root>/<name>
// Names: Original | YYMMDD | YYMMDD_HHMM | YYMMDD_HHMMSS (local time of the successful download),
// optional prefix/suffix and separator, the original extension kept.
// Safety: Windows-invalid characters and reserved names are replaced, "." and ".." segments are
// dropped, the final path must stay inside the chosen root, long paths are shortened with a hash,
// and files are created with the exclusive flag so nothing is ever overwritten.
'use strict';
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)$/i;
const MAX_SEGMENT = 80;      // characters per folder / file name
const MAX_PATH = 240;        // stay under Windows MAX_PATH (260) with room for ".part"
const SAME_FAMILY = { jpg: ['jpg', 'jpeg', 'jpe', 'jfif', 'pjpeg'], png: ['png', 'apng'], tif: ['tif', 'tiff'], heic: ['heic', 'heif'], ico: ['ico'], gif: ['gif'], webp: ['webp'], avif: ['avif'], svg: ['svg'], bmp: ['bmp'] };

const shortHash = s => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 8);

function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }

/** One path segment, safe on Windows, macOS and Linux. */
function sanitizeSegment(s, max) {
  max = max || MAX_SEGMENT;
  let t = String(s == null ? '' : s).normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ').trim()
    .replace(/[. ]+$/, '');
  if (!t || t === '.' || t === '..') t = '_';
  if (/^\.+$/.test(t)) t = '_';
  const dot = t.indexOf('.');
  if (RESERVED.test(dot > 0 ? t.slice(0, dot) : t)) t = '_' + t;
  if (t.length > max) t = t.slice(0, max - 9).replace(/[. ]+$/, '') + '~' + shortHash(s);
  return t;
}

function splitExt(name) {
  const i = name.lastIndexOf('.');
  if (i <= 0 || i === name.length - 1 || name.length - i > 6) return [name, ''];
  return [name.slice(0, i), name.slice(i + 1)];
}

function pad(n) { return String(n).padStart(2, '0'); }

/** Timestamp text in local time: yymmdd, yymmdd_hhmm, yymmdd_hhmmss (joined by sep). */
function stamp(date, naming, sep) {
  const d = date instanceof Date ? date : new Date(date);
  const ymd = pad(d.getFullYear() % 100) + pad(d.getMonth() + 1) + pad(d.getDate());
  if (naming === 'yymmdd') return ymd;
  if (naming === 'yymmdd_hhmm') return ymd + sep + pad(d.getHours()) + pad(d.getMinutes());
  if (naming === 'yymmdd_hhmmss') return ymd + sep + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  return '';
}

/** Base name and extension taken from the image URL (or a generic name for data: images). */
function nameFromUrl(url, detectedExt) {
  let base = 'image', ext = '';
  if (url && !url.startsWith('data:')) {
    try {
      const u = new URL(url);
      const seg = safeDecode(u.pathname.split('/').filter(Boolean).pop() || '');
      [base, ext] = splitExt(seg);
      if (!base) base = sanitizeSegment(u.hostname.replace(/^www\./, ''));
    } catch (e) { /* keep defaults */ }
  } else base = 'inline-image';
  const fam = detectedExt && SAME_FAMILY[detectedExt];
  const lower = ext.toLowerCase();
  if (!detectedExt) ext = ext || 'bin';
  else if (!fam || !fam.includes(lower)) ext = detectedExt;   // .php / .aspx / mismatching type -> real type
  return { base: base || 'image', ext };
}

/**
 * fileName({url, ext, date}, cfg) -> "prefix" + base + "suffix" + sep + stamp + "." + ext
 * cfg: {naming, timestamp, separator, prefix, suffix}
 */
function fileName(info, cfg) {
  const n = nameFromUrl(info.url, info.ext);
  const sep = cfg.separator == null ? '_' : cfg.separator;
  let base = (cfg.prefix || '') + n.base + (cfg.suffix || '');
  const st = cfg.timestamp !== false && cfg.naming && cfg.naming !== 'original' ? stamp(info.date || new Date(), cfg.naming, sep) : '';
  if (st) base += sep + st;
  const ext = sanitizeSegment(n.ext, 8).replace(/^_+$/, 'bin');
  return sanitizeSegment(base, MAX_SEGMENT - ext.length - 1) + '.' + ext;
}

/** Folder segments for Mode A (domain + URL folders). */
function structureSegments(url) {
  if (!url || url.startsWith('data:')) return ['inline-images'];
  const u = new URL(url);
  const host = u.port ? u.hostname + '_' + u.port : u.hostname;
  const dirs = u.pathname.split('/').slice(0, -1).map(safeDecode).filter(s => s && s !== '.' && s !== '..');
  return [host, ...dirs].map(s => sanitizeSegment(s));
}

function isInside(root, p) {
  const rel = path.relative(path.resolve(root), path.resolve(p));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Target folder for an image; shortened so that folder + name fits MAX_PATH. */
function targetDir(root, url, mode, nameLen) {
  const r = path.resolve(root);
  if (mode === 'flat') return r;
  let segs = structureSegments(url);
  const budget = MAX_PATH - r.length - (nameLen || 40) - 12;
  const len = s => s.reduce((a, x) => a + x.length + 1, 0);
  if (len(segs) > budget) {
    // keep the domain, keep as many leading folders as fit, fold the rest into one hashed folder
    const keep = [segs[0]];
    let i = 1;
    while (i < segs.length && len(keep) + segs[i].length + 1 + 10 <= budget) keep.push(segs[i++]);
    if (i < segs.length) keep.push('~' + shortHash(segs.slice(i).join('/')));
    segs = keep;
    while (len(segs) > budget && segs.length > 1) segs.pop();
    if (len(segs) > budget) segs = ['~' + shortHash(url)];
  }
  const dir = path.join(r, ...segs);
  if (!isInside(r, dir)) throw new Error('Đường dẫn đích nằm ngoài thư mục gốc — bị chặn');
  return dir;
}

async function sameContent(file, sha) {
  try {
    const h = crypto.createHash('sha256');
    await new Promise((res, rej) => fs.createReadStream(file).on('data', c => h.update(c)).on('end', res).on('error', rej));
    return h.digest('hex') === sha;
  } catch (e) { return false; }
}

/**
 * Write bytes without overwriting anything.
 * Returns {path, existed}: existed=true when an identical file (same SHA-256) was already there.
 * collision: 'counter' -> name_2.jpg, name_3.jpg …   'hash' -> name_<sha8>.jpg (then counter)
 */
async function writeUnique(root, dir, name, data, opts) {
  opts = opts || {};
  if (!isInside(root, dir)) throw new Error('Đường dẫn đích nằm ngoài thư mục gốc — bị chặn');
  await fsp.mkdir(dir, { recursive: true });
  const [b, e] = splitExt(name);
  const ext = e ? '.' + e : '';
  const sha = opts.sha || crypto.createHash('sha256').update(data).digest('hex');
  const candidates = function* () {
    yield name;
    if (opts.collision === 'hash') yield b + '_' + sha.slice(0, 8) + ext;
    for (let n = 2; n < 100000; n++) yield b + (opts.collision === 'hash' ? '_' + sha.slice(0, 8) : '') + '_' + n + ext;
  };
  for (const cand of candidates()) {
    const file = path.join(dir, cand);
    if (!isInside(root, file)) throw new Error('Tên tệp không hợp lệ — bị chặn');
    let fh;
    try { fh = await fsp.open(file, 'wx'); }
    catch (err) {
      if (err.code === 'EEXIST') {
        if (opts.skipIdentical !== false) {
          const st = await fsp.stat(file).catch(() => null);
          if (st && st.size === data.length && await sameContent(file, sha)) return { path: file, existed: true };
        }
        continue;
      }
      throw err;
    }
    try { await fh.writeFile(data); } catch (err) { await fh.close().catch(() => {}); await fsp.unlink(file).catch(() => {}); throw err; }
    await fh.close();
    return { path: file, existed: false };
  }
  throw new Error('Không tìm được tên tệp trống');
}

module.exports = { sanitizeSegment, splitExt, stamp, nameFromUrl, fileName, structureSegments, targetDir, writeUnique, isInside, MAX_PATH };
