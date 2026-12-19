// T17 Semantic Vision — end-to-end test in the real Electron app with the real models (no mocks).
// Covers the mandatory test list (Classic Only, Face/OCR offline, multi-face, empty results,
// install/disable/enable/uninstall/reinstall, shared dependency, bad packs, missing module,
// manual edits, no Internet, portable move) and measures size / RAM / latency at 1, 4 and 12 MP.
//
//   npm run packs                       # builds .cache/packs (real models, SHA-256 checked)
//   xvfb-run -a node scripts/vision-smoke.cjs --photos <dir with astronaut.png camera.png coffee.png> [--report docs/VISION_REPORT.md]
// Photos: public sample images shipped inside the scikit-image wheel (skimage/data); not committed.
'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { _electron } = require('playwright');
const catalog = require('../electron/vision/catalog.cjs');
const { VisionManager, dirSize } = require('../electron/vision/manager.cjs');
const P = require('../electron/vision/pack.cjs'); const { readZip, writeZip } = require('../electron/vision/zip.cjs');

const ROOT = path.join(__dirname, '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const PHOTOS = path.resolve(arg('--photos', path.join(ROOT, '.cache', 'photos')));
const REPORT = arg('--report', null);
const PACKS = path.join(ROOT, '.cache', 'packs');
const packFile = id => path.join(PACKS, id + '-' + catalog.get(id).version + '.t17model');
const results = []; const metrics = {};
const MB = b => (b / 1048576).toFixed(1) + ' MB';
function check(name, ok, detail) { results.push({ name, ok: !!ok, detail: detail || '' }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : '')); }

const netlogs = [];
async function launch(exeDir) {
  const log = path.join(os.tmpdir(), 't17-netlog-' + process.pid + '-' + netlogs.length + '.json'); netlogs.push(log);
  const app = await _electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox', '--log-net-log=' + log], env: Object.assign({}, process.env, { T17_EXE_DIR: exeDir }) });
  const page = await app.firstWindow(); page.on('pageerror', e => console.log('[pageerror]', e.message));
  await page.waitForFunction(() => window.T17App && window.T17SemanticUI);
  await page.evaluate(() => window.T17SemanticUI.refreshModules());
  return { app, page };
}
async function addFile(page, file, name) {
  const b64 = fs.readFileSync(file).toString('base64');
  await page.evaluate(async ([b, n]) => { const bin = Uint8Array.from(atob(b), c => c.charCodeAt(0)); await T17App.addFiles([new File([bin], n, { type: 'image/png' })]); }, [b64, name || path.basename(file)]);
  await idle(page);
}
// Builds a test image in the page from photos (collage at a target megapixel size).
async function addCollage(page, name, mp, layout, withText) {
  const imgs = {}; for (const f of new Set(layout.map(l => l[0]))) imgs[f] = fs.readFileSync(path.join(PHOTOS, f)).toString('base64');
  await page.evaluate(async ([imgs, name, mp, layout, withText]) => {
    const W = Math.round(Math.sqrt(mp * 1e6 * 3 / 2)), H = Math.round(W * 2 / 3), c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    x.fillStyle = '#c8c2b5'; x.fillRect(0, 0, W, H);
    for (const [f, cx, cy, s] of layout) { const im = new Image(); im.src = 'data:image/png;base64,' + imgs[f]; await im.decode(); const sz = s * H; x.drawImage(im, cx * W - sz / 2, cy * H - sz / 2, sz, sz); }
    if (withText) { const fs = Math.round(H / 26); x.font = fs + 'px Arial'; x.fillStyle = '#fff'; x.fillRect(0, H * .8, W, H * .2); x.fillStyle = '#111';
      ['Triển lãm Ảnh Phố Cổ Hội An · Vé 50.000đ', 'Mở cửa 8:00 - 21:30 · Hotline 0905 123 456 · Mã KM: HOIAN-2026'].forEach((t, i) => x.fillText(t, W * .03, H * .86 + i * fs * 1.5)); }
    const blob = await new Promise(r => c.toBlob(r, 'image/png')); await T17App.addFiles([new File([blob], name, { type: 'image/png' })]);
  }, [imgs, name, mp, layout, !!withText]);
  await idle(page);
}
const idle = page => page.waitForFunction(() => !document.getElementById('busy').classList.contains('on'), null, { timeout: 120000 }).then(() => page.waitForTimeout(150));
async function analyze(page, mods, opts) {
  return page.evaluate(async ([mods, opts]) => {
    const U = T17SemanticUI.state; for (const m of ['t17.face-vision', 't17.text-vision', 't17.object-vision', 't17.hand-vision', 't17.pose-vision']) U.modules[m] = mods.includes(m);
    Object.assign(U, opts || {}); const t0 = performance.now(); await T17SemanticUI.analyze();
    const sc = T17App.entry().scene; return { ms: Math.round(performance.now() - t0), report: (document.querySelector('.sv-report') || {}).textContent || '', objects: sc ? sc.objects.map(o => ({ id: o.id, kind: o.kind, text: o.text, conf: o.confidence, lm: o.landmarks ? o.landmarks.length : 0, edited: o.userEdited, name: o.name, modelId: o.modelId })) : [] };
  }, [mods, opts || {}]);
}
const host = (page, fn, ...a) => page.evaluate(async ([fn, a]) => T17VisionHost[fn](...a), [fn, a]);
async function memMB(app) { const m = await app.evaluate(({ app }) => app.getAppMetrics().map(p => ({ type: p.type, ws: p.memory.workingSetSize }))); return m.reduce((s, p) => s + p.ws, 0) / 1024; }
async function peakDuring(app, fn) { let peak = await memMB(app), on = true; const poll = (async () => { while (on) { peak = Math.max(peak, await memMB(app)); await new Promise(r => setTimeout(r, 120)); } })(); try { const r = await fn(); return { r, peak }; } finally { on = false; await poll; } }

