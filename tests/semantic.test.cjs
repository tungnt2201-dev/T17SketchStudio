// Phase 4 — Semantic Scene model and region-aware compositing (pure JS, no runtime needed).
const test = require('node:test'); const assert = require('node:assert/strict');
const S = require('../vision/semantic-scene.js'); const A = require('../vision/vision-apply.js');

const face = (x, y, extra) => Object.assign({ kind: 'face', label: 'face', confidence: .9, bbox: { x, y, w: .2, h: .25 }, landmarks: [[x + .1, y + .1], [x + .05, y + .2]] }, extra);
const run = { moduleId: 't17.face-vision', version: '1.0.0' };

test('scene: objects are normalised, editable and flagged as manual corrections', () => {
  const s = S.createScene({ key: 'k', width: 800, height: 600 });
  S.mergeAnalysis(s, run, [face(.1, .1), face(.6, .5)]);
  assert.equal(s.objects.length, 2); assert(s.objects.every(o => o.coords === 'normalized' && o.modelId === 't17.face-vision' && !o.userEdited));
  const o = s.objects[0];
  S.updateObject(s, o.id, { bbox: { x: .3, y: .1 } });
  assert(o.userEdited); assert.deepEqual(o.landmarks[0], [.4, .2], 'landmarks follow the box');
  S.rename(s, o.id, 'Bố'); S.relabel(s, o.id, 'person-face'); assert.equal(o.name, 'Bố'); assert.equal(o.label, 'person-face');
  S.setLocked(s, o.id, true); S.updateObject(s, o.id, { bbox: { x: .9 } }); assert.equal(o.bbox.x, .3, 'locked objects do not move');
  assert.equal(S.removeObject(s, o.id), false, 'locked objects cannot be deleted');
  S.updateObject(s, o.id, { bbox: { x: 2, y: -1, w: 5, h: 5 } }, { force: true }); assert(o.bbox.x <= 1 && o.bbox.y >= 0 && o.bbox.x + o.bbox.w <= 1.0001);
});

test('re-analysis never overwrites manual edits (and does not duplicate them)', () => {
  const s = S.createScene({ key: 'k' });
  S.mergeAnalysis(s, run, [face(.1, .1), face(.6, .5)]);
  const [a, b] = s.objects; S.rename(s, a.id, 'Đã sửa'); S.setLocked(s, b.id, true);
  const manual = S.addObject(s, { kind: 'region', name: 'tay', bbox: { x: 0, y: .8, w: .1, h: .1 } });
  const st = S.mergeAnalysis(s, run, [face(.1, .1), face(.61, .5), face(.4, .4)]);
  assert.deepEqual(st, { added: 1, kept: 2, replaced: 0, skipped: 2 });
  assert(S.find(s, a.id) && S.find(s, a.id).name === 'Đã sửa'); assert(S.find(s, b.id)); assert(S.find(s, manual.id));
  assert.equal(s.objects.length, 4);
  S.updateObject(s, a.id, { bbox: { x: .5, y: .0, w: .1, h: .1 } }); // user dragged the box far away
  const st2 = S.mergeAnalysis(s, run, [face(.1, .1)]);
  assert.equal(st2.skipped, 1, 'the model result the user moved is not added again');
  assert.equal(st2.replaced, 1, 'untouched model results are replaced'); assert.equal(s.objects.length, 3);
});

test('merge / split regions round-trip; text lines split into words', () => {
  const s = S.createScene({});
  const a = S.addObject(s, { kind: 'text', text: 'SALE', bbox: { x: .1, y: .1, w: .1, h: .05 } }), b = S.addObject(s, { kind: 'text', text: '50%', bbox: { x: .3, y: .1, w: .1, h: .05 } });
  const g = S.merge(s, [a.id, b.id]); assert.equal(s.objects.length, 1); assert.equal(g.text, 'SALE 50%'); assert.deepEqual(g.bbox, { x: .1, y: .1, w: .3, h: .05 });
  assert.equal(S.shapesOf(g).length, 2);
  S.split(s, g.id); assert.deepEqual(s.objects.map(o => o.text), ['SALE', '50%']);
  const line = S.addObject(s, { kind: 'text', text: 'Mã 7741', words: [{ text: 'Mã', conf: .9, bbox: { x: 0, y: 0, w: .1, h: .1 } }, { text: '7741', conf: .9, bbox: { x: .2, y: 0, w: .1, h: .1 } }], bbox: { x: 0, y: 0, w: .3, h: .1 } });
  const parts = S.split(s, line.id); assert.deepEqual(parts.map(p => [p.text, p.textClass]), [['Mã', 'text'], ['7741', 'number']]);
});

