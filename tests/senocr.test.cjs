// SenOCR-Vi (third OCR engine, optional native pack): recogniser logic with a fake session, the native
// runtime / split-file catalog entries, and the installer's platform filter and part-by-part SHA-256 checks.
// The real model (.cache/senocr-onnx, ~0.9 GB) is exercised by scripts/ocr-bench.cjs and scripts/ocr-smoke.cjs.
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const Sen = require('../vision/senocr.js');
const P = require('../electron/vision/pack.cjs'); const catalog = require('../electron/vision/catalog.cjs');
const { VisionManager } = require('../electron/vision/manager.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 't17s-'));

// tiny vocabulary: 0 pad, 1 bos, 2 eos, 3.. pieces
const meta = { format: 't17.senocr/1', pre: [1], post: [4], image_token: 5, eos: 2, hidden: 4, patch: 14, merge: 2, min_pixels: 28 * 28, max_pixels: 28 * 28 * 16,
  special: [0, 1, 2, 4, 5], pieces: ['<pad>', '<s>', '</s>', '▁Đây', '<x>', '<img>', '▁là', '<0xC4>', '<0x91>', '▁bản', '\n', '▁viết'] };
function fakeSession(script) { // emits the scripted ids, then EOS
  let s = 0; const V = meta.pieces.length;
  return {
    async vision(data, n) { return { data: new Float32Array(n / 4 * meta.hidden), n: n / 4 }; },
    async embed(ids) { return new Float32Array(ids.length * meta.hidden); },
    async step() { const id = s < script.length ? script[s] : meta.eos; s++; const L = new Float32Array(V); L[id] = 10; return { logits: L, past: {} }; },
    release() {}
  };
}
const img = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) });

test('senocr: smart resize keeps multiples of 28 inside the pixel budget', () => {
  for (const [h, w] of [[40, 600], [1000, 1000], [10, 10], [3000, 200]]) {
    const [H, W] = Sen.smartResize(h, w, 28, 112896, 1003520);
    assert.equal(H % 28, 0); assert.equal(W % 28, 0); assert(H * W <= 1003520 && H * W >= 112896 * .9, h + 'x' + w + ' -> ' + H + 'x' + W);
  }
  const pr = Sen.prepare(img(60, 30), meta);
  assert.equal(pr.patches, pr.gh * pr.gw); assert.equal(pr.data.length, pr.patches * 3 * 14 * 14);
  assert(Math.abs(pr.data[0] - 1) < 1e-6, 'white -> (1 - .5) / .5 = 1');
});

test('senocr: detokeniser joins ▁ words, UTF-8 byte pieces and drops special tokens', () => {
  assert.equal(Sen.detok([1, 3, 6, 7, 8, 4, 2], meta), ' Đây làđ');
  assert.equal(Sen.detok([9, 10, 11], meta).trim(), 'bản\n viết');
});

test('senocr: greedy decoding stops at EOS, guards runaway repetition, engine splits lines', async () => {
  const r = await Sen.recognize(img(120, 30), fakeSession([3, 6, 9]), meta);
  assert.equal(r.text.trim(), 'Đây là bản'); assert.equal(r.ids.length, 3); assert(r.conf > .99);
  const loop = []; for (let i = 0; i < 100; i++) loop.push(3, 6, 9, 11);
  const r2 = await Sen.recognize(img(120, 30), fakeSession(loop), meta, { maxTokens: 160 });
  assert(r2.ids.length < 100, 'stopped early: ' + r2.ids.length);
  const e = Sen.engine(fakeSession([3, 6, 10, 9, 11]), meta);
  const out = await e.recognize(img(200, 60));
  assert.deepEqual(out.lines.map(l => l.text), ['Đây là', 'bản viết']);
  assert.equal(out.lines[1].bbox.y0, 30); assert.equal(out.lines[0].words.length, 2);
});

test('catalog: SenOCR-Vi pack = split model files + native runtime, every code file pinned per platform', () => {
  const vl = catalog.get('t17.handwriting-vl'), rt = catalog.get('t17.runtime.onnx-native');
  assert.equal(vl.runtime, 'onnx-native'); assert.deepEqual(vl.dependencies, ['t17.runtime.onnx-native']); assert.equal(vl.license, 'Apache-2.0');
  for (const f of vl.files) {
    if (!f.source.parts) continue;
    assert.equal(f.source.parts.reduce((s, p) => s + p.size, 0), f.size, f.path);
    for (const p of f.source.parts) { assert(p.size <= 95e6, 'part < GitHub 100 MB limit'); assert.match(p.sha256, /^[0-9a-f]{64}$/); assert(catalog.ALLOWED_HOSTS.includes(new URL(p.url).hostname)); }
  }
  for (const pl of ['win-x64', 'linux-x64']) {
    const fs_ = P.filesFor(rt, pl), nat = fs_.filter(f => /\.(node|dll)$|\.so(\.\d+)*$/.test(f.path));
    assert(nat.length >= 2, pl); assert(nat.every(f => f.platform === pl && f.sha256 && f.source.member));
    assert(fs_.some(f => f.path === 'node_modules/onnxruntime-node/dist/index.js'));
  }
  assert(!P.supports(rt, 'mac-arm64')); assert(P.CODE_EXT.test('a/onnxruntime.dll') && P.CODE_EXT.test('libonnxruntime.so.1') && P.CODE_EXT.test('b.node'));
  const m = P.validateManifest(P.catalogManifest(rt, 'win-x64'), { appVersion: '0.13.0', platform: 'win-x64' });
  assert.deepEqual(m.platform, ['win-x64']); assert(!m.files.some(f => /linux/.test(f.path)));
  assert.throws(() => P.validateManifest(P.catalogManifest(rt, 'win-x64'), { appVersion: '0.13.0', platform: 'linux-x64' }), e => e.code === 'incompatible');
});

