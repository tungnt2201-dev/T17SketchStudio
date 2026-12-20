// Phase 1 — AI Module Manager: pack security, install / disable / enable / uninstall / reinstall,
// shared dependencies, Classic Only, portable storage. Real catalog packs are used when
// `npm run packs` has built them (.cache/packs); synthetic third-party packs cover the rest.
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const { writeZip, readZip } = require('../electron/vision/zip.cjs');
const P = require('../electron/vision/pack.cjs'); const catalog = require('../electron/vision/catalog.cjs');
const { VisionManager, resolveLocation, saveScene, loadScene, dirSize } = require('../electron/vision/manager.cjs');

const PACKS = path.join(__dirname, '..', '.cache', 'packs');
const realPack = id => { const c = catalog.get(id); const f = path.join(PACKS, id + '-' + c.version + '.t17model'); return fs.existsSync(f) ? fs.readFileSync(f) : null; };
const HAVE_REAL = !!realPack('t17.face-vision');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 't17v-'));
const mgr = root => new VisionManager({ root: root || tmp(), appVersion: '0.5.0', platform: 'win-x64' });
const lang = (code, extra = {}) => P.buildPack({ manifest: Object.assign({ id: 'thirdparty.ocr-' + code, name: 'OCR ' + code, version: '1.0.0', type: 'ocr-language', runtime: 'tesseract', license: 'Apache-2.0', config: { language: code } }, extra), files: [{ path: code + '.traineddata', data: Buffer.alloc(5000, code.charCodeAt(0)) }], license: 'Apache-2.0' });

test('zip: ZIP Slip, absolute paths, Windows device names and symlinks are rejected', () => {
  for (const name of ['../evil.txt', 'files/../../x', '/etc/passwd', 'C:/x.txt', 'files\\..\\x', 'files/con.txt', 'files/a./b']) {
    assert.throws(() => readZip(writeZip([{ name, data: Buffer.from('x') }])), e => e.code === 'path', name);
  }
  assert.throws(() => readZip(writeZip([{ name: 'link', data: Buffer.from('/etc'), unixMode: 0o120777 }])), e => e.code === 'symlink');
});

test('zip: decompression bomb (huge ratio) is rejected before inflating', () => {
  const z = writeZip([{ name: 'manifest.json', data: Buffer.alloc(30 * 2 ** 20, 0x20) }]);
  assert(z.length < 200 * 1024, 'bomb is small on disk');
  assert.throws(() => readZip(z), e => e.code === 'bomb');
});

test('pack: wrong checksum, wrong size and undeclared files are rejected', () => {
  const good = lang('fra'); const m = mgr();
  const zip = readZip(good); const files = zip.entries.map(e => ({ name: e.name, data: zip.read(e) }));
  const tampered = files.map(f => f.name.endsWith('.traineddata') ? { name: f.name, data: Buffer.alloc(5000, 1) } : f);
  assert.throws(() => m.installPack(writeZip(tampered), { allowUnverified: true }), e => e.code === 'checksum');
  assert.throws(() => m.installPack(writeZip(files.concat([{ name: 'files/run.exe', data: Buffer.from('MZ') }])), { allowUnverified: true }), e => e.code === 'filetype');
  const mf = JSON.parse(files[0].data); mf.sha256 = '0'.repeat(64);
  assert.throws(() => m.installPack(writeZip([{ name: 'manifest.json', data: Buffer.from(JSON.stringify(mf)) }, ...files.slice(1)]), { allowUnverified: true }), e => e.code === 'checksum');
  assert.equal(Object.keys(m.registry.modules).length, 0, 'nothing installed');
});

