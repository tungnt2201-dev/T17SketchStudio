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
  // ---- P3: Region Directed (draw a region with the mouse), per-region artist, fusion, depth, undo, project ----
  await page.evaluate(() => { T17App.selectStyle('vangogh'); T17App.showTab('atelier'); }); await idle();
  await page.evaluate(() => document.querySelector('#paneAtelier .at-seg [data-mode="directed"]').click()); await idle();
  const directed0 = await sig();
  await page.evaluate(() => document.querySelector('#paneAtelier [data-at="new"]').click()); await idle();
  check('Region Directed: Vùng mới bật Lasso và lớp vẽ trên ảnh', await page.evaluate(() => T17AtelierUI.tool === 'lasso' && !!document.querySelector('canvas.at-draw')));
  const box = await page.evaluate(() => { const r = document.querySelector('canvas.at-draw').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const P = (u, v) => [box.x + box.w * u, box.y + box.h * v];
  await page.mouse.move(...P(.55, .55)); await page.mouse.down();
  for (const [u, v] of [[.95, .55], [.95, .95], [.55, .95], [.55, .56]]) await page.mouse.move(...P(u, v), { steps: 12 });
  await page.mouse.up(); await idle();
  const reg1 = await page.evaluate(() => JSON.parse(JSON.stringify(T17App.entry().atelier.regions)));
  check('Khoanh Lasso bằng chuột tạo hình trong vùng', reg1.length === 1 && reg1[0].shapes.length === 1 && reg1[0].shapes[0].type === 'lasso' && reg1[0].shapes[0].points.length > 8, JSON.stringify(reg1[0] && reg1[0].shapes[0] && reg1[0].shapes[0].points.slice(0, 2)));
  const drawn = await sig();
  check('Vùng tự vẽ đổi bức tranh', drawn !== directed0);
  await page.evaluate(() => document.querySelector('#paneAtelier [data-tool="brush"]').click());
  await page.mouse.move(...P(.2, .2)); await page.mouse.down(); await page.mouse.move(...P(.4, .25), { steps: 10 }); await page.mouse.up(); await idle();
  check('Cọ tô thêm vào vùng', await page.evaluate(() => { const s = T17App.entry().atelier.regions[0].shapes; return s.length === 2 && s[1].type === 'stroke' && s[1].r > 0; }));
  const brushed = await sig();
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  check('Esc thôi vẽ', await page.evaluate(() => T17AtelierUI.tool === null && !document.querySelector('canvas.at-draw')), await page.evaluate(() => 'tool=' + T17AtelierUI.tool + ' focus=' + document.activeElement.tagName + ' draw=' + !!document.querySelector('canvas.at-draw')));
  await page.evaluate(() => { const s = document.querySelector('#paneAtelier [data-at="artist"]'); s.value = 'hokusai'; s.dispatchEvent(new Event('change')); }); await idle();
  const withArtist = await sig();
  check('Đổi họa sĩ cho riêng vùng (Hokusai trong vùng)', withArtist !== brushed && await page.evaluate(() => T17App.entry().atelier.regions[0].artist === 'hokusai'));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'atelier-directed.png') });
  await page.keyboard.press('Control+z'); await idle();
  check('Ctrl+Z hoàn tác đổi họa sĩ của vùng', await page.evaluate(() => T17App.entry().atelier.regions[0].artist === null) && (await sig()) === brushed, await page.evaluate(() => 'artist=' + T17App.entry().atelier.regions[0].artist + ' focus=' + document.activeElement.tagName));
  const proj = await page.evaluate(async () => { const { state } = await T17App.project.collect(); return state.images[0].atelier; });
  check('Vùng tự vẽ được lưu vào dự án .t17proj', proj && proj.regions && proj.regions.length === 1 && proj.regions[0].shapes.length === 2);
  await page.evaluate(() => { const s = document.querySelector('#paneAtelier [data-at="fuse"]'); s.value = 'monet'; s.dispatchEvent(new Event('change')); }); await idle();
  check('Artist Fusion: pha Monet vào Van Gogh', (await sig()) !== brushed && await page.evaluate(() => T17App.cfgFor('vangogh').afuse.artist === 'monet'));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'atelier-fusion.png') });
  // ---- P4: quick draft preview, project round trip ----
  await page.evaluate(() => { window.__busy = []; new MutationObserver(() => window.__busy.push(document.getElementById('busyText').textContent)).observe(document.getElementById('busyText'), { childList: true, characterData: true, subtree: true });
    const s = [...document.querySelectorAll('#paneAtelier .at-fusion input[type=range]')][0]; s.value = 70; s.dispatchEvent(new Event('input')); });
  await page.waitForTimeout(400); await idle();
  check('Xem trước nhanh: bản nháp hiện trước bản chi tiết', await page.evaluate(() => window.__busy.some(t => /Bản nháp/.test(t))), await page.evaluate(() => window.__busy.slice(-3).join(' | ')));
  const before = await page.evaluate(() => ({ cfg: JSON.stringify(T17App.cfgFor('vangogh')), regions: JSON.stringify(T17App.entry().atelier.regions) }));
  const sigBefore = await sig();
  const reopened = await page.evaluate(async () => { const { state, images } = await T17App.project.collect(); const bytes = T17Project.pack(state, images);
    await T17App.project.load(bytes, null, 'atelier-test'); return { cfg: JSON.stringify(T17App.cfgFor('vangogh')), regions: JSON.stringify(T17App.entry().atelier && T17App.entry().atelier.regions), style: T17App.state.style }; });
  await page.waitForFunction(() => !!document.querySelector('#view > .wrap canvas') && document.querySelector('#view > .wrap').dataset.key !== 'draft', null, { timeout: 120000 }); await idle();
  check('Lưu rồi mở lại .t17proj: giữ họa sĩ, chế độ, pha, vùng tự vẽ', reopened.style === 'vangogh' && reopened.cfg === before.cfg && reopened.regions === before.regions, reopened.style);
  check('Mở lại dự án dựng ra đúng bức tranh cũ', (await sig()) === sigBefore);
  check('Không có lỗi JavaScript', !errors.length, errors.join(' | '));
  await Promise.race([app.close(), new Promise(r => setTimeout(r, 8000))]);
  const fail = results.filter(r => !r.ok).length; console.log((results.length - fail) + '/' + results.length + ' passed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
