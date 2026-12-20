// T17 Vietnamese handwriting benchmark (HW100): pick 100 real image + ground-truth pairs from the Cinnamon AI
// handwritten-address dataset (real paper, real pens, labels written by the dataset authors, never by OCR).
//   node scripts/hw100/select.cjs --src <clone of github.com/hungpham13/Vietnamese-HTR @ a7e3137> --out bench/hw100
// Development pool = 0916_Data_Samples_2 (the public training set), test pool = 1015_Private_Test (the separate
// private test set of the same challenge). The source does not publish writer ids, so the split is by collection
// batch; exact-duplicate images and duplicate addresses are removed inside and across the two pools.
// Writes manifest.jsonl / manifest.csv / labels/*.txt / SOURCE.json into --out. Images are copied only with --images
// (the committed benchmark keeps images out of git: scripts/hw100/fetch.cjs downloads them and checks SHA-256).
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const PNG = require('../../tests/png.cjs');
const H = require('./lib.cjs');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SRC = path.resolve(arg('--src', '.cache/hw100/src'));
const OUT = path.resolve(arg('--out', 'bench/hw100'));
const NDEV = +arg('--dev', 80), NTEST = +arg('--test', 20), SEED = +arg('--seed', 17);
const COPY = process.argv.includes('--images');
// visual review (scripts/hw100/sheet.cjs contact sheets): source files whose label does not match the picture
const REVIEW = path.join(__dirname, 'review.json');
const review = fs.existsSync(REVIEW) ? JSON.parse(fs.readFileSync(REVIEW, 'utf8')) : { rejected: {} };

