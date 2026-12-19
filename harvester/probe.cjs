// T17 Image Harvester — identify image files by their bytes (not by the URL) and read their pixel size.
// Formats: JPEG, PNG/APNG, GIF, WebP (VP8/VP8L/VP8X), AVIF/HEIF (ispe box), BMP, ICO, TIFF, SVG.
// Anything else (HTML error pages, scripts, archives…) is reported as invalid and never saved.
'use strict';

const EXT = { jpeg: 'jpg', png: 'png', gif: 'gif', webp: 'webp', avif: 'avif', heic: 'heic', bmp: 'bmp', ico: 'ico', tiff: 'tif', svg: 'svg' };
const MIME = { jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', heic: 'image/heic', bmp: 'image/bmp', ico: 'image/x-icon', tiff: 'image/tiff', svg: 'image/svg+xml' };

function jpegSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    if (marker === 0xff) { i++; continue; }
    const len = b.readUInt16BE(i + 2);
    if ((marker >= 0xc0 && marker <= 0xcf) && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
    }
    i += 2 + len;
  }
  return null;
}

function webpSize(b) {
  const chunk = b.toString('ascii', 12, 16);
  if (chunk === 'VP8 ' && b.length >= 30) return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L' && b.length >= 25) { const v = b.readUInt32LE(21); return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }; }
  if (chunk === 'VP8X' && b.length >= 30) return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  return null;
}

function isoBmffSize(b) {
  // find the 'ispe' property box anywhere in the first 64 KB
  const lim = Math.min(b.length - 12, 65536);
  for (let i = 4; i < lim; i++) {
    if (b[i] === 0x69 && b[i + 1] === 0x73 && b[i + 2] === 0x70 && b[i + 3] === 0x65) {
      return { width: b.readUInt32BE(i + 8), height: b.readUInt32BE(i + 12) };
    }
  }
  return null;
}

function tiffSize(b) {
  const le = b[0] === 0x49;
  const r16 = o => le ? b.readUInt16LE(o) : b.readUInt16BE(o), r32 = o => le ? b.readUInt32LE(o) : b.readUInt32BE(o);
  const ifd = r32(4);
  if (ifd + 2 > b.length) return null;
  const n = r16(ifd); let w = 0, h = 0;
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12; if (e + 12 > b.length) break;
    const tag = r16(e), type = r16(e + 2), val = type === 3 ? r16(e + 8) : r32(e + 8);
    if (tag === 256) w = val; else if (tag === 257) h = val;
  }
  return w && h ? { width: w, height: h } : null;
}

function svgLength(v) {
  if (!v) return 0;
  const m = /^\s*([\d.]+)\s*(px)?\s*$/i.exec(v);
  return m ? Math.round(parseFloat(m[1])) : 0;
}

function svgInfo(b) {
  const head = b.toString('utf8', 0, Math.min(b.length, 8192)).replace(/^\uFEFF/, '');
  if (!/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head)) return null;
  const tag = /<svg\b([^>]*)>/i.exec(head);
  const attrs = tag ? tag[1] : '';
  const get = n => { const m = new RegExp('\\b' + n + '\\s*=\\s*["\']([^"\']*)["\']', 'i').exec(attrs); return m ? m[1] : ''; };
  let width = svgLength(get('width')), height = svgLength(get('height'));
  const vb = get('viewBox').trim().split(/[\s,]+/).map(Number);
  if ((!width || !height) && vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
    if (width && !height) height = Math.round(width * vb[3] / vb[2]);
    else if (height && !width) width = Math.round(height * vb[2] / vb[3]);
    else { width = Math.round(vb[2]); height = Math.round(vb[3]); }
  }
  return { width, height };
}

/** probeImage(buffer) -> {type, ext, mime, width, height} or null when the bytes are not an image. */
function probeImage(b) {
  if (!b || b.length < 12) return null;
  let type = null, size = null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) { type = 'jpeg'; size = jpegSize(b); }
  else if (b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) { type = 'png'; if (b.length >= 24) size = { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }; }
  else if (b.toString('ascii', 0, 6) === 'GIF87a' || b.toString('ascii', 0, 6) === 'GIF89a') { type = 'gif'; size = { width: b.readUInt16LE(6), height: b.readUInt16LE(8) }; }
  else if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') { type = 'webp'; size = webpSize(b); }
  else if (b.toString('ascii', 4, 8) === 'ftyp') {
    const brand = b.toString('ascii', 8, 12), brands = b.toString('ascii', 8, Math.min(64, b.length));
    if (/avif|avis/.test(brand) || /avif|avis/.test(brands)) type = 'avif';
    else if (/heic|heix|hevc|mif1|msf1/.test(brands)) type = 'heic';
    if (type) size = isoBmffSize(b);
  }
  else if (b[0] === 0x42 && b[1] === 0x4d && b.length >= 26) { type = 'bmp'; size = { width: Math.abs(b.readInt32LE(18)), height: Math.abs(b.readInt32LE(22)) }; }
  else if (b.readUInt32BE(0) === 0x00000100 && b.readUInt16LE(4) > 0) { type = 'ico'; size = { width: b[6] || 256, height: b[7] || 256 }; }
  else if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 0x2a)) { type = 'tiff'; size = tiffSize(b); }
  else { const s = svgInfo(b); if (s) { type = 'svg'; size = s; } }
  if (!type) return null;
  return { type, ext: EXT[type], mime: MIME[type], width: size ? size.width || 0 : 0, height: size ? size.height || 0 : 0 };
}

module.exports = { probeImage, EXT, MIME };
