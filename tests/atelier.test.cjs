// T17 Art Atelier 2.0 — Semantic Policy Engine, Region Map and artist renderers (Van Gogh, Monet).
// Real rendering on synthetic scenes with known regions; no mocks.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const H = require('./helpers.cjs'), Mx = require('../scripts/lib/atelier-metrics.cjs');
const { F, ctx } = H.load(); const A = ctx.T17Atelier;
const ARTISTS = F.groups.find(g => g.id === 'artist').styles;

/* Portrait with a scene that matches its drawn face / eyes / mouth (as Face Landmarks + Face Details would give). */
const W = 320, Hh = 260, P = H.portrait(W, Hh);
const cx = W * .5 / W, cy = Hh * .42 / Hh, rx = .17, ry = .24;
const circle = (x, y, r, n = 16) => Array.from({ length: n }, (_, k) => [x + Math.cos(k / n * 2 * Math.PI) * r, y + Math.sin(k / n * 2 * Math.PI) * r * W / Hh]);
const eyeY = cy - ry * .05, eyeR = .035;
function faceScene(conf) {
  return { objects: [{ id: 'f1', kind: 'face', label: 'face', confidence: conf, bbox: { x: cx - rx, y: cy - ry, w: 2 * rx, h: 2 * ry }, maskSource: 'landmarks',
    mask: { type: 'polygon', points: circle(cx, cy, rx, 40).map(p => [p[0], cy + (p[1] - cy) * ry / rx * Hh / W]) },
    features: { leftEye: circle(cx - rx * .4, eyeY, eyeR), rightEye: circle(cx + rx * .4, eyeY, eyeR), lips: [[cx - rx * .4, cy + ry * .46], [cx + rx * .4, cy + ry * .46], [cx + rx * .4, cy + ry * .54], [cx - rx * .4, cy + ry * .54]] } }] };
}
const render = (id, at, extra) => F.renderImageData(P.img, id, Object.assign({}, extra || {}, at ? { atelier: at } : {}));
const maskOf = pred => { const m = new Float32Array(W * Hh); for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) m[y * W + x] = pred(x, y) ? 1 : 0; return m; };
const eyes = maskOf((x, y) => Math.hypot(x / W - (cx - rx * .4), (y / Hh - eyeY) * Hh / W) < eyeR * 1.3 || Math.hypot(x / W - (cx + rx * .4), (y / Hh - eyeY) * Hh / W) < eyeR * 1.3);
const face = maskOf((x, y) => ((x / W - cx) / rx) ** 2 + ((y / Hh - cy) / ry) ** 2 < .8);
const bg = maskOf((x, y) => x < W * .12 && y < Hh * .5);

test('policy: every artist has every class and key in 0..1; overrides are clamped and round-trip as JSON', () => {
  for (const a of Object.keys(A.ARTISTS)) {
    const p = A.policyOf(a); for (const c of A.CLASSES) for (const k of A.KEYS) { const v = p.classes[c][k]; assert(v >= 0 && v <= 1, a + '.' + c + '.' + k + '=' + v); }
    // protected parts keep more detail and get more structure protection than the background
    for (const c of ['eyes', 'lips', 'text']) { assert(p.classes[c].detail > p.classes.background.detail, a + ' ' + c); assert(p.classes[c].protect > p.classes.background.protect, a + ' ' + c); }
  }
  const p = A.policyOf('vangogh', { classes: { eyes: { detail: 3, protect: -1 }, nope: { detail: 1 } }, global: { swirl: .1 } });
  assert.equal(p.classes.eyes.detail, 1); assert.equal(p.classes.eyes.protect, 0); assert.equal(p.global.swirl, .1);
  const d = A.diffPolicy('vangogh', p), again = A.applyPolicy(A.policyOf('vangogh'), A.sanitizePolicy(JSON.stringify(Object.assign({ schema: 't17.atelier-policy' }, d))));
  for (const c of A.CLASSES) for (const k of A.KEYS) assert.equal(again.classes[c][k], p.classes[c][k], c + '.' + k);
  assert.throws(() => A.sanitizePolicy({ schema: 'something-else' }));
  const s = A.sanitizePolicy({ classes: { face: { detail: .9, evil: 'x' }, '__proto__': { detail: 1 } }, global: { detail: 'NaN' } });
  assert.deepEqual(Object.keys(s.classes.face), ['detail']); assert.deepEqual(s.global, {});
});

