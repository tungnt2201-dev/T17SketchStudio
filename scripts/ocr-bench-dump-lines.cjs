// Writes the text-line images found by vision/ocr-prep.js for every bench sample (for testing other
// recognisers, e.g. the VietOCR PoC). node scripts/ocr-bench-dump-lines.cjs --samples DIR --out DIR [--scan handwriting] [--mask]
'use strict';
const fs = require('node:fs'), path = require('node:path');
const PNG = require('../tests/png.cjs'), Prep = require('../vision/ocr-prep.js');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const S = path.resolve(arg('--samples', '.cache/bench/samples')), O = path.resolve(arg('--out', '.cache/bench/lines'));
const SCAN = arg('--scan', null), Scan = SCAN ? require('../scan/scan-core.js') : null, mask = process.argv.includes('--mask');
fs.mkdirSync(O, { recursive: true }); const index = {};
for (const f of fs.readdirSync(S).filter(f => f.endsWith('.png') && fs.existsSync(path.join(S, f.replace(/\.png$/, '.gt.txt')))).sort()) {
  let im = PNG.decode(fs.readFileSync(path.join(S, f)));
  if (Scan) im = Scan.processPage(im, Object.assign(Scan.defaultJob(SCAN), { autoCrop: false }), { limit: Math.min(2400, Math.round(Math.max(im.width, im.height) * 1.2)) }).image;
  const seg = Prep.segment(im); index[f] = [];
  seg.lines.forEach((l, i) => { const li = Prep.lineImage(seg, l, { target: 40, mask }); const n = f.replace(/\.png$/, '') + '_L' + String(i).padStart(3, '0') + '.png'; fs.writeFileSync(path.join(O, n), PNG.encode(li, { gray: true })); index[f].push(n); });
}
fs.writeFileSync(path.join(O, 'index.json'), JSON.stringify(index, null, 1)); console.log('pages', Object.keys(index).length, 'lines', Object.values(index).reduce((a, b) => a + b.length, 0));
