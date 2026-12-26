// Second look at face candidates: numbers below are real model outputs (scores of the shipped detector).
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const FV = require('../vision/face-verify.js');

test('dark or blurred texture that is not found again is not a face', () => {
  // the two "faces" users saw on a photo of a DJ laptop in a dark club
  assert.equal(FV.isFace({ score: .667, again: 0, mesh: 0 }), false);
  assert.equal(FV.isFace({ score: .52, again: 0, mesh: 0 }), false);
  assert.equal(FV.verdict({ score: .667, again: 0, mesh: 0 }), 'uncertain');
  assert.equal(FV.verdict({ score: .416, again: .443, mesh: 0 }), 'reject'); // below the old limit: not offered either
});

test('a weak first look is accepted when the second look or the mesh agrees', () => {
  assert.equal(FV.isFace({ score: .39, again: .57, mesh: .6 }), true);
  assert.equal(FV.isFace({ score: .38, again: .43, mesh: .7 }), true);
  assert.equal(FV.isFace({ score: .38, again: .43, mesh: .2 }), false);
  assert.equal(FV.isFace({ score: .2, again: .9, mesh: .9 }), false);
});

test('a strong first look needs no confirmation; mesh-only finds always do', () => {
  assert.equal(FV.isFace({ score: .81, again: 0, mesh: 0 }), true);
  assert.equal(FV.isFace({ score: null, again: 0, mesh: 1 }), false);
  assert.equal(FV.verdict({ score: null, again: 0, mesh: 1 }), 'reject');
  assert.equal(FV.isFace({ score: null, again: .45, mesh: 1 }), true);
});

test('MediaPipe tasks never share a worker (Chromium keeps 4 WebGL contexts per worker)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'vision', 'vision-engine.js'), 'utf8');
  const started = []; class Worker { constructor(u) { started.push(u); } terminate() {} postMessage(m) { setImmediate(() => this.onmessage({ data: { type: 'ok', job: m.job, detections: [], ms: 1 } })); } }
  const host = { onEvent() {}, plan: async id => ({ ok: true, value: { id, version: '1', task: id, runtime: { id: 'rt', version: '1', files: {} }, files: {}, deps: {} } }) };
  const win = { T17VisionHost: host };
  new Function('window', 'Worker', 'createImageBitmap', src)(win, Worker, async () => ({ width: 1, height: 1 }));
  const E = win.T17VisionEngine, img = { width: 1, height: 1 };
  return (async () => {
    for (const t of ['face', 'animal', 'hand', 'pose', 'object', 'segment', 'face']) await E.run(t, img, {});
    assert.equal(started.length, 6);
    assert.deepEqual(E.status().runtimes.mediapipe.tasks.sort(), ['animal', 'face', 'hand', 'object', 'pose', 'segment']);
    E.unloadAll(); assert.deepEqual(E.status().runtimes, {});
  })();
});
