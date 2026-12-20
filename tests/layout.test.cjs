'use strict';
// Regression: v0.3 menu bar / toolbar disappeared after toggling a Sketch Focus switch.
// The switch's hidden checkbox (position:absolute) escaped the scrolling side panel and made the
// page taller than the window; focusing it scrolled the whole page up with no way back.
const test=require('node:test');const assert=require('node:assert');
const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..');const read=f=>fs.readFileSync(path.join(root,f),'utf8');
test('Sketch Focus switches keep their hidden checkbox inside the panel',()=>{
  assert.match(read('focus-ui.css'),/\.fx-switch\{position:relative;/);
});
test('app shell is pinned to the window and cannot be scrolled',()=>{
  const html=read('index.html');
  assert.match(html,/#app\{display:grid;position:fixed;inset:0;overflow:hidden;overflow:clip;/);
  assert.match(html,/data-act="restoreLayout"/);
});
test('restore-layout action and shortcut exist',()=>{
  const js=read('app.js');
  assert.match(js,/function restoreLayout\(\)/);
  assert.match(js,/window\.addEventListener\('scroll',restoreLayout/);
  assert.match(js,/id:'app\.restoreLayout'[^\n]*keys:\['Ctrl\+Shift\+L'\],input:true/);
});
test('focusing the mask overlay does not scroll its containers',()=>{
  assert.match(read('focus-ui.js'),/over\.focus\(\{preventScroll:true\}\)/);
});
test('toolbar wraps to a second row instead of clipping buttons on narrow or zoomed windows',()=>{
  const html=read('index.html');
  assert.match(html,/grid-template-rows:38px minmax\(44px,auto\) minmax\(0,1fr\) 92px 26px;/);
  assert.match(html,/#optbar\{grid-area:opts;display:flex;flex-wrap:wrap;/);
});
test('Ctrl+Shift+L also resets an accidental window zoom in the desktop app',()=>{
  assert.match(read('electron/main.cjs'),/before-input-event[\s\S]*setZoomFactor\(1\)/);
});
test('menu bar never clips its drop-down menus (v0.10 regression: Tệp/Chỉnh sửa/Xem did nothing)',()=>{
  const html=read('index.html');
  const rule=html.match(/#menubar\{[^}]*\}/)[0];
  assert.doesNotMatch(rule,/overflow\s*:\s*(hidden|clip|auto|scroll)/,'#menubar must not clip .dd (absolute, below the 38px bar)');
  assert.match(rule,/position:relative;z-index:\d+/,'menus must stack above the toolbar');
  const js=read('app.js');
  assert.match(js,/m\.dataset\.hoverOpen='1'/,'a menu opened by hover must not be closed by the click that follows');
});
