// Electron smoke test for the Image Harvester UI (developer tool, not part of `npm test`).
// Runs the real app against the local test website, scans, filters, downloads in both save modes,
// sends an image to Sketch Studio and writes screenshots to ./smoke-out.
// Linux: xvfb-run -a node scripts/harvester-smoke.cjs
'use strict';
const { _electron: electron } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { site } = require('../tests/harvester-site.cjs');

(async () => {
  const out = path.join(__dirname, '..', 'smoke-out'); fs.mkdirSync(out, { recursive: true });
  const s = await site();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 't17-ud-')), saveA = fs.mkdtempSync(path.join(os.tmpdir(), 't17-A-')), saveB = fs.mkdtempSync(path.join(os.tmpdir(), 't17-B-'));
  const app = await electron.launch({ executablePath: require('electron'), args: ['.', '--no-sandbox', '--user-data-dir=' + userData], cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { T17_HARVESTER_TEST_LOOPBACK: '1' }) });
  const page = await app.firstWindow();
  page.on('dialog', d => d.accept());
  page.on('console', m => { if (m.type() === 'error') console.log('console:', m.text()); });
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
  await page.waitForFunction(() => window.T17App && window.T17Harvester);
  await page.keyboard.press('F3');
  await page.fill('#hvUrls', s.base + '/');
  await page.fill('#hvDepth', '1');
  await page.click('[data-htab=save]');
  await page.fill('#hvRoot', saveA);
  await page.click('[data-htab=sources]');
  await page.click('#hvStart');
  await page.waitForFunction(() => /Hoàn tất/.test(document.querySelector('#hvState').textContent), null, { timeout: 60000 });
  await page.waitForTimeout(800);
  const found = await page.$$eval('.hv-card', c => c.length);
  console.log('cards visible (matched):', found);
  await page.screenshot({ path: path.join(out, 'harvester-gallery.png') });
  // filter: min width 500
  await page.click('[data-htab=filters]');
  await page.fill('[data-k="filters.minWidth"]', '500');
  await page.waitForTimeout(900);
  const afterFilter = await page.$$eval('.hv-card', c => c.length);
  console.log('cards after min width 500:', afterFilter);
  await page.screenshot({ path: path.join(out, 'harvester-filters.png') });
  // Mode A download
  await page.click('[data-htab=save]');
  await page.screenshot({ path: path.join(out, 'harvester-save.png') });
  await page.click('#hvDlAll');
  await page.waitForFunction(() => /Hoàn tất/.test(document.querySelector('#hvState').textContent) && !/Chờ lưu/.test(document.querySelector('#hvGrid').textContent), null, { timeout: 60000 });
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  console.log('Mode A files:', walk(saveA).map(f => path.relative(saveA, f)));
  // Mode B download with timestamp
  await page.fill('#hvRoot', saveB);
  await page.click('[data-seg="download.mode"] [data-v=flat]');
  await page.selectOption('[data-k="download.naming"]', 'yymmdd_hhmmss');
  await page.click('#hvDlAll');
  await page.waitForTimeout(1500);
  await page.waitForFunction(() => /Hoàn tất/.test(document.querySelector('#hvState').textContent), null, { timeout: 60000 });
  console.log('Mode B files:', fs.readdirSync(saveB));
  console.log('metadata lines A/B:', [saveA, saveB].map(d => fs.readFileSync(path.join(d, 't17-harvester-metadata.jsonl'), 'utf8').trim().split('\n').length));
  console.log('log:', await page.$eval('#hvLog', e => e.innerText));
  await page.click('#hvDm [data-h=toggleDm]'); await page.click('#hvDm [data-h=toggleDm]');
  await page.screenshot({ path: path.join(out, 'harvester-downloaded.png') });
  // gallery: Photoshop-style shortcuts, context menu, large viewer
  await page.selectOption('#hvView', 'all');
  await page.click('.hv-card >> nth=0');
  await page.keyboard.press('Control+a');
  const nAll = await page.$$eval('.hv-card.hv-on', e => e.length);
  await page.keyboard.press('Control+d');
  const nNone = await page.$$eval('.hv-card.hv-on', e => e.length);
  await page.click('.hv-card >> nth=0');
  await page.keyboard.press('Control+Shift+I');
  const nInv = await page.$$eval('.hv-card.hv-on', e => e.length);
  console.log('select all / none / invert:', nAll, nNone, nInv);
  await page.keyboard.press('Control+d');
  await page.click('.hv-card >> nth=1');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(300);
  const afterHide = await page.$$eval('.hv-card', e => e.length);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  const afterUndo = await page.$$eval('.hv-card', e => e.length);
  console.log('cards before/after Delete, after Ctrl+Z:', nAll, afterHide, afterUndo);
  await page.click('.hv-card >> nth=0', { button: 'right' });
  await page.waitForTimeout(200);
  console.log('context menu items:', await page.$$eval('.t17-menu button', e => e.map(b => b.textContent)));
  await page.screenshot({ path: path.join(out, 'harvester-context-menu.png') });
  await page.keyboard.press('Escape');
  await page.click('.hv-card >> nth=0');
  await page.keyboard.press('Control+=');await page.keyboard.press('Control+=');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(out, 'harvester-big-thumbs.png') });
  await page.keyboard.press('Control+0');
  await page.click('.hv-card:has-text("app-icon")');
  await page.keyboard.press('Space');
  await page.waitForTimeout(600);
  console.log('viewer open:', await page.$eval('#hvViewer', e => !e.hidden));
  await page.screenshot({ path: path.join(out, 'harvester-viewer.png') });
  await page.keyboard.press('ArrowRight');await page.keyboard.press('+');
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.keyboard.press('?');await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(out, 'harvester-shortcuts.png') });
  await page.keyboard.press('Escape');
  console.log('page scroll / menubar top:', await page.evaluate(() => [document.scrollingElement.scrollTop, document.getElementById('menubar').getBoundingClientRect().top, document.getElementById('optbar').getBoundingClientRect().top]));
  // send first card to Studio
  await page.click('.hv-card >> nth=0');
  await page.keyboard.press('Control+e');
  await page.waitForFunction(() => window.T17App.state.app === 'studio' && window.T17App.state.images.length === 1, null, { timeout: 20000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(out, 'studio-from-harvester.png') });
  // history
  await page.keyboard.press('F3');
  await page.click('[data-htab=history]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(out, 'harvester-history.png') });
  const sessions = await page.$$eval('.hv-sess', e => e.length);
  // JavaScript-rendered page
  await page.click('[data-htab=sources]');
  await page.fill('#hvUrls', s.base + '/js.html');
  await page.selectOption('[data-k="sources.scope"]', 'page');
  await page.check('[data-k="sources.renderJs"]');
  await page.click('#hvStart');
  await page.waitForFunction(() => /Hoàn tất/.test(document.querySelector('#hvState').textContent), null, { timeout: 60000 });
  await page.waitForTimeout(800);
  await page.selectOption('#hvView', 'all');
  const jsImgs = await page.$$eval('.hv-card .meta b', e => e.map(x => x.textContent));
  console.log('JS-rendered page images:', jsImgs);
  await page.screenshot({ path: path.join(out, 'harvester-js.png') });
  console.log('sessions in history:', sessions);
  await page.evaluate(() => T17ProjectHost.setDirty(false)); await app.close();
  s.server.close();
  console.log('SMOKE OK');
})().catch(e => { console.error('SMOKE FAILED', e); process.exit(1); });
