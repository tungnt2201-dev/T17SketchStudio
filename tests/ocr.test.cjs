// OCR upgrade (v0.10): Vietnamese clean-up, line finder, VietOCR line recogniser (fake + real model when built),
// OCR document / review rules, catalog entries of the optional packs.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const root = path.join(__dirname, '..');
const Vi = require('../vision/vi-text.js'), Prep = require('../vision/ocr-prep.js'), Pipe = require('../vision/ocr-pipeline.js');
const Viet = require('../vision/vietocr.js'), Doc = require('../scan/ocr-doc.js');

test('vi-text: valid syllables, abbreviations and numbers with units are never changed', () => {
  for (const t of ['Khoan rút lõi tường 30cm = 01', 'muống mướt Tràng tiền', 'HNI kính nhờ TCT VTS', 'Cáp DU = 950m', 'Cắt đường làm mới 85m', 'thuở'])
    assert.strictEqual(Vi.correctLine(t).text, t);
});
test('vi-text: impossible syllables are repaired (lost horn, wrong tone on a stop final, letters in numbers)', () => {
  assert.strictEqual(Vi.correctLine('đuờng làm mới').text, 'đường làm mới');
  assert.strictEqual(Vi.correctLine('nguời Viẹt').text, 'người Việt');
  assert.strictEqual(Vi.correctLine('ODF 12 = O1').text, 'ODF 12 = 01');
  const r = Vi.correctLine('nuớc'); assert.strictEqual(r.text, 'nước'); assert.deepStrictEqual(r.changes, [{ from: 'nuớc', to: 'nước', index: 0 }]);
  assert.strictEqual(Vi.nfc('Vie\u0302\u0323t'), 'Việt');
});

// synthetic page: dark blocks as "letters" on 3 rows, plus a long ruled line (graphic)
function page() {
  const W = 600, H = 300, d = new Uint8ClampedArray(W * H * 4).fill(255);
  const box = (x0, y0, w, h) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = 20; } };
  for (const y of [40, 120, 200]) for (let x = 30; x < 420; x += 26) box(x, y, 16, 24);
  box(10, 280, 580, 2);
  return { width: W, height: H, data: d };
}
test('ocr-prep: finds one band per text row and keeps graphics out of the lines', () => {
  const seg = Prep.segment(page());
  assert.strictEqual(seg.lines.length, 3);
  assert.ok(seg.lines[0].y0 < seg.lines[1].y0 && seg.lines[1].y0 < seg.lines[2].y0);
  const li = Prep.lineImage(seg, seg.lines[1], { target: 40 });
  assert.ok(li.height > 30 && li.width > li.height * 5);
});
function canvas(W, H) { const d = new Uint8ClampedArray(W * H * 4).fill(255); return { width: W, height: H, data: d, box(x0, y0, w, h) { for (let y = Math.round(y0); y < Math.round(y0) + h; y++) for (let x = x0; x < x0 + w; x++) { const i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = 20; } } }; }
test('ocr-prep: two columns are read column by column; a vertical label and tilted rows are found', () => {
  const c = canvas(900, 420);
  for (const y of [40, 100, 160, 220]) { for (let x = 30; x < 300; x += 26) c.box(x, y, 16, 24); for (let x = 520; x < 860; x += 26) c.box(x, y + 12, 16, 24); }
  for (let y = 60; y < 200; y += 24) c.box(400, y, 22, 14); // letters of a label written downwards (rotated 90°)
  for (let x = 30; x < 400; x += 26) c.box(x, 330 + (x - 30) * .05, 16, 24); // one row tilted ~3°
  for (let x = 30; x < 400; x += 26) c.box(x, 372 + (x - 30) * .05, 16, 24);
  const seg = Prep.segment(c);
  assert.ok(seg.columns.length >= 2, 'columns found: ' + JSON.stringify(seg.columns));
  const right = seg.lines.filter(l => l.x0 > 500), left = seg.lines.filter(l => l.x1 < 320 && l.y1 < 260);
  assert.strictEqual(right.length, 4); assert.strictEqual(left.length, 4);
  const order = seg.lines.map(l => l.x0 > 500 ? 'R' : 'L').join('');
  assert.ok(/^L+R+$/.test(order.replace(/L+$/, m => m)) || order.indexOf('R') > order.indexOf('L'), 'left column first: ' + order);
  const v = seg.lines.filter(l => l.rot === 90); assert.strictEqual(v.length, 1); assert.ok(v[0].y1 - v[0].y0 > 100);
  const tilted = seg.lines.filter(l => l.y0 > 300); assert.strictEqual(tilted.length, 2, 'tilted rows stay two lines');
  const li = Prep.lineImage(seg, tilted[0], { target: 40 }); if (tilted[0].tilt) assert.ok(li.leveled && li.height < 90, 'tilted line image levelled: ' + li.height);
});
test('pipeline: lines layout calls the engine once per line, reports progress and honours cancel', async () => {
  const seen = [], eng = { async recognize(im) { return { lines: [{ text: 'nguời', conf: .9, bbox: { x0: 0, y0: 0, x1: im.width, y1: im.height }, words: [{ text: 'nguời', conf: .9, bbox: { x0: 0, y0: 0, x1: im.width, y1: im.height } }] }] }; } };
  const r = await Pipe.recognizePage(page(), eng, { layout: 'lines', languages: ['vie'], onLine: (i, n) => seen.push(i + '/' + n) });
  assert.deepStrictEqual(seen, ['0/3', '1/3', '2/3']);
  assert.strictEqual(r.detections.length, 3); assert.strictEqual(r.detections[0].text, 'người'); assert.strictEqual(r.detections[0].raw, 'nguời');
  let n = 0; const c = await Pipe.recognizePage(page(), eng, { layout: 'lines', cancelled: () => n++ >= 1 });
  assert.strictEqual(c.detections.length, 1);
});

