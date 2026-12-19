'use strict';
const {app,BrowserWindow}=require('electron');
const path=require('node:path');
const harvester=require('./harvester-main.cjs');
harvester.registerScheme();
let win=null;
app.whenReady().then(()=>{
  harvester.setup(()=>win);
  win=new BrowserWindow({width:1340,height:860,minWidth:820,minHeight:560,backgroundColor:'#0e1117',title:'T17 Sketch Studio',icon:path.join(__dirname,'..','assets','icon.png'),autoHideMenuBar:true,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,preload:path.join(__dirname,'preload.cjs')}});
  win.loadFile(path.join(__dirname,'..','index.html'));
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  win.on('closed',()=>{win=null;app.quit()}); // hidden render windows must not keep the app alive
  app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)app.quit()});
});
app.on('window-all-closed',()=>app.quit());
