// HW100 benchmark data + Vietnamese OCR metrics (vision/ocr-metrics.js).
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path');
const M = require('../vision/ocr-metrics.js');
const dir = path.join(__dirname, '../bench/hw100');
const rows = fs.readFileSync(path.join(dir, 'manifest.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);

test('metrics: CER / WER / exact on identical and empty text', () => {
  const a = M.score('Số 12 Lê Lợi', 'Số 12 Lê Lợi'); assert.strictEqual(a.cerE, 0); assert.strictEqual(a.werE, 0); assert.strictEqual(a.exact, 1);
  const b = M.score('', 'Hà Nội'); assert.strictEqual(b.cerE, 6); assert.strictEqual(b.werE, 2); assert.strictEqual(b.markRef, 0);
});
test('metrics: tone vs hat errors are told apart, letters-only CER ignores marks', () => {
  const r = M.score('Ha Nôi', 'Hà Nội'); // missing grave on a (tone); ô vs ộ (tone dot below)
  assert.strictEqual(r.baseE, 0); assert.strictEqual(r.cerE, 2); assert.strictEqual(r.markRef, 2); assert.strictEqual(r.toneE, 2); assert.strictEqual(r.shapeE, 0);
  const s = M.score('Duong', 'Đường'); // đ, ư, ơ hats + huyền
  assert.strictEqual(s.baseE, 0); assert.ok(s.shapeE >= 3); assert.strictEqual(s.toneE, 1);
});
test('metrics: NFD input is scored like NFC; whitespace is normalised', () => {
  assert.strictEqual(M.score('Ngã  ba'.normalize('NFD'), 'Ngã ba').cerE, 0);
});
test('metrics: alignment rebuilds both strings', () => {
  const al = M.align([...'Thanh pho'], [...'Thành phố']);
  assert.strictEqual(al.map(s => s.h).join(''), 'Thanh pho'); assert.strictEqual(al.map(s => s.g).join(''), 'Thành phố');
});
test('metrics: sum gives rates', () => {
  const a = M.sum([M.score('ab', 'ab'), M.score('ax', 'ab')]); assert.strictEqual(a.n, 2); assert.strictEqual(a.cer, .25); assert.strictEqual(a.lineAcc, .5);
});
test('HW100 manifest: 100 pairs, 80 dev / 20 test, unique ids, images and addresses', () => {
  assert.strictEqual(rows.length, 100);
  assert.strictEqual(rows.filter(r => r.split === 'dev').length, 80); assert.strictEqual(rows.filter(r => r.split === 'test').length, 20);
  for (const k of ['id', 'sha256', 'source_file']) assert.strictEqual(new Set(rows.map(r => r[k])).size, 100, k + ' unique');
  const key = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); assert.strictEqual(new Set(rows.map(r => key(r.ground_truth))).size, 100);
  // the two pools never mix: dev only from the public training set, test only from the private test set
  for (const r of rows) assert.ok(r.split === 'dev' ? r.source_file.startsWith('0916_') : r.source_file.startsWith('1015_'));
});
test('HW100 labels: UTF-8 NFC files equal the manifest, every pair visually checked, sources pinned', () => {
  for (const r of rows) {
    const t = fs.readFileSync(path.join(dir, r.text_path), 'utf8').replace(/\n$/, '');
    assert.strictEqual(t, r.ground_truth); assert.strictEqual(t, t.normalize('NFC')); assert.ok(t.trim().length > 5);
    assert.strictEqual(r.annotation_status, 'dataset_label_visually_checked');
    assert.match(r.source_url, /^https:\/\/raw\.githubusercontent\.com\/hungpham13\/Vietnamese-HTR\/a7e3137fb07290084bc3f83291c70574f9b360fd\//);
    assert.match(r.sha256, /^[0-9a-f]{64}$/);
  }
  const csv = fs.readFileSync(path.join(dir, 'manifest.csv'), 'utf8'); assert.strictEqual(csv.trim().split('\n').length, 101);
});
test('HW100: no images in the repository (source does not grant redistribution)', () => {
  assert.ok(!fs.existsSync(path.join(dir, 'images')));
});
