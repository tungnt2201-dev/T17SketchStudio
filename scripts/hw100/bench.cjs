// HW100 benchmark: OCR engines of the app on the 100 real handwritten Vietnamese lines (bench/hw100).
//   node scripts/hw100/fetch.cjs                       # once: images into .cache/hw100/HW100
//   node scripts/hw100/bench.cjs [--configs a,b] [--limit N] [--json bench/hw100/results.json] [--report docs/HW100_BENCH.md]
// Configs (all offline, same code the app runs):
//   tess-app        the app's Tesseract path today: tessdata_fast vie+eng, PSM 3, words < 45% dropped, Vietnamese
//                   syllable fix + lexicon (vision/ocr-worker.js)
//   tess-app-raw    same without the Vietnamese fix
//   tess-best-line  tessdata_best, the whole strip as one line (PSM 7): best case for Tesseract on line crops
//   viet-app        VietOCR pack through the app pipeline (line finder + recogniser + fix), as vision/onnx-worker.js
//   viet-line       VietOCR on the whole strip, no line finder, no fix (recogniser alone)
//   viet-line+vi    viet-line + Vietnamese fix + lexicon
//   viet-strip      proposed app fix: a one-line crop skips the line finder, background-normalised (Prep.normalise)
//   *+scan          the same after Smart Scan "Handwriting" (scan/scan-core.js, no paper crop: samples are crops)
'use strict';
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '../..');
const PNG = require('../../tests/png.cjs');
const M = require('./lib.cjs');
const Vi = require('../../vision/vi-text.js'), Pipe = require('../../vision/ocr-pipeline.js'), Viet = require('../../vision/vietocr.js');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const DATA = path.resolve(arg('--data', path.join(root, '.cache/hw100/HW100')));
const TESS = path.resolve(arg('--tessdata', path.join(root, '.cache/bench/tessdata')));
const HAND = path.resolve(arg('--hand', path.join(root, '.cache/vietocr-onnx')));
const LEX = path.resolve(arg('--lexicon', path.join(root, '.cache/bench/langdata/vie.wordlist')));
const BASE = {
  'tess-app': { tess: 'fast', legacy: true, correct: true, lexicon: true },
  'tess-app-raw': { tess: 'fast', legacy: true },
  'tess-best-line': { tess: 'best', psm: '7' },
  'viet-app': { hand: true, pipeline: true, correct: true, lexicon: true },
  'viet-line': { hand: true },
  'viet-line+vi': { hand: true, correct: true, lexicon: true },
  // proposed fix for single-line crops (sent to the OCR thread): background-normalised strip as one line + fix
  'viet-strip': { hand: true, normalise: true, correct: true, lexicon: true }
};
const CONFIGS = {}; for (const [k, v] of Object.entries(BASE)) { CONFIGS[k] = v; CONFIGS[k + '+scan'] = Object.assign({ scan: 'handwriting' }, v); }
const want = arg('--configs', 'tess-app,tess-app-raw,tess-best-line,viet-app,viet-line,viet-line+vi,tess-app+scan,viet-app+scan,viet-line+scan').split(',');
const limit = +arg('--limit', 0);

function resize(im, s) { const W = Math.max(1, Math.round(im.width * s)), H = Math.max(1, Math.round(im.height * s)), o = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) { const fy = Math.min(im.height - 1, Math.max(0, (y + .5) / s - .5)), y0 = Math.floor(fy), y1 = Math.min(im.height - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < W; x++) { const fx = Math.min(im.width - 1, Math.max(0, (x + .5) / s - .5)), x0 = Math.floor(fx), x1 = Math.min(im.width - 1, x0 + 1), tx = fx - x0;
      for (let c = 0; c < 4; c++) { const a = im.data[(y0 * im.width + x0) * 4 + c], b = im.data[(y0 * im.width + x1) * 4 + c], d = im.data[(y1 * im.width + x0) * 4 + c], e = im.data[(y1 * im.width + x1) * 4 + c];
        o[(y * W + x) * 4 + c] = (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty; } } } return { width: W, height: H, data: o }; }
const workers = {};
async function tessWorker(model) { if (workers[model]) return workers[model]; const T = require('tesseract.js');
  return (workers[model] = await T.createWorker(['vie', 'eng'], 1, { langPath: path.join(TESS, model), gzip: false, cacheMethod: 'none', workerPath: path.join(root, 'scripts/lib/tess-node-worker.cjs') })); }
