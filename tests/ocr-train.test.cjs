// 50K training data tools: audit + split (scripts/ocr-train/audit_split.py) on a small synthetic dataset, and the
// shared scorer. Python with Pillow is needed for the audit test (skipped otherwise); no torch needed.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), { execFileSync, spawnSync } = require('node:child_process');
const PNG = require('./png.cjs');
const PY = process.env.PYTHON || 'python3';
const hasPIL = spawnSync(PY, ['-c', 'import PIL'], { stdio: 'ignore' }).status === 0;

function dataset(dir) { // 60 words, some written twice (same text, other "writer"), one exact copy, one non-NFC label
  fs.mkdirSync(path.join(dir, 'images'), { recursive: true }); fs.mkdirSync(path.join(dir, 'labels'), { recursive: true });
  const words = ['Hà', 'Nội', 'đường', 'phố', 'Thành', 'Huế', 'nước', 'người', 'xã', 'Quận', 'ấp', 'Tỉnh'];
  const rows = []; let n = 0;
  const add = (text, seed, raw) => { const id = 'w' + String(n++).padStart(3, '0'), W = 60 + (seed * 7) % 50, H = 30, d = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (((x * 13 + y * 7 + seed * 31) % 97) < 9) { const k = (y * W + x) * 4; d[k] = d[k + 1] = d[k + 2] = 30; }
    const png = raw || PNG.encode({ width: W, height: H, data: d }); fs.writeFileSync(path.join(dir, 'images', id + '.png'), png); fs.writeFileSync(path.join(dir, 'labels', id + '.txt'), text);
    rows.push({ id, image: 'images/' + id + '.png', label: 'labels/' + id + '.txt', text, sha256: crypto.createHash('sha256').update(png).digest('hex') }); return png; };
  for (let i = 0; i < 60; i++) add(words[i % words.length] + (i >= 24 ? String(i) : ''), i);
  const copy = fs.readFileSync(path.join(dir, 'images/w005.png')); add('Huế', 999, copy); // same picture as w005, same text
  add('Nội'.normalize('NFD'), 77);
  fs.writeFileSync(path.join(dir, 'manifest.csv'), '\ufeffid,image,label,text,sha256\n' + rows.map(r => [r.id, r.image, r.label, r.text, r.sha256].join(',')).join('\n') + '\n');
  return rows.length;
}

test('audit + split: 80/10/10, groups by text and by duplicate image, nothing shared across splits, labels untouched', { skip: !hasPIL && 'python3 with Pillow not found' }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't17a-')), data = path.join(tmp, 'd'), out = path.join(tmp, 'splits');
  const n = dataset(data);
  execFileSync(PY, ['-I', path.join(__dirname, '../scripts/ocr-train/audit_split.py'), '--data', data, '--out', out, '--report', path.join(tmp, 'a.md'), '--split-list', path.join(tmp, 'split.csv')], { stdio: 'pipe' });
  const A = JSON.parse(fs.readFileSync(path.join(out, 'audit.json'), 'utf8'));
  assert.strictEqual(A.stats.usable, n);
  assert.strictEqual(A.stats.exact_duplicate_groups, 1);
  assert.strictEqual(A.stats.issues['label not NFC (normalised for training only)'], 1);
  assert.deepStrictEqual(Object.values(A.stats.leak_text), [0, 0, 0]); assert.deepStrictEqual(Object.values(A.stats.leak_sha), [0, 0, 0]);
  const c = A.stats.split_counts; assert.strictEqual(c.train + c.val + c.test, n); assert.ok(c.train >= n * .7 && c.val >= 3 && c.test >= 3, JSON.stringify(c));
  const read = s => fs.readFileSync(path.join(out, s + '.csv'), 'utf8').trim().split('\n').slice(1).map(l => l.split(','));
  const where = {}; for (const s of ['train', 'val', 'test']) for (const r of read(s)) (where[r[2]] = where[r[2]] || new Set()).add(s);
  for (const [t, s] of Object.entries(where)) assert.strictEqual(s.size, 1, t + ' in ' + [...s]);
  // same seed -> same split; the label files were not modified
  const first = fs.readFileSync(path.join(tmp, 'split.csv'), 'utf8');
  execFileSync(PY, ['-I', path.join(__dirname, '../scripts/ocr-train/audit_split.py'), '--data', data, '--out', out, '--split-list', path.join(tmp, 'split.csv')], { stdio: 'pipe' });
  assert.strictEqual(fs.readFileSync(path.join(tmp, 'split.csv'), 'utf8'), first);
  assert.strictEqual(fs.readFileSync(path.join(data, 'labels/w061.txt'), 'utf8'), 'Nội'.normalize('NFD'));
});

test('score.cjs: uses the app metrics (CER, diacritics) on prediction files', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't17s-')), f = path.join(tmp, 'p.jsonl');
  fs.writeFileSync(f, [{ id: 'a', hyp: 'Ha Noi', gt: 'Hà Nội' }, { id: 'b', hyp: 'phố', gt: 'phố' }].map(x => JSON.stringify(x)).join('\n'));
  const out = execFileSync(process.execPath, [path.join(__dirname, '../scripts/ocr-train/score.cjs'), 'm=' + f, '--json', path.join(tmp, 's.json')], { encoding: 'utf8' });
  assert.match(out, /\| m \| 2 \|/);
  const s = JSON.parse(fs.readFileSync(path.join(tmp, 's.json'), 'utf8')).m.summary;
  assert.strictEqual(s.cerE, 2); assert.strictEqual(s.toneE, 2); assert.strictEqual(s.exact, 1);
});

test('committed 50K split list: 50,000 ids, 40,000 / 5,000 / 5,000', () => {
  const L = fs.readFileSync(path.join(__dirname, '../bench/ocr50k/split.csv'), 'utf8').trim().split('\n').slice(1);
  assert.strictEqual(L.length, 50000); const c = {}; for (const l of L) { const s = l.split(',')[1]; c[s] = (c[s] || 0) + 1; }
  assert.deepStrictEqual(c, { train: 40000, val: 5000, test: 5000 });
});
