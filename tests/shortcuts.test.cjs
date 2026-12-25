'use strict';
// App-wide shortcut registry (shortcuts.js): key parsing, scopes, conflict detection,
// and a static check that every mode registers through it (no stray keydown handlers).
const test=require('node:test');const assert=require('node:assert');
const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..');const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const K=require('../shortcuts.js');

const ev=(key,o)=>Object.assign({key,code:'',ctrlKey:false,metaKey:false,altKey:false,shiftKey:false},o||{});

test('combos are normalised the same way from text and from key events',()=>{
  assert.strictEqual(K.parse('ctrl+shift+z'),'Ctrl+Shift+Z');
  assert.strictEqual(K.parse('Shift+Ctrl+Z'),'Ctrl+Shift+Z');
  assert.strictEqual(K.parse('Ctrl++'),'Ctrl++');
  assert.strictEqual(K.parse('+'),'+');
  assert.strictEqual(K.parse('Space'),' ');
  assert.strictEqual(K.parse('esc'),'Escape');
  assert.strictEqual(K.parse('f3'),'F3');
  assert.strictEqual(K.fromEvent(ev('Z',{ctrlKey:true,shiftKey:true})),'Ctrl+Shift+Z');
  assert.strictEqual(K.fromEvent(ev('z',{metaKey:true})),'Ctrl+Z');
  assert.strictEqual(K.fromEvent(ev('?',{shiftKey:true})),'?','Shift is part of the character');
  assert.strictEqual(K.fromEvent(ev('+',{ctrlKey:true,shiftKey:true})),'Ctrl++');
  assert.strictEqual(K.fromEvent(ev('-',{code:'NumpadSubtract'})),'-');
  assert.strictEqual(K.fromEvent(ev('ArrowLeft',{shiftKey:true})),'Shift+ArrowLeft');
  assert.strictEqual(K.fromEvent(ev('Control',{ctrlKey:true})),null,'modifier alone is not a shortcut');
});
test('non-Latin keyboard layouts still reach letter shortcuts through the physical key',()=>{
  assert.strictEqual(K.fromEvent(ev('ф',{code:'KeyA'})),'A');
  assert.strictEqual(K.fromEvent(ev('ц',{code:'KeyW',ctrlKey:true})),'Ctrl+W');
  assert.strictEqual(K.fromEvent(ev('Process',{code:'KeyV'})),'V','IME composition key');
});
test('display names read like Photoshop menus',()=>{
  assert.strictEqual(K.display('Ctrl+Shift+Z'),'Ctrl+Shift+Z');
  assert.strictEqual(K.display(' '),'Space');
  assert.strictEqual(K.display('ArrowLeft'),'←');
  assert.strictEqual(K.display('-'),'−');
  assert.strictEqual(K.display('Ctrl++'),'Ctrl++');
});

