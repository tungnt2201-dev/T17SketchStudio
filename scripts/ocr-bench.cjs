// Vietnamese OCR benchmark: character / word error rate of the OCR pipelines on bench samples.
//   node scripts/ocr-bench.cjs [--samples .cache/bench/samples] [--configs base,best-lines,...] [--only hand_] [--report docs/OCR_VI_BENCH.md]
// Samples: scripts/ocr-bench-make.cjs (synthetic, with ground truth). Extra real photos can be added as
// NAME.png + NAME.gt.txt in the same folder (kind "real" when NAME starts with real_).
// Models: .cache/bench/tessdata/{fast,best} (tessdata_fast / tessdata_best, Apache-2.0) — see docs/OCR_VI_BENCH.md.
'use strict';
const fs = require('node:fs'), path = require('node:path');
const T = require('tesseract.js');
const PNG = require('../tests/png.cjs');
const Pipe = require('../vision/ocr-pipeline.js'), Vi = require('../vision/vi-text.js'); const Viet = require('../vision/vietocr.js');
const root = path.join(__dirname, '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SAMPLES = path.resolve(arg('--samples', path.join(root, '.cache/bench/samples')));
const TESS = path.join(root, '.cache/bench/tessdata');
const LEX = path.join(root, '.cache/bench/langdata/vie.wordlist');
const CONFIGS = {
  // what v0.8.0 does: fast models, whole page PSM 3, words < 45% dropped, no clean-up
  'base': { model: 'fast', legacy: true },
  'base+vi': { model: 'fast', legacy: true, correct: true },
  'base+vi+lex': { model: 'fast', legacy: true, correct: true, lexicon: true },
  'best-legacy': { model: 'best', legacy: true },
  'best-legacy+vi+lex': { model: 'best', legacy: true, correct: true, lexicon: true },
  'best-page': { model: 'best', layout: 'page', correct: false },
  'fast-page': { model: 'fast', layout: 'page', correct: false },
  'fast-page-legacy': { model: 'fast', layout: 'page', scale: 'legacy', correct: false },
  'fast-page-keep': { model: 'fast', layout: 'page', scale: 'legacy', dropGraphics: false, correct: false },
  'fast-lines': { model: 'fast', layout: 'lines', correct: false },
  'best-lines': { model: 'best', layout: 'lines', correct: false },
  'best-lines+vi': { model: 'best', layout: 'lines', correct: true },
  'best-lines+vi+lex': { model: 'best', layout: 'lines', correct: true, lexicon: true },
  'fast-lines+vi+lex': { model: 'fast', layout: 'lines', correct: true, lexicon: true },
  // VietOCR handwriting pack through the app's own JS (vision/vietocr.js + onnxruntime-web), model files in --hand DIR
  'hand': { hand: true, layout: 'lines', target: 40, correct: false },
  'hand+vi': { hand: true, layout: 'lines', target: 40, correct: true },
  'hand+vi+lex': { hand: true, layout: 'lines', target: 40, correct: true, lexicon: true },
  // SenOCR-Vi (PaddleOCR-VL fine-tuned for Vietnamese) per region from the line finder, unmasked crops
  'vl': { vl: true, layout: 'lines', target: 48, mask: false, correct: false },
  'vl+vi': { vl: true, layout: 'lines', target: 48, mask: false, correct: true, lexicon: true }
};
const HAND = path.resolve(arg('--hand', path.join(root, '.cache/vietocr-onnx'))); let handS = null;
const VLDIR = path.resolve(arg('--vl', path.join(root, '.cache/senocr-onnx'))); let vlS = null; const Sen = require('../vision/senocr.js');
// --external NAME=results.json (from another recogniser on the dumped line images, e.g. the VietOCR PoC)
for (const e of process.argv.filter((a, i) => process.argv[i - 1] === '--external')) { const [n, f] = e.split('='); CONFIGS[n] = { external: JSON.parse(fs.readFileSync(f, 'utf8')) }; }
const want = arg('--configs', Object.keys(CONFIGS).join(',')).split(',');
const only = arg('--only', ''); const UNORDERED = process.argv.includes('--unordered');
const SUMS = ['chars', 'cerE', 'words', 'werE', 'baseE', 'gtLines', 'found', 'extra', 'boxGt', 'boxDet', 'boxHit', 'boxIou'];
const limit = +arg('--limit', 0);
// --scan document|handwriting|sketch: run the page through Smart Scan first (same core as the app; no paper crop
// because samples are already cropped), at the size the app uses for OCR: min(2400, 1.2 × the photo).
const SCAN = arg('--scan', null); const Scan = SCAN ? require('../scan/scan-core.js') : null; const scanCache = {};
function scanned(im, f) { if (scanCache[f]) return scanCache[f]; const job = Object.assign(Scan.defaultJob(SCAN), { autoCrop: process.argv.includes('--crop') });
  const r = Scan.processPage(im, job, { limit: Math.min(2400, Math.round(Math.max(im.width, im.height) * 1.2)) }); return (scanCache[f] = r.image); }

function lev(a, b) { const n = a.length, m = b.length; if (!n) return m; if (!m) return n; let p = new Uint32Array(m + 1), c = new Uint32Array(m + 1); for (let j = 0; j <= m; j++) p[j] = j;
  for (let i = 1; i <= n; i++) { c[0] = i; for (let j = 1; j <= m; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); [p, c] = [c, p]; } return p[m]; }
const norm = s => Vi.nfc(s).replace(/[–—−]/g, '-').replace(/\s+/g, ' ').trim();
const strip = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
// --unordered: page-level scoring for photos with drawings, where reading order is not defined (labels on a sketch):
// every true line is matched to its best recognised line (greedy, lowest error first); unmatched true lines count
// as fully missed; recognised lines that match nothing are reported as extra text.
function scoreUnordered(hypLines, gtText) {
  const G = gtText.split('\n').map(norm).filter(Boolean), H = hypLines.map(norm).filter(Boolean), pairs = [];
  G.forEach((g, i) => H.forEach((h, j) => pairs.push([lev([...h], [...g]) / [...g].length, i, j])));
  pairs.sort((a, b) => a[0] - b[0]); const gi = new Set(), hj = new Set(), m = {};
  for (const [c, i, j] of pairs) { if (c >= 1 || gi.has(i) || hj.has(j)) continue; gi.add(i); hj.add(j); m[i] = j; }
  let cerE = 0, chars = 0, werE = 0, words = 0, baseE = 0, found = 0;
  G.forEach((g, i) => { const h = m[i] != null ? H[m[i]] : ''; const gw = g.split(' '), hw = h ? h.split(' ') : []; chars += [...g].length; words += gw.length;
    const e = lev([...h], [...g]); cerE += e; werE += lev(hw, gw); baseE += lev([...strip(h)], [...strip(g)]); if (e / [...g].length < .5) found++; });
  const extra = H.filter((_, j) => !hj.has(j)).reduce((a, h) => a + [...h].length, 0);
  return { chars, cerE, words, werE, baseE, gtLines: G.length, found, extra };
}
// Line boxes (synthetic pages carry *.boxes.json): a true line is detected when a recognised line box overlaps it
// with IoU >= 0.5. Reports recall, precision and the mean IoU of the matched pairs.
function scoreBoxes(dets, boxes) {
  const iou = (a, b) => { const x0 = Math.max(a[0], b[0]), y0 = Math.max(a[1], b[1]), x1 = Math.min(a[2], b[2]), y1 = Math.min(a[3], b[3]); const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0); return i ? i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i) : 0; };
  const D = dets.filter(d => d.bbox).map(d => [d.bbox.x, d.bbox.y, d.bbox.x + d.bbox.w, d.bbox.y + d.bbox.h]), used = new Set(); let hit = 0, sum = 0;
  for (const g of boxes) { let best = -1, v = 0; D.forEach((d, k) => { if (used.has(k)) return; const u = iou(g, d); if (u > v) { v = u; best = k; } }); if (v >= .5) { used.add(best); hit++; sum += v; } }
  return { boxGt: boxes.length, boxDet: D.length, boxHit: hit, boxIou: sum };
}
function score(hyp, gt) { const H = norm(hyp), G = norm(gt); const hc = [...H], gc = [...G]; const hw = H.split(' ').filter(Boolean), gw = G.split(' ').filter(Boolean);
  return { chars: gc.length, cerE: lev(hc, gc), words: gw.length, werE: lev(hw, gw), baseE: lev([...strip(H)], [...strip(G)]) }; }

