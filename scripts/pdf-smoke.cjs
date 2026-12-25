// PDF Studio (F7) end to end in the real Electron app, driven by mouse and keyboard. Exported files are checked
// with independent tools (poppler: pdftotext, pdftoppm, pdfinfo; pypdf when present), not with the app itself.
//   xvfb-run -a node scripts/pdf-smoke.cjs [screenshotDir]      (OCR check needs npm run packs)
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');const {_electron}=require('playwright');
const ROOT=path.join(__dirname,'..'),shots=process.argv[2]||null,L=require('../pdf/vendor/pdf-lib.min.js');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'t17-pdf-')),out=path.join(tmp,'Xuất PDF');fs.mkdirSync(out);
let pass=0,fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);c?pass++:fail++};
const sh=(c,...a)=>execFileSync(c,a,{encoding:'utf8',maxBuffer:1e8});
const pages=(f,pw)=>sh('pdftotext',...(pw?['-upw',pw]:[]),'-layout',f,'-').split('\f').slice(0,-1).map(t=>t.replace(/\s+/g,' ').trim());
const launch=async()=>{const app=await _electron.launch({executablePath:require('electron'),args:[process.env.T17_APP||ROOT,'--no-sandbox','--user-data-dir='+path.join(tmp,'ud')],env:Object.assign({},process.env,{T17_EXE_DIR:tmp,LC_ALL:'C.UTF-8'})});
 await app.evaluate(({dialog},o)=>{globalThis.savePath=null;dialog.showSaveDialog=async()=>({canceled:!globalThis.savePath,filePath:globalThis.savePath});dialog.showOpenDialog=async()=>({canceled:false,filePaths:[o]})},out);return app};
async function sample(tag,n,o){o=o||{};const d=await L.PDFDocument.create(),f=await d.embedFont(L.StandardFonts.Helvetica);for(let i=1;i<=n;i++){const p=d.addPage(o.size||[595,842]);p.drawText(tag+' page '+i,{x:60,y:p.getHeight()-90,size:26,font:f});for(let k=0;k<12;k++)p.drawText('Line '+k+' of '+tag+i+' lorem ipsum dolor sit amet',{x:60,y:p.getHeight()-140-k*24,size:13,font:f})}
 if(o.jpg){const im=await d.embedJpg(o.jpg);d.getPage(0).drawImage(im,{x:60,y:60,width:480,height:300})}if(o.pw)d.encrypt({userPassword:o.pw,ownerPassword:o.pw});return Buffer.from(await d.save())}
