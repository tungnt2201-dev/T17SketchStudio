// T17 Art Atelier — UI smoke test in the real Electron app (render worker, Studio, tab Atelier).
//   xvfb-run -a node scripts/atelier-smoke.cjs [--shots dir]
// Uses a comparison photo + its scene from .cache/atelier/photos (scripts/atelier-scenes.cjs).
'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { _electron } = require('playwright');
const ROOT = path.join(__dirname, '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const PHOTOS = path.join(ROOT, '.cache', 'atelier', 'photos'), SHOTS = arg('--shots', null);
const results = []; const check = (n, ok, d) => { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };

(async () => {
  const exeDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 't17-at-')), 'T17SketchStudio'); fs.mkdirSync(path.join(exeDir, 'Data'), { recursive: true });
  const app = await _electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'], env: Object.assign({}, process.env, { T17_EXE_DIR: exeDir }) });
  const page = await app.firstWindow(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 1500, height: 940 }).catch(() => {});
  await page.waitForFunction(() => window.T17App && window.T17AtelierUI);
  const idle = () => page.waitForFunction(() => !document.getElementById('busy').classList.contains('on'), null, { timeout: 180000 }).then(() => page.waitForTimeout(300));
  const photo = arg('--photo', '01_portrait');
  const b64 = fs.readFileSync(path.join(PHOTOS, photo + '.png')).toString('base64'), scene = fs.readFileSync(path.join(PHOTOS, photo + '.scene.json'), 'utf8');
  await page.evaluate(async ([b, n]) => { const bin = Uint8Array.from(atob(b), c => c.charCodeAt(0)); await T17App.addFiles([new File([bin], n, { type: 'image/png' })]); }, [b64, photo + '.png']);
  await idle();
  const styles = await page.evaluate(() => T17Filters.groups.find(g => g.id === 'artist').styles);
  check('Nhóm Art Atelier có trong danh sách phong cách', styles.includes('vangogh') && styles.includes('monet'), styles.join(', '));
  // no scene yet: assisted renders like classic and the panel says so
  await page.evaluate(() => { T17App.selectStyle('vangogh'); T17App.showTab('atelier'); }); await idle();
  check('Chưa phân tích: bảng báo Semantic = Classic', await page.evaluate(() => /chưa có kết quả Semantic Vision/.test(document.getElementById('paneAtelier').textContent)));
  const sig = () => page.evaluate(() => { const c = document.querySelector('#view > .wrap canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 97) s = (s * 31 + d[i]) % 1e9; return s; });
  const noScene = await sig();
  // load the real recognition result as the image's scene
  await page.evaluate(js => { const en = T17App.entry(); en.scene = T17Semantic.sanitize(JSON.parse(js)); T17App.render(); }, scene); await idle();
  const withScene = await sig();
  check('Semantic Assisted dùng kết quả nhận diện (ảnh thay đổi)', withScene !== noScene);
  const regs = await page.evaluate(() => [...document.querySelectorAll('#paneAtelier .at-reg span')].map(e => e.textContent));
  check('Bảng liệt kê vùng đã nhận biết', regs.length >= 3, regs.join(', '));
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'atelier-panel.png') }); }
  await page.evaluate(() => document.querySelector('#paneAtelier .row2 .btn').click()); await page.waitForTimeout(500);
  check('Xem vùng: overlay + chú thích', await page.evaluate(() => !!document.querySelector('.at-ov') && !!document.querySelector('.at-legend')));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'atelier-overlay.png') });
  await page.evaluate(() => document.querySelector('#paneAtelier .row2 .btn').click());
  // Classic mode, then undo
  await page.evaluate(() => document.querySelector('#paneAtelier .at-seg [data-mode="classic"]').click()); await idle();
  const classic = await sig();
  check('Chuyển Classic: ảnh khác Semantic, giống bản chưa có cảnh', classic !== withScene && classic === noScene);
  await page.evaluate(() => document.querySelector('[data-act="undo"]') ? document.querySelector('[data-act="undo"]').click() : null); await idle();
  check('Hoàn tác (Ctrl+Z) đưa về Semantic Assisted', (await sig()) === withScene && await page.evaluate(() => T17App.cfgFor('vangogh').amode === 'assisted'));
  // per-region policy slider
  await page.evaluate(() => { const s = document.querySelector('#paneAtelier .at-policy input[type=range]'); s.value = 5; s.dispatchEvent(new Event('input')); }); await page.waitForTimeout(300); await idle();
  check('Sửa quy tắc vùng: lưu trong cấu hình + đổi ảnh', (await sig()) !== withScene && await page.evaluate(() => !!(T17App.cfgFor('vangogh').apolicy && T17App.cfgFor('vangogh').apolicy.classes)));
  await page.evaluate(() => { T17App.selectStyle('monet'); }); await idle();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'atelier-monet.png') });
  check('Monet dựng được trong app', !!(await sig()));
  check('Không có lỗi JavaScript', !errors.length, errors.join(' | '));
  await Promise.race([app.close(), new Promise(r => setTimeout(r, 8000))]);
  const fail = results.filter(r => !r.ok).length; console.log((results.length - fail) + '/' + results.length + ' passed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