function linesOf(r) { const out = []; for (const bl of r.data.blocks || []) for (const p of bl.paragraphs || []) for (const ln of p.lines || []) out.push({ text: ln.text.trim(), words: (ln.words || []).map(w => ({ text: w.text.trim(), conf: w.confidence / 100 })) }); return out; }
async function runTess(w, im, cfg) {
  if (cfg.legacy) { // vision/ocr-worker.js recognize(): same scale rule, PSM 3, minConf 45, keep line text
    const s = Math.max(im.width, im.height) < 700 ? Math.min(2, 1000 / Math.max(im.width, im.height)) : Math.min(1, 3600 / Math.max(im.width, im.height));
    await w.setParameters({ tessedit_pageseg_mode: '3', tessedit_char_whitelist: '', preserve_interword_spaces: '1' });
    const r = await w.recognize(PNG.encode(s === 1 ? im : resize(im, s), { gray: true }), {}, { blocks: true, text: true });
    return linesOf(r).filter(l => l.words.some(x => x.conf >= .45 && /[\p{L}\p{N}]/u.test(x.text))).map(l => l.text.replace(/\s+/g, ' '));
  }
  await w.setParameters({ tessedit_pageseg_mode: cfg.psm, preserve_interword_spaces: '1' });
  const r = await w.recognize(PNG.encode(im, { gray: true }), {}, { blocks: true, text: true });
  return linesOf(r).map(l => l.text.replace(/\s+/g, ' ')).filter(Boolean);
}
let hand = null;
function normalised(im) { const N = require('../../vision/ocr-prep.js').normalise(im), d = new Uint8ClampedArray(im.width * im.height * 4);
  for (let i = 0; i < im.width * im.height; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = N.gray[i]; d[i * 4 + 3] = 255; } return { width: im.width, height: im.height, data: d }; }
(async () => {
  const rows = fs.readFileSync(path.join(DATA, 'manifest.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const missing = rows.filter(r => !fs.existsSync(path.join(DATA, r.image_path)));
  if (missing.length) throw new Error(missing.length + ' images missing in ' + DATA + ' — run: node scripts/hw100/fetch.cjs');
  const sample = limit ? rows.filter((_, i) => i % Math.ceil(rows.length / limit) === 0) : rows;
  const lexWords = fs.existsSync(LEX) ? fs.readFileSync(LEX, 'utf8').split('\n') : null;
  const Scan = require('../../scan/scan-core.js'), scanCache = {};
  const scanned = (im, id) => scanCache[id] || (scanCache[id] = Scan.processPage(im, Object.assign(Scan.defaultJob('handwriting'), { autoCrop: false }), { limit: Math.min(2400, Math.round(Math.max(im.width, im.height) * 1.2)) }).image);
  const out = { generated: new Date().toISOString(), dataset: 'bench/hw100', node: process.version, cpu: require('node:os').cpus()[0].model, configs: {} };
  for (const name of want) {
    const cfg = CONFIGS[name]; if (!cfg) throw new Error('unknown config ' + name);
    Vi.setLexicon(cfg.lexicon && lexWords ? lexWords : []);
    if (cfg.hand && !hand) hand = await require('../lib/vietocr-node.cjs').open(HAND, { threads: +arg('--threads', 1) });
    const w = cfg.tess ? await tessWorker(cfg.tess) : null;
    const res = []; let peak = process.memoryUsage().rss; const t0 = Date.now();
    for (const r of sample) {
      let im = PNG.decode(fs.readFileSync(path.join(DATA, r.image_path))); if (cfg.scan) im = scanned(im, r.id);
      const t1 = Date.now(); let lines;
      if (cfg.tess) { lines = await runTess(w, im, cfg); if (cfg.correct) lines = lines.map(l => Vi.correctLine(l).text); }
      else if (cfg.pipeline) lines = (await Pipe.recognizePage(im, Viet.engine(hand.sess, hand.vocab), { layout: 'lines', target: 40, languages: ['vie'], correct: true, minConfidence: .05, minLineConf: .4 })).detections.map(d => d.text);
      else { if (cfg.normalise) im = normalised(im); const t = (await Viet.recognizeLine(im, hand.sess, hand.vocab)).text; lines = [cfg.correct ? Vi.correctLine(t).text : t]; }
      const hyp = lines.join(' '); peak = Math.max(peak, process.memoryUsage().rss);
      res.push(Object.assign({ id: r.id, split: r.split, hyp, ms: Date.now() - t1 }, M.score(hyp, r.ground_truth)));
    }
    const all = M.sum(res), dev = M.sum(res.filter(x => x.split === 'dev')), test = M.sum(res.filter(x => x.split === 'test'));
    out.configs[name] = { cfg, sec: (Date.now() - t0) / 1000, msPerImage: Math.round(res.reduce((a, x) => a + x.ms, 0) / res.length), peakRssMB: Math.round(peak / 1048576), all, dev, test, rows: res };
    const p = v => (100 * v).toFixed(1) + '%';
    console.log(name.padEnd(16), 'CER', p(all.cer), 'WER', p(all.wer), 'dấu', p(all.markErr), '| dev CER', p(dev.cer), 'test CER', p(test.cer), '|', out.configs[name].msPerImage, 'ms/ảnh', out.configs[name].peakRssMB, 'MB');
  }
  for (const w of Object.values(workers)) await w.terminate();
  const js = arg('--json', null); if (js) fs.writeFileSync(js, JSON.stringify(out, null, 1) + '\n');
  const rep = arg('--report', null); if (rep) fs.writeFileSync(rep, require('./report.cjs').markdown(out));
  if (hand) await hand.close();
})().catch(e => { console.error(e); process.exit(1); });
