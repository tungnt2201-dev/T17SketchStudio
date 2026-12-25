// .t17model pack format: a ZIP with manifest.json at the root and payload under files/.
// Validation never trusts the pack: schema, ids, versions, platform, runtime API, permissions,
// file names, extensions, sizes and SHA-256 are all checked before anything is installed.
'use strict';
const crypto = require('node:crypto');
const { readZip, writeZip, safeEntryName, PackError } = require('./zip.cjs');
const catalog = require('./catalog.cjs');

const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const DATA_EXT = /\.(task|tflite|onnx|traineddata|bin|json|txt|md)$/i;
const CODE_EXT = /\.(js|cjs|mjs|wasm|node|dll|dylib)$|\.so(\.\d+)*$/i; // native libraries count as code: only catalog-pinned
const LICENSE_NAMES = /^(LICENSE|LICENSE-[\w-]+|NOTICE|COPYING)$/;
const PERMISSIONS = new Set(['local-image-processing']);
const KNOWN_TYPES = new Set(['runtime', 'face-landmarks', 'ocr', 'ocr-language', 'object-detection', 'hand-landmarks', 'pose-landmarks', 'segmentation', 'interactive-segmentation', 'scene-segmentation', 'animal-detection', 'animal-face', 'feet', 'handwriting-ocr', 'ocr-lexicon']);

function semver(v) { const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '')); return m ? [+m[1], +m[2], +m[3]] : null; }
function cmpVersion(a, b) { const x = semver(a), y = semver(b); if (!x || !y) return NaN; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; }
function satisfies(version, range) {
  if (!range) return true; const m = /^(>=|<=|>|<|=)?\s*(\d+\.\d+\.\d+)$/.exec(String(range).trim()); if (!m) return false;
  const c = cmpVersion(version, m[2]); switch (m[1] || '=') { case '>=': return c >= 0; case '<=': return c <= 0; case '>': return c > 0; case '<': return c < 0; default: return c === 0; }
}
function platformKey(platform = process.platform, arch = process.arch) { return ({ win32: 'win', darwin: 'mac', linux: 'linux' }[platform] || platform) + '-' + arch; }

// Digest over the sorted payload list: binds every file hash into one manifest-level checksum.
function contentDigest(files) { return sha256(Buffer.from(files.map(f => f.path + ':' + f.sha256 + ':' + f.size).sort().join('\n'), 'utf8')); }

function fail(code, msg) { throw new PackError(code, msg); }