test('vietocr: input width rule, long lines cut at blank columns, greedy decode with confidences', async () => {
  const v = { chars: 'abc ', height: 32, min_w: 32, max_w: 512, offset: 4, eos: 2, sos: 1 };
  assert.strictEqual(Viet.inputWidth(100, 32, v), 100); assert.strictEqual(Viet.inputWidth(10, 32, v), 32); assert.strictEqual(Viet.inputWidth(5000, 32, v), 512);
  const W = 1400, H = 40, g = new Float32Array(W * H).fill(255);
  for (let x = 0; x < W; x++) if (x % 100 < 80) for (let y = 10; y < 30; y++) g[y * W + x] = 0; // ink blocks with 20 px gaps
  const parts = Viet.pieces(g, W, H, v);
  assert.ok(parts.length >= 3, 'cut into pieces');
  for (const [a, b] of parts) { assert.ok(b - a <= 512 * H / 32); if (a) assert.ok(g[20 * W + a] === 255, 'cut on a blank column'); }
  // fake session: emits "ab" then eos
  const seqs = []; const sess = { async encode(d, w) { return { w }; }, async step(seq) { seqs.push(seq.length); const p = new Float32Array(8); const k = [4, 5, 2][seq.length - 1]; p[k] = .9; p[0] = .05; return p; } };
  const r = await Viet.decode(sess, {}, v); assert.deepStrictEqual(r.chars, ['a', 'b']); assert.deepStrictEqual(r.probs.map(p => +p.toFixed(2)), [.9, .9]);
  const img = { width: 120, height: 40, data: new Uint8ClampedArray(120 * 40 * 4).fill(255) };
  assert.deepStrictEqual((await Viet.engine(sess, v).recognize(img)).lines, [], 'a blank strip reads as nothing (no invented words)');
  for (let y = 12; y < 28; y++) for (let x = 20; x < 100; x++) if (x % 10 < 6) { const i = (y * 120 + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 0; }
  assert.deepStrictEqual(Viet.pieces(Uint8Array.from({ length: 120 * 40 }, (_, k) => img.data[k * 4]), 120, 40, v), [[10, 106]], 'blank margins trimmed');
  const out = await Viet.engine(sess, v).recognize(img);
  assert.strictEqual(out.lines[0].text, 'ab'); assert.strictEqual(out.lines[0].words.length, 1); assert.ok(out.lines[0].words[0].bbox.x1 <= 120);
});
test('vietocr: runaway repetition is cut', async () => {
  const v = { chars: 'abcd', offset: 4, eos: 2, sos: 1, max_steps: 60 };
  const sess = { async step(seq) { const p = new Float32Array(8); p[4 + (seq.length - 1) % 4] = .8; return p; } };
  const r = await Viet.decode(sess, {}, v); assert.ok(r.chars.length < 12, 'stopped after the loop was detected');
});

const det = (text, x, y, conf, extra) => Object.assign({ text, confidence: conf, bbox: { x, y, w: .5, h: .05 }, words: text.split(' ').map((t, i) => ({ text: t, conf, bbox: { x: x + i * .1, y, w: .09, h: .05 } })) }, extra);
test('ocr-doc: standard record, low-confidence flags, edits and confirmations', () => {
  const d = Doc.fromDetections([det('Cáp DU = 950m', .1, .1, .95), det('Khoan vượt lối', .1, .2, .41, { raw: 'Khoan vuợt lối', changes: [{ from: 'vuợt', to: 'vượt' }] })], { engine: 'vietocr', version: '1.0.0', sig: 'g1' });
  assert.strictEqual(d.schema, 't17.ocr/1'); assert.strictEqual(d.engine.module, 't17.handwriting-vi');
  assert.strictEqual(d.review.low, 1); assert.ok(Doc.isLow(d, d.lines[1]));
  Doc.edit(d, 1, 'Khoan rút lõi'); assert.strictEqual(d.lines[1].status, 'edited'); assert.strictEqual(d.review.low, 0);
  Doc.confirm(d, 0); assert.strictEqual(d.lines[0].status, 'confirmed');
  assert.strictEqual(Doc.toText(d), 'Cáp DU = 950m\nKhoan rút lõi');
  const j = JSON.parse(Doc.toJSON(d, { image: 'a.png' })); assert.strictEqual(j.lines[1].status, 'edited'); assert.strictEqual(j.source.image, 'a.png'); assert.ok(j.exportedAt);
  const e = Doc.fromDetections([det('nuớc', 0, 0, .9, { raw: 'nuoc' })], { engine: 'tesseract' }); Doc.revert(e, 0); assert.strictEqual(e.lines[0].text, 'nuoc'); assert.strictEqual(e.lines[0].status, 'edited');
});
test('ocr-doc: re-running keeps what the user edited or confirmed; other engine is attached, never merged', () => {
  const a = Doc.fromDetections([det('Cáp DU = 950m', .1, .1, .9), det('Khoan vượt lối', .1, .2, .5), det('ODF = 02', .1, .3, .9)], { engine: 'tesseract', sig: 'g1' });
  Doc.edit(a, 1, 'Khoan rút lõi tường'); Doc.confirm(a, 2);
  const b = Doc.fromDetections([det('Cap DU = 95Om', .11, .1, .7), det('Khoan vuot loi', .1, .205, .6)], { engine: 'vietocr', sig: 'g1' });
  const c = Doc.carryOver(b, a); assert.deepStrictEqual(c, { kept: 1, orphans: 1 });
  assert.strictEqual(b.lines[1].text, 'Khoan rút lõi tường'); assert.strictEqual(b.lines[1].status, 'edited');
  assert.strictEqual(b.lines[0].text, 'Cap DU = 95Om', 'unreviewed line takes the new reading');
  assert.ok(b.lines.some(l => l.orphan && l.text === 'ODF = 02'));
  assert.deepStrictEqual(Doc.carryOver(Doc.fromDetections([], { sig: 'other' }), a), { kept: 0, orphans: 0 }, 'page geometry changed: nothing carried');
  const t = Doc.fromDetections([det('Cáp DU = 950m', .1, .1, .9)], { engine: 'tesseract', sig: 'g1' });
  assert.strictEqual(Doc.attachAlt(t, Doc.fromDetections([det('Cáp DU = 960m', .1, .1, .8)], { engine: 'vietocr', sig: 'g1' })), 1);
  assert.strictEqual(t.lines[0].text, 'Cáp DU = 950m'); assert.strictEqual(t.lines[0].alt[0].text, 'Cáp DU = 960m');
  Doc.useAlt(t, 0, 0); assert.strictEqual(t.lines[0].text, 'Cáp DU = 960m'); assert.strictEqual(t.lines[0].status, 'edited');
  assert.strictEqual(Doc.toText(b, { onlyReviewed: true }), 'Khoan rút lõi tường\nODF = 02');
});

test('catalog: ONNX runtime, handwriting model and word list are pinned, optional, and the model is file-only', () => {
  const cat = require('../electron/vision/catalog.cjs');
  const rt = cat.get('t17.runtime.onnx'), hw = cat.get('t17.handwriting-vi'), lx = cat.get('t17.ocr-lexicon.vie');
  for (const m of [rt, hw, lx]) { assert.strictEqual(m.tier, 'optional'); assert.strictEqual(m.status, 'available'); for (const f of m.files) assert.match(f.sha256, /^[0-9a-f]{64}$/); }
  assert.ok(rt.files.every(f => cat.pinned.has(f.sha256)), 'runtime code is pinned');
  assert.deepStrictEqual(hw.dependencies, ['t17.runtime.onnx']); assert.ok(!hw.localOnly); for (const f of hw.files) assert.ok(/^https:\/\/raw\.githubusercontent\.com\/tungnt2201-dev\/T17SketchStudio\/[0-9a-f]{40}\/handwriting-vi\//.test(f.source.url), f.path); assert.strictEqual(hw.task, 'handwriting');
  assert.strictEqual(cat.RUNTIMES.onnx.module, 't17.runtime.onnx');
  assert.ok(fs.existsSync(path.join(root, 'electron/vision/licenses', rt.licenseFile)));
  // the runtime files in node_modules are the pinned bytes
  for (const f of rt.files) { const p = path.join(root, 'node_modules/onnxruntime-web/dist', f.path); if (fs.existsSync(p)) assert.strictEqual(require('node:crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex'), f.sha256); }
});
test('manager: a file-only module explains where its pack is; handwriting downloads from the pinned repo copy; a local pack wins', async () => {
  const { VisionManager } = require('../electron/vision/manager.cjs'), cat = require('../electron/vision/catalog.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't17ocr-'));
  const m = new VisionManager({ root: dir, appVersion: '0.10.0', fetchBytes: async () => { throw new Error('no network in tests'); } });
  const fileOnly = Object.assign({}, cat.get('t17.handwriting-vi'), { files: cat.get('t17.handwriting-vi').files.map(f => Object.assign({}, f, { source: { local: f.source.local } })) });
  await assert.rejects(() => m.downloadOne(fileOnly), e => e.code === 'localonly' && /model-packs/.test(e.message));
  const built = path.join(root, '.cache/vietocr-onnx'), urls = [];
  if (fs.existsSync(built)) {
    const m3 = new VisionManager({ root: dir, appVersion: '0.10.0', fetchBytes: async u => { urls.push(u); return fs.readFileSync(path.join(built, path.basename(new URL(u).pathname))); } });
    await m3.downloadOne(cat.get('t17.handwriting-vi')); assert.ok(m3.installed('t17.handwriting-vi'));
    assert.strictEqual(urls.length, 3); for (const u of urls) assert.strictEqual(new URL(u).hostname, 'raw.githubusercontent.com');
  }
  const packs = path.join(root, '.cache/packs'), lexPack = path.join(packs, 't17.ocr-lexicon.vie-1.0.0.t17model');
  if (fs.existsSync(lexPack)) {
    const m2 = new VisionManager({ root: dir, appVersion: '0.10.0', findLocalPack: c => c.id === 't17.ocr-lexicon.vie' ? fs.readFileSync(lexPack) : null });
    const r = await m2.installFromCatalog('t17.ocr-lexicon.vie'); assert.strictEqual(r[0].from, 'local-pack');
    assert.ok(m2.installed('t17.ocr-lexicon.vie'));
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

// Real model (only when scripts/vietocr has been run: .cache/vietocr-onnx) on a rendered handwriting line.
const HW = path.join(root, '.cache/vietocr-onnx'), LINES = path.join(root, '.cache/bench/lines-syn-m');
test('vietocr: real model reads a synthetic handwritten Vietnamese line', { skip: !fs.existsSync(path.join(HW, 'vocab.json')) || !fs.existsSync(LINES) }, async () => {
  const PNG = require('./png.cjs'); const idx = JSON.parse(fs.readFileSync(path.join(LINES, 'index.json'), 'utf8'));
  const page = Object.keys(idx).find(p => /hand.*clean/.test(p)) || Object.keys(idx)[0];
  const gt = fs.readFileSync(path.join(root, '.cache/bench/samples', page.replace(/\.png$/, '.gt.txt')), 'utf8').split('\n')[0];
  const s = await require('../scripts/lib/vietocr-node.cjs').open(HW);
  const r = await Viet.recognizeLine(PNG.decode(fs.readFileSync(path.join(LINES, idx[page][0]))), s.sess, s.vocab);
  await s.close();
  const lev = (a, b) => { const p = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { let q = p[0]; p[0] = i; for (let j = 1; j <= b.length; j++) { const t = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, q + (a[i - 1] === b[j - 1] ? 0 : 1)); q = t; } } return p[b.length]; };
  assert.ok(lev(r.text, gt) / gt.length < .15, r.text + ' vs ' + gt); assert.ok(r.conf > .5);
});
test('ocr-doc: a Tesseract page it cannot read is flagged as likely handwriting', () => {
  const Doc = require('../scan/ocr-doc.js'), L = c => ({ text: 'x y', conf: c, bbox: { x: 0, y: 0, w: .1, h: .02 } });
  assert.strictEqual(Doc.handwritingLikely({ lines: [L(.9), L(.95), L(.85)], conf: .9 }), false);
  assert.strictEqual(Doc.handwritingLikely({ lines: [L(.79), L(.5), L(.45), L(.6)], conf: .62 }), true);
  assert.strictEqual(Doc.handwritingLikely({ lines: [L(.3)], conf: .3 }), false, 'one line is too little to say');
});
test('pipeline: an image that is one line of writing is read whole, not cut into pieces', async () => {
  const W = 900, H = 100, d = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let x = 20; x < 880; x += 30) for (let y = 30; y < 70; y++) for (let k = x; k < x + 12; k++) { const i = (y * W + k) * 4; d[i] = d[i + 1] = d[i + 2] = 30; }
  const calls = [], eng = { async recognize(im) { calls.push([im.width, im.height]); return { lines: [{ text: 'một dòng', conf: .9, bbox: { x0: 0, y0: 0, x1: im.width, y1: im.height }, words: [{ text: 'một', conf: .9, bbox: { x0: 0, y0: 0, x1: 400, y1: im.height } }, { text: 'dòng', conf: .9, bbox: { x0: 420, y0: 0, x1: im.width, y1: im.height } }] }] }; } };
  const r = await Pipe.recognizePage({ width: W, height: H, data: d }, eng, { layout: 'lines', languages: ['vie'] });
  assert.strictEqual(r.layout, 'strip'); assert.deepStrictEqual(calls, [[W, H]]); assert.strictEqual(r.detections.length, 1); assert.strictEqual(r.detections[0].text, 'một dòng');
  const p = await Pipe.recognizePage({ width: W, height: H, data: d }, eng, { layout: 'lines', strip: false }); assert.notStrictEqual(p.layout, 'strip');
});