test('policy: weak detections fall back to the global policy; manual regions are trusted', () => {
  assert.equal(A.trust('face', .2), 0); assert.equal(A.trust('face', .95), 1); assert(A.trust('face', .62) > 0 && A.trust('face', .62) < 1);
  assert.equal(A.trust('face', null), 1);
  const pol = A.policyOf('vangogh'), mk = conf => A.buildRegionMap(faceScene(conf), null, W, Hh, pol);
  const strong = A.fields(pol, mk(.95), 'assisted', 1, W, Hh), weak = A.fields(pol, mk(.3), 'assisted', 1, W, Hh), classic = A.fields(pol, mk(.95), 'classic', 1, W, Hh), off = A.fields(pol, mk(.95), 'assisted', 0, W, Hh);
  const inEye = A.meanIn(strong.detail, eyes);
  assert(inEye > pol.global.detail + .4, 'eyes get fine detail: ' + inEye);
  for (const f of [weak, classic, off]) assert(Math.abs(A.meanIn(f.detail, eyes) - pol.global.detail) < 1e-6, 'fallback = global policy');
  assert(Math.abs(A.meanIn(strong.detail, bg) - pol.global.detail) < 1e-3, 'background keeps the global policy');
});

test('region map: faces, parts, text, hands, segments, animals; hidden objects and missing modules add nothing', () => {
  const sc = faceScene(.9);
  sc.objects.push({ id: 't', kind: 'text', confidence: .9, bbox: { x: .05, y: .85, w: .4, h: .08 }, words: [{ text: 'ABC', conf: .9, bbox: { x: .05, y: .85, w: .2, h: .08 } }] });
  const hand = Array.from({ length: 21 }, (_, i) => [.8 + (i % 5) * .02, .6 + Math.floor(i / 5) * .03]);
  sc.objects.push({ id: 'h', kind: 'hand', confidence: .9, bbox: { x: .78, y: .58, w: .12, h: .2 }, landmarks: hand });
  sc.objects.push({ id: 'o', kind: 'object', label: 'cat', confidence: .8, bbox: { x: .6, y: .1, w: .2, h: .2 } });
  sc.objects.push({ id: 'x', kind: 'object', label: 'cup', confidence: .9, bbox: { x: .1, y: .1, w: .1, h: .1 }, hidden: true });
  const map = A.buildRegionMap(sc, null, W, Hh, A.policyOf('monet'));
  for (const c of ['face', 'eyes', 'lips', 'text', 'hand', 'animal']) assert(map.present.includes(c), 'missing ' + c);
  assert(!map.present.includes('object'), 'hidden object ignored');
  const eyeL = map.layers.find(l => l.cls === 'eyes'); assert(A.meanIn(eyeL.alpha, eyes) > .5); assert(A.meanIn(eyeL.alpha, bg) < .01);
  assert(map.layers.find(l => l.cls === 'animal').weight < .7, 'box-only animal gets a reduced weight');
  assert(map.hints.some(h => h.kind === 'bone') && map.hints.some(h => h.kind === 'text'));
  assert.equal(A.buildRegionMap({ objects: [] }, null, W, Hh).layers.length, 0);
  assert.equal(A.buildRegionMap(null, null, W, Hh).layers.length, 0);
});

test('artists render real strokes, deterministic, the size of the input, not a colour filter', () => {
  for (const id of ARTISTS) {
    const a = render(id), b = render(id); assert.equal(a.width, W); assert.equal(a.data.length, P.img.data.length); assert.equal(H.meanAbsDiff(a, b), 0, id + ' deterministic');
    const s = H.stats(a); assert(s.std > 20, id + ' tonal range'); assert(Math.max(...s.hist) < .9, id + ' not flat');
    assert(H.meanAbsDiff(a, render(id, null, { seed: 42 })) > 1, id + ' seed changes the strokes');
    if (A.artists[id].medium === 'print') { // woodblock print: flat palette blocks + carved key-block lines instead of brush strokes
      const top = s.hist.slice().sort((x, y) => y - x).slice(0, 5).reduce((x, y) => x + y, 0);
      assert(top > .7, id + ' flat value blocks (' + top.toFixed(2) + ')'); assert(s.darkRatio > .02, id + ' key-block lines');
    } else assert(A.lastInfo.strokes > (A.artists[id].medium === 'ink' ? 10 : 200), id + ' paints individual strokes: ' + A.lastInfo.strokes); // xieyi: few bold strokes by design
    // a colour filter would keep local structure everywhere; strokes rebuild it (background texture differs from the photo)
    assert(Mx.diff(a, P.img, bg) > 3, id + ' repaints the background');
  }
});

