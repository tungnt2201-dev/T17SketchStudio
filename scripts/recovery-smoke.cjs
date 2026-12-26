// Autosave and crash recovery in the real Electron app: work, kill the process, start again, restore.
//   xvfb-run -a node scripts/recovery-smoke.cjs <photo.jpg|png> [screenshot.png]
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');const {_electron}=require('playwright');
const ROOT=path.join(__dirname,'..'),photo=process.argv[2]||path.join(ROOT,'assets','icon.png'),shot=process.argv[3];
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'t17-recov-'));let pass=0,fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);c?pass++:fail++};
const launch=async()=>{const app=await _electron.launch({executablePath:process.env.T17_ELECTRON||require('electron'),args:[ROOT,'--no-sandbox'],env:Object.assign({},process.env,{T17_EXE_DIR:tmp,XDG_CONFIG_HOME:tmp})}),p=await app.firstWindow();await p.waitForFunction(()=>window.T17App);return {app,p}};
const offered=p=>p.waitForSelector('.recov',{timeout:4000}).then(()=>true,()=>false);
const sessions=()=>{const r=[];const walk=d=>{for(const f of fs.readdirSync(d,{withFileTypes:true})){if(!f.isDirectory())continue;if(/^\d+-\d+$/.test(f.name)&&path.basename(d)==='recovery')r.push(path.join(d,f.name));else walk(path.join(d,f.name))}};walk(tmp);return r};
const kill=async app=>{const pr=app.process();const gone=new Promise(r=>pr.once('exit',r));pr.kill('SIGKILL');await gone};
const saved=async p=>{for(let i=0;i<30;i++){if(sessions().some(d=>fs.existsSync(path.join(d,'project.json'))))return true;await p.waitForTimeout(1000)}return false};
(async()=>{
 let {app,p}=await launch();ok(!await offered(p),'first start: nothing to restore');
 await p.setInputFiles('#files',photo);await p.waitForTimeout(1500);await p.click('.st[data-style="ink"]');
 ok(await saved(p),'unsaved work is autosaved without any action from the user');
 await p.evaluate(()=>T17App.setApp('focus'));await p.waitForTimeout(800);
 await p.evaluate(()=>{T17App.focus.addShapes([{type:'rect',x0:.1,y0:.1,x1:.5,y1:.6}])});await p.waitForTimeout(500);
 ok(await p.evaluate(()=>T17App.project.autosave()),'second autosave');
 const files=fs.readdirSync(path.join(sessions()[0],'files'));ok(files.length===1,'the photo is stored once: '+files);
 await kill(app);
 ({app,p}=await launch());ok(await offered(p),'after a kill the next start offers the work: '+await p.textContent('.recov b').catch(()=>''));
 if(shot)await p.screenshot({path:shot});
 await p.click('[data-rec]');await p.waitForFunction(()=>/Đã khôi phục/.test(document.getElementById('msg').textContent),null,{timeout:20000}).catch(()=>{});
 const st=await p.evaluate(()=>({n:T17App.state.images.length,style:T17App.state.style,app:T17App.state.app,shapes:T17App.focus.getState().layers[0].mask.shapes.length,dirty:T17App.project.state.dirty,m:document.getElementById('msg').textContent}));
 ok(st.n===1&&st.style==='ink'&&st.app==='focus'&&st.shapes===1&&st.dirty,'photo, style, mask and mode are back, still marked unsaved: '+JSON.stringify(st));
 ok(sessions().length===1,'the crashed copy was replaced by the new session: '+sessions().length);
 // page process dies while the app runs
 await app.evaluate(({BrowserWindow})=>{BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer()}).catch(()=>{});
 await new Promise(r=>setTimeout(r,4000));p=app.windows().find(w=>!w.isClosed())||p;
 const again=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.executeJavaScript('!!document.querySelector(".recov")')).catch(e=>String(e));
 ok(again===true,'the page restarts after its process died and offers the work: '+again);
 await kill(app);
 // discard, then a clean run leaves nothing behind
 ({app,p}=await launch());ok(await offered(p),'still offered when it was not answered');await p.click('[data-recdrop]');await p.waitForTimeout(500);ok(sessions().length===0,'"Bỏ" removes it');
 await p.setInputFiles('#files',photo);ok(await saved(p),'autosave works again');
 const file=path.join(tmp,'a.t17proj');await p.evaluate(f=>{T17App.project.state.path=f},file);await p.evaluate(()=>T17App.project.save(false));
 ok(fs.existsSync(file)&&sessions().length===0,'Ctrl+S removes the recovery copy');
 await Promise.race([app.close(),new Promise(r=>setTimeout(r,5000))]);
 console.log(pass+'/'+(pass+fail)+' checks passed');fs.rmSync(tmp,{recursive:true,force:true});process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
