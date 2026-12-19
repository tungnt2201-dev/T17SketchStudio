// Face Details — parts, head pose, gaze, expression, per-part protection (pure JS, real landmark fixture).
// tests/fixtures/face-astronaut.json holds the 478 landmarks the app's worker produced from the public-domain
// NASA "astronaut" sample (scikit-image), so the geometry here is a real face, not a synthetic one.
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
const FD = require('../vision/face-detail.js'); const S = require('../vision/semantic-scene.js'); const A = require('../vision/vision-apply.js');
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'face-astronaut.json'), 'utf8'));
const W = FX.width, H = FX.height;
const pts = () => FX.landmarks.map(p => p.slice());
const area = poly => { let a = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
const inside = (poly, [x, y]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };

test('part loops match the MediaPipe topology edges (when the runtime package is installed)', t => {
  let F; try { F = require('@mediapipe/tasks-vision').FaceLandmarker; } catch (e) { t.skip('@mediapipe/tasks-vision not installed'); return; }
  const edges = l => new Set(l.map(c => [c.start, c.end].sort((a, b) => a - b).join('-')));
  const loop = l => new Set(l.map((v, i) => [v, l[(i + 1) % l.length]].sort((a, b) => a - b).join('-')));
  const same = (mine, theirs) => { const a = loop(mine), b = edges(theirs); for (const e of b) assert(a.has(e), 'missing edge ' + e); };
  same(FD.OVAL, F.FACE_LANDMARKS_FACE_OVAL); same(FD.LOOPS.leftEye, F.FACE_LANDMARKS_LEFT_EYE); same(FD.LOOPS.rightEye, F.FACE_LANDMARKS_RIGHT_EYE);
  same(FD.LOOPS.leftIris, F.FACE_LANDMARKS_LEFT_IRIS); same(FD.LOOPS.rightIris, F.FACE_LANDMARKS_RIGHT_IRIS);
  same(FD.LOOPS.leftBrow, F.FACE_LANDMARKS_LEFT_EYEBROW); same(FD.LOOPS.rightBrow, F.FACE_LANDMARKS_RIGHT_EYEBROW);
  same(FD.LOOPS.lips, F.FACE_LANDMARKS_LIPS.slice(0, 20)); same(FD.LOOPS.mouth, F.FACE_LANDMARKS_LIPS.slice(20));
});

test('all 13 parts are real, non-degenerate polygons inside the face, on the correct side', () => {
  const parts = FD.partsOf(pts()), oval = FD.ovalOf(pts());
  assert.deepEqual(Object.keys(parts).sort(), FD.PARTS.slice().sort());
  for (const [k, poly] of Object.entries(parts)) {
    assert(poly.length >= 4, k); assert(area(poly) > 0, k + ' has area');
    assert(inside(oval, FD.centroid(poly)), k + ' centre is inside the face oval');
  }
  // person's left eye appears on the image's right in a normal (non-mirrored) photo
  assert(FD.centroid(parts.leftEye)[0] > FD.centroid(parts.rightEye)[0]);
  assert(inside(parts.leftEye, FD.centroid(parts.leftIris)) && inside(parts.rightEye, FD.centroid(parts.rightIris)), 'irises sit inside the eyes');
  assert(inside(parts.lips, FD.centroid(parts.mouth)), 'mouth opening sits inside the lips');
  const y = k => FD.centroid(parts[k])[1];
  assert(y('forehead') < y('leftBrow') && y('leftBrow') < y('leftEye') && y('leftEye') < y('nose') && y('nose') < y('lips') && y('lips') < y('chin'), 'vertical order');
  assert(area(parts.forehead) > area(parts.leftEye) * 3 && area(parts.leftCheek) > area(parts.leftEye), 'skin regions are larger than eyes');
});

test('measures and expression on the real face (smiling, eyes open, looking at the camera)', () => {
  const m = FD.measures(pts(), W, H);
  assert(m.eyeOpenLeft > .2 && m.eyeOpenRight > .2, 'eyes open'); assert(m.mouthCurve > .05, 'mouth corners raised');
  assert(Math.abs(m.gaze.x) < .3 && Math.abs(m.gaze.y) < .4, 'looking ahead'); assert(m.interocularPx > 20 && m.irisRadiusPx > 1);
  const geoEx = FD.expression(null, m); assert(geoEx.smile > .5 && geoEx.source === 'landmarks');
  const d = FX.faceDetail; // produced by the real blendshape model in the app
  assert.equal(d.expression.source, 'blendshapes'); assert(d.expression.smile > .6); assert(d.tags.includes('đang cười'));
  assert(Object.keys(d.blendshapes).length >= 50);
});

test('head pose: matrix decomposition and the 2D estimate agree on direction', () => {
  const rad = Math.PI / 180;
  // column-major 4x4 from R = Ry(yaw)·Rx(pitch)·Rz(roll) (MediaPipe camera space)
  const mat = (yaw, pitch, roll) => { const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw * rad), Math.sin(yaw * rad), Math.cos(pitch * rad), Math.sin(pitch * rad), Math.cos(roll * rad), Math.sin(roll * rad)];
    const Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], Rx = [[1, 0, 0], [0, cp, -sp], [0, sp, cp]], Rz = [[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]];
    const mul = (A, B) => A.map((r, i) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0))); const R = mul(mul(Ry, Rx), Rz);
    const m = new Array(16).fill(0); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m[c * 4 + r] = R[r][c]; m[15] = 1; return m; };
  const p = FD.poseFromMatrix(mat(25, -10, 15));
  assert.equal(p.yaw, 25); assert.equal(p.pitch, 10); assert.equal(p.roll, -15); assert.equal(p.source, 'matrix');
  assert.equal(FD.poseFromMatrix([1, 2, 3]), null); assert.equal(FD.poseFromMatrix(null), null);
  // 2D estimate: rotate the real landmarks by 20° clockwise -> roll +20; mirror -> yaw/roll change sign
  const base = FD.poseFromLandmarks(pts(), W, H);
  const c = [.5 * W, .5 * H], a = 20 * rad;
  const rot = pts().map(([x, y]) => { const X = x * W - c[0], Y = y * H - c[1]; return [(X * Math.cos(a) - Y * Math.sin(a) + c[0]) / W, (X * Math.sin(a) + Y * Math.cos(a) + c[1]) / H]; });
  assert(Math.abs(FD.poseFromLandmarks(rot, W, H).roll - base.roll - 20) < .6, 'roll follows the image rotation');
  const mir = pts().map(([x, y]) => [1 - x, y]); // a mirrored image: also swap the left/right indices back
  const swapped = mir.slice(); const pair = (i, j) => { swapped[i] = mir[j]; swapped[j] = mir[i]; };
  pair(33, 263); pair(133, 362); pair(234, 454);
  const pm = FD.poseFromLandmarks(swapped, W, H); assert(Math.abs(pm.roll + base.roll) < .6 && Math.abs(pm.yaw + base.yaw) < 1, 'mirror flips yaw and roll');
  // turning the head: nose tip moves towards one side
  const turned = pts(); turned[1] = [turned[1][0] + .04, turned[1][1]];
  assert(FD.poseFromLandmarks(turned, W, H).yaw > base.yaw + 10, 'nose towards image right -> yaw > 0');
  assert.match(FD.poseText({ yaw: 20, pitch: -8, roll: 0 }), /quay sang phải ảnh 20° · cúi 8°/);
});

