// Pixel masks (segmentation / Animal Vision / Magic Select) in the Semantic Scene: compact encoding,
// sampling, polygons for Sketch Focus, untrusted-JSON safety and compositing with a raster mask.
const test = require('node:test'); const assert = require('node:assert/strict');
const R = require('../vision/raster-mask.js'); const S = require('../vision/semantic-scene.js'); const A = require('../vision/vision-apply.js');
const Mask = require('../focus-mask.js');

// a disc + a frame with a hole, on a 400×200 image
function scene(W, H) { const a = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (Math.hypot(x - .3 * W, y - .5 * H) < .15 * H * 2) a[y * W + x] = .95;
    if (x > .62 * W && x < .9 * W && y > .2 * H && y < .8 * H && !(x > .7 * W && x < .82 * W && y > .4 * H && y < .6 * H)) a[y * W + x] = .9; }
  return a; }
const iou = (a, b, th) => { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { const p = a[k] >= th, q = b[k] >= th; if (p && q) i++; if (p || q) u++; } return i / u; };

test('encode → decode keeps the shape (IoU > .97) and stays small', () => {
  const W = 400, H = 200, a = scene(W, H), m = R.fromAlpha(a, W, H);
  assert.equal(m.type, 'raster'); assert(m.w <= 256 && m.h <= 256); assert(m.data.length < 6000, 'compact: ' + m.data.length + ' chars');
  const back = R.sample(m, W, H); assert(iou(a, back, .5) > .97, 'IoU ' + iou(a, back, .5));
  assert(Math.abs(R.area(m) - m.coverage) < .02); assert(R.contains(m, .3, .5) && !R.contains(m, .76, .5) && !R.contains(m, .05, .05), 'hole stays empty');
  assert.equal(R.fromAlpha(new Float32Array(W * H), W, H), null, 'empty mask -> null');
  const bytes = Uint8Array.from([0, 1, 2, 3, 250, 251, 252]); assert.deepEqual(Array.from(R.b64dec(R.b64enc(bytes))), Array.from(bytes));
});

test('toPolygons gives editable outer contours that cover the mask', () => {
  const W = 400, H = 200, a = scene(W, H), m = R.fromAlpha(a, W, H), polys = R.toPolygons(m);
  assert.equal(polys.length, 2, 'disc + frame'); assert(polys.every(p => p.length >= 4 && p.length < 200));
  const ras = Mask.rasterize({ shapes: polys.map(points => ({ type: 'polygon', points })), inverted: false }, W, H);
  const solid = a.map((v, i) => { const x = i % W, y = (i / W) | 0; return (x > .7 * W && x < .82 * W && y > .4 * H && y < .6 * H) ? .9 : v; }); // holes are not kept
  assert(iou(solid, ras, .5) > .93, 'IoU ' + iou(solid, ras, .5));
});

test('scene: raster masks survive moves, JSON round-trip and reject junk', () => {
  const W = 400, H = 200, m = R.fromAlpha(scene(W, H), W, H), s = S.createScene({});
  const o = S.addObject(s, { kind: 'segment', label: 'hair', name: 'Tóc', bbox: m.box, mask: m, maskSource: 'segmentation' });
  S.updateObject(s, o.id, { bbox: { x: o.bbox.x + .05 } }); assert(Math.abs(o.mask.box.x - (m.box.x + .05)) < 1e-3, 'mask follows the box');
  const s2 = S.sanitize(JSON.parse(S.toJSON(s))), o2 = S.find(s2, o.id);
  assert.equal(o2.mask.type, 'raster'); assert.equal(o2.mask.data, o.mask.data); assert.equal(o2.kind, 'segment'); assert.equal(o2.maskSource, 'segmentation');
  assert.equal(S.shapesOf(o2).length, 2, 'Convert to Selection gives polygons');
  const big = S.sanitize({ schema: S.SCHEMA, version: 1, objects: [{ kind: 'segment', mask: { type: 'raster', box: { x: 0, y: 0, w: 1, h: 1 }, w: 5000, h: 1, data: 'AA' }, bbox: { x: 0, y: 0, w: 1, h: 1 } }] }).objects[0].mask;
  assert(big.w <= 1024, 'grid size is capped'); R.sample(big, 50, 50);
  for (const bad of [{ type: 'raster', box: null, w: 2, h: 2, data: 'AA' }, { type: 'raster', box: { x: 0, y: 0, w: 1, h: 1 }, w: 2, h: 2, data: '' }])
    assert.equal(S.sanitize({ schema: S.SCHEMA, version: 1, objects: [{ kind: 'segment', mask: bad, bbox: { x: 0, y: 0, w: 1, h: 1 } }] }).objects[0].mask, null);
  const junk = R.sanitize({ type: 'raster', box: { x: 0, y: 0, w: 1, h: 1 }, w: 4, h: 4, data: '<script>AAAA' }); assert(!/</.test(junk.data));
  R.sample(junk, 10, 10); // never throws on short / odd data
});

test('re-analysis keeps segments of other labels; compositing uses the pixel mask, not the box', () => {
  const W = 200, H = 100, s = S.createScene({}), run = { moduleId: 't17.segmentation', version: '1.0.0' };
  const mk = (label, a) => { const m = R.fromAlpha(a, W, H); return { kind: 'segment', label, bbox: m.box, mask: m, maskSource: 'segmentation' }; };
  const disc = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot(x - 100, y - 50) < 40) disc[y * W + x] = 1;
  S.mergeAnalysis(s, run, [mk('person', disc), mk('clothes', disc)]); assert.equal(s.objects.length, 2);
  S.rename(s, s.objects[0].id, 'Người (sửa)');
  const st = S.mergeAnalysis(s, run, [mk('person', disc), mk('clothes', disc)]); assert.equal(st.skipped, 1); assert.equal(s.objects.length, 2, 'the edited person does not hide the new clothes segment');
  const N = W * H * 4, styled = new Uint8ClampedArray(N), original = new Uint8ClampedArray(N).fill(200); for (let i = 3; i < N; i += 4) styled[i] = original[i] = 255;
  const p = s.objects.find(o => o.label === 'person'); S.updateObject(s, p.id, { protect: { enabled: true, mode: 'preserve', amount: 1 } });
  const out = A.composite({ styled, calm: null, original, w: W, h: H, scene: { objects: [p] }, settings: { textFeather: 0 } }).data;
  const px = (x, y) => out[(y * W + x) * 4];
  assert(px(100, 50) > 190, 'inside the disc: original'); assert(px(66, 18) < 10, 'inside the box but outside the disc: untouched');
});
