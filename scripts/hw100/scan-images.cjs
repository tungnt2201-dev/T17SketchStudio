// Write Smart Scan ("Handwriting" mode, no paper crop) copies of a dataset's images, for recognisers outside Node
// (scripts/ocr-train/finetune_vietocr.py --predict). Same settings as scripts/hw100/bench.cjs "+scan" configs.
//   node scripts/hw100/scan-images.cjs --data .cache/hw100/HW100 --out .cache/hw100/HW100-scan
'use strict';
const fs = require('node:fs'), path = require('node:path');
const PNG = require('../../tests/png.cjs'), Scan = require('../../scan/scan-core.js');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const DATA = path.resolve(arg('--data', '.cache/hw100/HW100')), OUT = path.resolve(arg('--out', '.cache/hw100/HW100-scan'));
const rows = fs.readFileSync(path.join(DATA, 'manifest.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
fs.mkdirSync(path.join(OUT, 'images'), { recursive: true });
for (const r of rows) {
  const im = PNG.decode(fs.readFileSync(path.join(DATA, r.image_path)));
  const s = Scan.processPage(im, Object.assign(Scan.defaultJob('handwriting'), { autoCrop: false }), { limit: Math.min(2400, Math.round(Math.max(im.width, im.height) * 1.2)) }).image;
  fs.writeFileSync(path.join(OUT, r.image_path), PNG.encode(s));
}
fs.copyFileSync(path.join(DATA, 'manifest.jsonl'), path.join(OUT, 'manifest.jsonl'));
console.log('Smart Scan copies:', rows.length, '->', OUT);