test('text classes: text / number / alphanumeric', () => {
  assert.equal(S.classifyText('Phở bò'), 'text'); assert.equal(S.classifyText('19/12/2026'), 'number'); assert.equal(S.classifyText('1,75'), 'number'); assert.equal(S.classifyText('AB-2045X'), 'alphanumeric');
});

test('saved/imported scenes are sanitised and stay readable when the module is missing', () => {
  assert.throws(() => S.sanitize({ schema: 'other' }), /Semantic/); assert.throws(() => S.sanitize({ schema: S.SCHEMA, version: 99 }), /mới hơn/);
  const s = S.createScene({ key: 'k' }); S.mergeAnalysis(s, run, [face(.1, .1)]); S.rename(s, s.objects[0].id, '<img src=x onerror=alert(1)>');
  const raw = JSON.parse(S.toJSON(s)); raw.objects[0].evil = 'x'; raw.objects[0].bbox.x = 7; raw.objects[0].protect.mode = 'rm -rf';
  const back = S.sanitize(raw); const o = back.objects[0];
  assert.equal(o.evil, undefined); assert(o.bbox.x <= 1); assert.equal(o.protect.mode, 'none'); assert.equal(o.name, '<img src=x onerror=alert(1)>', 'kept as text (UI escapes it)');
  assert.deepEqual(S.moduleStatus(back, () => false), [{ id: 't17.face-vision', available: false }]);
  assert.equal(S.shapeOf(o).type, 'ellipse');
});

function img(w, h, v) { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < d.length; i += 4) { d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; } return d; }
const at = (d, w, x, y) => d[(y * w + x) * 4];

test('Classic Only: no scene / no protected regions = no extra work', () => {
  assert.equal(A.hasWork(null, A.DEFAULTS), false); assert.equal(A.hasWork(S.createScene({}), A.DEFAULTS), false);
  const s = S.createScene({}); S.addObject(s, { kind: 'region', bbox: { x: 0, y: 0, w: .5, h: .5 } }); assert.equal(A.hasWork(s, A.DEFAULTS), false, 'manual regions are not protected by default');
});

test('Preserve Text skips the filter inside the text box; Hide and Stylize change only the region', () => {
  const w = 100, h = 60, styled = img(w, h, 200), original = img(w, h, 40);
  const s = S.createScene({}); const t = S.addObject(s, { kind: 'text', text: 'X', bbox: { x: .4, y: .4, w: .2, h: .2 }, protect: { enabled: true, mode: 'preserve', amount: 1 } });
  let r = A.composite({ styled, original, w, h, scene: s, settings: { textFeather: 0 } }).data;
  assert.equal(at(r, w, 50, 30), 40, 'inside = original'); assert.equal(at(r, w, 5, 5), 200, 'outside = styled');
  S.updateObject(s, t.id, { protect: { mode: 'stylize' } }); r = A.composite({ styled, original, w, h, scene: s, settings: { textFeather: 0 } }).data;
  assert(at(r, w, 50, 30) < 100, 'dark letters are re-inked'); assert.equal(at(r, w, 5, 5), 200);
  const styled2 = img(w, h, 200); for (let x = 45; x < 55; x++) styled2[(30 * w + x) * 4] = 0;
  S.updateObject(s, t.id, { protect: { mode: 'hide' } }); r = A.composite({ styled: styled2, original, w, h, scene: s, settings: { textFeather: 0 } }).data;
  assert(at(r, w, 50, 30) > 100, 'text strokes are covered'); assert.equal(at(r, w, 5, 5), 200);
});

test('Face protection blends the calmer render inside the face only', () => {
  const w = 120, h = 120, styled = img(w, h, 30), calm = img(w, h, 220), original = img(w, h, 128);
  const s = S.createScene({}); S.mergeAnalysis(s, run, [{ kind: 'face', bbox: { x: .3, y: .3, w: .4, h: .4 }, confidence: .9 }]);
  const r = A.composite({ styled, calm, original, w, h, scene: s, settings: { faceFeather: .2 } });
  assert.equal(r.info.faces, 1); assert(at(r.data, w, 60, 60) > 150, 'face centre uses calm render'); assert.equal(at(r.data, w, 3, 3), 30, 'background untouched');
  const c = A.calmConfig({ density: .8, roughness: .6, splatter: .5, detail: .4, grain: .5 }, 1);
  assert(c.density < .4 && c.splatter === 0 && c.detail > .4 && c.roughness < .3);
});

test('mask and layer export images', () => {
  const s = S.createScene({}); const t = S.addObject(s, { kind: 'text', bbox: { x: 0, y: 0, w: .5, h: 1 } });
  const m = A.maskImage([t], 10, 4, 0); assert.equal(m[0], 255); assert.equal(m[(9) * 4], 0);
  const l = A.layerImage([t], img(10, 4, 90), 10, 4, 0); assert.equal(l[3], 255); assert.equal(l[9 * 4 + 3], 0);
});
