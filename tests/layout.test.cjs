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
  assert.match(js,/e\.shiftKey&&k\.toLowerCase\(\)==='l'/);
});
test('focusing the mask overlay does not scroll its containers',()=>{
  assert.match(read('focus-ui.js'),/over\.focus\(\{preventScroll:true\}\)/);
});
