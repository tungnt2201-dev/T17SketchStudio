// T17 Art Atelier — builds the Semantic Scenes of the comparison photos with the REAL recognition models
// (Face Landmarks + Face Details, OCR, Object, Hand, Pose, Person Segmentation, Animal Vision) inside the
// Electron app, and saves them as JSON next to the photos. scripts/atelier-report.cjs then renders
// Classic and Semantic Assisted from the same photo, preset and parameters.
//
//   npm run packs                                         # real models in .cache/packs
//   xvfb-run -a node scripts/atelier-scenes.cjs [--photos .cache/atelier/photos]
// Each photo <name>.png gets <name>.scene.json (normalised coordinates, same as the app saves).
'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { _electron } = require('playwright');
const catalog = require('../electron/vision/catalog.cjs');
const { VisionManager } = require('../electron/vision/manager.cjs');

const ROOT = path.join(__dirname, '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const PHOTOS = path.resolve(arg('--photos', path.join(ROOT, '.cache', 'atelier', 'photos')));
const PACKS = path.join(ROOT, '.cache', 'packs');
const packFile = id => path.join(PACKS, id + '-' + catalog.get(id).version + '.t17model');
const MODS = ['t17.face-vision', 't17.text-vision', 't17.object-vision', 't17.hand-vision', 't17.pose-vision', 't17.segmentation', 't17.animal-vision'];

// --fresh: one app start per photo. Needed today because Hand Vision and Animal Vision return nothing for the
// second and later photos analysed in the same session (found while building this test set; see docs/ART_ATELIER.md).
if (process.argv.includes('--fresh')) {
  const { execFileSync } = require('node:child_process');
  for (const f of fs.readdirSync(PHOTOS).filter(f => /\.(png|jpe?g)$/i.test(f)).sort())
    process.stdout.write(execFileSync(process.execPath, [__filename, '--photos', PHOTOS, '--only', f], { encoding: 'utf8', env: process.env, timeout: 300000 }));
  process.exit(0);
}
(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 't17-atelier-')), exeDir = path.join(base, 'T17SketchStudio');
  fs.mkdirSync(path.join(exeDir, 'Data'), { recursive: true });
  const vm = new VisionManager({ root: path.join(exeDir, 'Data'), appVersion: require('../package.json').version });
  for (const id of ['t17.runtime.mediapipe', 't17.runtime.tesseract', 't17.ocr-lang.vie', 't17.ocr-lang.eng'].concat(MODS)) {
    if (!fs.existsSync(packFile(id))) { console.log('skip (no pack) ' + id); continue; }
    vm.installPack(fs.readFileSync(packFile(id)));
  }
  const app = await _electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'], env: Object.assign({}, process.env, { T17_EXE_DIR: exeDir }) });
  const page = await app.firstWindow(); page.on('pageerror', e => console.log('[pageerror]', e.message));
  await page.waitForFunction(() => window.T17App && window.T17SemanticUI);
  await page.evaluate(() => window.T17SemanticUI.refreshModules());
  const idle = () => page.waitForFunction(() => !document.getElementById('busy').classList.contains('on'), null, { timeout: 180000 }).then(() => page.waitForTimeout(150));
  const only = arg('--only', ''), files = fs.readdirSync(PHOTOS).filter(f => /\.(png|jpe?g)$/i.test(f) && (!only || f.includes(only))).sort();
  for (const f of files) {
    const b64 = fs.readFileSync(path.join(PHOTOS, f)).toString('base64');
    await page.evaluate(async ([b, n]) => { const bin = Uint8Array.from(atob(b), c => c.charCodeAt(0)); await T17App.addFiles([new File([bin], n, { type: /png$/i.test(n) ? 'image/png' : 'image/jpeg' })]); }, [b64, f]);
    await idle();
    const res = await page.evaluate(async (mods) => {
      const U = T17SemanticUI.state; for (const m of Object.keys(U.modules || {})) U.modules[m] = false; for (const m of mods) U.modules[m] = true;
      const t0 = performance.now(); await T17SemanticUI.analyze(); const sc = T17App.entry().scene;
      return { ms: Math.round(performance.now() - t0), report: document.getElementById('msg').textContent, scene: sc ? JSON.parse(JSON.stringify(sc)) : null };
    }, MODS);
    await idle();
    const out = path.join(PHOTOS, f.replace(/\.(png|jpe?g)$/i, '.scene.json'));
    fs.writeFileSync(out, JSON.stringify(res.scene));
    const kinds = {}; for (const o of (res.scene && res.scene.objects) || []) { const k = o.kind + (o.kind === 'segment' ? ':' + o.label : ''); kinds[k] = (kinds[k] || 0) + 1; }
    console.log(f, res.ms + ' ms', JSON.stringify(kinds), '\n   ' + res.report);
  }
  await Promise.race([app.close(), new Promise(r => setTimeout(r, 8000))]);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
