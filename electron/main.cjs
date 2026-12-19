'use strict';
const {app,BrowserWindow,protocol}=require('electron');
const path=require('node:path');
const vision=require('./vision-main.cjs');
const harvester=require('./harvester-main.cjs');
// No background downloads: Chromium would otherwise fetch spell-check dictionaries from Google.
app.commandLine.appendSwitch('disable-features','SpellcheckService');
// registerSchemesAsPrivileged may be called only once: list every custom scheme here.
protocol.registerSchemesAsPrivileged([...vision.privilegedSchemes,...harvester.privilegedSchemes]);
let win=null;
app.whenReady().then(()=>{
  vision.setup(()=>win);
  harvester.setup(()=>win);
  win=new BrowserWindow({width:1340,height:860,minWidth:820,minHeight:560,backgroundColor:'#0e1117',title:'T17 Sketch Studio',icon:path.join(__dirname,'..','assets','icon.png'),autoHideMenuBar:true,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,spellcheck:false,preload:path.join(__dirname,'preload.cjs')}});
  vision.guardNetwork(win);
  win.loadFile(path.join(__dirname,'..','index.html'));
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  // Ctrl+Shift+L "Khôi phục giao diện": the page resets its own scroll; here we also undo an accidental
  // window zoom (Ctrl+wheel / Ctrl+-), which can make the toolbar too big to fit.
  win.webContents.on('before-input-event',(e,i)=>{if(i.type==='keyDown'&&(i.control||i.meta)&&i.shift&&String(i.key).toLowerCase()==='l')win.webContents.setZoomFactor(1)});
  win.on('closed',()=>{win=null;app.quit()}); // hidden harvester render windows must not keep the app alive
  app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)app.quit()});
});
app.on('window-all-closed',()=>app.quit());
