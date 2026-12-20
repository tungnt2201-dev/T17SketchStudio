// Download the 100 HW100 images listed in bench/hw100/manifest.jsonl (pinned commit of the source mirror) and check
// each SHA-256. Images are not stored in this repository (the source does not grant redistribution).
//   node scripts/hw100/fetch.cjs [--manifest bench/hw100/manifest.jsonl] [--out .cache/hw100/HW100]
// Writes OUT/images/*.png and copies the manifests + labels next to them, so OUT is a complete 100-pair dataset.
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { execFileSync } = require('node:child_process');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const root = path.join(__dirname, '../..');
const MAN = path.resolve(arg('--manifest', path.join(root, 'bench/hw100/manifest.jsonl')));
const OUT = path.resolve(arg('--out', path.join(root, '.cache/hw100/HW100')));
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
async function get(url) {
  try { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); return Buffer.from(await r.arrayBuffer()); }
  catch (e) { return execFileSync('curl', ['-fsSL', '--retry', '3', url], { maxBuffer: 64 << 20 }); } // curl honours HTTPS_PROXY
}
(async () => {
  const rows = fs.readFileSync(MAN, 'utf8').trim().split('\n').map(JSON.parse), src = path.dirname(MAN);
  fs.mkdirSync(path.join(OUT, 'images'), { recursive: true }); fs.mkdirSync(path.join(OUT, 'labels'), { recursive: true });
  let ok = 0, cached = 0; const bad = [];
  for (const r of rows) {
    const dest = path.join(OUT, r.image_path);
    if (fs.existsSync(dest) && sha(fs.readFileSync(dest)) === r.sha256) { cached++; ok++; continue; }
    try { const b = await get(r.source_url); if (sha(b) !== r.sha256) throw new Error('SHA-256 mismatch'); fs.writeFileSync(dest, b); ok++; process.stdout.write('.'); }
    catch (e) { bad.push(r.id + ': ' + e.message); }
  }
  for (const f of ['manifest.jsonl', 'manifest.csv', 'SOURCE.json', 'README.md']) if (fs.existsSync(path.join(src, f)) && path.resolve(src) !== OUT) fs.copyFileSync(path.join(src, f), path.join(OUT, f));
  for (const r of rows) fs.writeFileSync(path.join(OUT, r.text_path), r.ground_truth + '\n');
  console.log('\nHW100:', ok + '/' + rows.length, 'images ok (' + cached + ' already here) in', OUT);
  if (bad.length) { console.error('FAILED:\n  ' + bad.join('\n  ') + '\nCheck the network (raw.githubusercontent.com must be reachable) and run again; nothing partial is reported as complete.'); process.exit(1); }
})();
