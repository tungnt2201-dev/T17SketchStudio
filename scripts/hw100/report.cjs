// Markdown table for scripts/hw100/bench.cjs results (also: node scripts/hw100/report.cjs results.json > out.md).
'use strict';
const p = v => (100 * v).toFixed(1) + '%';
function markdown(o) {
  const names = Object.keys(o.configs);
  let s = '| Cấu hình | CER | WER | CER bỏ dấu | Lỗi dấu (thanh / mũ-móc) | CER dev (80) | CER test (20) | ms/ảnh | RAM đỉnh |\n|---|---|---|---|---|---|---|---|---|\n';
  for (const n of names) { const c = o.configs[n], a = c.all;
    s += '| `' + n + '` | ' + p(a.cer) + ' | ' + p(a.wer) + ' | ' + p(a.letters) + ' | ' + p(a.markErr) + ' (' + p(a.toneErr) + ' / ' + p(a.shapeErr) + ') | ' + p(c.dev.cer) + ' | ' + p(c.test.cer) + ' | ' + c.msPerImage + ' | ' + c.peakRssMB + ' MB |\n'; }
  return s + '\nĐo bằng `node scripts/hw100/bench.cjs` trên ' + (o.cpu || 'CPU') + ', Node ' + (o.node || '') + ', ' + (o.generated || '') + '.\n';
}
module.exports = { markdown };
if (require.main === module) process.stdout.write(markdown(JSON.parse(require('node:fs').readFileSync(process.argv[2], 'utf8'))));
