// Minimal, defensive ZIP reader/writer for .t17model packs (store + deflate only).
// Packs are untrusted input: every limit below is enforced before a byte is written to disk.
'use strict';
const zlib = require('node:zlib');

const LIMITS = Object.freeze({
  maxEntries: 64,             // a model pack has a handful of files
  maxEntryBytes: 512 * 2 ** 20,   // SenOCR-Vi vision tower is 426 MiB
  maxTotalBytes: 1280 * 2 ** 20,
  maxRatio: 120,              // deflate ratio above this on a >1 MiB entry = decompression bomb
  maxPathLength: 160,
  maxDepth: 8                 // native runtime keeps the npm layout (node_modules/x/bin/napi-v6/os/arch/file)
});

class PackError extends Error { constructor(code, message) { super(message); this.code = code; } }

const CRC_TABLE = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }

// Rejects anything that could escape the target folder or confuse Windows: absolute paths, drive
// letters, '..', backslashes, control characters, reserved device names, trailing dots/spaces.
function safeEntryName(name) {
  if (typeof name !== 'string' || !name.length) throw new PackError('path', 'Tên tệp rỗng trong gói');
  if (name.length > LIMITS.maxPathLength) throw new PackError('path', 'Đường dẫn quá dài: ' + name.slice(0, 40));
  if (/[\u0000-\u001f\\:*?"<>|]/.test(name)) throw new PackError('path', 'Ký tự không hợp lệ trong đường dẫn: ' + name);
  if (name.startsWith('/') || /^[a-zA-Z]:/.test(name)) throw new PackError('path', 'Đường dẫn tuyệt đối bị chặn: ' + name);
  const parts = name.split('/');
  if (parts.length > LIMITS.maxDepth) throw new PackError('path', 'Thư mục lồng quá sâu: ' + name);
  for (const p of parts) {
    if (!p || p === '.' || p === '..') throw new PackError('path', 'Đường dẫn thoát thư mục (ZIP Slip) bị chặn: ' + name);
    if (/[. ]$/.test(p) || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(p)) throw new PackError('path', 'Tên tệp không hợp lệ trên Windows: ' + name);
  }
  return parts.join('/');
}

function readZip(buf, limits = LIMITS) {
  if (!Buffer.isBuffer(buf)) throw new PackError('format', 'Dữ liệu gói không hợp lệ');
  // End of central directory: last 22..65557 bytes
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new PackError('format', 'Không phải tệp ZIP/.t17model hợp lệ');
  const count = buf.readUInt16LE(eocd + 10), cdSize = buf.readUInt32LE(eocd + 12), cdOff = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOff === 0xffffffff) throw new PackError('format', 'ZIP64 không được hỗ trợ');
  if (count > limits.maxEntries) throw new PackError('limit', 'Gói có quá nhiều tệp (' + count + ')');
  if (cdOff + cdSize > eocd) throw new PackError('format', 'Central directory hỏng');
  const entries = []; const seen = new Set(); let p = cdOff, total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new PackError('format', 'Central directory hỏng');
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const madeBy = buf.readUInt16LE(p + 4) >> 8, ext = buf.readUInt32LE(p + 38), local = buf.readUInt32LE(p + 42);
    const raw = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    p += 46 + nlen + xlen + clen;
    if (flags & 1) throw new PackError('format', 'Gói mã hóa không được hỗ trợ');
    if (raw.endsWith('/')) { safeEntryName(raw.slice(0, -1)); continue; } // directory record
    const mode = (ext >>> 16) & 0o170000;
    if (madeBy === 3 && mode && mode !== 0o100000) throw new PackError('symlink', 'Liên kết tượng trưng / tệp đặc biệt bị chặn: ' + raw);
    const name = safeEntryName(raw);
    const key = name.toLowerCase();
    if (seen.has(key)) throw new PackError('path', 'Tệp trùng tên trong gói: ' + name);
    seen.add(key);
    if (method !== 0 && method !== 8) throw new PackError('format', 'Phương thức nén không hỗ trợ: ' + method);
    if (usize > limits.maxEntryBytes) throw new PackError('limit', 'Tệp quá lớn trong gói: ' + name);
    total += usize; if (total > limits.maxTotalBytes) throw new PackError('limit', 'Tổng dung lượng giải nén vượt giới hạn');
    if (method === 8 && usize > 2 ** 20 && usize / Math.max(1, csize) > limits.maxRatio) throw new PackError('bomb', 'Tỷ lệ nén bất thường (nghi decompression bomb): ' + name);
    if (method === 0 && csize !== usize) throw new PackError('format', 'Kích thước không khớp: ' + name);
    entries.push({ name, method, crc, csize, usize, local });
  }
  return {
    entries,
    read(entry) {
      const l = entry.local;
      if (l + 30 > buf.length || buf.readUInt32LE(l) !== 0x04034b50) throw new PackError('format', 'Local header hỏng: ' + entry.name);
      const start = l + 30 + buf.readUInt16LE(l + 26) + buf.readUInt16LE(l + 28);
      if (start + entry.csize > buf.length) throw new PackError('format', 'Tệp bị cắt cụt: ' + entry.name);
      const data = buf.subarray(start, start + entry.csize);
      let out;
      if (entry.method === 0) out = Buffer.from(data);
      else {
        try { out = zlib.inflateRawSync(data, { maxOutputLength: entry.usize + 1 }); }
        catch (e) { throw new PackError('bomb', 'Giải nén vượt kích thước khai báo: ' + entry.name); }
      }
      if (out.length !== entry.usize) throw new PackError('format', 'Kích thước giải nén không khớp: ' + entry.name);
      if (crc32(out) !== entry.crc) throw new PackError('crc', 'CRC sai: ' + entry.name);
      return out;
    }
  };
}

// Writer used by the pack builder and tests. files: [{name, data(Buffer), store?:bool}]
function writeZip(files) {
  const locals = [], centrals = []; let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8'), data = f.data, crc = crc32(data);
    const deflate = !f.store && data.length > 64;
    const body = deflate ? zlib.deflateRawSync(data, { level: 9 }) : data;
    const method = deflate && body.length < data.length ? 8 : 0, payload = method ? body : data;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(payload.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, payload);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(f.unixMode ? (3 << 8) | 20 : 20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(payload.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(((f.unixMode || 0) << 16) >>> 0, 38); ch.writeUInt32LE(off, 42);
    centrals.push(ch, name);
    off += 30 + name.length + payload.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

// Minimal ustar reader for npm tarballs (.tgz): returns the requested members only.
function readTarGz(buf, wanted, maxBytes = 300 * 2 ** 20) {
  const tar = zlib.gunzipSync(buf, { maxOutputLength: maxBytes });
  const out = new Map(); let p = 0;
  while (p + 512 <= tar.length) {
    const h = tar.subarray(p, p + 512); if (h.every(b => b === 0)) break;
    const str = (a, b) => h.subarray(a, b).toString('utf8').replace(/\0.*$/s, '');
    const name = (str(345, 500) ? str(345, 500) + '/' : '') + str(0, 100), size = parseInt(str(124, 136).trim() || '0', 8), type = String.fromCharCode(h[156] || 48);
    p += 512;
    if ((type === '0' || type === '\0') && wanted.has(name)) out.set(name, Buffer.from(tar.subarray(p, p + size)));
    p += Math.ceil(size / 512) * 512;
  }
  return out;
}

module.exports = { readZip, writeZip, readTarGz, safeEntryName, crc32, LIMITS, PackError };