const POOLS = [
  { split: 'dev', dir: '0916_Data_Samples_2', group: 'cinnamon-0916-public-train', n: NDEV },
  { split: 'test', dir: '1015_Private_Test', group: 'cinnamon-1015-private-test', n: NTEST }
];
const ALLOWED = /^[\p{Script=Latin}0-9 #'()+,\-./:]+$/u;
const key = s => H.nfc(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function shuffle(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function inkStats(im) { // share of ink pixels (clearly darker than the paper; pencil counts) and mean brightness
  const n = im.width * im.height, g = new Float32Array(n); let sum = 0, ink = 0;
  for (let i = 0; i < n; i++) { g[i] = (im.data[i * 4] * 3 + im.data[i * 4 + 1] * 6 + im.data[i * 4 + 2]) / 10; sum += g[i]; }
  const mean = sum / n; for (let i = 0; i < n; i++) if (g[i] < mean - 40) ink++;
  return { ink: ink / n, mean };
}
function dhash(im) { // 16x4 difference hash on the grey strip (near-duplicate scans of the same paper)
  const W = 17, Hh = 4, g = new Float64Array(W * Hh), c = new Float64Array(W * Hh);
  for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) { const k = Math.min(Hh - 1, Math.floor(y * Hh / im.height)) * W + Math.min(W - 1, Math.floor(x * W / im.width)), i = (y * im.width + x) * 4; g[k] += im.data[i] + im.data[i + 1] + im.data[i + 2]; c[k]++; }
  let bits = ''; for (let y = 0; y < Hh; y++) for (let x = 0; x < W - 1; x++) bits += g[y * W + x] / c[y * W + x] > g[y * W + x + 1] / c[y * W + x + 1] ? '1' : '0';
  return bits;
}
const ham = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += a[i] !== b[i]; return d; };

const log = { scanned: 0, rejected: {} };
const reject = (why, f) => { (log.rejected[why] = log.rejected[why] || []).push(f); };
const labelsOf = p => JSON.parse(fs.readFileSync(path.join(SRC, 'data', p.dir, 'labels.json'), 'utf8'));
// addresses of the whole development pool: a test address must not appear anywhere in it (not just in the 80)
const devKeys = new Set(Object.values(labelsOf(POOLS[0])).map(key));
const seenSha = new Set(), seenKey = new Set(), hashes = [], rows = [];
for (const pool of POOLS) {
  const labels = labelsOf(pool), files = shuffle(Object.keys(labels).sort(), rng(SEED + (pool.split === 'test' ? 1 : 0)));
  const poolCount = {}; for (const v of Object.values(labels)) poolCount[key(v)] = (poolCount[key(v)] || 0) + 1;
  let taken = 0;
  for (const f of files) {
    if (taken >= pool.n) break;
    log.scanned++;
    const id = pool.dir + '/' + f, text = labels[f], file = path.join(SRC, 'data', pool.dir, f);
    if (typeof text !== 'string' || !text.trim()) { reject('empty label', id); continue; }
    const gt = H.nfc(text).replace(/\s+/g, ' ').trim();
    if (!ALLOWED.test(gt)) { reject('unexpected characters in label', id); continue; }
    if (review.rejected[id]) { reject('visual review: ' + review.rejected[id], id); continue; }
    if (poolCount[key(gt)] > 1) { reject('address repeated inside its pool', id); continue; }
    if (seenKey.has(key(gt)) || (pool.split === 'test' && devKeys.has(key(gt)))) { reject('address also in development pool', id); continue; }
    let raw, im; try { raw = fs.readFileSync(file); im = PNG.decode(raw); } catch (e) { reject('unreadable image', id); continue; }
    if (im.width < 300 || im.height < 40) { reject('image too small', id); continue; }
    const st = inkStats(im); if (st.ink < 0.003 || st.ink > 0.35 || st.mean < 90) { reject('blank, dark or unreadable crop', id); continue; }
    const sha = crypto.createHash('sha256').update(raw).digest('hex');
    if (seenSha.has(sha)) { reject('duplicate image (SHA-256)', id); continue; }
    const dh = dhash(im); if (hashes.some(h => ham(h, dh) <= 2)) { reject('near-duplicate image', id); continue; }
    seenSha.add(sha); seenKey.add(key(gt)); hashes.push(dh); taken++;
    const sid = 'hw100_' + String(rows.length + 1).padStart(3, '0');
    rows.push({
      id: sid, split: pool.split, image_path: 'images/' + sid + '.png', text_path: 'labels/' + sid + '.txt', ground_truth: gt,
      chars: [...gt].length, words: gt.split(' ').length, diacritic_chars: [...gt].filter(H.hasMark).length,
      writer_id: '', writer_group: pool.group, width: im.width, height: im.height, sha256: sha, bytes: raw.length,
      source_dataset: 'Cinnamon AI Marathon 2018 — Vietnamese handwritten addresses', source_file: id,
      source_url: H.SOURCE.raw + 'data/' + pool.dir + '/' + f, license: H.SOURCE.license,
      annotation_status: review.checked && review.checked.includes(id) ? 'dataset_label_visually_checked' : 'dataset_label'
    });
    if (COPY) { fs.mkdirSync(path.join(OUT, 'images'), { recursive: true }); fs.writeFileSync(path.join(OUT, 'images', sid + '.png'), raw); }
  }
  if (taken < pool.n) throw new Error(pool.dir + ' gave only ' + taken + '/' + pool.n + ' valid samples');
}
fs.mkdirSync(path.join(OUT, 'labels'), { recursive: true });
for (const r of rows) fs.writeFileSync(path.join(OUT, r.text_path), r.ground_truth + '\n');
fs.writeFileSync(path.join(OUT, 'manifest.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
fs.writeFileSync(path.join(OUT, 'manifest.csv'), H.toCsv(rows));
fs.writeFileSync(path.join(OUT, 'SOURCE.json'), JSON.stringify({
  benchmark: 'T17 HW100 — Vietnamese handwriting OCR benchmark', count: rows.length,
  split_counts: { dev: NDEV, test: NTEST }, split_rule: 'dev = 0916_Data_Samples_2 (public training set), test = 1015_Private_Test (separate private test set); writer ids are not published by the source, so writer independence is by collection batch only',
  seed: SEED, source: H.SOURCE, label_origin: 'labels.json written by the dataset authors; never generated by OCR',
  selection_log: { scanned: log.scanned, rejected: Object.fromEntries(Object.entries(log.rejected).map(([k, v]) => [k, v.length])) },
  rejected_files: log.rejected
}, null, 1) + '\n');
console.log('HW100:', rows.length, 'pairs', '(scanned', log.scanned + ')');
for (const [k, v] of Object.entries(log.rejected)) console.log('  rejected', v.length, k);