test('pack: arbitrary code, unknown runtime, other platform, newer schema and network permission are rejected', () => {
  const m = mgr();
  const code = P.buildPack({ manifest: { id: 'evil.loader', name: 'Evil', version: '1.0.0', type: 'object-detection', runtime: 'mediapipe' }, files: [{ path: 'payload.js', data: Buffer.from('require("child_process")') }] });
  assert.throws(() => m.installPack(code, { allowUnverified: true }), e => e.code === 'code');
  const unknown = P.buildPack({ manifest: { id: 'x.scene', name: 'Scene', version: '1.0.0', type: 'scene-segmentation', runtime: 'tflite-gpu' }, files: [{ path: 'm.onnx', data: Buffer.alloc(10) }] });
  assert.throws(() => m.installPack(unknown, { allowUnverified: true }), e => e.code === 'incompatible');
  const mac = P.buildPack({ manifest: { id: 'x.mac', name: 'Mac', version: '1.0.0', type: 'ocr-language', runtime: 'tesseract', platform: ['mac-arm64'], config: { language: 'deu' } }, files: [{ path: 'deu.traineddata', data: Buffer.alloc(10) }] });
  assert.throws(() => m.installPack(mac, { allowUnverified: true }), e => e.code === 'incompatible' && /win-x64/.test(e.message));
  const zip = readZip(lang('ita')); const files = zip.entries.map(e => ({ name: e.name, data: zip.read(e) }));
  for (const patch of [{ schemaVersion: 2 }, { permissions: ['network'] }, { requires: { app: '>=9.0.0' } }, { offline: false }]) {
    const mf = Object.assign(JSON.parse(files[0].data), patch);
    assert.throws(() => m.installPack(writeZip([{ name: 'manifest.json', data: Buffer.from(JSON.stringify(mf)) }, ...files.slice(1)]), { allowUnverified: true }), /schema|Quyền|Cần ứng dụng|offline/, JSON.stringify(patch));
  }
});

test('third-party pack needs explicit confirmation; install, disable, enable, uninstall frees disk, reinstall', () => {
  const m = mgr(); const pk = lang('fra');
  assert.throws(() => m.installPack(pk), e => e.code === 'unverified');
  const r = m.installPack(pk, { allowUnverified: true });
  assert.equal(r.state, 'enabled'); assert.equal(r.trust, 'unverified');
  const dir = path.join(m.root, m.installed('thirdparty.ocr-fra').dir); assert(fs.existsSync(dir)); assert(dirSize(dir) >= 5000);
  m.setEnabled('thirdparty.ocr-fra', false); assert.equal(m.list().find(x => x.id === 'thirdparty.ocr-fra').state, 'disabled');
  assert.equal(m.resolveFile('thirdparty.ocr-fra', 'fra.traineddata'), null, 'disabled modules are not served');
  m.setEnabled('thirdparty.ocr-fra', true); assert(m.resolveFile('thirdparty.ocr-fra', 'fra.traineddata'));
  assert.equal(m.resolveFile('thirdparty.ocr-fra', '../manifest.json'), null, 'only manifest files are served');
  const before = m.usage().modelsBytes; const u = m.uninstall('thirdparty.ocr-fra');
  assert(u.freedBytes >= 5000); assert(!fs.existsSync(dir), 'folder removed'); assert(m.usage().modelsBytes <= before - 5000);
  const again = m.installPack(pk, { allowUnverified: true }); assert.equal(again.state, 'enabled');
});

test('shared dependency: cannot uninstall or disable a module that others use; Classic Only removes all', () => {
  const m = mgr(); m.installPack(lang('fra'), { allowUnverified: true });
  const ocr = P.buildPack({ manifest: { id: 'thirdparty.ocr-fr-pack', name: 'French OCR preset', version: '1.0.0', type: 'ocr-language', runtime: 'tesseract', dependencies: ['thirdparty.ocr-fra'], config: { language: 'frk' } }, files: [{ path: 'frk.traineddata', data: Buffer.alloc(3000, 7) }] });
  const noDep = mgr(); assert.throws(() => noDep.installPack(ocr, { allowUnverified: true }), e => e.code === 'dependency');
  m.installPack(ocr, { allowUnverified: true });
  assert.throws(() => m.uninstall('thirdparty.ocr-fra'), e => e.code === 'inuse' && e.dependents.includes('thirdparty.ocr-fr-pack'));
  assert.throws(() => m.setEnabled('thirdparty.ocr-fra', false), e => e.code === 'inuse');
  assert(m.installed('thirdparty.ocr-fra'), 'shared module still installed');
  m.setEnabled('thirdparty.ocr-fr-pack', false); m.setEnabled('thirdparty.ocr-fra', false);
  assert.throws(() => m.setEnabled('thirdparty.ocr-fr-pack', true), e => e.code === 'dependency');
  m.setEnabled('thirdparty.ocr-fr-pack', true, { withDeps: true }); assert(m.installed('thirdparty.ocr-fra').enabled);
  const all = m.uninstallAll(); assert.equal(all.removed, 2); assert.equal(Object.keys(m.registry.modules).length, 0);
  assert.equal(m.usage().modelsBytes, 0, 'Classic Only: no model bytes left');
});

