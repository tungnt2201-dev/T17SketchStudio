// T17 Smart Scan — end-to-end test in the real Electron app (worker, UI, tools, real OCR, PDF export).
// Photos are simulated from the flat test pages in tests/fixtures/scan (perspective, shadow, fold, noise on a table).
//   npm run packs                                            # optional: real OCR / face models (.cache/packs)
//   xvfb-run -a node scripts/scan-smoke.cjs [--shots docs/scan] [--report docs/SMART_SCAN_REPORT.md]
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
const {_electron}=require('playwright');
const PNG=require('../tests/png.cjs'),Sim=require('../tests/scan-sim.cjs');
const ROOT=path.join(__dirname,'..'),FIX=path.join(ROOT,'tests','fixtures','scan'),PACKS=path.join(ROOT,'.cache','packs');
const arg=(k,d)=>{const i=process.argv.indexOf(k);return i>0?process.argv[i+1]:d};
const SHOTS=arg('--shots',null),REPORT=arg('--report',null);if(SHOTS)fs.mkdirSync(SHOTS,{recursive:true});
const results=[];const check=(name,ok,detail)=>{results.push({name,ok:!!ok,detail:detail||''});console.log((ok?'PASS ':'FAIL ')+name+(detail?' — '+detail:''))};
const idle=page=>page.waitForFunction(()=>!document.getElementById('busy').classList.contains('on'),null,{timeout:180000}).then(()=>page.waitForTimeout(200));
function cer(a,b){a=a.replace(/\s+/g,' ').trim();b=b.replace(/\s+/g,' ').trim();const m=a.length,n=b.length;let prev=new Array(n+1).fill(0).map((_,j)=>j);for(let i=1;i<=m;i++){const cur=[i];for(let j=1;j<=n;j++)cur[j]=Math.min(prev[j]+1,cur[j-1]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));prev=cur}return prev[n]/Math.max(1,m)}
async function main(){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'t17-scan-')),exeDir=path.join(base,'T17SketchStudio');fs.mkdirSync(path.join(exeDir,'Data'),{recursive:true});
  let haveOcr=false;
  try{const catalog=require('../electron/vision/catalog.cjs'),{VisionManager}=require('../electron/vision/manager.cjs');const vm=new VisionManager({root:path.join(exeDir,'Data'),appVersion:require('../package.json').version});
    for(const id of ['t17.runtime.mediapipe','t17.face-vision','t17.runtime.tesseract','t17.ocr-lang.vie','t17.ocr-lang.eng','t17.text-vision']){const f=path.join(PACKS,id+'-'+catalog.get(id).version+'.t17model');if(fs.existsSync(f))vm.installPack(fs.readFileSync(f))}
    haveOcr=fs.existsSync(path.join(PACKS,'t17.text-vision-'+catalog.get('t17.text-vision').version+'.t17model'))}catch(e){console.log('packs:',e.message)}
  const app=await _electron.launch({executablePath:require('electron'),args:[ROOT,'--no-sandbox','--user-data-dir='+path.join(base,'profile')],env:Object.assign({},process.env,{T17_EXE_DIR:exeDir})});
  const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('[pageerror]',e.message)});
  await page.waitForFunction(()=>window.T17App&&window.T17App.scan);await page.setViewportSize({width:1440,height:900}).catch(()=>{});
  const win=await app.browserWindow(page);await win.evaluate(w=>w.setSize(1440,900));await page.waitForTimeout(300);
  // capture downloads (anchor clicks with blob URLs) instead of opening save dialogs
  await page.evaluate(()=>{window.__dl=[];const orig=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download&&this.href.startsWith('blob:')){const name=this.download;window.__dl.push(fetch(this.href).then(r=>r.arrayBuffer()).then(b=>({name,b64:btoa(Array.from(new Uint8Array(b),c=>String.fromCharCode(c)).join(''))})));return}return orig.call(this)}});
  const takeDownloads=async()=>{const list=await page.evaluate(async()=>{const r=await Promise.all(window.__dl);window.__dl=[];return r});return list.map(x=>({name:x.name,buf:Buffer.from(x.b64,'base64')}))};
  const shot=async n=>{if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});await page.screenshot({path:path.join(SHOTS,n+'.png')})};
  const photos={};for(const [name,pre] of [['hw-oly','tilt'],['sketch-grid','tilt'],['doc-print','tilt'],['blueprint','steep'],['hw-ruled','steep']]){const pg=PNG.decode(fs.readFileSync(path.join(FIX,name+'.png')));photos[name]=Sim.photo(pg,pre,9);
    await page.evaluate(async([b,n])=>{const bin=Uint8Array.from(atob(b),c=>c.charCodeAt(0));await T17App.addFiles([new File([bin],n,{type:'image/png'})])},[PNG.encode(photos[name].image).toString('base64'),name+'-photo.png'])}
  if(SHOTS)for(const n of Object.keys(photos))fs.writeFileSync(path.join(SHOTS,'photo-'+n+'.png'),PNG.encode(photos[n].image));
  await page.evaluate(()=>T17App.activate(0));await idle(page);
  // 1. switch to Smart Scan with F4
  await page.keyboard.press('F4');await page.waitForFunction(()=>document.body.classList.contains('scan'));await idle(page);
  let st=await page.evaluate(()=>({job:T17App.scan.job(),meta:T17App.entry().scan.result&&T17App.entry().scan.result.meta,pat:document.querySelector('[data-info=pattern]').textContent,geom:document.querySelector('[data-info=geom]').textContent,canvas:!!document.querySelector('#scanStage .ss-box canvas')}));
  const err=(q,t)=>Math.max(...q.map((p,i)=>Math.hypot(p[0]-t[i][0],p[1]-t[i][1])));
  check('1. F4 mở Smart Scan, dựng kết quả trong worker',st.canvas&&st.meta,st.meta&&('trang '+st.meta.width+'×'+st.meta.height+', '+st.meta.ms.total+' ms'));
  check('2. Tự nhận diện mép giấy (vở ô ly, ảnh nghiêng + bóng + nếp gấp)',st.job.quad&&err(st.job.quad,photos['hw-oly'].quad)<.01,st.job.quad?'sai số góc lớn nhất '+(err(st.job.quad,photos['hw-oly'].quad)*100).toFixed(2)+'% · '+st.geom.slice(0,80):'không tìm thấy');
  check('3. Nhận diện nền ô ly và xóa',/ô ly/.test(st.pat)&&st.meta.patternRemoved>0,st.pat.slice(0,120));
  if(SHOTS){await page.evaluate(()=>T17App.scan.setMode('handwriting'));await idle(page);await shot('ui-scan-handwriting');await page.evaluate(()=>T17App.scan.setMode('document'));await idle(page)}
  await page.keyboard.press('c');await idle(page);await shot('ui-scan-compare');
  const cmp=await page.evaluate(()=>!!document.querySelector('#scanStage .ss-before'));check('4. So sánh trước / sau (phím C)',cmp);
  await page.keyboard.press('k');await idle(page);await page.waitForTimeout(300);await shot('ui-scan-corners');
  check('5. Khung giấy: sửa 4 góc (phím K)',await page.evaluate(()=>T17App.scan.state.view==='page'&&T17App.scan.state.tool==='corners'));
  // drag a corner with the mouse, then back to result
  const box=await page.evaluate(()=>{const c=document.querySelector('#scanStage .ss-box canvas').getBoundingClientRect(),q=T17App.scan.job().quad;return {x:c.left+q[0][0]*c.width,y:c.top+q[0][1]*c.height}});
  await page.mouse.move(box.x,box.y);await page.mouse.down();await page.mouse.move(box.x+12,box.y+8,{steps:4});await page.mouse.up();
  const moved=await page.evaluate(()=>T17App.scan.job().quadSource);await page.keyboard.press('Control+z');
  check('6. Kéo góc bằng chuột + hoàn tác (Ctrl+Z)',moved==='manual'&&await page.evaluate(()=>T17App.scan.job().quadSource==='auto'));
  await page.keyboard.press('Enter');await idle(page);
  // 7. tools: eraser stroke, protect rect, lasso, crop
  const cv=await page.evaluate(()=>{const r=document.querySelector('#scanStage .ss-box canvas').getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}});
  await page.keyboard.press('e');await page.mouse.move(cv.x+cv.w*.2,cv.y+cv.h*.8);await page.mouse.down();await page.mouse.move(cv.x+cv.w*.4,cv.y+cv.h*.82,{steps:6});await page.mouse.up();await idle(page);
  await page.keyboard.press('p');await page.mouse.move(cv.x+cv.w*.6,cv.y+cv.h*.6);await page.mouse.down();await page.mouse.move(cv.x+cv.w*.85,cv.y+cv.h*.75,{steps:4});await page.mouse.up();await idle(page);
  await page.keyboard.press('l');await page.mouse.move(cv.x+cv.w*.1,cv.y+cv.h*.9);await page.mouse.down();for(const [a,b] of [[.2,.88],[.25,.95],[.12,.96]])await page.mouse.move(cv.x+cv.w*a,cv.y+cv.h*b,{steps:3});await page.mouse.up();await idle(page);
  let ed=await page.evaluate(()=>T17App.scan.job().edits.map(e=>e.op));check('7. Chỉnh tay: tẩy, vùng bảo vệ, lasso (lưu dạng vector)',ed.join()==='erase,protect,protect',ed.join(', '));
  await shot('ui-scan-edits');
  await page.keyboard.press('x');await page.mouse.move(cv.x+cv.w*.05,cv.y+cv.h*.05);await page.mouse.down();await page.mouse.move(cv.x+cv.w*.95,cv.y+cv.h*.5,{steps:4});await page.mouse.up();await page.keyboard.press('Enter');await idle(page);
  st=await page.evaluate(()=>({crop:T17App.scan.job().crop,meta:T17App.entry().scan.result.meta}));check('8. Cắt khung (X + Enter)',st.crop&&st.meta.height<st.meta.width,st.crop&&st.crop.map(v=>v.toFixed(2)).join(','));
  await page.click('[data-ss=uncrop]');await page.keyboard.press('Escape');await idle(page);
  // rotate twice -> back to 0, edits rotate with the page
  await page.keyboard.press('r');await idle(page);const r1=await page.evaluate(()=>({rot:T17App.scan.job().rotate,m:T17App.entry().scan.result.meta}));await page.keyboard.press('Shift+R');await idle(page);
  check('9. Xoay 90° (R / Shift+R)',r1.rot===1&&r1.m.width>r1.m.height&&await page.evaluate(()=>T17App.scan.job().rotate===0));
  // 10. modes on other pages
  const modeRuns=[];for(const [i,mode] of [[1,'sketch'],[2,'document'],[3,'blueprint'],[0,'bw'],[0,'preserve'],[4,'handwriting']]){await page.evaluate(i=>{T17App.state.active=-1;T17App.activate(i)},i);await idle(page);await page.evaluate(m=>T17App.scan.setMode(m),mode);await idle(page);
    const m=await page.evaluate(()=>{const e=T17App.entry();return {q:e.scan.job.quad,meta:e.scan.result.meta,pat:document.querySelector('[data-info=pattern]').textContent}});modeRuns.push([i,mode,m]);
    if(['sketch','blueprint','document'].includes(mode))await shot('ui-scan-'+mode)}
  const byMode=Object.fromEntries(modeRuns.map(r=>[r[1],r[2]]));
  check('10a. Technical Sketch: bản vẽ trên giấy lưới, xóa lưới',/lưới|grid/i.test(byMode.sketch.pat)&&byMode.sketch.meta.patternRemoved>0,byMode.sketch.pat.slice(0,70));
  check('10b. Blueprint: nhận ra ảnh blueprint nền tối và làm sạch',byMode.blueprint.meta.inverted===true,'inverted='+byMode.blueprint.meta.inverted);
  check('10c. Document / B&W / Preserve / Handwriting đều dựng được',['document','bw','preserve','handwriting'].every(m=>byMode[m]&&byMode[m].meta.width>0));
  // 11. OCR on the printed document (real Tesseract when packs exist)
  if(haveOcr){await page.evaluate(()=>T17App.activate(2));await idle(page);await page.evaluate(()=>T17App.scan.setMode('document'));await idle(page);
    await page.click('[data-sec=ocr] h3').catch(()=>{});await page.evaluate(()=>document.querySelector('[data-sec=ocr]').classList.remove('closed'));
    await page.click('[data-ss=ocr]');await page.waitForFunction(()=>T17App.entry().scan.ocr,null,{timeout:180000});await idle(page);await shot('ui-scan-ocr');
    const truth=fs.readFileSync(path.join(FIX,'doc-print.txt'),'utf8');const ocrScan=await page.evaluate(()=>T17App.entry().scan.ocr.lines.map(l=>l.text).join('\n'));
    const ocrRaw=await page.evaluate(async()=>{const e=T17App.entry(),r=await T17VisionEngine.run('t17.text-vision',e.img,{imageKey:'raw-photo',options:{mode:'all',languages:['vie','eng']}});return r.detections.map(d=>d.text).join('\n')});
    const cS=cer(truth,ocrScan.split('\n').filter(l=>!/^[\W_]*$/.test(l)).join('\n')),cR=cer(truth,ocrRaw);
    check('11. OCR tiếng Việt trên bản scan (offline)',cS<.12,'CER bản scan '+(cS*100).toFixed(1)+'% · ảnh chụp gốc '+(cR*100).toFixed(1)+'%');
    // edit a line
    await page.evaluate(()=>{const t=document.querySelector('[data-ocr] textarea');t.value='GIẤY XÁC NHẬN (đã sửa)';t.dispatchEvent(new Event('input',{bubbles:true}))});
    check('12. Sửa kết quả OCR trong danh sách',await page.evaluate(()=>T17App.entry().scan.ocr.edited===true));
  }else check('11. OCR (bỏ qua: chưa có gói model, chạy npm run packs)',true,'skipped');
  // 13. export: one page PNG and JPG, then batch searchable PDF
  await page.click('[data-fmt=png]');await page.click('[data-ss=export]');await idle(page);let dl=await takeDownloads();
  const png=dl[0]&&PNG.decode(dl[0].buf);check('13. Xuất PNG trang hiện tại (độ phân giải gốc của trang trong ảnh)',png&&png.width>=900,dl[0]&&dl[0].name+' '+(png&&png.width+'×'+png.height));
  await page.click('[data-fmt=jpeg]');await page.click('[data-ss=export]');await idle(page);dl=await takeDownloads();check('14. Xuất JPG',dl[0]&&dl[0].buf[0]===0xff&&dl[0].buf[1]===0xd8,dl[0]&&dl[0].name+' '+(dl[0].buf.length/1024|0)+' KB');
  await page.click('[data-fmt=pdf]');await page.evaluate(()=>{const c=document.querySelector('[data-u=pdfOcr]');if(c&&!c.checked)c.click()});
  const t0=Date.now();await page.click('[data-ss=exportAll]');await page.waitForFunction(()=>!T17App.scan.state.busyExport,null,{timeout:600000});dl=await takeDownloads();const batchMs=Date.now()-t0;
  const pdf=dl.find(d=>d.name.endsWith('.pdf'));let pdfInfo='',pdfText='';if(pdf){const f=path.join(base,pdf.name);fs.writeFileSync(f,pdf.buf);try{pdfInfo=execFileSync('pdfinfo',[f]).toString();pdfText=execFileSync('pdftotext',['-layout',f,'-']).toString()}catch(e){pdfInfo='pdfinfo/pdftotext missing'}if(SHOTS)fs.copyFileSync(f,path.join(SHOTS,'batch-sample.pdf'))}
  const pages=+(/Pages:\s+(\d+)/.exec(pdfInfo)||[])[1];
  check('15. Xuất hàng loạt thành 1 PDF nhiều trang',pdf&&pages===5,pdf?pdf.name+' · '+pages+' trang · '+(pdf.buf.length/1048576).toFixed(1)+' MB · '+(batchMs/1000).toFixed(1)+' s':'không có tệp');
  if(haveOcr)check('16. PDF tìm kiếm được: có lớp chữ tiếng Việt (pdftotext)',/XÁC NHẬN/.test(pdfText)&&/Nguyễn Văn An/.test(pdfText),(pdfText.match(/[^\n]*Nguyễn[^\n]*/)||[''])[0].trim().slice(0,80));
  // 17. persistence + offline
  const saved=await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('t17.scan.job.')).length);check('17. Cấu hình mỗi ảnh được lưu (xử lý không phá hủy)',saved>=5,saved+' ảnh có cấu hình đã lưu');
  const net=await page.evaluate(async()=>{const r=await T17VisionHost.netStats();return r.value});check('18. Không có request mạng nào từ cửa sổ app',net.blocked===0,'blocked='+net.blocked+' other='+net.other);
  check('19. Không có lỗi JavaScript',errors.length===0,errors.slice(0,3).join(' | '));
  // the window asks to save unsaved work before closing (project files): end the test without that dialog
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {}); await app.close();
  const fail=results.filter(r=>!r.ok).length;console.log('\n'+(results.length-fail)+'/'+results.length+' passed');
  if(REPORT){const md=['# T17 Smart Scan — kết quả kiểm thử E2E','','Chạy trong Electron thật (worker, giao diện, chuột/bàn phím, OCR Tesseract thật, xuất PDF), ngày '+new Date().toISOString().slice(0,10)+'.','','| # | Kiểm tra | Kết quả | Chi tiết |','|---|---|---|---|',...results.map((r,i)=>'| '+(i+1)+' | '+r.name.replace(/\|/g,'/')+' | '+(r.ok?'PASS':'FAIL')+' | '+String(r.detail).replace(/\|/g,'/')+' |'),''];fs.writeFileSync(REPORT,md.join('\n'))}
  process.exit(fail?1:0);
}
main().catch(e=>{console.error(e);process.exit(1)});