function sample(){
  const R=K.createRegistry();let mode='studio',dlg=false;const ran=[];
  R.scope('studio',{active:()=>mode==='studio'});R.scope('focus',{active:()=>mode==='focus'});
  R.scope('studio.magic',{parent:'studio',active:()=>mode==='studio'&&magic});
  R.scope('dialog',{exclusive:true,active:()=>dlg});let magic=false;
  R.registerAll([
    {id:'help',keys:['?'],run:()=>ran.push('help')},
    {id:'esc',keys:['Escape'],run:()=>ran.push('esc')},
    {id:'s.undo',scope:'studio',keys:['Ctrl+Z'],run:()=>ran.push('s.undo')},
    {id:'f.undo',scope:'focus',keys:['Ctrl+Z'],run:()=>ran.push('f.undo')},
    {id:'close',scope:['studio','focus'],keys:['Ctrl+W']},
    {id:'m.end',scope:'studio.magic',keys:['Enter','Escape'],override:true},
    {id:'d.close',scope:'dialog',keys:['Escape'],override:true},
    {id:'s.v',scope:'studio',keys:['V']}
  ]);
  return {R,set:(m,o)=>{mode=m;magic=!!(o&&o.magic);dlg=!!(o&&o.dialog)},ran};
}
test('the deepest active scope decides; siblings may reuse a key',()=>{
  const {R,set}=sample();
  assert.strictEqual(R.lookup('Ctrl+Z',R.activeChain()).id,'s.undo');
  set('focus');assert.strictEqual(R.lookup('Ctrl+Z',R.activeChain()).id,'f.undo');
  assert.strictEqual(R.lookup('Ctrl+W',R.activeChain()).id,'close');
  assert.strictEqual(R.lookup('V',R.activeChain()),null,'studio key is off in focus');
  set('studio',{magic:true});assert.strictEqual(R.lookup('Escape',R.activeChain()).id,'m.end');
  set('studio');assert.strictEqual(R.lookup('Escape',R.activeChain()).id,'esc');
});
test('an open dialog hides mode shortcuts but keeps global ones',()=>{
  const {R,set}=sample();set('studio',{dialog:true});
  assert.strictEqual(R.lookup('Escape',R.activeChain()).id,'d.close');
  assert.strictEqual(R.lookup('V',R.activeChain()),null);
  assert.strictEqual(R.lookup('?',R.activeChain()).id,'help');
});
test('conflicts: same key twice in one scope, or silently shadowing a parent',()=>{
  const {R}=sample();assert.deepStrictEqual(R.conflicts(),[]);
  R.register({id:'s.v2',scope:'studio',keys:['V']});
  R.register({id:'s.help',scope:'studio',keys:['?']});
  const c=R.conflicts();
  assert.ok(c.some(x=>x.kind==='same-scope'&&x.combo==='V'&&x.ids.includes('s.v2')));
  assert.ok(c.some(x=>x.kind==='shadows global'&&x.combo==='?'));
});
test('rebinding reports clashes only where both commands can be active together',()=>{
  const {R}=sample();
  assert.deepStrictEqual(R.clashesFor('s.v','Ctrl+Z'),['s.undo']);
  assert.deepStrictEqual(R.clashesFor('s.v','Ctrl+W'),['close']);
  assert.deepStrictEqual(R.clashesFor('f.undo','V'),[],'studio and focus never run together');
  assert.deepStrictEqual(R.clashesFor('s.v','?'),['help'],'global key would be shadowed');
  R.setKeys('s.v',['B']);assert.deepStrictEqual(R.custom(),{'s.v':['B']});
  R.setKeys('s.v',['V']);assert.deepStrictEqual(R.custom(),{},'back to default is not stored');
  R.loadCustom({'s.undo':['Ctrl+Alt+Z'],bogus:['??+']});assert.deepStrictEqual(R.get('s.undo').keys,['Ctrl+Alt+Z']);
  R.resetAll();assert.deepStrictEqual(R.get('s.undo').keys,['Ctrl+Z']);
});

test('every mode uses the registry: no other keydown handlers in the app',()=>{
  for(const f of ['app.js','focus-ui.js','harvester-ui.js','vision/vision-ui.js','scan/scan-ui.js','pdf/pdf-ui.js']){
    const js=read(f);
    assert.doesNotMatch(js,/addEventListener\('keydown'/,f+' should register shortcuts with T17Keys');
    assert.match(js,/T17Keys/,f);
  }
  assert.match(read('shortcuts.js'),/addEventListener\('keydown',onKeyDown,true\)/);
});
test('shortcuts.js is loaded before the modes and packaged',()=>{
  const html=read('index.html'),i=html.indexOf('src="shortcuts.js"');
  assert.ok(i>0&&i<html.indexOf('src="focus-ui.js"')&&i<html.indexOf('src="app.js"'));
  assert.match(html,/href="shortcuts.css"/);
  const files=JSON.parse(read('package.json')).build.files;
  assert.ok(files.includes('shortcuts.js')&&files.includes('shortcuts.css'));
});
test('desktop shell drops the hidden Electron menu accelerators and has a text-field menu',()=>{
  const m=read('electron/main.cjs');
  assert.match(m,/Menu\.setApplicationMenu\(null\)/);
  assert.match(m,/'context-menu'/);
});