test('integrity check detects a modified model file and blocks it', () => {
  const m = mgr(); m.installPack(lang('spa'), { allowUnverified: true });
  const rec = m.installed('thirdparty.ocr-spa'); const f = path.join(m.root, rec.dir, 'files', 'spa.traineddata');
  assert.equal(m.verify('thirdparty.ocr-spa').ok, true);
  fs.writeFileSync(f, Buffer.alloc(5000, 9));
  const v = m.verify('thirdparty.ocr-spa'); assert.equal(v.ok, false); assert.match(v.problems.join(), /SHA-256/);
  assert.equal(m.list().find(x => x.id === 'thirdparty.ocr-spa').state, 'broken');
  assert.equal(m.resolveFile('thirdparty.ocr-spa', 'spa.traineddata'), null);
});

test('portable workspace: Data next to the exe is used, survives moving the folder; profile fallback', () => {
  const base = tmp(), exeDir = path.join(base, 'T17SketchStudio'); fs.mkdirSync(path.join(exeDir, 'Data'), { recursive: true });
  const loc = resolveLocation({ exeDir, userData: path.join(base, 'profile') }); assert.equal(loc.mode, 'portable');
  const m = mgr(loc.root); m.installPack(lang('fra'), { allowUnverified: true });
  const moved = path.join(base, 'USB', 'T17SketchStudio'); fs.mkdirSync(path.dirname(moved)); fs.renameSync(exeDir, moved);
  const loc2 = resolveLocation({ exeDir: moved, userData: path.join(base, 'profile') }); assert.equal(loc2.mode, 'portable');
  const m2 = mgr(loc2.root); assert(m2.installed('thirdparty.ocr-fra')); assert.equal(m2.verify('thirdparty.ocr-fra').ok, true);
  assert(m2.resolveFile('thirdparty.ocr-fra', 'fra.traineddata').path.startsWith(moved));
  const loc3 = resolveLocation({ exeDir: path.join(base, 'no-data-here'), userData: path.join(base, 'profile') });
  assert.equal(loc3.mode, 'profile'); assert.equal(loc3.root, path.join(base, 'profile', 'Data'));
});

test('read-only exe folder: pre-installed modules are copied once into the profile', { skip: process.platform === 'win32' || process.getuid && process.getuid() === 0 ? 'chmod is not enforced here' : false }, () => {
  const base = tmp(), exeDir = path.join(base, 'App'), seedData = path.join(exeDir, 'Data');
  const seedMgr = mgr(seedData); seedMgr.installPack(lang('fra'), { allowUnverified: true });
  fs.chmodSync(seedData, 0o555);
  try {
    const loc = resolveLocation({ exeDir, userData: path.join(base, 'profile') }); assert.equal(loc.mode, 'profile'); assert.equal(loc.seed, seedData);
    const m = new VisionManager({ root: loc.root, seed: loc.seed }); assert(m.installed('thirdparty.ocr-fra'));
    m.uninstall('thirdparty.ocr-fra'); assert.equal(new VisionManager({ root: loc.root, seed: loc.seed }).installed('thirdparty.ocr-fra'), null, 'not re-imported after uninstall');
  } finally { fs.chmodSync(seedData, 0o755); }
});

test('seeded copy from a read-only folder (logic, any user)', () => {
  const base = tmp(), seedData = path.join(base, 'Seed'); mgr(seedData).installPack(lang('fra'), { allowUnverified: true });
  const root = path.join(base, 'profile', 'Data'); const m = new VisionManager({ root, seed: seedData });
  assert(m.installed('thirdparty.ocr-fra')); assert(m.resolveFile('thirdparty.ocr-fra', 'fra.traineddata').path.startsWith(root));
  m.uninstall('thirdparty.ocr-fra'); assert.equal(new VisionManager({ root, seed: seedData }).installed('thirdparty.ocr-fra'), null);
});

test('move storage to another folder keeps modules and frees the old location', () => {
  const a = tmp(), b = path.join(tmp(), 'NewModels'); const m = mgr(a); m.installPack(lang('fra'), { allowUnverified: true });
  VisionManager.moveStorage(a, b);
  assert.equal(dirSize(path.join(a, 'Models')), 0);
  const m2 = mgr(b); assert.equal(m2.verify('thirdparty.ocr-fra').ok, true);
});

test('semantic scenes are stored per image key and survive a missing module', () => {
  const root = tmp(), key = 'a'.repeat(64);
  saveScene(root, key, { schema: 't17.semantic-scene', objects: [{ id: 'o1', modelId: 't17.face-vision' }] });
  assert.equal(loadScene(root, key).objects.length, 1); assert.equal(loadScene(root, 'b'.repeat(64)), null);
  assert.throws(() => saveScene(root, '../../x', {}), /Khóa/);
});