test('closing one eye is measured on the right side', () => {
  const p = pts(); p[386] = p[374].slice(); p[385] = p[380].slice(); p[387] = p[373].slice(); // person's left upper lid onto the lower lid
  const m = FD.measures(p, W, H), ex = FD.expression(null, m);
  assert(m.eyeOpenLeft < .05 && m.eyeOpenRight > .2); assert(ex.eyeClosedLeft > .8 && ex.eyeClosedRight < .2);
  assert.deepEqual(FD.tags(ex).filter(t => /nhắm/.test(t)), ['nhắm mắt trái']);
});

test('enrich() builds parts, oval mask and the detail block; sanitize() drops junk', () => {
  const det = FD.enrich({ kind: 'face', bbox: { x: .3, y: .1, w: .2, h: .3 }, landmarks: pts(), raw: { blendshapes: FX.faceDetail.blendshapes, matrix: null } }, W, H);
  assert(!det.raw && det.mask.points.length === 36 && det.maskSource === 'landmarks' && Object.keys(det.features).length === 13);
  assert.equal(det.faceDetail.pose.source, 'landmarks'); assert(det.faceDetail.expression.smile > .6);
  const bad = FD.sanitize({ pose: { yaw: 'x', pitch: 1e9, roll: 3 }, expression: { smile: 5, '<img>': 1, eyeClosedLeft: -2 }, blendshapes: { jawOpen: .3, 'bad key!': 1 }, measures: { gaze: { x: 9 } }, evil: 'x' });
  assert.equal(bad.pose.yaw, null); assert.equal(bad.pose.pitch, 180); assert.equal(bad.expression.smile, 1); assert.equal(bad.expression.eyeClosedLeft, 0);
  assert(!('<img>' in bad.expression) && !('bad key!' in bad.blendshapes) && !('evil' in bad)); assert.equal(bad.measures.gaze.x, 2);
});

