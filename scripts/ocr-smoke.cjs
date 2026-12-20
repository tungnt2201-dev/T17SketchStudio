// T17 OCR upgrade — end-to-end test in the real Electron app: handwriting engine (VietOCR on onnxruntime-web),
// engine choice, progress + cancel, review & correction (confirm, edit, keep edits on re-run, compare engines),
// TXT / JSON / searchable PDF export, module disable -> fallback, speed and memory.
//   npm run packs   (+ scripts/vietocr for the handwriting pack)
//   NODE_PATH=$(npm root -g) xvfb-run -a node scripts/ocr-smoke.cjs [--shots DIR] [--report docs/OCR_E2E.md] [--real DIR]
// --vl-packs DIR: SenOCR-Vi packs (node scripts/build-packs.cjs --modules t17.runtime.onnx-native,t17.handwriting-vl --out DIR);
//   when present, the third engine is installed through the app and tested in its native host process.
// --real DIR: extra photos (png + .gt.txt) to time and score; they are read locally and never copied into the repo.
'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFileSync } = require('node:child_process');
const { _electron } = require('playwright');
const ROOT = path.join(__dirname, '..'), PACKS = path.join(ROOT, '.cache', 'packs'), SAMPLES = path.join(ROOT, '.cache', 'bench', 'samples');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SHOTS = arg('--shots', null), REPORT = arg('--report', null), REAL = arg('--real', null), VLPACKS = path.resolve(arg('--vl-packs', path.join(ROOT, '.cache', 'packs-vl')));
const results = [], timings = []; const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail: detail || '' }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : '')); };
const norm = s => s.normalize('NFC').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
function cer(hyp, gt) { const a = [...norm(gt)], b = [...norm(hyp)]; let p = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[b.length] / Math.max(1, a.length); }
const idle = page => page.waitForFunction(() => !document.getElementById('busy').classList.contains('on'), null, { timeout: 600000 }).then(() => page.waitForTimeout(150));
async function main() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 't17-ocr-')), exeDir = path.join(base, 'T17SketchStudio'); fs.mkdirSync(path.join(exeDir, 'Data'), { recursive: true });
  const catalog = require('../electron/vision/catalog.cjs'), { VisionManager } = require('../electron/vision/manager.cjs');
  const vm = new VisionManager({ root: path.join(exeDir, 'Data'), appVersion: require('../package.json').version });
  const ids = ['t17.runtime.tesseract', 't17.ocr-lang.vie', 't17.ocr-lang.eng', 't17.text-vision', 't17.ocr-lexicon.vie', 't17.runtime.onnx', 't17.handwriting-vi'];
  for (const id of ids) { const f = path.join(PACKS, id + '-' + catalog.get(id).version + '.t17model'); if (!fs.existsSync(f)) throw new Error('missing pack ' + f + ' (npm run packs)'); vm.installPack(fs.readFileSync(f)); }
  const app = await _electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox', '--user-data-dir=' + path.join(base, 'profile')], env: Object.assign({}, process.env, { T17_EXE_DIR: exeDir }) });
  const page = await app.firstWindow(); const errors = []; page.on('pageerror', e => { errors.push(e.message); console.log('[pageerror]', e.message); });
  page.on('console', m => { if (/error|warn/i.test(m.type())) console.log('[console]', m.text().slice(0, 200)); });
  await page.waitForFunction(() => window.T17App && window.T17App.scan); const win = await app.browserWindow(page); await win.evaluate(w => w.setSize(1440, 900)); await page.waitForTimeout(300);
  await page.evaluate(() => { window.__dl = []; const orig = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download && this.href.startsWith('blob:')) { const name = this.download; window.__dl.push(fetch(this.href).then(r => r.arrayBuffer()).then(b => ({ name, b64: btoa(Array.from(new Uint8Array(b), c => String.fromCharCode(c)).join('')) }))); return; } return orig.call(this); }; });
  const takeDownloads = async () => (await page.evaluate(async () => { const r = await Promise.all(window.__dl); window.__dl = []; return r; })).map(x => ({ name: x.name, buf: Buffer.from(x.b64, 'base64') }));
  const shot = async n => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, n + '.png') }); } };
  const add = async (file, name) => page.evaluate(async ([b, n]) => { const bin = Uint8Array.from(atob(b), c => c.charCodeAt(0)); await T17App.addFiles([new File([bin], n, { type: 'image/png' })]); }, [fs.readFileSync(file).toString('base64'), name]);
  const mem = async () => { const m = await app.evaluate(({ app }) => app.getAppMetrics()); return Math.round(m.reduce((a, p) => a + (p.memory ? p.memory.workingSetSize : 0), 0) / 1024); }; // MB (workingSetSize is KB)
  const samples = ['hand_patrickhand_messy_notes', 'hand_mali_clean_work', 'print_bevietnam_clean_letter'].map(n => path.join(SAMPLES, n + '.png'));
  for (const f of samples) if (!fs.existsSync(f)) throw new Error('missing ' + f + ' (node scripts/ocr-bench-make.cjs)');
  for (const f of samples) await add(f, path.basename(f));
  const reals = REAL ? fs.readdirSync(REAL).filter(f => f.endsWith('.png')).sort().map(f => path.join(REAL, f)) : [];
  for (const f of reals) await add(f, path.basename(f));
  await page.evaluate(() => T17App.activate(0)); await idle(page);
  await page.keyboard.press('F4'); await page.waitForFunction(() => document.body.classList.contains('scan')); await idle(page);
  await page.evaluate(() => document.querySelector('[data-sec=ocr]').classList.remove('closed'));
  const memIdle = await mem();
  // 1. auto engine: handwriting mode -> VietOCR
  await page.evaluate(() => T17App.scan.setMode('handwriting')); await idle(page);
  await page.selectOption('[data-u=ocrEngine]', 'auto');
  await page.evaluate(() => { window.__progs = []; setInterval(() => { const t = document.getElementById('busyText').textContent; if (/dòng \d+\/\d+/.test(t) && window.__progs[window.__progs.length - 1] !== t) window.__progs.push(t); }, 100); });
  let t0 = Date.now(); await page.click('[data-ss=ocr]'); await page.waitForFunction(() => T17App.entry().scan.ocr, null, { timeout: 600000 }); await idle(page); let ms = Date.now() - t0; const memPeak = await mem();
  let o = await page.evaluate(() => { const o = T17App.entry().scan.ocr; return { engine: o.engine, lines: o.lines.map(l => ({ text: l.text, conf: l.conf, status: l.status })), review: o.review, ms: o.ms }; });
  const gt0 = fs.readFileSync(samples[0].replace(/\.png$/, '.gt.txt'), 'utf8'), c0 = cer(o.lines.map(l => l.text).join('\n'), gt0);
  check('1. Chế độ Viết tay + Tự động chọn VietOCR (gói tùy chọn, chạy offline trong worker)', o.engine.id === 'vietocr' && o.engine.module === 't17.handwriting-vi' && o.lines.length >= 8, o.engine.label + ' ' + o.engine.version + ' · ' + o.lines.length + ' dòng · ' + (ms / 1000).toFixed(1) + ' s');
  check('2. Độ chính xác trên trang chữ viết tay (render, nét run + méo)', c0 < .08, 'CER ' + (c0 * 100).toFixed(1) + '%');
  const progress = await page.evaluate(() => window.__progs);
  check('3. Báo tiến độ theo dòng trong khi chạy', progress.length > 2, progress.length + ' cập nhật, cuối: ' + (progress.slice(-1)[0] || ''));
  timings.push({ name: path.basename(samples[0]), engine: 'vietocr', lines: o.lines.length, ms: o.ms, wall: ms, cer: c0 });
  check('4. Bộ nhớ khi chạy chữ viết tay', memPeak > 0, 'toàn app ' + memIdle + ' MB lúc chờ → ' + memPeak + ' MB ngay sau OCR (gồm worker ONNX)');
  await shot('ocr-review');
  // 5. review: confirm with Enter, edit a line, low-confidence navigation
  await page.click('[data-ocr] textarea'); await page.keyboard.press('Enter'); await page.waitForTimeout(150);
  const afterEnter = await page.evaluate(() => ({ s0: T17App.entry().scan.ocr.lines[0].status, focus: document.activeElement && document.activeElement.dataset.i }));
  check('5. Enter xác nhận dòng và nhảy sang dòng sau', afterEnter.s0 === 'confirmed' && afterEnter.focus === '1', JSON.stringify(afterEnter));
  await page.keyboard.press('Control+A'); await page.keyboard.type('Dòng này anh đã sửa tay');
  const ed = await page.evaluate(() => T17App.entry().scan.ocr.lines[1]);
  check('6. Sửa chữ / dấu trực tiếp, trạng thái "đã sửa"', ed.status === 'edited' && ed.text === 'Dòng này anh đã sửa tay', ed.status);
  const zoom = await page.evaluate(() => { const z = document.querySelector('[data-zoom]'); return !z.hidden && z.querySelector('canvas').width > 50 ? z.querySelector('.ss-zi').textContent : null; });
  check('7. Ô phóng to dòng đang sửa (crop từ bản scan)', !!zoom, zoom || '');
  await page.keyboard.press('Escape').catch(() => { }); await page.evaluate(() => document.activeElement && document.activeElement.blur());
  // 8. re-run keeps edits
  await page.click('[data-ss=ocr]'); await page.waitForFunction(t => T17App.entry().scan.ocr.at > t, Date.now() - 1, { timeout: 600000 }); await idle(page);
  const kept = await page.evaluate(() => { const o = T17App.entry().scan.ocr; return { edited: o.lines.filter(l => l.status === 'edited').map(l => l.text), confirmed: o.review.confirmed, carried: o.carried }; });
  check('8. Nhận dạng lại vẫn giữ dòng đã sửa / đã xác nhận', kept.edited.includes('Dòng này anh đã sửa tay') && kept.confirmed >= 1, JSON.stringify(kept.carried));
  // 9. compare engines (alternatives only, nothing merged)
  const before = await page.evaluate(() => T17App.entry().scan.ocr.lines.map(l => l.text));
  await page.click('[data-ss=ocrCompare]'); await page.waitForFunction(() => T17App.entry().scan.ocr.compared, null, { timeout: 600000 }); await idle(page);
  const cmp = await page.evaluate(() => { const o = T17App.entry().scan.ocr; return { alts: o.lines.filter(l => l.alt && l.alt.some(a => a.engine === 'tesseract')).length, altsAll: o.lines.reduce((n, l) => n + (l.alt ? l.alt.length : 0), 0), texts: o.lines.map(l => l.text), ui: document.querySelectorAll('.ss-alt').length }; });
  check('9. So sánh với Tesseract: hiện bản đọc thứ 2 từng dòng, không tự gộp', cmp.alts > 0 && cmp.ui === cmp.altsAll && JSON.stringify(cmp.texts) === JSON.stringify(before), cmp.alts + ' dòng có bản đọc khác · ' + cmp.ui + ' gợi ý trên màn hình · chữ giữ nguyên: ' + (JSON.stringify(cmp.texts) === JSON.stringify(before)));
  await shot('ocr-compare');
  await page.click('.ss-alt'); const used = await page.evaluate(() => T17App.entry().scan.ocr.lines.find(l => l.status === 'edited' && l.text !== 'Dòng này anh đã sửa tay'));
  check('10. Bấm gợi ý của bộ máy kia để dùng bản đó', !!used, used ? used.text : '');
  // 11. exports
  await page.click('[data-ss=saveTxt]'); await page.click('[data-ss=saveJson]'); let dl = await takeDownloads();
  const txt = dl.find(d => d.name.endsWith('.txt')), js = dl.find(d => d.name.endsWith('.json')); const J = js && JSON.parse(js.buf.toString('utf8'));
  check('11. Lưu .txt (UTF-8, NFC) có chữ đã sửa', txt && txt.buf.toString('utf8').includes('Dòng này anh đã sửa tay') && txt.buf.toString('utf8') === txt.buf.toString('utf8').normalize('NFC'), txt && txt.name);
  check('12. Lưu .json chuẩn: vị trí, chữ, độ tin cậy, bộ máy + phiên bản, trạng thái', J && J.schema === 't17.ocr/1' && J.engine.version && J.lines.every(l => l.bbox && typeof l.conf === 'number' && l.status), J && (J.lines.length + ' dòng · ' + J.engine.module + '@' + J.engine.version));
  await page.check('[data-u=ocrOnlyReviewed]'); await page.click('[data-ss=saveTxt]'); dl = await takeDownloads();
  const only = dl[0] && dl[0].buf.toString('utf8').split('\n');
  check('13. Tùy chọn chỉ xuất dòng đã xác nhận / sửa', only && only.length >= 2 && only.length < o.lines.length, only && only.length + ' dòng');
  await page.uncheck('[data-u=ocrOnlyReviewed]');
  await page.click('[data-fmt=pdf]'); await page.evaluate(() => { const c = document.querySelector('[data-u=pdfOcr]'); if (c && !c.checked) c.click(); });
  await page.click('[data-ss=export]'); await idle(page); dl = await takeDownloads(); const pdf = dl.find(d => d.name.endsWith('.pdf')); let pdfText = '';
  if (pdf) { const f = path.join(base, pdf.name); fs.writeFileSync(f, pdf.buf); try { pdfText = execFileSync('pdftotext', [f, '-']).toString('utf8'); } catch (e) { pdfText = 'ERR ' + e.message; } if (SHOTS) fs.copyFileSync(f, path.join(SHOTS, 'ocr-sample.pdf')); }
  check('14. PDF tìm kiếm được chứa chữ đã duyệt (pdftotext / Poppler)', pdfText.normalize('NFC').includes('Dòng này anh đã sửa tay'), pdf ? (pdf.buf.length / 1024 | 0) + ' KB' : 'không có PDF');
  // 15. cancel
  await page.evaluate(() => T17App.activate(1)); await idle(page); await page.evaluate(() => T17App.scan.setMode('handwriting')); await idle(page);
  await page.click('[data-ss=ocr]'); await page.waitForTimeout(2500); const canHide = await page.isVisible('[data-ss=ocrCancel]'); await page.click('[data-ss=ocrCancel]').catch(() => { }); await idle(page);
  const afterCancel = await page.evaluate(() => ({ ocr: !!T17App.entry().scan.ocr, busy: document.getElementById('busy').classList.contains('on') }));
  check('15. Dừng OCR giữa chừng', canHide && !afterCancel.busy && !afterCancel.ocr, JSON.stringify(afterCancel));
  t0 = Date.now(); await page.click('[data-ss=ocr]'); await page.waitForFunction(() => T17App.entry().scan.ocr, null, { timeout: 600000 }); await idle(page); ms = Date.now() - t0;
  o = await page.evaluate(() => { const o = T17App.entry().scan.ocr; return { n: o.lines.length, text: o.lines.map(l => l.text).join('\n'), ms: o.ms, engine: o.engine.id }; });
  const c1 = cer(o.text, fs.readFileSync(samples[1].replace(/\.png$/, '.gt.txt'), 'utf8'));
  check('16. Chạy lại sau khi dừng (worker khởi động lại)', o.n > 3 && o.engine === 'vietocr', o.n + ' dòng · CER ' + (c1 * 100).toFixed(1) + '% · ' + (ms / 1000).toFixed(1) + ' s');
  timings.push({ name: path.basename(samples[1]), engine: 'vietocr', lines: o.n, ms: o.ms, wall: ms, cer: c1 });
  // 17. printed page with document mode -> Tesseract (auto)
  await page.evaluate(() => T17App.activate(2)); await idle(page); await page.evaluate(() => T17App.scan.setMode('document')); await idle(page);
  t0 = Date.now(); await page.click('[data-ss=ocr]'); await page.waitForFunction(() => T17App.entry().scan.ocr, null, { timeout: 600000 }); await idle(page); ms = Date.now() - t0;
  o = await page.evaluate(() => { const o = T17App.entry().scan.ocr; return { n: o.lines.length, text: o.lines.map(l => l.text).join('\n'), engine: o.engine, ms: o.ms }; });
  const c2 = cer(o.text, fs.readFileSync(samples[2].replace(/\.png$/, '.gt.txt'), 'utf8'));
  check('17. Chế độ Tài liệu + Tự động chọn Tesseract (chữ in), có sửa dấu tiếng Việt + từ điển', o.engine.id === 'tesseract' && !!o.engine.lexicon && c2 < .05, 'CER ' + (c2 * 100).toFixed(1) + '% · ' + (ms / 1000).toFixed(1) + ' s');
  timings.push({ name: path.basename(samples[2]), engine: 'tesseract', lines: o.n, ms: o.ms, wall: ms, cer: c2 });
  // 18. real photos (optional, local only)
  for (let i = 0; i < reals.length; i++) {
    await page.evaluate(k => T17App.activate(k), 3 + i); await idle(page); await page.evaluate(() => T17App.scan.setMode('handwriting')); await idle(page);
    t0 = Date.now(); await page.click('[data-ss=ocr]'); await page.waitForFunction(() => T17App.entry().scan.ocr, null, { timeout: 600000 }); await idle(page); ms = Date.now() - t0;
    o = await page.evaluate(() => { const o = T17App.entry().scan.ocr; return { n: o.lines.length, text: o.lines.map(l => l.text).join('\n'), ms: o.ms, low: o.review.low }; });
    const g = reals[i].replace(/\.png$/, '.gt.txt'); const c = fs.existsSync(g) ? cer(o.text, fs.readFileSync(g, 'utf8')) : null;
    timings.push({ name: 'ảnh thật ' + (i + 1), engine: 'vietocr', lines: o.n, ms: o.ms, wall: ms, cer: c, low: o.low });
    if (i === 0) await shot('ocr-real');
  }
  // 19. disable the handwriting module -> auto falls back to Tesseract; forcing VietOCR explains how to install
  const dis = await page.evaluate(async () => { await T17VisionHost.setEnabled('t17.handwriting-vi', false); const e = T17App.entry(); T17App.scan.setMode('handwriting'); return true; }); await idle(page);
  await page.evaluate(() => T17App.activate(0)); await idle(page);
  await page.click('[data-ss=ocr]'); await page.waitForFunction(t => T17App.entry().scan.ocr && T17App.entry().scan.ocr.engine.id === 'tesseract', null, { timeout: 600000 }).catch(() => { }); await idle(page);
  const fb = await page.evaluate(() => T17App.entry().scan.ocr.engine.id);
  await page.selectOption('[data-u=ocrEngine]', 'vietocr'); await page.click('[data-ss=ocr]'); await page.waitForTimeout(400);
  const why = await page.evaluate(() => document.getElementById('msg').textContent);
  check('18. Tắt module chữ viết tay: Tự động dùng Tesseract; chọn VietOCR thì báo cách cài', dis && fb === 'tesseract' && /AI Module Manager/.test(why), fb + ' · ' + why.slice(0, 120));
  // SenOCR-Vi: installed through the app (runtime + model packs), runs in the native utility process
  const P = require('../electron/vision/pack.cjs'), plat = P.platformKey();
  const vlFiles = ['t17.runtime.onnx-native-' + catalog.get('t17.runtime.onnx-native').version + '-' + plat + '.t17model', 't17.handwriting-vl-' + catalog.get('t17.handwriting-vl').version + '.t17model'].map(f => path.join(VLPACKS, f));
  if (vlFiles.every(f => fs.existsSync(f))) {
    await page.evaluate(() => T17VisionHost.setEnabled('t17.handwriting-vi', true));
    t0 = Date.now(); const inst = await page.evaluate(async fs_ => { const out = []; for (const file of fs_) { const r = await T17VisionHost.installFile({ file }); out.push(r.ok ? r.value.id + '@' + r.value.version : 'ERR ' + r.error); } return out; }, vlFiles);
    check('19. Cài SenOCR-Vi (runtime native + model ~0,9 GB) từ tệp .t17model, khớp danh mục', inst.every(x => !/^ERR/.test(x)), inst.join(', ') + ' · ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
    await page.evaluate(() => T17App.activate(0)); await idle(page); await page.evaluate(() => T17App.scan.setMode('handwriting')); await idle(page);
    await page.selectOption('[data-u=ocrEngine]', 'auto'); const np = await page.evaluate(() => window.__progs.length);
    t0 = Date.now(); await page.click('[data-ss=ocr]'); await page.waitForFunction(() => T17App.entry().scan.ocr && T17App.entry().scan.ocr.engine.id === 'senocr', null, { timeout: 900000 }).catch(() => { }); await idle(page); ms = Date.now() - t0;
    o = await page.evaluate(() => { const o = T17App.entry().scan.ocr; return { engine: o.engine, n: o.lines.length, text: o.lines.map(l => l.text).join('\n'), ms: o.ms }; });
    const c3 = cer(o.text, gt0), memVl = await mem(), procs = await app.evaluate(({ app }) => app.getAppMetrics().filter(m => m.type === 'Utility').map(m => (m.serviceName || m.name || 'utility') + ' ' + Math.round(m.memory.workingSetSize / 1024) + ' MB'));
    const np2 = await page.evaluate(() => window.__progs.length);
    check('20. Tự động chọn SenOCR-Vi khi đã cài (chế độ Viết tay), chạy trong tiến trình riêng, có tiến độ', o.engine.id === 'senocr' && o.n >= 8 && np2 > np, o.engine.label + ' · ' + o.n + ' dòng · CER ' + (c3 * 100).toFixed(1) + '% · ' + (ms / 1000).toFixed(1) + ' s · ' + (np2 - np) + ' cập nhật tiến độ · ' + procs.join(', ') + ' · app ' + memVl + ' MB');
    timings.push({ name: path.basename(samples[0]), engine: 'senocr', lines: o.n, ms: o.ms, wall: ms, cer: c3 });
    await shot('ocr-senocr');
    await page.click('[data-ss=ocrCompare]'); await page.waitForFunction(() => { const o = T17App.entry().scan.ocr; return o.compared && o.compared.vietocr && o.compared.tesseract; }, null, { timeout: 900000 }).catch(() => { }); await idle(page);
    const cmp3 = await page.evaluate(() => { const o = T17App.entry().scan.ocr, by = {}; for (const l of o.lines) for (const a of l.alt || []) by[a.engine] = (by[a.engine] || 0) + 1; return { by, engine: o.engine.id, compared: Object.keys(o.compared || {}) }; });
    check('21. So sánh 3 bộ máy: VietOCR + Tesseract thành gợi ý từng dòng, không tự gộp', cmp3.engine === 'senocr' && cmp3.compared.includes('vietocr') && cmp3.compared.includes('tesseract'), JSON.stringify(cmp3));
    await page.evaluate(() => T17App.activate(1)); await idle(page); await page.evaluate(() => T17App.scan.setMode('handwriting')); await idle(page);
    await page.click('[data-ss=ocr]'); await page.waitForTimeout(4000); await page.click('[data-ss=ocrCancel]').catch(() => { }); await idle(page);
    const cancelled = await page.evaluate(() => ({ msg: document.getElementById('msg').textContent }));
    t0 = Date.now(); await page.click('[data-ss=ocr]'); await page.waitForFunction(() => T17App.entry().scan.ocr, null, { timeout: 900000 }); await idle(page); ms = Date.now() - t0;
    o = await page.evaluate(() => { const o = T17App.entry().scan.ocr; return { n: o.lines.length, text: o.lines.map(l => l.text).join('\n'), ms: o.ms, engine: o.engine.id }; });
    const c4 = cer(o.text, fs.readFileSync(samples[1].replace(/\.png$/, '.gt.txt'), 'utf8'));
    check('22. Dừng SenOCR giữa chừng (tắt tiến trình), chạy lại được', /Đã dừng/.test(cancelled.msg) && o.engine === 'senocr' && o.n > 3, cancelled.msg.slice(0, 40) + ' · ' + o.n + ' dòng · CER ' + (c4 * 100).toFixed(1) + '% · ' + (ms / 1000).toFixed(1) + ' s (gồm nạp lại model)');
    timings.push({ name: path.basename(samples[1]), engine: 'senocr', lines: o.n, ms: o.ms, wall: ms, cer: c4 });
  } else console.log('skip SenOCR-Vi checks: packs not found in ' + VLPACKS);
  check('23. Không có lỗi JavaScript', errors.length === 0, errors.slice(0, 3).join(' | '));
  const net = await page.evaluate(async () => { const r = await T17VisionHost.netStats(); return r.ok ? r.value : null; }).catch(() => null);
  check('24. Không có request mạng nào từ cửa sổ app (offline)', net && net.blocked === 0, JSON.stringify(net));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => { }); await app.close(); // skips the unsaved-project dialog
  const ok = results.filter(r => r.ok).length; console.log(ok + '/' + results.length + ' passed');
  if (REPORT) {
    let s = '# OCR upgrade — kiểm thử end-to-end trong app Electron\n\nChạy bằng `scripts/ocr-smoke.cjs` (Electron ' + require('electron/package.json').version + ', xvfb, CPU ' + os.cpus().length + ' nhân: ' + os.cpus()[0].model + '). Kết quả: **' + ok + '/' + results.length + '**.\n\n| # | Kiểm tra | Kết quả | Chi tiết |\n|---|---|---|---|\n';
    results.forEach((r, i) => { s += '| ' + (i + 1) + ' | ' + r.name.replace(/^\d+\.\s*/, '') + ' | ' + (r.ok ? 'PASS' : '**FAIL**') + ' | ' + r.detail.replace(/\|/g, '/') + ' |\n'; });
    s += '\n## Thời gian và độ chính xác trong app\n\n| Trang | Bộ máy | Dòng | Thời gian OCR | CER |\n|---|---|---|---|---|\n';
    for (const t of timings) s += '| ' + t.name + ' | ' + t.engine + ' | ' + t.lines + ' | ' + (t.ms / 1000).toFixed(1) + ' s (' + (t.ms / Math.max(1, t.lines) / 1000).toFixed(2) + ' s/dòng) | ' + (t.cer == null ? '—' : (t.cer * 100).toFixed(1) + '%') + ' |\n';
    if (reals.length) s += '\n"Ảnh thật" = khối ghi chú cắt từ ảnh chụp sổ tay của người dùng (ảnh chụp màn hình độ phân giải thấp), chữ đúng do người dùng xác nhận; ảnh không nằm trong repo.\n';
    fs.writeFileSync(REPORT, s);
  }
  fs.rmSync(base, { recursive: true, force: true });
  process.exit(ok === results.length ? 0 : 1);
}
main().catch(e => { console.error(e); process.exit(1); });
