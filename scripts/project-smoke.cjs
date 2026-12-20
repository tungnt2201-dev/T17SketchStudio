// Project files end to end in the real Electron app: edit in Studio, Sketch Focus and Smart Scan, Ctrl+S,
// close the app, start it again, open the project and check that everything came back (incl. undo history).
//   xvfb-run -a node scripts/project-smoke.cjs <photo.jpg|png>
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');const {_electron}=require('playwright');
const ROOT=path.join(__dirname,'..'),photo=process.argv[2]||path.join(ROOT,'assets','icon.png');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'t17-proj-')),file=path.join(tmp,'Thử dự án.t17proj');
let pass=0,fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);c?pass++:fail++};
const launch=()=>_electron.launch({executablePath:require('electron'),args:[ROOT,'--no-sandbox'],env:Object.assign({},process.env,{T17_EXE_DIR:tmp})});
(async()=>{
 let app=await launch(),p=await app.firstWindow();const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.waitForTimeout(1500);await p.setInputFiles('#files',photo);await p.waitForTimeout(2500);
 ok(await p.evaluate(()=>!!window.T17ProjectHost),'desktop project host is available');
 // Studio: style + one slider
 await p.click('.st[data-style="ink"]');await p.waitForTimeout(600);
 await p.evaluate(()=>{const i=document.querySelector('#controls input[type=range]');i.value=23;i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}))});await p.waitForTimeout(800);
 ok(await p.evaluate(()=>document.title.startsWith('●')),'unsaved changes are shown in the title: '+await p.title());
 // Sketch Focus: two shapes, a second layer with a Studio filter
 await p.keyboard.press('F2');await p.waitForTimeout(1500);
 await p.evaluate(()=>{const F=T17App.focus;F.addShapes([{type:'rect',x0:.1,y0:.1,x1:.5,y1:.6}]);F.addLayer({name:'Trời'});F.addShapes([{type:'ellipse',cx:.7,cy:.3,rx:.2,ry:.15}]);F.updateLayer({filter:'studio:halftone',opacity:.8})});await p.waitForTimeout(2500);
 const f0=await p.evaluate(()=>T17App.focus.getState());
 // Smart Scan: a parameter
 await p.keyboard.press('F4');await p.waitForTimeout(2500);
 await p.evaluate(()=>{const i=document.querySelector('#scanPanel input[data-p=denoise]');i.value=+i.value>50?20:90;i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}))});await p.waitForTimeout(1500);
 const before=await p.evaluate(()=>({style:T17App.state.style,cfg:JSON.stringify(T17App.state.settings[T17App.state.style]),studioUndo:T17App.state&&document.getElementById('bUndo')&&0,scan:T17App.scan.job().params.denoise,scanUndo:T17App.scan.history.list().past.length}));
 await p.keyboard.press('F2');await p.waitForTimeout(800);
 // Ctrl+S to a known path (the first save would ask with a dialog: give it the path directly)
 await p.evaluate(f=>{T17App.project.state.path=f;T17App.project.state.name='Thử dự án'},file);
 await p.keyboard.press('Control+s');await p.waitForFunction(()=>!T17App.project.state.dirty&&!T17App.project.state.saving,null,{timeout:30000});
 ok(fs.existsSync(file)&&fs.statSync(file).size>1000,'Ctrl+S wrote '+file+' ('+(fs.existsSync(file)?fs.statSync(file).size:0)+' bytes)');
 ok(!(await p.title()).startsWith('●'),'title shows saved: '+await p.title());
 ok(/Đã lưu kết quả/.test(await p.textContent('#msg')),'status: '+await p.textContent('#msg'));
 const recent=await p.evaluate(()=>T17ProjectHost.recent());ok(recent.ok&&recent.value[0]&&recent.value[0].path===file,'recent projects lists the file');
 await app.close();
 // reopen
 app=await launch();p=await app.firstWindow();p.on('pageerror',e=>errs.push(e.message));await p.waitForTimeout(1500);
 await p.evaluate(f=>T17App.project.open(f),file);await p.waitForTimeout(3500);
 const after=await p.evaluate(()=>({n:T17App.state.images.length,app:T17App.state.app,style:T17App.state.style,cfg:JSON.stringify(T17App.state.settings[T17App.state.style]),name:T17App.project.state.name,dirty:T17App.project.state.dirty}));
 ok(after.n===1&&after.app==='focus','photo and mode restored: '+after.n+' photo, mode '+after.app);
 ok(after.style===before.style&&after.cfg===before.cfg,'Studio style and settings restored ('+after.style+')');
 const f1=await p.evaluate(()=>T17App.focus.getState());
 ok(f1.layers.length===2&&f1.layers[1].filter==='studio:halftone'&&f1.layers[1].opacity===.8&&f1.layers.map(l=>l.mask.shapes.length).join()==='1,1','Sketch Focus layers, masks and filters restored');
 ok(f1.undo===f0.undo,'Sketch Focus undo history restored ('+f1.undo+' steps)');
 await p.evaluate(()=>T17App.focus.undo());await p.waitForTimeout(500);const u2=(await p.evaluate(()=>T17App.focus.getState())).undo;ok(u2===f1.undo-1,'undo works after reopening ('+f1.undo+' -> '+u2+')');
 ok(after.name==='Thử dự án'&&!after.dirty,'project name and saved state: '+after.name);
 await p.keyboard.press('F4');await p.waitForTimeout(2500);
 const sc=await p.evaluate(()=>({d:T17App.scan.job().params.denoise,u:T17App.scan.history.list().past.length}));
 ok(sc.d===before.scan&&sc.u===before.scanUndo&&sc.u>0,'Smart Scan settings and undo restored (denoise '+sc.d+', '+sc.u+' steps)');
 ok(errs.length===0,'no page errors '+errs.join(' | '));
 await p.evaluate(()=>T17ProjectHost.setDirty(false)); // skip the "save before closing?" question
 await app.close();fs.rmSync(tmp,{recursive:true,force:true});
 console.log(pass+'/'+(pass+fail)+' checks passed');process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