test('scene: part edits are manual corrections kept through re-analysis; parts split into regions; JSON round-trip', () => {
  const s = S.createScene({ key: 'k', width: W, height: H }), run = { moduleId: 't17.face-vision', version: '1.0.0' };
  const det = () => FD.enrich({ kind: 'face', confidence: .95, bbox: { x: .3, y: .1, w: .25, h: .35 }, landmarks: pts(), raw: { blendshapes: FX.faceDetail.blendshapes } }, W, H);
  S.mergeAnalysis(s, run, [det()]); const f = s.objects[0];
  const eye0 = f.features.leftEye.map(p => p.slice());
  S.movePart(s, f.id, 'leftEye', .01, 0); assert(f.userEdited && f.partsEdited.includes('leftEye')); assert.equal(f.features.leftEye[0][0], Math.round((eye0[0][0] + .01) * 1e4) / 1e4);
  assert.equal(S.setPart(s, f.id, 'leftEye', [[0, 0]]), null, 'a part needs at least 3 points');
  S.updateObject(s, f.id, { partProtect: { nose: .2 } }); assert.equal(FD.weightOf(f, 'nose'), .2); assert.equal(FD.weightOf(f, 'leftEye'), 1);
  const st = S.mergeAnalysis(s, run, [det()]); assert.equal(st.skipped, 1); assert.equal(s.objects.length, 1);
  assert.notDeepEqual(s.objects[0].features.leftEye, eye0, 'the edited eye was not overwritten');
  const regions = S.splitParts(s, f.id, ['leftEye', 'lips', 'nope']); assert.equal(regions.length, 2);
  assert(regions.every(r => r.kind === 'region' && r.parent === f.id && r.mask.points.length >= 3 && r.label.startsWith('face-part:')));
  const s2 = S.sanitize(JSON.parse(S.toJSON(s))); const f2 = S.find(s2, f.id);
  assert.deepEqual(f2.partsEdited, ['leftEye']); assert.equal(f2.partProtect.nose, .2); assert(f2.faceDetail.expression.smile > .6); assert.equal(Object.keys(f2.features).length, 13);
  assert.equal(S.find(s2, regions[0].id).parent, f.id);
  S.setLocked(s, f.id, true); assert.equal(S.movePart(s, f.id, 'lips', .1, 0), null, 'locked faces keep their parts');
});

test('per-part protection: a part with weight 0 is left to the normal style, weight 1 gets the calm render', () => {
  const w = 160, h = 160, N = w * h * 4;
  const styled = new Uint8ClampedArray(N).fill(0), calm = new Uint8ClampedArray(N).fill(200), original = new Uint8ClampedArray(N).fill(128);
  for (let i = 3; i < N; i += 4) styled[i] = calm[i] = original[i] = 255;
  const sq = (x, y) => [[x, y], [x + .1, y], [x + .1, y + .1], [x, y + .1]];
  const face = { id: 'f', kind: 'face', bbox: { x: .05, y: .05, w: .9, h: .9 }, mask: { type: 'polygon', points: [[.9, .9], [.91, .9], [.91, .91]] }, protect: { enabled: true, mode: 'face', amount: 1 },
    features: { leftEye: sq(.2, .2), nose: sq(.6, .6) }, partProtect: { nose: 0 } };
  const scene = { objects: [face] };
  const out = A.composite({ styled, calm, original, w, h, scene, settings: { faceFeather: 0 } }).data;
  const at = (x, y) => out[(Math.round(y * h) * w + Math.round(x * w)) * 4];
  assert(at(.25, .25) > 180, 'eye area uses the calm render'); assert(at(.65, .65) < 20, 'nose with weight 0 keeps the styled pixels');
  const m = A.partsMaskImage([face], ['nose'], w, h, 0); const mv = (x, y) => m[(Math.round(y * h) * w + Math.round(x * w)) * 4];
  assert.equal(mv(.65, .65), 255); assert.equal(mv(.25, .25), 0, 'mask export uses only the chosen parts');
});
