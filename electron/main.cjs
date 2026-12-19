'use strict';
const {app,BrowserWindow}=require('electron');
const path=require('node:path');
app.whenReady().then(()=>{const win=new BrowserWindow({width:1340,height:860,minWidth:820,minHeight:560,backgroundColor:'#0e1117',title:'T17 Sketch Studio',icon:path.join(__dirname,'..','assets','icon.png'),autoHideMenuBar:true,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});win.loadFile(path.join(__dirname,'..','index.html'));win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)app.quit()})});
app.on('window-all-closed',()=>app.quit());