test('Classic ignores the scene; Semantic Assisted without recognition results = Classic (safe fallback)', () => {
  for (const id of ARTISTS) {
    const classic = render(id, { mode: 'classic' }), classicScene = render(id, { mode: 'classic', scene: faceScene(.95) });
    assert.equal(H.meanAbsDiff(classic, classicScene), 0, id);
    assert.equal(H.meanAbsDiff(render(id, { mode: 'assisted', scene: { objects: [] } }), classic), 0, id + ' empty scene');
    assert.equal(H.meanAbsDiff(render(id, { mode: 'assisted', scene: faceScene(.2) }), classic), 0, id + ' weak face ignored');
  }
});

test('Semantic Assisted keeps eye / face structure measurably better than Classic, same preset and parameters', () => {
  for (const id of ARTISTS) {
    const classic = render(id, { mode: 'classic' }), sem = render(id, { mode: 'assisted', scene: faceScene(.95) });
    const sc = Mx.ssim(classic, P.img, eyes), ss = Mx.ssim(sem, P.img, eyes), gc = Mx.gradCorr(classic, P.img, face), gs = Mx.gradCorr(sem, P.img, face);
    const ec = Mx.gradCorr(classic, P.img, eyes), es = Mx.gradCorr(sem, P.img, eyes), msg = id + ' eyes SSIM ' + sc.toFixed(3) + '->' + ss.toFixed(3) + ', edge corr ' + ec.toFixed(3) + '->' + es.toFixed(3);
    // structure of the eyes: clearly better on at least one measure, and not worse on the other
    assert((ss > sc + .03 && es > ec - .03) || (es > ec + .05 && ss > sc - .03), msg);
    assert(gs > gc, id + ' face edge correlation ' + gc.toFixed(3) + ' -> ' + gs.toFixed(3));
    // far from the face the painting is the same style (not a different filter pasted in)
    assert(Mx.diff(classic, sem, bg) < Mx.diff(classic, sem, face), id + ' change is local to the regions');
  }
});

test('a per-region policy (JSON override) changes that region only', () => {
  const base = { mode: 'assisted', scene: faceScene(.95) };
  const a = render('vangogh', base), b = render('vangogh', Object.assign({}, base, { policy: { classes: { eyes: { protect: 0, detail: 0 }, face: { detail: 0, protect: 0 } } } }));
  assert(Mx.ssim(b, P.img, eyes) < Mx.ssim(a, P.img, eyes), 'less protection = less eye structure');
  const strength0 = render('vangogh', Object.assign({}, base, { strength: 0 }));
  assert.equal(H.meanAbsDiff(strength0, render('vangogh', { mode: 'classic' })), 0, 'strength 0 = classic');
});

test('P2: finger joints / tips and body joints get their own finer rules; a pose without other evidence is only partly trusted', () => {
  const hand = Array.from({ length: 21 }, (_, i) => [.5 + (i % 5) * .03, .4 + Math.floor(i / 5) * .05]);
  const pose = Array.from({ length: 33 }, (_, i) => [.3 + (i % 3) * .1, .1 + i * .025]);
  const lonely = A.buildRegionMap({ objects: [{ id: 'p', kind: 'pose', confidence: .9, bbox: { x: .3, y: .1, w: .3, h: .85 }, landmarks: pose }] }, null, W, Hh);
  const backed = A.buildRegionMap({ objects: [{ id: 'p', kind: 'pose', confidence: .9, bbox: { x: .3, y: .1, w: .3, h: .85 }, landmarks: pose },
    { id: 's', kind: 'segment', label: 'person', confidence: .9, bbox: { x: .28, y: .08, w: .34, h: .9 }, mask: { type: 'polygon', points: [[.28, .08], [.62, .08], [.62, .98], [.28, .98]] } }] }, null, W, Hh);
  const wl = lonely.layers.find(l => l.cls === 'person').weight, wb = backed.layers.find(l => l.cls === 'person' && l.id === 'p').weight;
  assert(wl < .5 && wb > .9, 'pose alone ' + wl.toFixed(2) + ', with a person segment ' + wb.toFixed(2));
  assert(lonely.present.includes('joint'));
  const hm = A.buildRegionMap({ objects: [{ id: 'h', kind: 'hand', confidence: .95, bbox: { x: .45, y: .35, w: .2, h: .3 }, landmarks: hand }] }, null, W, Hh), pol = A.policyOf('vangogh');
  assert(hm.present.includes('hand') && hm.present.includes('handDetail'));
  const f = A.fields(pol, hm, 'assisted', 1, W, Hh), tip = hm.layers.find(l => l.cls === 'handDetail').alpha, palm = hm.layers.find(l => l.cls === 'hand').alpha;
  const onlyPalm = palm.map((v, i) => v > .5 && tip[i] < .05 ? 1 : 0);
  assert(A.meanIn(f.detail, tip.map(v => v > .5 ? 1 : 0)) > A.meanIn(f.detail, onlyPalm), 'finger joints finer than the palm');
  assert(hm.hints.filter(h => h.kind === 'bone').length >= 15, 'finger bones orient the strokes');
});