// a catalog-shaped module whose model file is split in 3 parts, plus one native file per platform
function splitModule() {
  const whole = Buffer.from(Array.from({ length: 2500 }, (_, i) => i * 7 & 255)), parts = [whole.subarray(0, 1000), whole.subarray(1000, 2000), whole.subarray(2000)];
  const winLib = Buffer.from('win native'), linLib = Buffer.from('linux native');
  const url = n => 'https://raw.githubusercontent.com/x/y/abc/t/' + n;
  const c = { id: 't17.test-split', name: 'Split test', version: '1.0.0', type: 'handwriting-ocr', kind: 'model', runtime: 'onnx-native', tier: 'optional', status: 'available', developer: 'test', license: 'Apache-2.0',
    dependencies: [], platforms: ['win-x64', 'linux-x64'], files: [
      { path: 'model.onnx', role: 'model', size: whole.length, sha256: P.sha256(whole), source: { parts: parts.map((b, i) => ({ url: url('model.onnx.part0' + i), size: b.length, sha256: P.sha256(b) })) } },
      { path: 'lib/x-win.bin', platform: 'win-x64', size: winLib.length, sha256: P.sha256(winLib), source: { url: url('x-win.bin') } },
      { path: 'lib/x-linux.bin', platform: 'linux-x64', size: linLib.length, sha256: P.sha256(linLib), source: { url: url('x-linux.bin') } }] };
  const served = new Map(parts.map((b, i) => [url('model.onnx.part0' + i), b])); served.set(url('x-win.bin'), winLib); served.set(url('x-linux.bin'), linLib);
  return { c, whole, served };
}

test('installer: split files are fetched part by part, each part SHA-checked, only this platform\'s natives', async () => {
  const { c, whole, served } = splitModule(); const asked = [];
  const m = new VisionManager({ root: tmp(), appVersion: '0.13.0', platform: 'win-x64', fetchBytes: async (u, o) => { asked.push(u); const b = served.get(u); assert(b.length <= o.maxBytes); return b; } });
  const res = await m.downloadOne(c);
  assert(res); const rec = m.installed('t17.test-split'); assert(rec);
  const dir = path.join(m.modDir(rec), 'files');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'model.onnx')), whole);
  assert(fs.existsSync(path.join(dir, 'lib', 'x-win.bin'))); assert(!fs.existsSync(path.join(dir, 'lib', 'x-linux.bin')));
  assert.equal(asked.filter(u => /part/.test(u)).length, 3); assert(!asked.some(u => /x-linux/.test(u)));
  // one tampered part: nothing is installed
  const bad = splitModule(); const k = [...bad.served.keys()][1]; bad.served.set(k, Buffer.alloc(bad.served.get(k).length, 9));
  const m2 = new VisionManager({ root: tmp(), appVersion: '0.13.0', platform: 'linux-x64', fetchBytes: async u => bad.served.get(u) });
  await assert.rejects(m2.downloadOne(bad.c), e => e.code === 'checksum' && /phần 2/.test(e.message));
  assert.equal(m2.installed('t17.test-split'), null);
  // a platform the pack does not support
  const m3 = new VisionManager({ root: tmp(), appVersion: '0.13.0', platform: 'mac-arm64', fetchBytes: async () => { throw new Error('no fetch expected'); } });
  await assert.rejects(m3.downloadOne(c), e => e.code === 'incompatible');
});

test('installer: a native library that the catalog does not pin is refused', () => {
  const lib = Buffer.from('MZ fake');
  const pk = P.buildPack({ manifest: { id: 'thirdparty.native', name: 'x', version: '1.0.0', type: 'handwriting-ocr', runtime: 'onnx-native', license: 'MIT' }, files: [{ path: 'x.dll', data: lib }], license: 'MIT' });
  const m = new VisionManager({ root: tmp(), appVersion: '0.13.0', platform: 'win-x64' });
  assert.throws(() => m.installPack(pk, { allowUnverified: true }), e => e.code === 'code' || e.code === 'filetype');
});
