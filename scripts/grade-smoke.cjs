// Photo Grade (F6) end to end in the real Electron app: looks, sliders, undo, curve, wheels, mixer, eyedropper,
// compare views, copy / apply to all, LUT import, export pixels + EXIF, new photo, project save + reopen.
//   LANG=C.UTF-8 xvfb-run -a node scripts/grade-smoke.cjs <photo.jpg> [second.jpg] [screenshotDir]
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');const {_electron}=require('playwright');
const ROOT=path.join(__dirname,'..'),photos=process.argv.slice(2,4).map(f=>path.resolve(f)),shots=process.argv[4]||null;
if(photos.length<2){console.error('usage: grade-smoke.cjs photo1.jpg photo2.jpg [shots]');process.exit(2)}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'t17-grade-'));let pass=0,fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);c?pass++:fail++};
const EXE=process.env.T17_EXE; // run against a packaged build instead of the source tree
const launch=()=>_electron.launch({executablePath:EXE||require('electron'),args:[...(EXE?[]:[ROOT]),'--no-sandbox','--user-data-dir='+path.join(tmp,'user')],env:Object.assign({},process.env,{T17_EXE_DIR:tmp})});
(async()=>{
 const app=await launch(),p=await app.firstWindow(),errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
 const shot=async n=>{if(shots){fs.mkdirSync(shots,{recursive:true});await p.screenshot({path:path.join(shots,n)})}};
 const st=()=>p.evaluate(()=>T17App.grade.state()),idle=async()=>{await p.waitForTimeout(150);await p.waitForFunction(()=>T17App.grade.state().shown&&!document.getElementById('busy').classList.contains('on'),null,{timeout:30000});await p.waitForTimeout(500)};
 const px=(x,y)=>p.evaluate(([x,y])=>{const c=document.querySelector('#gradeStage canvas');return [...c.getContext('2d').getImageData(Math.round(c.width*x),Math.round(c.height*y),1,1).data]},[x,y]);
 const slide=(k,n,v)=>p.evaluate(([k,n,v])=>{const i=document.querySelector('#gradePanel input[data-k="'+k+'"][data-n="'+n+'"]');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}))},[k,n,v]);
 await p.waitForTimeout(1200);await p.setInputFiles('#files',photos);await p.waitForFunction(()=>T17App.state.images.length===2,null,{timeout:20000});
 await p.keyboard.press('F6');await idle();
 ok(await p.evaluate(()=>document.body.classList.contains('grade')&&!document.getElementById('gradeStage').hidden&&!!document.querySelector('[data-app=grade].active')),'F6 opens Màu ảnh');
 const p0=await px(.5,.5);await p.waitForFunction(()=>document.querySelectorAll('.gr-look canvas').length>=9,null,{timeout:20000});ok(true,'look thumbnails are drawn from the photo');
 await p.click('.gr-look[data-look=gold200]');await idle();let s=await st();ok(s.doc.look==='gold200'&&s.doc.fx.grain>0,'a click applies Gold 200 with its grain');await shot('grade-1-gold200.png');
 await p.keyboard.press(']');await idle();ok((await st()).doc.look==='colorplus200','] steps to the next film');
 await p.keyboard.press('Control+z');await idle();ok((await st()).doc.look==='gold200','Ctrl+Z goes back');await p.keyboard.press('Control+y');await idle();ok((await st()).doc.look==='colorplus200','Ctrl+Y redoes');
 await slide('p','ev',1);await idle();const bright=await px(.5,.5);await slide('p','ev',-1);await idle();const dim=await px(.5,.5);ok(bright[0]+bright[1]+bright[2]>dim[0]+dim[1]+dim[2]+40,'exposure slider works '+bright.slice(0,3)+' / '+dim.slice(0,3));
 await p.dblclick('#gradePanel input[data-k=p][data-n=ev]');await idle();ok((await st()).doc.p.ev===0,'double click resets a slider');
 await p.evaluate(()=>document.querySelectorAll('#gradePanel .gr-sec.closed>h3').forEach(h=>h.click()));await p.waitForTimeout(200);
 const drag=async(sel,a,b)=>{await p.locator(sel).scrollIntoViewIfNeeded();const r=await p.locator(sel).boundingBox();await p.mouse.move(r.x+r.width*a[0],r.y+r.height*a[1]);await p.mouse.down();await p.mouse.move(r.x+r.width*b[0],r.y+r.height*b[1],{steps:4});await p.mouse.up()};
 await drag('.gr-curve',[.5,.5],[.5,.35]);s=await st();ok(s.doc.curve.m.length===3&&s.doc.curve.m[1][1]>.6,'dragging bends the curve '+JSON.stringify(s.doc.curve.m[1].map(v=>+v.toFixed(2))));await p.mouse.move(5,5);await shot('grade-2-curve.png');
 await drag('canvas[data-w=s]',[.5,.5],[.2,.5]);s=await st();ok(Math.abs(s.doc.wheels.s[0]-180)<6&&s.doc.wheels.s[1]>50,'colour wheel tints the shadows '+s.doc.wheels.s);await shot('grade-3-wheels.png');
 await p.click('[data-a=band][data-v=blue]');await slide('hsl',1,-60);s=await st();ok(s.doc.hsl.blue[1]===-60,'colour mixer edits one colour');await idle();
 await p.keyboard.press('Control+Alt+r');await idle();const back=await px(.5,.5);ok(back.every((v,i)=>v===p0[i]),'Về ảnh gốc restores the exact pixels');
 await p.keyboard.press('w');await p.waitForTimeout(100);const bx=await p.evaluate(()=>{const s=T17App.grade.state(),r=document.getElementById('gradeStage').getBoundingClientRect();return [r.left+s.panX+s.W*s.scale*.5,r.top+s.panY+s.H*s.scale*.5]});await p.mouse.click(...bx);await idle();s=await st();const nn=await px(.5,.5);ok(s.doc.p.temp!==0||s.doc.p.tint!==0||Math.max(...nn.slice(0,3))-Math.min(...nn.slice(0,3))<6,'W + click balances colour (temp '+s.doc.p.temp+', tint '+s.doc.p.tint+')');
 await p.keyboard.press('Control+Alt+r');await p.click('[data-a=auto]');await idle();s=await st();ok(s.doc.p.vibrance===10,'Tự động fills the sliders '+JSON.stringify(s.doc.p));
 await p.click('[data-a=group][data-v=camera]');await p.waitForFunction(()=>document.querySelectorAll('.gr-look canvas').length>=8,null,{timeout:20000});await p.click('.gr-look[data-look=compact90]');await idle();s=await st();ok(s.doc.stamp.on,'the 90s compact prints a date');
 await p.keyboard.press('c');await p.waitForTimeout(300);await p.locator('.gr-looks').scrollIntoViewIfNeeded();await shot('grade-4-split.png');ok(await p.evaluate(()=>!document.querySelector('.gr-split').hidden),'C compares before / after');await p.keyboard.press('v');
 await p.keyboard.press('1');await p.waitForTimeout(600);await idle();await p.waitForTimeout(1200);s=await st();ok(s.scale===1&&(s.shown.w>=Math.min(s.W,s.H>s.W?4000*s.W/s.H:4000)-1),'100% view shows full detail ('+s.shown.w+' of '+s.W+' px)');await shot('grade-5-actual.png');await p.keyboard.press('0');
 await p.click('[data-a=all]');ok(await p.evaluate(()=>T17App.state.images.every(e=>e.grade.doc.look==='compact90')),'Áp cho tất cả ảnh');
 const cube=await p.evaluate(()=>T17Grade.toCube(T17App.grade.state().doc,'thu')),cf=path.join(tmp,'Màu thử.cube');fs.writeFileSync(cf,cube);await p.evaluate(async t=>{await T17App.grade.importCubes([new File([t],'Màu thử.cube')])},cube);await idle();s=await st();ok(/^cube:/.test(s.doc.look),'a .cube LUT is imported and applied');
 const out=await p.evaluate(async()=>{const en=T17App.entry(),r=await T17App.grade.renderBlob(en,0,'jpeg'),b=new Uint8Array(await r.blob.arrayBuffer()),src=new Uint8Array(await en.file.arrayBuffer());return {w:r.w,h:r.h,ms:r.ms,W:en.img.naturalWidth,H:en.img.naturalHeight,exifIn:!!T17Grade.exifSegment(src),exifOut:!!T17Grade.exifSegment(b),size:b.length}});ok(out.w===out.W&&out.h===out.H&&out.exifIn===out.exifOut,'full-size JPG export '+JSON.stringify(out));
 const dl=[];await app.evaluate(({session},dir)=>{globalThis.t17dl=[];session.defaultSession.on('will-download',(e,it)=>{it.setSavePath(dir+'/xuat.bin');it.on('done',(x,state)=>globalThis.t17dl.push([it.getFilename(),state,it.getReceivedBytes()]))})},tmp);await p.selectOption('#format','jpeg');await p.keyboard.press('Control+e');for(let i=0;i<60&&!dl.length;i++){await p.waitForTimeout(250);dl.push(...await app.evaluate(()=>globalThis.t17dl))}
 ok(dl.length===1&&/\.jpg$/.test(dl[0][0])&&dl[0][1]==='completed'&&dl[0][2]>1e5,'Ctrl+E writes '+dl[0]+' · '+await p.evaluate(()=>document.getElementById('msg').textContent));
 await p.click('[data-a=asNew]');await p.waitForFunction(()=>T17App.state.images.length===3,null,{timeout:30000});ok(true,'Dùng làm ảnh mới adds the result as a photo');
 const re=await p.evaluate(async()=>{const c=await T17App.project.collect(),b=T17Project.pack(c.state,c.images);await T17App.project.load(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),null,'mau');await new Promise(r=>setTimeout(r,1500));return {n:T17App.state.images.length,app:T17App.state.app,looks:T17App.state.images.map(e=>e.grade&&e.grade.doc.look)}});ok(re.n===3&&re.app==='grade'&&/^cube:/.test(re.looks[0])&&re.looks[1]==='compact90','project keeps every photo\'s colour '+JSON.stringify(re));
 await p.keyboard.press('ArrowLeft');await idle();await p.keyboard.press('ArrowLeft');await idle();ok(await p.evaluate(()=>T17App.grade.history.canUndo),'undo history survives the project');
 for(const [k,a] of [['F1','studio'],['F2','focus'],['F4','scan'],['F5','compose'],['F6','grade']]){await p.keyboard.press(k);await p.waitForTimeout(400);ok(await p.evaluate(([a])=>T17App.state.app===a&&['focusStage','scanStage','composeStage','gradeStage'].filter(i=>document.getElementById(i).offsetParent!==null).join()===(a==='studio'?'':a+'Stage'),[a]),k+' shows only '+a)}
 ok(!errs.length,'no page errors '+errs.slice(0,3).join(' | '));
 await p.evaluate(()=>window.T17ProjectHost&&T17ProjectHost.setDirty(false));await app.close();console.log(pass+' passed, '+fail+' failed');try{fs.rmSync(tmp,{recursive:true,force:true})}catch(e){}process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