test('P2: Hokusai prints and Qi Baishi ink paintings react to the policy (background stays paper in Qi Baishi)', () => {
  const sc = faceScene(.95);
  const q = render('qibaishi', { mode: 'assisted', scene: sc }), Lq = Mx.lum(q);
  let bgL = 0, n = 0; for (let i = 0; i < bg.length; i++) if (bg[i]) { bgL += Lq[i]; n++; }
  assert(bgL / n > 200, 'empty xuan paper in the background: ' + (bgL / n).toFixed(0));
  const hk = render('hokusai', { mode: 'assisted', scene: sc }), hk2 = render('hokusai', { mode: 'assisted', scene: sc, policy: { classes: { face: { edge: 0, detail: 0, protect: 0 }, eyes: { edge: 0, detail: 0, protect: 0 } } } });
  assert(Mx.diff(hk, hk2, face) > Mx.diff(hk, hk2, bg), 'face rule changes the face');
});

/* ---------- P3: Region Directed, Artist Fusion, estimated depth ---------- */
const lasso = (x0, y0, x1, y1) => ({ type: 'lasso', points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
const inBox = (x0, y0, x1, y1) => maskOf((x, y) => x / W > x0 && x / W < x1 && y / Hh > y0 && y / Hh < y1);

test('P3: own regions: lasso, brush and eraser apply in drawing order; JSON from a project is sanitised', () => {
  const r = { id: 'r1', cls: 'text', shapes: [lasso(.1, .1, .5, .5), { type: 'stroke', points: [[.1, .3], [.5, .3]], r: .03, erase: true }, lasso(.2, .2, .3, .4)], feather: 0 };
  const m = A.buildRegionMap(null, [r], W, Hh), L = m.layers[0];
  assert.equal(L.cls, 'text'); assert(L.manual); assert.equal(L.weight, 1, 'manual regions are fully trusted');
  assert(A.meanIn(L.alpha, inBox(.12, .12, .48, .2)) > .9, 'lasso fills');
  assert(A.meanIn(L.alpha, inBox(.35, .29, .45, .31)) < .1, 'eraser stroke removes');
  assert(A.meanIn(L.alpha, inBox(.22, .28, .28, .32)) > .9, 'a lasso drawn after the eraser adds back');
  const s = A.sanitizeRegions([{ id: 'x', cls: 'eyes', name: 'a'.repeat(99), shapes: [{ type: 'stroke', points: [[9, -9]], r: 5 }, { type: 'evil', code: 'x' }], policy: { protect: 3, nope: 1 }, artist: 'monet', hidden: 0 }, { cls: 'nope' }, null]);
  assert.equal(s.length, 1); assert.equal(s[0].name.length, 60); assert.equal(s[0].shapes.length, 1); assert.deepEqual(s[0].shapes[0].points[0], [1.5, -.5]); assert.equal(s[0].shapes[0].r, .2);
  assert.deepEqual(s[0].policy, { protect: 1 }); assert.equal(s[0].artist, 'monet'); assert.equal(s[0].hidden, false);
  const base = A.buildRegionMap(faceScene(.95), [{ id: 'b', cls: 'hair', base: 'f1', shapes: [] }], W, Hh).layers.find(l => l.manual);
  assert(A.meanIn(base.alpha, face) > .8, 'a region can start from a recognised one');
});

test('P3: Region Directed: a drawn text region protects letters the recognition missed; nothing else changes', () => {
  const img = H.makeImage(W, Hh, (x, y) => { const card = x > W * .15 && x < W * .85 && y > Hh * .35 && y < Hh * .65; if (!card) return [90 + (x % 23) * 2, 120, 80 + (y % 17) * 3];
    const bar = y > Hh * .45 && y < Hh * .55 && (Math.floor(x / 6) % 3 === 0); return bar ? [25, 25, 30] : [235, 230, 220]; });
  const letters = inBox(.2, .44, .8, .56), outside = inBox(0, 0, .1, .3);
  const reg = [{ id: 't', cls: 'text', shapes: [lasso(.18, .4, .82, .6)] }];
  for (const id of ARTISTS) {
    const cl = F.renderImageData(img, id, { atelier: { mode: 'classic' } }), as = F.renderImageData(img, id, { atelier: { mode: 'assisted', regions: reg } }), dr = F.renderImageData(img, id, { atelier: { mode: 'directed', regions: reg } });
    assert.equal(H.meanAbsDiff(as, cl), 0, id + ': own regions only count in Region Directed');
    const sc = Mx.ssim(cl, img, letters), sd = Mx.ssim(dr, img, letters);
    assert(sd > sc + .05, id + ' letters SSIM ' + sc.toFixed(3) + ' -> ' + sd.toFixed(3));
    assert(Mx.diff(cl, dr, outside) < 2, id + ' far outside the region unchanged');
  }
});

test('P3: Artist Fusion: whole picture and per region, deterministic, amount 0 = off, colours harmonised', () => {
  const base = { mode: 'assisted', scene: faceScene(.95) }, plain = render('vangogh', base);
  assert.equal(H.meanAbsDiff(render('vangogh', Object.assign({}, base, { fuse: { artist: 'monet', amount: 0 } })), plain), 0);
  const f1 = render('vangogh', Object.assign({}, base, { fuse: { artist: 'monet', amount: .5, harmonize: .6 } })), f2 = render('vangogh', Object.assign({}, base, { fuse: { artist: 'monet', amount: .5, harmonize: .6 } }));
  assert.equal(H.meanAbsDiff(f1, f2), 0, 'deterministic'); assert(H.meanAbsDiff(f1, plain) > 2, 'the second artist shows');
  assert.deepEqual(A.lastInfo.fusion, ['monet']);
  const monet = render('monet', base), dP = H.meanAbsDiff(f1, plain), dM = H.meanAbsDiff(f1, monet), dPM = H.meanAbsDiff(plain, monet);
  assert(dP < dPM && dM < dPM, 'a mix of both paintings, not a third style');
  // per region: inside the region Hokusai, outside untouched
  const box = inBox(.05, .7, .45, .98), far = inBox(.6, .05, .95, .3), reg = [{ id: 'h', cls: 'clothes', artist: 'hokusai', shapes: [lasso(.05, .7, .45, .98)] }];
  const d0 = render('vangogh', { mode: 'directed', scene: faceScene(.95), regions: reg.map(r => Object.assign({}, r, { artist: null })) }), d1 = render('vangogh', { mode: 'directed', scene: faceScene(.95), regions: reg });
  assert(Mx.diff(d0, d1, box) > 8, 'region painted by the other artist'); assert(Mx.diff(d0, d1, far) < 1, 'rest of the painting unchanged');
  // harmonize pulls the colour statistics of the other painting towards the main one
  const N = W * Hh, mean = (im) => { let s = 0; for (let i = 0; i < N; i++) s += im.data[4 * i + 2] - im.data[4 * i]; return s / N; };
  const h0 = render('vangogh', Object.assign({}, base, { fuse: { artist: 'qibaishi', amount: 1, harmonize: 0 } })), h1 = render('vangogh', Object.assign({}, base, { fuse: { artist: 'qibaishi', amount: 1, harmonize: 1 } }));
  assert(Math.abs(mean(h1) - mean(plain)) < Math.abs(mean(h0) - mean(plain)), 'harmonised colours are closer to the main painting');
});

test('P3: estimated depth (heuristic): far / smooth / high areas get softer, recognised subjects stay sharp; 0 = off', () => {
  const img = H.makeImage(W, Hh, (x, y) => y < Hh * .5 ? [150 + 20 * Math.sin(x / 40), 170, 200] : [80 + ((x * 7 + y * 13) % 50), 110 + ((x * 3) % 40), 60]);
  const S0 = { atelier: { mode: 'assisted', scene: { objects: [] } } };
  const a = F.renderImageData(img, 'vangogh', S0), b = F.renderImageData(img, 'vangogh', { atelier: { mode: 'assisted', scene: { objects: [] }, depth: 0 } });
  assert.equal(H.meanAbsDiff(a, b), 0);
  const d = F.renderImageData(img, 'vangogh', { atelier: { mode: 'assisted', scene: { objects: [] }, depth: 1 } });
  const top = inBox(0, 0, 1, .4), bottom = inBox(0, .6, 1, 1);
  assert(Mx.diff(a, d, top) > Mx.diff(a, d, bottom), 'far (top, smooth) changes more than near (bottom, textured)');
});