(async () => {
  for (const f of ['astronaut.png', 'camera.png', 'coffee.png']) if (!fs.existsSync(path.join(PHOTOS, f))) throw new Error('missing photo ' + f + ' in ' + PHOTOS + ' (see header)');
  for (const id of ['t17.runtime.mediapipe', 't17.face-vision', 't17.runtime.tesseract', 't17.ocr-lang.vie', 't17.ocr-lang.eng', 't17.text-vision']) if (!fs.existsSync(packFile(id))) throw new Error('run npm run packs first');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 't17-smoke-')); let exeDir = path.join(base, 'T17SketchStudio'); fs.mkdirSync(path.join(exeDir, 'Data'), { recursive: true });

  /* ---------- 1. Classic Only: no model at all ---------- */
  {
    const t0 = Date.now(); const { app, page } = await launch(exeDir); metrics.startClassicMs = Date.now() - t0;
    await page.waitForTimeout(1500); metrics.memClassicMB = await memMB(app);
    await addFile(page, path.join(PHOTOS, 'astronaut.png'));
    const st = await page.evaluate(() => ({ pill: document.getElementById('aiPill').textContent, hasResult: !!document.querySelector('.wrap canvas'), msg: document.getElementById('msg').textContent }));
    check('1. Ứng dụng chạy không có AI model (Classic Only)', /Classic Only/.test(st.pill) && st.hasResult, st.pill + ' · ' + st.msg);
    await page.evaluate(() => T17App.setApp('focus')); await page.waitForTimeout(600);
    check('   Sketch Focus vẫn chạy khi không có AI', await page.evaluate(() => !!document.querySelector('#focusStage canvas')));
    await app.close();
  }
  /* ---------- install Core packs into the portable Data folder (same as the release) ---------- */
  { const vm = new VisionManager({ root: path.join(exeDir, 'Data'), appVersion: require('../package.json').version });
    for (const id of ['t17.runtime.mediapipe', 't17.face-vision', 't17.runtime.tesseract', 't17.ocr-lang.vie', 't17.ocr-lang.eng', 't17.text-vision']) vm.installPack(fs.readFileSync(packFile(id)));
    metrics.coreDisk = vm.usage().modelsBytes; metrics.perModule = vm.list().filter(m => m.status === 'installed').map(m => ({ id: m.id, disk: m.diskBytes, download: m.downloadBytes })); }

  let { app, page } = await launch(exeDir);
  await page.waitForTimeout(1500); metrics.memIdleWithCoreMB = await memMB(app);
  check('   Core AI không nạp vào RAM khi khởi động', await page.evaluate(() => Object.keys(T17VisionEngine.status().runtimes).length === 0), MB(metrics.memIdleWithCoreMB * 1048576) + ' sau khởi động');
  const net0 = (await host(page, 'netStats')).value;

  /* ---------- 2. Face offline ---------- */
  await addFile(page, path.join(PHOTOS, 'astronaut.png'));
  let a = await analyze(page, ['t17.face-vision']);
  const f1 = a.objects.filter(o => o.kind === 'face');
  check('2. Core Face hoạt động offline (ảnh thật)', f1.length === 1 && f1[0].lm === 478 && f1[0].conf > .7, f1.length + ' mặt, ' + (f1[0] && f1[0].lm) + ' landmark, tin cậy ' + (f1[0] && f1[0].conf) + ' · ' + a.report.trim());
  /* ---------- 4. multiple faces ---------- */
  await addCollage(page, 'group.png', 2, [['astronaut.png', .2, .5, .7], ['camera.png', .55, .45, .6], ['astronaut.png', .85, .6, .35]]);
  a = await analyze(page, ['t17.face-vision']);
  const nf = a.objects.filter(o => o.kind === 'face').length;
  check('4. Nhận diện nhiều khuôn mặt', nf >= 3, nf + ' mặt trong ảnh ghép 3 người (cỡ mặt khác nhau, có mặt nghiêng/ảnh xám)');
  /* ---------- 5. no face ---------- */
  await addFile(page, path.join(PHOTOS, 'coffee.png'));
  a = await analyze(page, ['t17.face-vision']);
  check('5. Ảnh không có khuôn mặt không gây lỗi', a.objects.length === 0 && !/Lỗi/.test(a.report), a.report.trim());
  /* ---------- 3 + 6. OCR ---------- */
  await addFile(page, path.join(ROOT, 'tests/fixtures/text-vi.png'));
  a = await analyze(page, ['t17.text-vision'], { ocrMode: 'all', langs: ['vie', 'eng'] });
  const txt = a.objects.map(o => o.text).join(' | ');
  check('3. OCR tiếng Việt, tiếng Anh, chữ số offline', ['Phở bò Hà Nội ngon tuyệt', 'Nguyễn Huệ', '129.000đ', 'AB-2045X', '0912 345 678'].every(s => txt.includes(s)), txt);
  await addFile(page, path.join(ROOT, 'tests/fixtures/numbers-vi.png'));
  a = await analyze(page, ['t17.text-vision'], { ocrMode: 'numbers' });
  check('   OCR Numbers Only', a.objects.length > 0 && a.objects.every(o => /\d/.test(o.text)), a.objects.map(o => o.text).join(' | '));
  await addFile(page, path.join(ROOT, 'tests/fixtures/no-text.png'));
  a = await analyze(page, ['t17.text-vision'], { ocrMode: 'all' });
  check('6. OCR ảnh không có chữ trả về kết quả rỗng hợp lệ', a.objects.length === 0 && !/Lỗi/.test(a.report), a.report.trim());

  /* ---------- 13. manual edits survive re-analysis ---------- */
  await page.evaluate(() => T17App.closeAll ? 0 : 0);
  await addFile(page, path.join(PHOTOS, 'astronaut.png'), 'astro-edit.png');
  a = await analyze(page, ['t17.face-vision']);
  await page.evaluate(id => { const sc = T17App.entry().scene; T17Semantic.rename(sc, id, 'Phi hành gia (sửa tay)'); T17Semantic.updateObject(sc, id, { bbox: { x: .3, y: .1, w: .3, h: .3 } }); T17Semantic.addObject(sc, { kind: 'text', name: 'chữ vẽ tay', text: 'NASA', bbox: { x: .4, y: .6, w: .1, h: .05 } }); }, a.objects[0].id);
  a = await analyze(page, ['t17.face-vision']);
  check('13. Chỉnh sửa thủ công không mất sau Reanalyze', a.objects.some(o => o.name === 'Phi hành gia (sửa tay)' && o.edited) && a.objects.some(o => o.text === 'NASA') && a.objects.filter(o => o.kind === 'face').length === 1, a.objects.map(o => o.name).join(', '));

  /* ---------- integration: protection changes only the face; Convert to Selection ---------- */
  const diff = await page.evaluate(async () => {
    const en = T17App.entry(); for (const o of en.scene.objects.slice()) if (o.kind !== 'face') T17Semantic.removeObject(en.scene, o.id);
    const U = T17SemanticUI.state, grab = () => { const c = document.querySelector('.wrap canvas'); return c.getContext('2d').getImageData(0, 0, c.width, c.height); };
    const wait = () => new Promise(r => { const t = setInterval(() => { if (!document.getElementById('busy').classList.contains('on')) { clearInterval(t); r(); } }, 50); });
    U.protect.enabled = false; await T17App.render(); await wait(); const off = grab(); U.protect.enabled = true; await T17App.render(); await wait(); const on = grab();
    const f = en.scene.objects.find(o => o.kind === 'face'), W = on.width, H = on.height; let inF = 0, nF = 0, out = 0, nO = 0;
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const i = (y * W + x) * 4, d = Math.abs(on.data[i] - off.data[i]) + Math.abs(on.data[i + 1] - off.data[i + 1]) + Math.abs(on.data[i + 2] - off.data[i + 2]); const nx = x / W, ny = y / H;
      const inside = nx > f.bbox.x + f.bbox.w * .25 && nx < f.bbox.x + f.bbox.w * .75 && ny > f.bbox.y + f.bbox.h * .25 && ny < f.bbox.y + f.bbox.h * .75; const far = nx < f.bbox.x - .15 || nx > f.bbox.x + f.bbox.w + .15 || ny > f.bbox.y + f.bbox.h + .15;
      if (inside) { inF += d; nF++; } else if (far) { out += d; nO++; } }
    T17SemanticUI.state.protect.enabled = true; return { face: inF / nF, outside: out / nO };
  });
  check('   Preserve Face Details thay đổi vùng mặt, không đụng nền', diff.face > 8 && diff.outside < 1, 'chênh lệch TB trong mặt ' + diff.face.toFixed(1) + ' / ngoài ' + diff.outside.toFixed(2));
  const sel = await page.evaluate(() => { const sc = T17App.entry().scene; T17SemanticUI.selection.clear(); T17SemanticUI.selection.add(sc.objects.find(o => o.kind === 'face').id); document.querySelector('[data-sv="toSelection"]').click(); return T17App.focus.getState().mask.shapes.map(s => s.type + ':' + (s.points ? s.points.length : '')); });
  check('   Convert to Selection → vùng chọn Sketch Focus (đa giác viền mặt, sửa được)', sel.length === 1 && /^polygon:\d+/.test(sel[0]), sel.join());
  await page.evaluate(() => T17App.setApp('studio'));

  /* ---------- 7, 8, 9: disable / enable / uninstall / reinstall / shared dependency ---------- */
  let r = await host(page, 'setEnabled', 't17.runtime.mediapipe', false);
  check('9. Không tắt/gỡ được runtime dùng chung khi module khác đang dùng', !r.ok && /Đang được dùng/.test(r.error) && !(await host(page, 'uninstall', 't17.runtime.mediapipe')).ok, r.error);
  const tUn = Date.now(); r = await host(page, 'setEnabled', 't17.face-vision', false); await page.waitForTimeout(200);
  const afterDisable = await page.evaluate(() => T17VisionEngine.status().runtimes);
  metrics.unloadMs = Date.now() - tUn;
  const runDisabled = await page.evaluate(async () => { try { await T17VisionEngine.run('t17.face-vision', T17App.entry().img, {}); return 'ran'; } catch (e) { return e.message; } });
  check('7a. Disable: module ngừng chạy và runtime được giải phóng khỏi RAM', r.ok && !afterDisable.mediapipe && /tắt|Module/.test(runDisabled), 'runtime đang chạy: ' + JSON.stringify(afterDisable) + ' · ' + runDisabled);
  r = await host(page, 'setEnabled', 't17.face-vision', true); a = await analyze(page, ['t17.face-vision']);
  check('7b. Enable lại → nhận diện chạy lại', r.ok && a.objects.some(o => o.kind === 'face'));
  const faceDir = path.join(exeDir, 'Data', 'Models', 'core-face', 't17.face-vision'); const before = dirSize(faceDir);
  r = await host(page, 'uninstall', 't17.face-vision');
  check('7c. Uninstall xóa thật tệp model, giải phóng dung lượng', r.ok && !fs.existsSync(faceDir) && r.value.freedBytes === before, 'giải phóng ' + MB(before) + ', runtime dùng chung vẫn còn: ' + fs.existsSync(path.join(exeDir, 'Data/Models/core-face/t17.runtime.mediapipe')));
  r = await host(page, 'installFile', { file: packFile('t17.face-vision') }); a = await analyze(page, ['t17.face-vision']);
  check('8. Cài lại module sau khi gỡ (từ gói offline .t17model)', r.ok && r.value.trust === 'catalog' && a.objects.some(o => o.kind === 'face' && o.lm === 478));

  /* ---------- 10, 11: bad packs ---------- */
  const zip = readZip(fs.readFileSync(packFile('t17.ocr-lang.vie'))); const ents = zip.entries.map(e => ({ name: e.name, data: zip.read(e) }));
  const bad = path.join(base, 'bad-checksum.t17model'); fs.writeFileSync(bad, writeZip(ents.map(e => e.name.endsWith('.traineddata') ? { name: e.name, data: Buffer.concat([e.data.subarray(0, e.data.length - 1), Buffer.from([7])]) } : e)));
  r = await host(page, 'installFile', { file: bad, allowUnverified: true });
  check('10. Model pack sai checksum bị từ chối', !r.ok && r.code === 'checksum', r.error);
  const mf = JSON.parse(ents.find(e => e.name === 'manifest.json').data); mf.id = 'thirdparty.future'; mf.schemaVersion = 2; const inc = path.join(base, 'incompatible.t17model');
  fs.writeFileSync(inc, writeZip(ents.map(e => e.name === 'manifest.json' ? { name: e.name, data: Buffer.from(JSON.stringify(mf)) } : e)));
  r = await host(page, 'installFile', { file: inc, allowUnverified: true });
  const mf2 = Object.assign(JSON.parse(ents.find(e => e.name === 'manifest.json').data), { id: 'thirdparty.mac', platform: ['mac-arm64'] }); delete mf2.sha256; const inc2 = path.join(base, 'mac-only.t17model');
  fs.writeFileSync(inc2, writeZip(ents.map(e => e.name === 'manifest.json' ? { name: e.name, data: Buffer.from(JSON.stringify(mf2)) } : e)));
  const r2 = await host(page, 'installFile', { file: inc2, allowUnverified: true });
  check('11. Model không tương thích bị từ chối', !r.ok && r.code === 'incompatible' && !r2.ok && r2.code === 'incompatible', r.error + ' · ' + r2.error);

  /* ---------- 12. project readable when the module is missing ---------- */
  await addFile(page, path.join(ROOT, 'tests/fixtures/text-vi.png'), 'text-again.png');
  await page.waitForTimeout(800); // saved scene is loaded by image hash
  let n = await page.evaluate(() => T17App.entry().scene ? T17App.entry().scene.objects.length : -1);
  r = await host(page, 'uninstall', 't17.text-vision');
  await page.evaluate(async () => { T17App.closeImage(); }); await addFile(page, path.join(ROOT, 'tests/fixtures/text-vi.png'), 'text-third.png'); await page.waitForTimeout(800);
  const miss = await page.evaluate(() => ({ n: T17App.entry().scene ? T17App.entry().scene.objects.length : -1, warn: (document.querySelector('#paneSemantic .sv-note.warn') || {}).textContent || '' }));
  check('12. Project vẫn đọc được khi thiếu module', r.ok && n > 0 && miss.n === n, n + ' đối tượng đã lưu, đọc lại ' + miss.n + ' sau khi gỡ OCR');
  await host(page, 'installFile', { file: packFile('t17.text-vision') });

  /* ---------- 14. no Internet ---------- */
  const net1 = (await host(page, 'netStats')).value;
  await app.close(); ({ app, page } = await launch(exeDir));
  const urls = new Set(); for (const f of netlogs.slice(0, -1)) { const t = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''; for (const m of t.matchAll(/"url":"(https?|wss?):\/\/([^/"]+)/g)) urls.add(m[2]); }
  check('14. Không có request Internet khi chạy inference', net1.blocked === net0.blocked && net1.other === net0.other && net1.blocked === 0 && urls.size === 0, 'bị chặn từ cửa sổ: ' + net1.blocked + ', từ tiến trình chính: ' + net1.other + '; Chromium net-log của mọi lần chạy: ' + (urls.size ? [...urls].join(', ') : 'không có URL http/https/ws nào'));

  /* ---------- performance at 1 / 4 / 12 MP: one image open, cold start of each runtime ---------- */
  metrics.perf = [];
  const settle = () => page.waitForTimeout(1500);
  for (const mp of [1, 4, 12]) {
    await page.evaluate(() => { while (T17App.state.images.length) T17App.closeImage(0); T17VisionEngine.unloadAll('bench'); T17VisionEngine.clearCache(); });
    await addCollage(page, mp + 'mp.png', mp, [['astronaut.png', .25, .4, .7], ['camera.png', .7, .4, .55]], true);
    await page.evaluate(() => T17App.setMode('original')); await idle(page); await settle();
    const base0 = await memMB(app);
    const face = await peakDuring(app, () => page.evaluate(async () => { const t = performance.now(); const r = await T17VisionEngine.run('t17.face-vision', T17App.entry().img, { options: { smallFaces: true } }); return { wall: Math.round(performance.now() - t), ms: r.ms, load: r.loadMs, n: r.detections.length }; }));
    const ocr = await peakDuring(app, () => page.evaluate(async () => { const t = performance.now(); const r = await T17VisionEngine.run('t17.text-vision', T17App.entry().img, { options: { mode: 'all', languages: ['vie', 'eng'] } }); return { wall: Math.round(performance.now() - t), ms: r.ms, load: r.loadMs, n: r.detections.length }; }));
    const tU = Date.now(); await page.evaluate(() => T17VisionEngine.unloadAll('bench')); const unloadMs = Date.now() - tU; await settle();
    const after = await memMB(app);
    const size = await page.evaluate(() => [T17App.entry().img.naturalWidth, T17App.entry().img.naturalHeight]);
    metrics.perf.push({ mp, size, face: face.r, ocr: ocr.r, baseMB: base0, peakFaceMB: face.peak, peakOcrMB: ocr.peak, afterMB: after, unloadMs });
  }
  await app.close();

  /* ---------- 15. portable folder moved ---------- */
  const moved = path.join(base, 'USB', 'T17SketchStudio'); fs.mkdirSync(path.dirname(moved)); fs.renameSync(exeDir, moved); exeDir = moved;
  ({ app, page } = await launch(exeDir));
  const loc = (await host(page, 'location')).value; await addFile(page, path.join(PHOTOS, 'astronaut.png'));
  a = await analyze(page, ['t17.face-vision']);
  check('15. Bản portable chạy được sau khi chuyển thư mục', loc.mode === 'portable' && loc.root.startsWith(moved) && a.objects.some(o => o.kind === 'face'), loc.mode + ' · ' + loc.root);
  /* ---------- Classic Only from the manager ---------- */
  r = await host(page, 'uninstallAll');
  check('   Classic Only: gỡ tất cả model, thư mục Models trống', r.ok && dirSize(path.join(exeDir, 'Data', 'Models')) === 0, r.ok ? 'gỡ ' + r.value.removed + ' module, giải phóng ' + MB(r.value.freedBytes) : r.error);
  await app.close();

  const failed = results.filter(x => !x.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  if (REPORT) writeReport(REPORT);
  fs.rmSync(base, { recursive: true, force: true });
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

function exeNote() {
  const d = path.join(ROOT, 'dist'); const exe = fs.existsSync(d) && fs.readdirSync(d).find(f => /portable.*\.exe$/i.test(f));
  return exe ? ' EXE Windows portable đã build: `' + exe + '` = ' + MB(fs.statSync(path.join(d, exe)).size) + ' (Electron + Chromium; không có model bên trong).' : '';
}
function writeReport(file) {
  const m = metrics, row = (...c) => '| ' + c.join(' | ') + ' |';
  const L = ['# T17 Semantic Vision — báo cáo đo thực tế', '', '_Tạo tự động bởi `scripts/vision-smoke.cjs` ngày ' + new Date().toISOString().slice(0, 10) + ' trên ' + os.type() + ' ' + os.arch() + ', ' + os.cpus().length + ' luồng CPU (' + (os.cpus()[0] || {}).model + '), Electron ' + require('electron/package.json').version + ', chế độ CPU (WASM). Đây là số đo của lần chạy này, không phải số ước tính; máy Windows của bạn sẽ cho số khác._', '',
    '## Kết quả kiểm thử', '', row('Kiểm thử', 'Kết quả', 'Chi tiết'), row('---', '---', '---'), ...results.map(x => row(x.name.replace(/\|/g, '/'), x.ok ? '✅' : '❌', x.detail.replace(/\|/g, '/').replace(/\n/g, ' ').slice(0, 220))), '',
    '## Dung lượng', '', row('Module', 'Tải xuống', 'Trên ổ đĩa'), row('---', '---:', '---:'), ...m.perModule.map(x => row(x.id, MB(x.download || 0), MB(x.disk))), row('**Tổng Core AI**', '', '**' + MB(m.coreDisk) + '**'), '',
    'Model không nằm trong EXE: EXE chỉ chứa mã giao diện và worker (vài trăm KB). Gỡ module xóa thư mục của nó trong `Data/Models`.' + exeNote(), '',
    '## RAM (working set toàn ứng dụng, mọi tiến trình Electron)', '', row('Trạng thái', 'RAM'), row('---', '---:'),
    row('Khởi động, Classic Only (chưa mở ảnh)', MB(m.memClassicMB * 1048576)), row('Khởi động, Core AI đã cài nhưng chưa dùng', MB(m.memIdleWithCoreMB * 1048576)), '',
    row('Ảnh mở', 'Trước khi phân tích', 'Đỉnh Face (tăng thêm)', 'Đỉnh OCR (tăng thêm)', 'Sau unload (còn lại so với trước)'), row('---', '---:', '---:', '---:', '---:'),
    ...m.perf.map(p => row(p.mp + ' MP', MB(p.baseMB * 1048576), MB(p.peakFaceMB * 1048576) + ' (+' + MB((p.peakFaceMB - p.baseMB) * 1048576) + ')', MB(p.peakOcrMB * 1048576) + ' (+' + MB((p.peakOcrMB - p.baseMB) * 1048576) + ')', MB(p.afterMB * 1048576) + ' (' + ((p.afterMB - p.baseMB) >= 0 ? '+' : '') + MB((p.afterMB - p.baseMB) * 1048576) + ')')), '',
    'Số đo lấy mẫu mỗi ~120 ms bằng `app.getAppMetrics()` (working set), nên đỉnh thật có thể cao hơn một chút. Cột cuối cho thấy RAM được trả lại sau khi runtime bị dừng (idle 90 giây, Disable, Cancel hoặc gỡ module).', '',
    '## Thời gian', '', row('Ảnh', 'Kích thước', 'Face: nạp model', 'Face: nhận diện', 'Số mặt', 'OCR: nạp', 'OCR: nhận dạng', 'Dòng chữ'), row('---', '---', '---:', '---:', '---:', '---:', '---:', '---:'),
    ...m.perf.map(p => row(p.mp + ' MP', p.size.join('×'), p.face.load + ' ms', p.face.ms + ' ms', p.face.n, p.ocr.load + ' ms', p.ocr.ms + ' ms', p.ocr.n)), '',
    'Mỗi cỡ ảnh đo từ trạng thái nguội (runtime vừa được dừng), nên “nạp” gồm khởi động WASM + đọc model. Face quét thêm 4 ô để tìm mặt nhỏ. Ảnh thử là ảnh ghép 2 người + 2 dòng chữ tiếng Việt/số ở dưới. Thời gian unload: ' + m.perf.map(p => p.unloadMs + ' ms').join(' / ') + '; Disable module → runtime dừng: ' + m.unloadMs + ' ms. Khởi động Classic Only: ' + m.startClassicMs + ' ms (gồm khởi động Electron trong môi trường test).', ''];
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true }); fs.writeFileSync(file, L.join('\n'));
  console.log('report written to', file);
}
