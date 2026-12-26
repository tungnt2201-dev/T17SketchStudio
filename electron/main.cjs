'use strict';
const {app,BrowserWindow,Menu,protocol}=require('electron');
const path=require('node:path');
const vision=require('./vision-main.cjs');
const harvester=require('./harvester-main.cjs');
const project=require('./project-main.cjs');
const pdf=require('./pdf-main.cjs');
// No background downloads: Chromium would otherwise fetch spell-check dictionaries from Google.
app.commandLine.appendSwitch('disable-features','SpellcheckService');
// SharedArrayBuffer for multi-threaded WebAssembly (ONNX handwriting OCR). The window only loads the app's own
// files and verified model packs (network is blocked), so the cross-origin isolation it normally requires adds nothing.
app.commandLine.appendSwitch('enable-features','SharedArrayBuffer');
// MediaPipe (faces, hands, animals…) needs WebGL even when it computes on the CPU. Newer Chromium no longer falls back
// to software WebGL when the graphics card is missing or blocked (virtual machines, remote desktop, old drivers), and
// recognition would fail there. "Unsafe" refers to running shaders of unknown websites: this window only runs the
// app's own files, and the Image Harvester windows, which do open websites, have WebGL switched off.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
// registerSchemesAsPrivileged may be called only once: list every custom scheme here.
protocol.registerSchemesAsPrivileged([...vision.privilegedSchemes,...harvester.privilegedSchemes]);
let win=null;
// No built-in application menu: its hidden accelerators (Ctrl+R reload, Ctrl+W close window, Ctrl+-/+ page zoom,
// Ctrl+Shift+I dev tools) would fire on keys the app's own shortcut registry (shortcuts.js) leaves free and lose work.
Menu.setApplicationMenu(null);
// Right click in a text field (or on selected text): the usual Cut / Copy / Paste menu, in Vietnamese.
// Everywhere else the page shows its own menus (shortcuts.js T17Menu) and cancels this event.
function editMenu(wc,p){
  const f=p.editFlags||{},t=[];
  if(p.isEditable)t.push({label:'Hoàn tác',role:'undo',enabled:!!f.canUndo},{label:'Làm lại',role:'redo',enabled:!!f.canRedo},{type:'separator'},
    {label:'Cắt',role:'cut',enabled:!!f.canCut},{label:'Sao chép',role:'copy',enabled:!!f.canCopy},{label:'Dán',role:'paste',enabled:!!f.canPaste},{label:'Xóa',role:'delete',enabled:!!f.canDelete},{type:'separator'},{label:'Chọn tất cả',role:'selectAll'});
  else if(p.selectionText&&p.selectionText.trim())t.push({label:'Sao chép',role:'copy'},{label:'Chọn tất cả',role:'selectAll'});
  if(t.length)Menu.buildFromTemplate(t).popup({window:BrowserWindow.fromWebContents(wc)||undefined});
}
app.whenReady().then(()=>{
  vision.setup(()=>win);
  harvester.setup(()=>win);
  project.setup(()=>win);
  pdf.setup(()=>win);
  win=new BrowserWindow({width:1340,height:860,minWidth:820,minHeight:560,backgroundColor:'#0e1117',title:'T17 Sketch Studio',icon:path.join(__dirname,'..','assets','icon.png'),autoHideMenuBar:true,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,spellcheck:false,preload:path.join(__dirname,'preload.cjs')}});
  vision.guardNetwork(win);
  project.guardClose(win);
  win.loadFile(path.join(__dirname,'..','index.html'));
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('context-menu',(e,p)=>editMenu(win.webContents,p));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  // Ctrl+Shift+L "Khôi phục giao diện": the page resets its own scroll; here we also undo an accidental
  // window zoom (Ctrl+wheel / Ctrl+-), which can make the toolbar too big to fit.
  win.webContents.on('before-input-event',(e,i)=>{if(i.type==='keyDown'&&(i.control||i.meta)&&i.shift&&String(i.key).toLowerCase()==='l')win.webContents.setZoomFactor(1)});
  win.on('closed',()=>{win=null;app.quit()}); // hidden harvester render windows must not keep the app alive
  app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)app.quit()});
});
app.on('window-all-closed',()=>app.quit());