function resize(im, s) { const W = Math.max(1, Math.round(im.width * s)), H = Math.max(1, Math.round(im.height * s)), o = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) { const fy = Math.min(im.height - 1, Math.max(0, (y + .5) / s - .5)), y0 = Math.floor(fy), y1 = Math.min(im.height - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < W; x++) { const fx = Math.min(im.width - 1, Math.max(0, (x + .5) / s - .5)), x0 = Math.floor(fx), x1 = Math.min(im.width - 1, x0 + 1), tx = fx - x0;
      for (let c = 0; c < 4; c++) { const a = im.data[(y0 * im.width + x0) * 4 + c], b = im.data[(y0 * im.width + x1) * 4 + c], d = im.data[(y1 * im.width + x0) * 4 + c], e = im.data[(y1 * im.width + x1) * 4 + c];
        o[(y * W + x) * 4 + c] = (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty; } } } return { width: W, height: H, data: o }; }
function linesOf(r) { const out = []; for (const bl of r.data.blocks || []) for (const p of bl.paragraphs || []) for (const ln of p.lines || []) out.push({ text: ln.text.trim(), conf: ln.confidence / 100, bbox: ln.bbox, words: (ln.words || []).map(w => ({ text: w.text.trim(), conf: w.confidence / 100, bbox: w.bbox })) }); return out; }
const workers = {};
async function worker(model) { if (workers[model]) return workers[model]; const w = await T.createWorker(['vie', 'eng'], 1, { langPath: path.join(TESS, model), gzip: false, cacheMethod: 'none', workerPath: path.join(__dirname, 'lib/tess-node-worker.cjs') }); workers[model] = w; return w; }
function engineOf(w) { return { async recognize(im, o) { await w.setParameters({ tessedit_pageseg_mode: o.psm || '7', preserve_interword_spaces: '1' }); const r = await w.recognize(PNG.encode(im, { gray: true }), {}, { blocks: true, text: true }); return { lines: linesOf(r) }; } }; }
async function runLegacy(w, im) { // exact copy of the v0.8.0 worker logic (scale rule, PSM 3, minConf 45, line text)
  const s = Math.max(im.width, im.height) < 700 ? Math.min(2, 1000 / Math.max(im.width, im.height)) : Math.min(1, 3600 / Math.max(im.width, im.height));
  const r = await engineOf(w).recognize(s === 1 ? im : resize(im, s), { psm: '3' });
  return r.lines.filter(l => l.words.some(x => x.conf >= .45 && /[\p{L}\p{N}]/u.test(x.text))).map(l => l.text.replace(/\s+/g, ' '));
}
(async () => {
  let samples = fs.readdirSync(SAMPLES).filter(f => f.endsWith('.png') && fs.existsSync(path.join(SAMPLES, f.replace(/\.png$/, '.gt.txt')))).sort();
  if (only) samples = samples.filter(f => only.split('|').some(o => f.includes(o)));
  if (limit) samples = samples.filter((_, i) => i % Math.ceil(samples.length / limit) === 0);
  const lexWords = fs.existsSync(LEX) ? fs.readFileSync(LEX, 'utf8').split('\n') : null;
  const results = {}; const examples = {};
  for (const name of want) {
    const cfg = CONFIGS[name]; if (!cfg) throw new Error('unknown config ' + name);
    if (cfg.lexicon && lexWords) Vi.setLexicon(lexWords); else Vi.setLexicon([]);
    if (cfg.hand && !handS) handS = await require('./lib/vietocr-node.cjs').open(HAND, { threads: +arg('--threads', 1) });
    if (cfg.vl && !vlS) vlS = await require('../electron/vision/senocr-node.cjs').open(VLDIR, { threads: +arg('--threads', 4) });
    const w = cfg.external || cfg.hand || cfg.vl ? null : await worker(cfg.model); const t0 = Date.now(); const rows = [];
    for (const f of samples) {
      let im = cfg.external ? null : PNG.decode(fs.readFileSync(path.join(SAMPLES, f))); if (SCAN && im) im = scanned(im, f); const gt = fs.readFileSync(path.join(SAMPLES, f.replace(/\.png$/, '.gt.txt')), 'utf8');
      let lines, dets = null;
      if (cfg.external) { lines = cfg.external.lines[f] || []; if (cfg.correct) lines = lines.map(l => Vi.correctLine(l).text); }
      else if (cfg.legacy) { lines = await runLegacy(w, im); if (cfg.correct) lines = lines.map(l => Vi.correctLine(l).text); }
      else { const r = await Pipe.recognizePage(im, cfg.vl ? Sen.engine(vlS.sess, vlS.meta) : cfg.hand ? Viet.engine(handS.sess, handS.vocab) : engineOf(w), { layout: cfg.layout, correct: cfg.correct, languages: ['vie', 'eng'], target: +arg('--target', 0) || cfg.target, mask: process.argv.includes('--nomask') ? false : cfg.mask, scale: cfg.scale, dropGraphics: cfg.dropGraphics, minLineConf: cfg.hand || cfg.vl ? +arg('--min-line', cfg.vl ? 0 : .4) : 0 }); lines = r.detections.map(d => d.text); dets = r.detections; }
      const kind = f.split('_')[0], variant = f.split('_')[2] || '';
      const bx = path.join(SAMPLES, f.replace(/\.png$/, '.boxes.json'));
      if (process.env.T17_BENCH_DUMP) fs.writeFileSync(path.join(process.env.T17_BENCH_DUMP, path.basename(f) + '.' + name + '.txt'), (dets ? dets.map(d => (d.confidence * 100 | 0) + '\t' + d.words.map(w => w.conf * 100 | 0).join(',') + '\t' + JSON.stringify(d.bbox) + '\t' + (d.rot || 0) + '\t' + d.text) : lines).join('\n'));
      rows.push(Object.assign({ f, kind, variant }, UNORDERED ? scoreUnordered(lines, gt) : score(lines.join('\n'), gt), dets && fs.existsSync(bx) ? scoreBoxes(dets, JSON.parse(fs.readFileSync(bx, 'utf8'))) : {}));
      (examples[f] = examples[f] || {})[name] = lines.join(' / ');
    }
    results[name] = { rows, sec: cfg.external ? cfg.external.sec : (Date.now() - t0) / 1000 };
    const agg = groupBy(rows); console.log(name.padEnd(20), Object.entries(agg).map(([k, a]) => k + ' CER ' + pct(a.cerE / a.chars) + ' WER ' + pct(a.werE / a.words) + extraOf(a)).join(' | '), '| ' + results[name].sec.toFixed(0) + ' s');
  }
  for (const w of Object.values(workers)) await w.terminate();
  const rep = arg('--report', null); if (rep) fs.writeFileSync(rep, report(results, examples, samples.length));
  const js = arg('--json', null); if (js) fs.writeFileSync(js, JSON.stringify({ results, examples }, null, 1));
})().catch(e => { console.error(e); process.exit(1); });
function groupBy(rows) { const g = {}; for (const r of rows) for (const k of [r.kind, r.kind + '/' + r.variant, 'all']) { const a = g[k] || (g[k] = { n: 0 }); for (const s of SUMS) a[s] = (a[s] || 0) + (r[s] || 0); a.n++; } return g; }
function extraOf(a) { return (a.gtLines ? ' lines ' + a.found + '/' + a.gtLines + ' extra ' + a.extra : '') + (a.boxGt ? ' box R ' + pct(a.boxHit / a.boxGt) + ' P ' + pct(a.boxHit / Math.max(1, a.boxDet)) + ' IoU ' + (a.boxIou / Math.max(1, a.boxHit)).toFixed(2) : ''); }
function pct(v) { return (100 * v).toFixed(1) + '%'; }
function report(results, examples, n) {
  const names = Object.keys(results), groups = [...new Set(names.flatMap(k => Object.keys(groupBy(results[k].rows))))].sort();
  let s = '# Vietnamese OCR benchmark\n\nGenerated by `node scripts/ocr-bench.cjs` on ' + n + ' pages. CER / WER = character / word error rate (edit distance ÷ length of the true text, lower is better). "Letters" = CER after removing all tone and hat marks (shows how much of the error is diacritics).\n\n';
  s += '| Group | ' + names.map(k => '`' + k + '`').join(' | ') + ' |\n|---|' + names.map(() => '---').join('|') + '|\n';
  for (const g of groups) { s += '| ' + g + ' (' + (groupBy(results[names[0]].rows)[g] || {}).n + ') | ' + names.map(k => { const a = groupBy(results[k].rows)[g]; return a ? 'CER ' + pct(a.cerE / a.chars) + ' · WER ' + pct(a.werE / a.words) + ' · letters ' + pct(a.baseE / a.chars) + extraOf(a).replace(/ (lines|box)/g, ' · $1') : '—'; }).join(' | ') + ' |\n'; }
  s += '| time | ' + names.map(k => results[k].sec.toFixed(0) + ' s').join(' | ') + ' |\n';
  return s;
}