test('catalog download installs from declared sources only and verifies SHA-256', async () => {
  const c = catalog.get('t17.ocr-lang.vie'); const body = Buffer.alloc(c.files[0].size, 1);
  const srv = http.createServer((q, r) => { r.end(body); }); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    const m = new VisionManager({ root: tmp(), appVersion: '0.5.0', fetchBytes: async () => body });
    await assert.rejects(m.installFromCatalog('t17.ocr-lang.vie'), e => e.code === 'checksum');
    assert.equal(m.installed('t17.ocr-lang.vie'), null);
    await assert.rejects(m.installFromCatalog('t17.feet-vision'), e => e.code === 'planned');
    let asked = []; const m2 = new VisionManager({ root: tmp(), fetchBytes: async u => { asked.push(new URL(u).hostname); throw new Error('stop'); } });
    await assert.rejects(m2.installFromCatalog('t17.text-vision'));
    assert(asked.every(h => catalog.ALLOWED_HOSTS.includes(h)), asked.join());
  } finally { srv.close(); }
});

test('real Core packs: verified against the catalog; shared runtime is protected', { skip: !HAVE_REAL && 'run `npm run packs` first' }, () => {
  const m = mgr();
  assert.throws(() => m.installPack(realPack('t17.face-vision')), e => e.code === 'dependency' && e.missing.includes('t17.runtime.mediapipe'));
  for (const id of ['t17.runtime.mediapipe', 't17.face-vision', 't17.object-vision']) assert.equal(m.installPack(realPack(id)).trust, 'catalog');
  assert.throws(() => m.uninstall('t17.runtime.mediapipe'), e => e.dependents.length === 2);
  m.uninstall('t17.face-vision'); assert(m.installed('t17.runtime.mediapipe'), 'runtime kept for Object Vision');
  const plan = m.taskPlan('t17.object-vision'); assert.match(plan.runtime.files['vision_bundle.cjs'], /^t17m:\/\/m\/t17\.runtime\.mediapipe\//);
  const f = m.resolveFile('t17.runtime.mediapipe', 'vision_wasm_internal.wasm'); assert(f && fs.statSync(f.path).size === f.size);
  m.installPack(realPack('t17.face-vision')); assert.equal(m.verify('t17.face-vision').ok, true, 'reinstall after uninstall');
  // same id + version as the catalog but different bytes = tampered
  const zip = readZip(realPack('t17.ocr-lang.vie')); const files = zip.entries.map(e => ({ name: e.name, data: zip.read(e) }));
  const mf = JSON.parse(files.find(f => f.name === 'manifest.json').data); const bad = Buffer.alloc(100, 3);
  mf.models[0].sha256 = P.sha256(bad); mf.models[0].size = 100; delete mf.sha256;
  const forged = writeZip(files.map(f => f.name === 'manifest.json' ? { name: f.name, data: Buffer.from(JSON.stringify(mf)) } : f.name.endsWith('.traineddata') ? { name: f.name, data: bad } : f));
  assert.throws(() => m.installPack(forged, { allowUnverified: true }), e => e.code === 'checksum');
});

test('third-party handwriting pack (e.g. a fine-tuned VietOCR): installs as unverified, gets the handwriting task', () => {
  const files = [{ path: 'enc.onnx', data: Buffer.alloc(3000, 7), role: 'encoder' }, { path: 'dec.onnx', data: Buffer.alloc(2000, 9), role: 'decoder' }, { path: 'vocab.json', data: Buffer.from('{"chars":"ab"}'), role: 'vocab' }];
  const pack = P.buildPack({ manifest: { schemaVersion: 1, id: 'local.handwriting-ft', name: 'Fine-tuned HTR', version: '0.1.0', type: 'handwriting-ocr', kind: 'model', runtime: 'onnx', platform: ['any'], offline: true, dependencies: [], permissions: ['local-image-processing'], license: 'Apache-2.0' }, files, license: 'Apache-2.0' });
  const m = mgr();
  assert.throws(() => m.installPack(pack), e => e.code === 'unverified');
  m.installPack(pack, { allowUnverified: true });
  const e = m.list().find(x => x.id === 'local.handwriting-ft');
  assert.equal(e.task, 'handwriting'); assert.equal(e.type, 'handwriting-ocr'); assert.equal(e.trust && (e.trust.level || e.trust), 'unverified');
  // its runtime (ONNX Runtime pack) is not installed here: the plan says what is missing instead of failing later
  assert.throws(() => m.taskPlan('local.handwriting-ft'), e => e.code === 'dependency');
  assert.equal(m.list().find(x => x.id === 't17.handwriting-vi').task, 'handwriting', 'catalog module keeps its own task');
});