(async()=>{
 let app=await launch(),p=await app.firstWindow();const errs=[];const listen=q=>{q.on('pageerror',e=>errs.push(e.message));q.on('console',m=>{if(m.type()==='error'&&!/^Estimating resolution/.test(m.text()))errs.push('console: '+m.text())})};listen(p);await p.waitForTimeout(1200);process.on('exit',()=>{});globalThis.diag=async()=>{try{console.log('STATE',await p.textContent('#msg'),await p.evaluate(()=>JSON.stringify([T17App.state.app,T17App.pdf.state.busy,T17App.pdf.doc.pages.length,document.getElementById('busyText').textContent])),errs)}catch(e){}};p.setDefaultTimeout(25000);
 const idle=()=>p.waitForFunction(()=>!T17App.pdf.state.busy&&!document.getElementById('busy').classList.contains('on'),null,{timeout:180000});
 const shot=async n=>{if(!shots)return;fs.mkdirSync(shots,{recursive:true});await p.screenshot({path:path.join(shots,n)})};
 const S=()=>p.evaluate(()=>({n:T17App.pdf.doc.pages.length,sel:T17App.pdf.state.sel.size,view:T17App.pdf.state.view,rot:T17App.pdf.doc.pages.map(q=>q.rot),src:T17App.pdf.doc.pages.map(q=>T17App.pdf.sources.get(q.src)?T17App.pdf.sources.get(q.src).name.slice(0,1)+(q.i+1):'-').join(' '),ann:T17App.pdf.doc.pages.map(q=>q.ann.length)}));
 const msg=()=>p.textContent('#msg');const setOut=n=>app.evaluate((_,f)=>{globalThis.savePath=f},n?path.join(out,n):null);
 const exp=async(name,o)=>{await setOut(name);await p.evaluate(o=>Object.assign(T17App.pdf.state.exp,{what:'all',as:'pdf',compress:'keep',pw:''},o||{}),o);await p.evaluate(()=>T17App.pdf.exportNow());await idle();return path.join(out,name||'')};
 // photo-like JPEG for the compression check, scanned-looking PNG with Vietnamese text for OCR
 const pics=await p.evaluate(async()=>{const c=document.createElement('canvas');c.width=2400;c.height=1500;const x=c.getContext('2d');for(let i=0;i<9000;i++){x.fillStyle='hsl('+(i%360)+',60%,'+(30+i%50)+'%)';x.fillRect((i*131)%2400,(i*71)%1500,90,70)}const a=c.toDataURL('image/jpeg',.95);c.width=1240;c.height=1754;x.fillStyle='#fff';x.fillRect(0,0,1240,1754);x.fillStyle='#111';x.font='44px T17Times, serif';['CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM','Độc lập - Tự do - Hạnh phúc','Hợp đồng thuê nhà số 25','Bên thuê: Nguyễn Văn Minh'].forEach((t,i)=>x.fillText(t,120,200+i*110));const b=c.toDataURL('image/png');c.width=600;c.height=240;x.fillStyle='#f4f1ea';x.fillRect(0,0,600,240);x.strokeStyle='#1d3a9c';x.lineWidth=8;x.beginPath();x.moveTo(60,150);for(let t=0;t<1;t+=.02)x.lineTo(60+t*460,140-Math.sin(t*15)*70*(1-t));x.stroke();return [a,b,c.toDataURL('image/png')]});
 const B=pics.map(u=>Buffer.from(u.split(',')[1],'base64'));const F=(n,b)=>{const f=path.join(tmp,n);fs.writeFileSync(f,b);return f};
 const fa=F('A báo cáo.pdf',await sample('Alpha',5,{jpg:B[0]})),fb=F('B phụ lục.pdf',await sample('Beta',3,{size:[842,595]})),fp=F('P khóa.pdf',await sample('Prot',2,{pw:'bí mật'})),i10=F('10.png',B[1]),i2=F('2.jpg',B[0]),sig=F('chu-ky.png',B[2]);

 await p.keyboard.press('F7');await p.waitForTimeout(400);ok(await p.evaluate(()=>document.body.classList.contains('pdf')&&!document.getElementById('pdfStage').hidden),'F7 opens PDF mode');await shot('pdf-0-empty.png');
 await p.keyboard.press('F1');await p.waitForTimeout(300);await p.setInputFiles('#files',[fb,fa]);await p.waitForFunction(()=>T17App.pdf.hasContent,null,{timeout:30000});await idle();
 let s=await S();ok(s.src==='A1 A2 A3 A4 A5 B1 B2 B3','opening PDFs from another mode switches to PDF and merges in name order: '+s.src);
 await p.waitForFunction(()=>document.querySelectorAll('.pf-th canvas').length===8,null,{timeout:30000});ok(await p.evaluate(()=>!document.getElementById('bExport').disabled&&!document.getElementById('bSave').disabled),'8 page thumbnails drawn, Save and Export enabled');await shot('pdf-1-grid.png');
 // drag B1 (6th card) before A1 with the mouse
 const card=async i=>{const b=await p.locator('.pf-card').nth(i).boundingBox();return b};
 let a=await card(5),b=await card(0);await p.mouse.move(a.x+a.width/2,a.y+60);await p.mouse.down();await p.mouse.move(a.x+a.width/2+20,a.y+50,{steps:3});await p.mouse.move(b.x+10,b.y+60,{steps:6});await shot('pdf-1b-drag.png');await p.mouse.up();await p.waitForTimeout(200);
 s=await S();ok(s.src==='B1 A1 A2 A3 A4 A5 B2 B3','drag and drop reorders: '+s.src);
 // ctrl + shift selection, rotate, delete, undo
 a=await card(1);await p.mouse.click(a.x+a.width/2,a.y+60);a=await card(3);await p.keyboard.down('Shift');await p.mouse.click(a.x+a.width/2,a.y+60);await p.keyboard.up('Shift');a=await card(6);await p.keyboard.down('Control');await p.mouse.click(a.x+a.width/2,a.y+60);await p.keyboard.up('Control');
 s=await S();ok(s.sel===4,'Shift range + Ctrl click select 4 pages');await p.keyboard.press('r');s=await S();ok(s.rot.join()==='0,90,90,90,0,0,90,0','R rotates the selection');await p.keyboard.press('Control+z');
 await p.keyboard.press('Delete');s=await S();ok(s.n===4&&s.src==='B1 A4 A5 B3','Delete removes them: '+s.src);await p.keyboard.press('Control+z');s=await S();ok(s.n===8,'Ctrl+Z brings them back');
 await p.fill('[data-key=range]','2, 4-5');await p.keyboard.press('Enter');s=await S();ok(s.sel===3,'select by number 2, 4-5');await p.fill('[data-key=to]','1');await p.keyboard.press('Enter');s=await S();ok(s.src==='A1 A3 A4 B1 A2 A5 B2 B3','move to position 1: '+s.src);await p.evaluate(()=>T17App.pdf.undo());
 let f=await exp('gộp tài liệu.pdf');let t=pages(f);ok(t.length===8&&/^Beta page 1/.test(t[0])&&/^Alpha page 1/.test(t[1])&&/^Beta page 3/.test(t[7]),'export: poppler reads 8 pages in the shown order · '+(await msg()).slice(0,90));
 ok(/842 x 595/.test(sh('pdfinfo','-f','1','-l','1',f)),'page 1 keeps its landscape size');
 // page view: text, signature, highlight, redaction
 a=await card(1);await p.mouse.dblclick(a.x+a.width/2,a.y+60);await p.waitForTimeout(900);s=await S();ok(s.view==='page','double click opens the page');
 const at=(x,y)=>p.evaluate(([x,y])=>{const r=document.querySelector('.pf-sheet').getBoundingClientRect(),g=T17App.pdf.geomOf(T17App.pdf.doc.pages.find(q=>q.id===T17App.pdf.state.cur));return [r.left+x/g.W*r.width,r.top+y/g.H*r.height]},[x,y]);
 const dragTo=async(x0,y0,x1,y1)=>{const m=await at(x0,y0),n=await at(x1,y1);await p.mouse.move(...m);await p.mouse.down();await p.mouse.move((m[0]+n[0])/2,(m[1]+n[1])/2,{steps:4});await p.mouse.move(...n,{steps:4});await p.mouse.up();await p.waitForTimeout(150)};
 await p.keyboard.press('t');await p.mouse.click(...await at(300,60));await p.waitForTimeout(150);await p.keyboard.insertText('Đã duyệt: Nguyễn Thị Ưởng');await p.keyboard.press('Escape');await p.waitForTimeout(200);
 s=await S();ok(s.ann[1]===1,'T + click + typing adds Vietnamese text');
 await p.keyboard.press('h');await dragTo(55,125,330,145);await p.keyboard.press('Escape');
 await p.evaluate(async d=>{const b=await (await fetch(d)).blob();await T17App.pdf.addStamp(new File([b],'chu-ky.png',{type:'image/png'}))},pics[2]);await p.waitForTimeout(300);
 const st=await p.evaluate(()=>{const D=T17App.pdf.doc,a=D.pages[1].ann[2],im=T17App.pdf.assets.get(a.img).img,d=im.getContext('2d').getImageData(4,4,1,1).data;return {t:a.t,alpha:d[3],x:a.x,y:a.y,w:a.w,h:a.h}});ok(st.t==='img'&&st.alpha<20,'signature inserted, paper background removed');
 await dragTo(297,421,400,700);const mv=await p.evaluate(()=>T17App.pdf.doc.pages[1].ann[2]);ok(Math.abs(mv.x-st.x-103)<3&&Math.abs(mv.y-st.y+279)<3,'signature dragged with the mouse');await shot('pdf-2-page.png');
 f=await exp('ký.pdf');t=pages(f);ok(/Đã duyệt: Nguyễn Thị Ưởng/.test(t[1]),'typed text is searchable in the export');
 sh('pdftoppm','-r','72','-png','-f','2','-l','2',f,path.join(tmp,'k'));const px=await p.evaluate(async u=>{const b=await createImageBitmap(await (await fetch(u)).blob()),c=document.createElement('canvas');c.width=b.width;c.height=b.height;const x=c.getContext('2d');x.drawImage(b,0,0);const cnt=(x0,y0,w,h,f)=>{const d=x.getImageData(x0,y0,w,h).data;let n=0;for(let i=0;i<d.length;i+=4)if(f(d[i],d[i+1],d[i+2]))n++;return n};return {hl:cnt(60,127,200,15,(r,g,b)=>r>230&&g>200&&b<200),sig:cnt(300,640,200,120,(r,g,b)=>b>r+60)}},'data:image/png;base64,'+fs.readFileSync(fs.readdirSync(tmp).filter(n=>/^k-.*png$/.test(n)).map(n=>path.join(tmp,n))[0]).toString('base64'));ok(px.hl>1500&&px.sig>200,'poppler shows the highlight and the signature '+JSON.stringify(px));
 await p.keyboard.press('Escape');await p.keyboard.press('x');await dragTo(55,150,420,172);f=await exp('che.pdf');t=pages(f);const raw=(()=>{try{return sh('python3','-c','import sys,pypdf;r=pypdf.PdfReader(sys.argv[1]);print("\\n".join(p.extract_text() for p in r.pages))',f)}catch(e){return null}})();
 ok(!/Alpha page 1|Line 1 of Alpha1/.test(t.join())&&/Alpha page 2/.test(t.join())&&(raw==null||!/Alpha page 1/.test(raw)),'redacted page has no text left under the black box');ok(!/Alpha page 1/.test(fs.readFileSync(f,'latin1')),'nor in the file bytes');await p.keyboard.press('Control+z');
 // numbering + watermark
 await p.keyboard.press('Escape');await p.keyboard.press('g');await p.waitForTimeout(200);await p.evaluate(()=>{T17App.pdf.setDoc('num',{on:true,fmt:'trang/N',skip:1});T17App.pdf.setDoc('wm',{on:true,text:'BẢN NHÁP'})});await p.waitForTimeout(600);await shot('pdf-3-number-watermark.png');
 f=await exp('số trang.pdf');t=pages(f);ok(!/Trang \d/.test(t[0])&&/Trang 1 \/ 7/.test(t[1])&&/Trang 7 \/ 7/.test(t[7]),'page numbers skip the cover: '+(t[7].match(/Trang.*/)||[''])[0]);await p.evaluate(()=>{T17App.pdf.undo();T17App.pdf.undo()});
 // split, images, text
 const count=re=>fs.readdirSync(out).filter(n=>re.test(n));await p.evaluate(()=>{T17App.pdf.state.exp.name='tách'});await exp(null,{as:'groups',groups:'1-3; 4-8'});let l=count(/^tách/);ok(l.length===2&&pages(path.join(out,l[0])).length===3&&pages(path.join(out,l[1])).length===5,'split by ranges: '+l.join(', '));
 await exp(null,{as:'each'});l=count(/^tách-trang-\d\.pdf$/);ok(l.length===8&&/^Beta page 1/.test(pages(path.join(out,'tách-trang-1.pdf'))[0]),'one PDF per page');
 await exp(null,{as:'jpg',dpi:150,what:'range',range:'1-2'});l=count(/\.jpg$/);ok(l.length===2&&/1754.*1240|1240.*1754/.test(sh('file',path.join(out,l[0]))),'JPG at 150 dpi');
 f=await exp('chữ.txt',{as:'txt'});ok(/--- Trang 2 ---\r\nAlpha page 1/.test(fs.readFileSync(f,'utf8')),'text export');
 // compression
 const full=fs.statSync(await exp('đủ.pdf')).size,small=fs.statSync(await exp('nén.pdf',{compress:'mid'})).size;ok(small<full*.6&&pages(path.join(out,'nén.pdf')).length===8,'compression: '+(full/1024|0)+' KB → '+(small/1024|0)+' KB');
 // password
 f=await exp('mật khẩu.pdf',{pw:'abc123'});let locked=false;try{execFileSync('pdftotext',[f,'-'],{stdio:'pipe'})}catch(e){locked=true}ok(locked&&pages(f,'abc123').length===8,'password protects the export');
 const add=p.evaluate(()=>0);await add;const n0=(await S()).n;const w=p.setInputFiles('#files',[fp]);await w;await p.waitForSelector('.pf-dlg input');await p.keyboard.insertText('sai');await p.keyboard.press('Enter');await p.waitForFunction(()=>/chưa đúng/.test((document.querySelector('.pf-dlg')||{}).textContent||''));await p.keyboard.insertText('bí mật');await p.keyboard.press('Enter');await p.waitForFunction(n=>T17App.pdf.doc.pages.length===n+2,n0,{timeout:20000});await idle();ok(/sẽ không còn mật khẩu/.test(await msg()),'protected PDF opens after the right password, with a note');
 // images as pages, natural order
 await p.setInputFiles('#files',[i10,i2]);await p.waitForFunction(n=>T17App.pdf.doc.pages.length===n+4,n0,{timeout:30000});await idle();const last=await p.evaluate(()=>T17App.pdf.doc.pages.slice(-2).map(q=>{const g=T17App.pdf.geomOf(q);return g.W>g.H?'ngang':'dọc'}).join());ok(last==='ngang,dọc','images become pages: 2.jpg before 10.png, turned to match');
 // search
 await p.keyboard.press('Control+f');await p.keyboard.insertText('alpha page 3');await p.keyboard.press('Enter');await p.waitForFunction(()=>T17App.pdf.state.find.at>=0);ok(await p.evaluate(()=>{const S=T17App.pdf.state;return S.view==='page'&&S.find.hits.length===1&&S.cur===S.find.hits[0].page}),'Ctrl+F finds and opens the page');await p.waitForTimeout(700);await shot('pdf-4-find.png');
 // OCR
 const pack=await p.evaluate(async d=>{const r=await T17VisionHost.plan('t17.text-vision');return !!(r&&r.ok)});let inst=pack;if(!pack&&fs.existsSync(path.join(ROOT,'.cache/packs')))inst=await p.evaluate(async()=>{for(const id of ['t17.runtime.tesseract','t17.ocr-lang.vie','t17.ocr-lang.eng','t17.text-vision'])try{await T17VisionHost.install(id)}catch(e){}const r=await T17VisionHost.plan('t17.text-vision');return !!(r&&r.ok)});
 if(inst){await p.keyboard.press('Escape');await p.evaluate(()=>T17App.pdf.runOcr('auto'));await idle();const o=await msg();f=await exp('ocr.pdf');t=pages(f);const x=t[t.length-1];ok(/Hợp đồng thuê nhà/.test(x)&&/Nguyễn Văn Minh/.test(x),'OCR page is searchable in the export: '+x.slice(0,80)+' | '+o)}
 else{await p.evaluate(()=>T17App.pdf.runOcr('auto'));await idle();ok(/AI Module Manager|module/i.test(await msg()),'OCR without the module says what to install: '+await msg())}
 // 120 pages
 const big=F('C lớn.pdf',await sample('Big',120));await p.setInputFiles('#files',[big]);const t0=Date.now();await p.waitForFunction(()=>T17App.pdf.doc.pages.length>=120,null,{timeout:60000});await idle();const tOpen=Date.now()-t0;
 const gap=await p.evaluate(async()=>{let m=0,l=performance.now(),on=true;(function f(){const n=performance.now();m=Math.max(m,n-l);l=n;if(on)requestAnimationFrame(f)})();const D=T17App.pdf.doc;const r=await T17App.pdf.buildPdf(D.pages.map((_,i)=>i),{});on=false;return {m:Math.round(m),n:r.pages}});ok(gap.m<700&&gap.n>120,'120 more pages: opened in '+tOpen+' ms, writing '+gap.n+' pages blocks the window for at most '+gap.m+' ms');
 // project
 const proj=path.join(tmp,'dự án.t17proj');await p.evaluate(()=>{if(T17App.pdf.state.view==='page')T17App.pdf.setView('grid');T17App.pdf.setDoc('num',{on:true})});const s1=await S();await p.evaluate(f=>{T17App.project.state.path=f;T17App.project.state.name='dự án'},proj);await p.keyboard.press('Control+s');await p.waitForFunction(()=>!T17App.project.state.dirty&&!T17App.project.state.saving,null,{timeout:60000});await app.close();
 app=await launch();p=await app.firstWindow();listen(p);await p.waitForTimeout(1200);await p.evaluate(f=>T17App.project.open(f),proj);await p.waitForFunction(()=>T17App.pdf.hasContent,null,{timeout:60000});await p.waitForTimeout(500);const s2=await S();ok(s2.src===s1.src&&s2.ann.join()===s1.ann.join()&&await p.evaluate(()=>T17App.pdf.doc.num.on&&T17App.state.app==='pdf'),'project reopens with '+s2.n+' pages, order, edits and settings');
 f=await exp('mở lại.pdf');t=pages(f);ok(t.length===s1.n&&/Nguyễn Thị Ưởng/.test(t[1]),'and exports the same document');await p.keyboard.press('Control+z');ok(await p.evaluate(()=>!T17App.pdf.doc.num.on),'undo history survives');
 const cf=await p.evaluate(()=>T17Keys.conflicts());ok(cf.length===0,'no shortcut conflicts '+JSON.stringify(cf));
 // page to Studio
 await p.evaluate(()=>{T17App.pdf.selectBy('range','2');return T17App.pdf.act('toApp','studio')});await p.waitForFunction(()=>T17App.state.app==='studio'&&T17App.state.images.length===1,null,{timeout:30000});ok(true,'a page opens in Studio as a picture');
 const net=await p.evaluate(()=>T17VisionHost.netStats());ok(!net.value||!net.value.blocked,'no network requests '+JSON.stringify(net.value||net));
 ok(errs.length===0,'no page errors '+errs.slice(0,5).join(' | '));
 await p.evaluate(()=>T17ProjectHost.setDirty(false));await app.close();fs.rmSync(tmp,{recursive:true,force:true});console.log(pass+'/'+(pass+fail)+' checks passed');process.exit(fail?1:0);
})().catch(async e=>{console.error(e);await globalThis.diag();process.exit(1)});