// Validates a manifest object. ctx: {appVersion, platform}. Returns a normalised manifest.
function validateManifest(m, ctx = {}) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) fail('manifest', 'manifest.json không hợp lệ');
  if (m.schemaVersion !== catalog.SCHEMA_VERSION) fail('incompatible', 'Phiên bản schema ' + m.schemaVersion + ' không được hỗ trợ (cần ' + catalog.SCHEMA_VERSION + ')');
  if (!/^[a-z0-9][a-z0-9.-]{2,63}$/.test(m.id || '')) fail('manifest', 'ID module không hợp lệ');
  if (!semver(m.version)) fail('manifest', 'Phiên bản phải có dạng x.y.z');
  if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 80) fail('manifest', 'Tên module không hợp lệ');
  if (!KNOWN_TYPES.has(m.type)) fail('incompatible', 'Loại nhận diện chưa được hỗ trợ: ' + m.type);
  const rt = catalog.RUNTIMES[m.runtime]; if (!rt) fail('incompatible', 'Runtime không xác định: ' + m.runtime);
  if (!rt.api && m.type !== 'runtime') fail('incompatible', 'Runtime "' + m.runtime + '" chưa có trong phiên bản ứng dụng này');
  if (m.offline !== true) fail('incompatible', 'Module phải chạy offline (offline: true)');
  const plat = Array.isArray(m.platform) ? m.platform : [];
  const here = ctx.platform || platformKey();
  if (!plat.includes('any') && !plat.includes(here)) fail('incompatible', 'Module không hỗ trợ nền tảng ' + here + ' (chỉ ' + (plat.join(', ') || 'không rõ') + ')');
  const perms = Array.isArray(m.permissions) ? m.permissions : [];
  for (const p of perms) if (!PERMISSIONS.has(p)) fail('permission', 'Quyền không được phép: ' + p);
  const req = m.requires || {};
  if (req.app && ctx.appVersion && !satisfies(ctx.appVersion, req.app)) fail('incompatible', 'Cần ứng dụng ' + req.app + ' (đang chạy ' + ctx.appVersion + ')');
  if (req.runtimeApi && req.runtimeApi > rt.api) fail('incompatible', 'Cần runtime API ' + req.runtimeApi + ' (ứng dụng có ' + rt.api + ')');
  const deps = (Array.isArray(m.dependencies) ? m.dependencies : []).map(d => typeof d === 'string' ? { id: d } : d);
  for (const d of deps) if (!d || !/^[a-z0-9][a-z0-9.-]{2,63}$/.test(d.id || '') || d.id === m.id) fail('manifest', 'Phụ thuộc không hợp lệ');
  const list = (m.models || m.assets) ? [...(m.models || []), ...(m.assets || [])] : (Array.isArray(m.files) ? m.files : []);
  if (!Array.isArray(m.models || []) || !Array.isArray(m.assets || [])) fail('manifest', 'Danh sách tệp không hợp lệ');
  const seen = new Set();
  const files = list.map(f => {
    if (!f || typeof f !== 'object') fail('manifest', 'Mục tệp không hợp lệ');
    const p = safeEntryName(f.path);
    if (seen.has(p.toLowerCase())) fail('manifest', 'Tệp khai báo trùng: ' + p); seen.add(p.toLowerCase());
    if (!/^[0-9a-f]{64}$/.test(f.sha256 || '')) fail('manifest', 'Thiếu SHA-256 cho ' + p);
    if (!Number.isSafeInteger(f.size) || f.size < 0) fail('manifest', 'Kích thước không hợp lệ cho ' + p);
    const base = p.split('/').pop();
    if (CODE_EXT.test(base)) { if (!catalog.pinned.has(f.sha256)) fail('code', 'Gói chứa mã thực thi không nằm trong danh mục tin cậy: ' + p); }
    else if (!DATA_EXT.test(base) && !LICENSE_NAMES.test(base)) fail('filetype', 'Loại tệp không được phép trong model pack: ' + p);
    return { path: p, sha256: f.sha256, size: f.size, role: typeof f.role === 'string' ? f.role.slice(0, 32) : undefined };
  });
  if (m.sha256 && m.sha256 !== contentDigest(files)) fail('checksum', 'Checksum tổng của manifest không khớp');
  const lang = m.config && typeof m.config.language === 'string' ? m.config.language : undefined;
  if (m.type === 'ocr-language' && (!lang || !/^[a-z]{3}(_[a-z]+)?$/i.test(lang))) fail('manifest', 'Gói ngôn ngữ OCR cần config.language (mã 3 chữ)');
  return {
    schemaVersion: 1, id: m.id, name: m.name.trim(), version: m.version, type: m.type, kind: m.kind || (m.type === 'runtime' ? 'runtime' : m.type === 'ocr-language' ? 'data' : 'model'),
    runtime: m.runtime, platform: plat, offline: true, dependencies: deps.map(d => ({ id: d.id, version: d.version })), permissions: perms,
    license: String(m.license || ''), attribution: String(m.attribution || ''), developer: String(m.developer || ''), description: String(m.description || '').slice(0, 400),
    tier: m.tier === 'core' ? 'core' : 'optional', requires: req, config: m.config && typeof m.config === 'object' ? JSON.parse(JSON.stringify(m.config)) : undefined,
    files, sha256: contentDigest(files)
  };
}

// Trust level against the shipped catalog.
function trustOf(manifest, platform) {
  const c = catalog.get(manifest.id);
  if (!c) return { level: 'unverified', reason: 'Module bên thứ ba, không có trong danh mục T17' };
  const cf = filesFor(c, platform), pins = new Map(cf.map(f => [f.path, f.sha256]));
  const same = manifest.files.length === cf.length && manifest.files.every(f => pins.get(f.path) === f.sha256);
  if (same && manifest.version === c.version) return { level: 'catalog', reason: 'Khớp SHA-256 với danh mục T17 ' + c.version };
  if (manifest.version === c.version) return { level: 'tampered', reason: 'Cùng phiên bản ' + c.version + ' nhưng tệp khác danh mục tin cậy' };
  return { level: 'unverified', reason: 'Phiên bản ' + manifest.version + ' chưa có trong danh mục (danh mục: ' + c.version + ')' };
}

