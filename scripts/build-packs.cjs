// Builds the Core/Optional .t17model packs and the pre-installed Data/Models tree for the portable release.
// Sources: the publishers' HTTPS files declared in electron/vision/catalog.cjs (runtimes may also come from
// the pinned devDependencies in node_modules: same bytes, same SHA-256). Every byte is checked against the catalog.
//   node scripts/build-packs.cjs [--out .cache/packs] [--modules core|all|id,id] [--layout dist/T17SketchStudio/Data] [--platform win-x64]
// --modules all leaves out packs marked releasePack: false (SenOCR-Vi ~0.9 GB + its native runtime): name them to build them.
// --platform picks the native files of platform-specific packs (default: this machine); the release builds win-x64.
'use strict';
const fs = require('node:fs'), path = require('node:path'), { execFileSync } = require('node:child_process');
const catalog = require('../electron/vision/catalog.cjs'), P = require('../electron/vision/pack.cjs'), { readTarGz } = require('../electron/vision/zip.cjs');
const { VisionManager } = require('../electron/vision/manager.cjs');
const root = path.join(__dirname, '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = path.resolve(arg('--out', path.join(root, '.cache', 'packs')));
const srcCache = path.join(root, '.cache', 'sources');
const want = arg('--modules', 'all');
const layout = arg('--layout', null);
const platform = arg('--platform', P.platformKey());
fs.mkdirSync(out, { recursive: true }); fs.mkdirSync(srcCache, { recursive: true });

const NODE_MODULES = { // tarball url -> local package dir (same published bytes)
  'https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-1.5.0.tgz': 'node_modules/@mediapipe/tasks-vision',
  'https://registry.npmjs.org/tesseract.js/-/tesseract.js-7.0.0.tgz': 'node_modules/tesseract.js',
  'https://registry.npmjs.org/tesseract.js-core/-/tesseract.js-core-7.0.0.tgz': 'node_modules/tesseract.js-core',
  'https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.22.0.tgz': 'node_modules/onnxruntime-web',
  'https://registry.npmjs.org/onnxruntime-node/-/onnxruntime-node-1.31.1.tgz': 'node_modules/onnxruntime-node',
  'https://registry.npmjs.org/onnxruntime-common/-/onnxruntime-common-1.31.1.tgz': 'node_modules/onnxruntime-node/node_modules/onnxruntime-common'
};
async function download(url) {
  const f = path.join(srcCache, P.sha256(Buffer.from(url)).slice(0, 16) + '-' + path.basename(new URL(url).pathname));
  if (fs.existsSync(f)) return fs.readFileSync(f);
  console.log('  download', url);
  try { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); }
  catch (e) { execFileSync('curl', ['-fsSL', '--retry', '3', '-o', f, url], { stdio: 'inherit' }); } // curl honours HTTPS_PROXY
  return fs.readFileSync(f);
}
async function fileBytes(f) {
  const s = f.source;
  if (s.local) { const p = path.join(root, s.local); if (fs.existsSync(p)) return fs.readFileSync(p); if (!s.url && !s.parts) return null; } // built here (scripts/vietocr), else the hosted copy
  if (s.member) {
    const local = NODE_MODULES[s.url] && path.join(root, NODE_MODULES[s.url], s.member.replace(/^package\//, ''));
    if (local && fs.existsSync(local)) { const b = fs.readFileSync(local); if (P.sha256(b) === f.sha256) return b; }
    const tgz = await download(s.url); return readTarGz(tgz, new Set([s.member]), 512 * 2 ** 20).get(s.member);
  }
  if (s.parts) return Buffer.concat(await Promise.all(s.parts.map(async pt => { const b = await download(pt.url); if (P.sha256(b) !== pt.sha256) throw new Error('part SHA-256 mismatch ' + pt.url); return b; })));
  return download(s.url);
}
(async () => {
  const mods = catalog.MODULES.filter(m => m.status === 'available' && P.supports(m, platform) && (want === 'all' ? m.releasePack !== false : (want === 'core' ? m.tier === 'core' : want.split(',').includes(m.id))));
  const built = [], skipped = [];
  for (const c of mods) {
    const license = fs.readFileSync(path.join(root, 'electron/vision/licenses', c.licenseFile || 'Apache-2.0.txt'), 'utf8');
    const files = [];
    if (c.files.some(f => f.source.local && !f.source.url && !f.source.parts && !fs.existsSync(path.join(root, f.source.local)))) { // e.g. CI without the converted model
      if (process.argv.includes('--strict')) throw new Error('missing local model files for ' + c.id + ' (see scripts/vietocr/README.md)');
      console.log('skip', c.id, '(local model files not built: see scripts/vietocr/README.md)'); skipped.push(c.id); continue;
    }
    for (const f of P.filesFor(c, platform)) {
      const b = await fileBytes(f);
      if (!b || b.length !== f.size || P.sha256(b) !== f.sha256) throw new Error('SHA-256 mismatch for ' + c.id + '/' + f.path);
      files.push({ path: f.path, data: b, role: f.role });
    }
    const m = P.catalogManifest(c, platform); delete m.models; delete m.assets; delete m.sha256;
    const pack = P.buildPack({ manifest: m, files, license, attribution: m.attribution });
    const name = c.id + '-' + c.version + (c.platforms ? '-' + platform : '') + '.t17model'; fs.writeFileSync(path.join(out, name), pack);
    built.push({ id: c.id, file: name, bytes: pack.length, payload: files.reduce((s, f) => s + f.data.length, 0) });
    console.log('pack', name, (pack.length / 1048576).toFixed(2), 'MiB');
  }
  fs.writeFileSync(path.join(out, 'packs.json'), JSON.stringify(built, null, 2));
  if (layout) { // pre-install into a portable Data/ folder (what the release zip ships)
    const vm = new VisionManager({ root: path.resolve(layout), appVersion: require('../package.json').version, platform });
    const ordered = []; const visit = id => { if (ordered.includes(id)) return; for (const d of catalog.get(id).dependencies) visit(d); ordered.push(id); };
    for (const b of built) if (catalog.get(b.id).tier === 'core') visit(b.id);
    for (const id of ordered) { if (!vm.installed(id)) vm.installPack(fs.readFileSync(path.join(out, built.find(b => b.id === id).file))); }
    console.log('pre-installed', ordered.length, 'modules into', layout, (vm.usage().modelsBytes / 1048576).toFixed(1), 'MiB');
  }
})().catch(e => { console.error(e); process.exit(1); });
