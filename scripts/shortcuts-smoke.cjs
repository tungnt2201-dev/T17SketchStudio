// Electron smoke test for the app-wide shortcut registry and right-click menus (developer tool, not part of `npm test`).
// Linux: xvfb-run -a node scripts/shortcuts-smoke.cjs [outDir]
'use strict';
const { _electron: electron } = require('playwright');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const out = process.argv[2] || path.join(__dirname, '..', 'smoke-out'); fs.mkdirSync(out, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 't17-ks-'));
  const app = await electron.launch({ executablePath: require('electron'), args: ['.', '--no-sandbox', '--user-data-dir=' + userData], cwd: path.join(__dirname, '..') });
  const page = await app.firstWindow();
  page.on('pageerror', e => { console.log('pageerror:', e.message); fails++; });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
  await page.waitForFunction(() => window.T17App && window.T17Keys && window.T17Harvester);
  await page.waitForTimeout(600);
  const shot = n => page.screenshot({ path: path.join(out, n + '.png') });
  const st = () => page.evaluate(() => ({ app: T17App.state.app, mode: T17App.state.mode, style: T17App.state.style, n: T17App.state.images.length, nopanels: document.body.classList.contains('nopanels'), modal: document.getElementById('modal').classList.contains('on'), menu: !!document.querySelector('.t17-menu:not([hidden])') }));
  const menu = () => page.$$eval('.t17-menu:not([hidden]) button', b => b.map(x => x.textContent));

  const c = await page.evaluate(() => T17Keys.conflicts());
  ok(c.length === 0, 'no shortcut conflicts across all modes (' + (await page.evaluate(() => T17Keys.list().length)) + ' commands) ' + JSON.stringify(c));
  ok(await page.evaluate(() => !!T17Keys.get('hv.selAll') && !!T17Keys.get('focus.tool.rect') && !!T17Keys.get('vision.analyze')), 'Studio, Focus, Semantic Vision and Harvester all registered');

  // a test photo
  await page.evaluate(async () => {
    const mk = async (name, hue) => { const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 900, 600); g.addColorStop(0, 'hsl(' + hue + ',60%,70%)'); g.addColorStop(1, 'hsl(' + (hue + 60) + ',50%,30%)'); x.fillStyle = g; x.fillRect(0, 0, 900, 600);
      x.fillStyle = '#222'; x.beginPath(); x.arc(450, 300, 160, 0, 7); x.fill(); x.fillStyle = '#eee'; x.fillRect(120, 380, 220, 140); x.strokeStyle = '#111'; x.lineWidth = 6; x.strokeRect(560, 80, 260, 200);
      const b = await new Promise(r => c.toBlob(r, 'image/png')); return new File([b], name, { type: 'image/png' }); };
    await T17App.addFiles([await mk('house.png', 20), await mk('tree.png', 140)]);
  });
  await page.waitForTimeout(2500);
  let s = await st(); ok(s.n === 2 && s.app === 'studio', 'two images open in Studio');

  await page.keyboard.press('c'); s = await st(); ok(s.mode === 'split', 'C = before/after');
  await page.keyboard.press('v'); s = await st(); ok(s.mode === 'result', 'V = result');
  const st0 = s.style; await page.keyboard.press(']'); s = await st(); ok(s.style !== st0, '] = next style (' + s.style + ')');
  await page.keyboard.press('Control+z'); s = await st(); ok(s.style === st0, 'Ctrl+Z undoes the style change');
  await page.keyboard.press('Control+Shift+Z'); s = await st(); ok(s.style !== st0, 'Ctrl+Shift+Z redoes');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(1200);
  await page.keyboard.press('ArrowLeft'); s = await page.evaluate(() => T17App.state.active); ok(s === 0, '← = previous image');
  await page.keyboard.press('Control+Tab'); s = await page.evaluate(() => T17App.state.active); ok(s === 1, 'Ctrl+Tab = next image');
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(1200);

  // a focused slider keeps its arrow keys, but letter shortcuts still work
  await page.click('.tabs [data-tab=adjust]'); const sl = await page.$('#controls input[type=range]');
  if (sl) { await sl.focus(); const v0 = await sl.inputValue(); await page.keyboard.press('ArrowRight'); const v1 = await sl.inputValue();
    ok(+v1 === +v0 + 1 && (await page.evaluate(() => T17App.state.active)) === 0, 'slider has focus: → moves the slider, not the image');
    await page.keyboard.press('c'); s = await st(); ok(s.mode === 'split', 'slider has focus: C still switches view'); await page.keyboard.press('v'); }
  await page.click('.tabs [data-tab=styles]');

  await page.keyboard.press('Tab'); s = await st(); ok(s.nopanels, 'Tab hides side panels'); await page.keyboard.press('Tab'); s = await st(); ok(!s.nopanels, 'Tab shows them again');

  // right click: picture
  await page.waitForTimeout(800);
  const vb = await page.$eval('#view', e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.click(vb.x, vb.y, { button: 'right' }); await page.waitForTimeout(150);
  let m = await menu(); ok(m.some(t => /Vừa khung/.test(t)) && m.some(t => /Xuất ảnh/.test(t)) && m.some(t => /Phân tích ảnh/.test(t)), 'right click on picture: view/export/semantic menu (' + m.length + ' items)');
  await shot('ctx-studio-picture');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); s = await st(); ok(s.mode === 'split' && !s.menu, 'menu keyboard: ↓↓ Enter picks "So sánh trước / sau"');
  await page.keyboard.press('v');
  // right click: filmstrip thumbnail and style tile
  const th = await page.$('#film .thumb[data-i="1"]'); await th.click({ button: 'right' }); m = await menu();
  ok(m.some(t => /Đóng các ảnh khác/.test(t)), 'right click on thumbnail: close others / export this'); await shot('ctx-filmstrip');
  await page.keyboard.press('Escape'); s = await st(); ok(!s.menu, 'Esc closes the menu');
  await (await page.$('#paneStyles .st:not(.active)')).click({ button: 'right' }); m = await menu(); ok(m.some(t => /^Dùng phong cách/.test(t)), 'right click on a style tile'); await shot('ctx-style');
  await page.keyboard.press('Escape');
  await (await page.$('#menubar')).click({ button: 'right', position: { x: 600, y: 18 } }); m = await menu(); ok(m.some(t => /Tùy chỉnh phím tắt/.test(t)), 'right click elsewhere: general menu'); await page.keyboard.press('Escape');

  // cheat sheet
  await page.keyboard.press('?'); s = await st(); ok(s.modal && (await page.$('.ks')), '? opens the shortcut sheet');
  await page.fill('#ksFind', 'zoom'); await page.waitForTimeout(100);
  await page.fill('#ksFind', 'phóng'); const rows = await page.$$eval('#ksList tr', r => r.length); ok(rows >= 2, 'search filters the sheet (' + rows + ' rows for "phóng")');
  await page.fill('#ksFind', ''); await shot('shortcut-sheet');
  await page.keyboard.press('Escape'); s = await st(); ok(!s.modal, 'Esc closes the sheet even from its search box');

  // editor: rebind R (new stroke variant) to C, which is taken -> warning, replace
  await page.keyboard.press('Control+Alt+Shift+K'); await page.fill('#ksFind', 'Biến thể');
  await page.click('#ksList tr[data-id="studio.reseed"] [data-ks=edit]'); await page.keyboard.press('c'); await page.waitForTimeout(100);
  const warn = await page.$eval('#ksList tr[data-id="studio.reseed"]', e => e.textContent); ok(/đang dùng cho/.test(warn), 'editor warns that C is already used: ' + warn.trim().slice(0, 80));
  await shot('shortcut-editor-conflict');
  await page.click('#ksList tr[data-id="studio.reseed"] [data-ok]');
  let k = await page.evaluate(() => [T17Keys.get('studio.reseed').keys, T17Keys.get('view.split').keys, T17Keys.conflicts().length, JSON.parse(localStorage.getItem('t17.shortcuts.v1'))]);
  ok(k[0][0] === 'C' && k[1].length === 0 && k[2] === 0, 'rebinding moves C to "Biến thể nét mới", removes it from split view, still no conflicts');
  ok(k[3] && k[3]['studio.reseed'], 'custom bindings saved on this device');
  ok(/C/.test(await page.$eval('.dd [data-act=reseed] kbd', e => e.textContent)), 'menu bar shows the new key');
  await page.click('[data-ks=resetAll]'); k = await page.evaluate(() => [T17Keys.get('studio.reseed').keys, T17Keys.get('view.split').keys]);
  ok(k[0][0] === 'R' && k[1][0] === 'C', 'Khôi phục mặc định restores R and C');
  await page.keyboard.press('Escape');

  // Sketch Focus
  await page.keyboard.press('F2'); await page.waitForTimeout(1500); s = await st(); ok(s.app === 'focus', 'F2 = Sketch Focus');
  await page.keyboard.press('e'); ok((await page.evaluate(() => T17App.focus.getState().tool)) === 'ellipse', 'E = ellipse tool');
  await page.keyboard.press('m');
  const ob = await page.$eval('.fx-overlay', e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await page.mouse.move(ob.x + ob.w * .3, ob.y + ob.h * .3); await page.mouse.down(); await page.mouse.move(ob.x + ob.w * .6, ob.y + ob.h * .65, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(500);
  ok((await page.evaluate(() => T17App.focus.getState().mask.shapes.length)) === 1, 'M + drag draws a rectangle');
  await page.keyboard.press('Escape'); ok((await page.evaluate(() => T17App.focus.getState().selected)) === -1, 'Esc deselects');
  await page.mouse.click(ob.x + ob.w * .45, ob.y + ob.h * .45, { button: 'right' }); await page.waitForTimeout(150); m = await menu();
  ok(m.some(t => /Xóa hình đang chọn/.test(t)) && (await page.evaluate(() => T17App.focus.getState().selected)) === 0, 'right click on a shape selects it and offers delete');
  await shot('ctx-focus-shape');
  await page.keyboard.press('Escape'); await page.keyboard.press('Delete'); ok((await page.evaluate(() => T17App.focus.getState().mask.shapes.length)) === 0, 'Delete removes the shape');
  await page.keyboard.press('Control+z'); ok((await page.evaluate(() => T17App.focus.getState().mask.shapes.length)) === 1, 'Ctrl+Z brings it back (Focus undo, not Studio undo)');
  await page.keyboard.press('c'); s = await st(); ok(s.mode === 'result', 'Studio-only key C does nothing in Focus');
  const ly = () => page.evaluate(() => { const g = T17App.focus.getState(); return [g.layers.length, g.activeLayer]; });
  await page.keyboard.press('Control+Shift+N'); let L = await ly(); ok(L[0] === 2 && L[1] === 1, 'Ctrl+Shift+N = new region layer');
  await page.keyboard.press('Control+['); L = await ly(); ok(L[1] === 0, 'Ctrl+[ moves the layer down');
  await page.keyboard.press('Alt+]'); L = await ly(); ok(L[1] === 1, 'Alt+] selects the layer above');
  await (await page.$('#focusLayers [data-layer="0"]')).click({ button: 'right' }); m = await menu(); L = await ly();
  ok(L[1] === 0 && m.some(t => /Nhân bản vùng/.test(t)), 'right click on a layer selects it and offers layer actions'); await shot('ctx-focus-layer'); await page.keyboard.press('Escape');

  // Harvester + keys that used to hit Electron's hidden menu
  await page.keyboard.press('F3'); await page.waitForTimeout(400); s = await st(); ok(s.app === 'harvest', 'F3 = Harvester');
  await page.evaluate(() => { window.__alive = 1; });
  await page.keyboard.press('Control+w'); await page.keyboard.press('Control+r'); await page.waitForTimeout(600);
  ok(await page.evaluate(() => window.__alive === 1), 'Ctrl+W / Ctrl+R no longer close or reload the window');
  const gb = await page.$eval('#hvGrid', e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.click(gb.x, gb.y, { button: 'right' }); m = await menu(); ok(m.some(t => /Chọn tất cả/.test(t)), 'Harvester gallery uses the shared menu'); await shot('ctx-harvester');
  await page.keyboard.press('Escape');
  await page.keyboard.press('?'); const act = await page.$$eval('#ksList h3', h => h.map(x => x.textContent)); ok(act[0] && /Đang dùng/.test(act[0]) && /Harvester/.test(act[0]), 'sheet lists the current mode first: ' + act[0]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('F1'); await page.waitForTimeout(300);
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); await Promise.race([app.close(), new Promise(r => setTimeout(r, 5000))]); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