// Opens a pack buffer: returns {manifest, trust, files: Map(path->Buffer), license, attribution}.
function openPack(buf, ctx) {
  const zip = readZip(buf);
  const byName = new Map(zip.entries.map(e => [e.name, e]));
  const me = byName.get('manifest.json'); if (!me) fail('manifest', 'Gói thiếu manifest.json');
  if (me.usize > 256 * 1024) fail('limit', 'manifest.json quá lớn');
  let raw; try { raw = JSON.parse(zip.read(me).toString('utf8')); } catch (e) { fail('manifest', 'manifest.json không phải JSON hợp lệ'); }
  const manifest = validateManifest(raw, ctx);
  const allowed = new Set(['manifest.json', 'LICENSE.txt', 'ATTRIBUTION.txt', 'CHECKSUMS.sha256', 'METADATA.json', ...manifest.files.map(f => 'files/' + f.path)]);
  for (const e of zip.entries) if (!allowed.has(e.name)) fail('filetype', 'Tệp không được khai báo trong manifest: ' + e.name);
  const files = new Map();
  for (const f of manifest.files) {
    const e = byName.get('files/' + f.path); if (!e) fail('manifest', 'Thiếu tệp ' + f.path);
    if (e.usize !== f.size) fail('checksum', 'Kích thước sai: ' + f.path);
    const data = zip.read(e); const h = sha256(data);
    if (h !== f.sha256) fail('checksum', 'SHA-256 sai cho ' + f.path + ' (gói hỏng hoặc bị sửa đổi)');
    files.set(f.path, data);
  }
  const text = n => byName.has(n) ? zip.read(byName.get(n)).toString('utf8').slice(0, 2e6) : '';
  const trust = trustOf(manifest, ctx && ctx.platform);
  if (trust.level === 'tampered') fail('checksum', trust.reason);
  return { manifest, trust, files, license: text('LICENSE.txt'), attribution: text('ATTRIBUTION.txt') };
}

// Builds a pack (used by scripts/build-packs.cjs and tests).
function buildPack({ manifest, files, license = '', attribution = '' }) {
  const entries = files.map(f => ({ path: f.path, sha256: sha256(f.data), size: f.data.length, role: f.role }));
  const isModel = p => /\.(task|tflite|onnx|traineddata|bin)$/i.test(p);
  const m = Object.assign({ schemaVersion: 1, offline: true, permissions: ['local-image-processing'], platform: ['win-x64', 'linux-x64', 'mac-arm64', 'mac-x64'] }, manifest,
    { models: entries.filter(e => isModel(e.path)), assets: entries.filter(e => !isModel(e.path)) });
  m.sha256 = contentDigest(entries);
  const zipFiles = [{ name: 'manifest.json', data: Buffer.from(JSON.stringify(m, null, 2)) }];
  if (license) zipFiles.push({ name: 'LICENSE.txt', data: Buffer.from(license) });
  if (attribution) zipFiles.push({ name: 'ATTRIBUTION.txt', data: Buffer.from(attribution) });
  zipFiles.push({ name: 'CHECKSUMS.sha256', data: Buffer.from(entries.map(e => e.sha256 + '  files/' + e.path).join('\n') + '\n') });
  for (const f of files) zipFiles.push({ name: 'files/' + f.path, data: f.data, store: /\.(wasm|tflite|task|traineddata|onnx|node|dll)$|\.so(\.\d+)*$/i.test(f.path) });
  return writeZip(zipFiles);
}

// Manifest for a catalog module (used when installing from the publisher's sources).
function catalogManifest(c, platform) {
  const isModel = p => /\.(task|tflite|onnx|traineddata|bin)$/i.test(p);
  const files = filesFor(c, platform).map(f => ({ path: f.path, sha256: f.sha256, size: f.size, role: f.role }));
  return {
    schemaVersion: 1, id: c.id, name: c.name, version: c.version, type: c.type, kind: c.kind, runtime: c.runtime,
    platform: c.platforms ? [platform || platformKey()] : ['any'], offline: true, models: files.filter(f => isModel(f.path)), assets: files.filter(f => !isModel(f.path)),
    dependencies: c.dependencies.slice(), permissions: ['local-image-processing'], license: c.license, developer: c.developer,
    description: c.description, tier: c.tier, config: c.config, attribution: c.name + ' — ' + c.developer + '. Nguồn: ' + [...new Set(c.files.map(f => f.source.origin || f.source.url).filter(Boolean))].join(', '),
    sha256: contentDigest(files)
  };
}

// Catalog files for one platform: a file with `platform` (e.g. a native library) only goes to that platform.
function filesFor(c, platform) { const here = platform || platformKey(); return c.files.filter(f => !f.platform || f.platform === here); }
function supports(c, platform) { return !c.platforms || c.platforms.includes(platform || platformKey()); }
module.exports = { filesFor, supports, validateManifest, openPack, buildPack, trustOf, catalogManifest, contentDigest, sha256, cmpVersion, satisfies, platformKey, DATA_EXT, CODE_EXT };
