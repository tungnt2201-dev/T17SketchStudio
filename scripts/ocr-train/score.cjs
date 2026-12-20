// Score recogniser predictions (JSONL {id, hyp, gt}) with the app's metric code (vision/ocr-metrics.js), so Python
// runs and the Node / in-app benchmarks use one definition of CER, WER and diacritic errors.
//   node scripts/ocr-train/score.cjs NAME=pred.jsonl [NAME2=pred2.jsonl ...] [--json out.json] [--examples 15]
'use strict';
const fs = require('node:fs');
const M = require('../../vision/ocr-metrics.js');
const args = process.argv.slice(2), arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const runs = args.filter((a, i) => a.includes('=') && !(args[i - 1] || '').startsWith('--'));
const out = {}; const p = v => (100 * v).toFixed(1) + '%';
console.log('| Model | Mẫu | CER | WER | CER bỏ dấu | Lỗi dấu | sai thanh | sai mũ/móc | Đúng hết |\n|---|---|---|---|---|---|---|---|---|');
for (const r of runs) {
  const [name, file] = r.split('=');
  const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse).map(x => Object.assign({ id: x.id, hyp: x.hyp, gt: x.gt }, M.score(x.hyp, x.gt)));
  const a = M.sum(rows); out[name] = { summary: a, worst: rows.filter(x => !x.exact).sort((x, y) => y.cerE / y.chars - x.cerE / x.chars).slice(0, +arg('--examples', 15)).map(x => ({ id: x.id, gt: x.gt, hyp: x.hyp })) };
  console.log('| ' + name + ' | ' + a.n + ' | ' + p(a.cer) + ' | ' + p(a.wer) + ' | ' + p(a.letters) + ' | ' + p(a.markErr) + ' | ' + p(a.toneErr) + ' | ' + p(a.shapeErr) + ' | ' + p(a.lineAcc) + ' |');
}
const js = arg('--json', null); if (js) fs.writeFileSync(js, JSON.stringify(out, null, 1) + '\n');
