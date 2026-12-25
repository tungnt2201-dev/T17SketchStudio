'use strict';
// PDF Studio (F7): document model, geometry, ranges and the PDF writer. Written files are read back with
// PDF.js, a different library from the one that wrote them.
const test=require('node:test');const assert=require('node:assert');const fs=require('node:fs');const path=require('node:path');const {pathToFileURL}=require('node:url');
const root=path.join(__dirname,'..'),V=f=>path.join(root,'pdf/vendor',f);
const C=require('../pdf/pdf-core.js');const L=require('../pdf/vendor/pdf-lib.min.js'),FK=require('../pdf/vendor/fontkit.min.js');
const fonts={arial:fs.readFileSync(V('fonts/Arimo-Regular.ttf')),'arial-b':fs.readFileSync(V('fonts/Arimo-Bold.ttf')),times:fs.readFileSync(V('fonts/Tinos-Regular.ttf')),'times-b':fs.readFileSync(V('fonts/Tinos-Bold.ttf'))};
let pdfjs=null;async function read(bytes,password){pdfjs=pdfjs||await import(pathToFileURL(V('pdf.min.mjs')).href);pdfjs.GlobalWorkerOptions.workerSrc=pathToFileURL(V('pdf.worker.min.mjs')).href;
 const d=await pdfjs.getDocument({data:new Uint8Array(bytes),password,isEvalSupported:false,verbosity:0,standardFontDataUrl:V('standard_fonts/')}).promise;const pages=[];
 for(let i=1;i<=d.numPages;i++){const p=await d.getPage(i),t=await p.getTextContent();pages.push({text:t.items.map(x=>x.str).join(' ').replace(/\s+/g,' ').trim(),items:t.items,view:p.view,rotate:p.rotate,annots:await p.getAnnotations()})}
 return {n:d.numPages,pages,outline:await d.getOutline(),info:(await d.getMetadata()).info,doc:d}}
// n pages, each with its own text; opts: size, rotate, form, nested page tree
async function sample(tag,n,o){o=o||{};const d=await L.PDFDocument.create();const f=await d.embedFont(L.StandardFonts.Helvetica);for(let i=1;i<=n;i++){const p=d.addPage(o.size||[300,400]);p.drawText(tag+'-page-'+i,{x:40,y:300,size:18,font:f});if(o.rotate)p.setRotation(L.degrees(o.rotate))}
 if(o.form){const form=d.getForm();for(let i=0;i<n;i++){const t=form.createTextField('field'+(i+1));t.setText('value'+(i+1));t.addToPage(d.getPage(i),{x:40,y:100,width:120,height:20})}}
 if(o.link){const ctx=d.context;for(let i=0;i<n;i++)d.getPage(i).node.set(L.PDFName.of('Annots'),ctx.obj([ctx.obj({Type:'Annot',Subtype:'Link',Rect:[0,0,50,50],Dest:[d.getPage((i+1)%n).ref,'Fit']})]));
  const item=ctx.nextRef(),ol=ctx.register(ctx.obj({Type:'Outlines',First:item,Last:item,Count:1}));ctx.assign(item,ctx.obj({Title:L.PDFHexString.fromText('Mục lục'),Parent:ol,Dest:[d.getPage(n-1).ref,'Fit']}));d.catalog.set(L.PDFName.of('Outlines'),ol)}
 return d.save({updateFieldAppearances:true})}
const infosOf=async b=>(await read(b)).pages.map(p=>({view:p.view,rotate:p.rotate}));
async function project(srcs){const doc=C.newDoc(),sources={},infos={};for(const id in srcs){sources[id]=srcs[id];infos[id]=await infosOf(srcs[id]);infos[id].forEach((_,i)=>doc.pages.push({id:id+i,src:id,i,rot:0,crop:null,ann:[]}))}return {doc,sources,infos,fonts}}
const write=(p,idx,o)=>C.build(L,FK,Object.assign({},p,{idx:idx||p.doc.pages.map((_,i)=>i),keep:true},o));
const rawText=b=>Buffer.from(b).toString('latin1');

test('page ranges: groups, open ends, reverse, errors',()=>{
 assert.deepStrictEqual(C.parseRanges('1-3, 5; 8-',10),[[0,1,2,4],[7,8,9]]);assert.deepStrictEqual(C.parseRanges('3-1',5),[[2,1,0]]);assert.deepStrictEqual(C.parseRanges('-2',5),[[0,1]]);
 assert.throws(()=>C.parseRanges('4-12',10),/nằm ngoài/);assert.throws(()=>C.parseRanges('abc',10),/Không hiểu/);assert.throws(()=>C.parseRanges('0',10),/nằm ngoài/);
 assert.strictEqual(C.formatRanges([0,1,2,4,7,8]),'1-3, 5, 8-9');assert.deepStrictEqual(C.chunk(5,2),[[0,1],[2,3],[4]]);
 assert.deepStrictEqual(['10.jpg','2.jpg','1.jpg','20.jpg'].sort(C.natural),['1.jpg','2.jpg','10.jpg','20.jpg']);
 assert.strictEqual(C.safeName('a/b:c?.'),'a_b_c_');
});
test('moving pages keeps their order and handles every drop position',()=>{const P=[...'abcdef'].map(id=>({id})),s=a=>a.map(p=>p.id).join('');
 assert.strictEqual(s(C.movePages(P,['b','d'],6)),'acefbd');assert.strictEqual(s(C.movePages(P,['b','d'],0)),'bdacef');assert.strictEqual(s(C.movePages(P,['b','c'],2)),'abcdef');assert.strictEqual(s(C.movePages(P,['f'],1)),'afbcde')});
test('geometry: screen and PDF coordinates are inverse for every rotation and crop',()=>{
 for(const rotate of [0,90,180,270])for(const rot of [0,90])for(const crop of [null,[20,30,200,350]]){const g=C.geom({view:[0,0,300,400],rotate},{src:'a',rot,crop});for(const [x,y] of [[0,0],[g.W,g.H],[17,33]]){const u=C.toUser(g,x,y),d=C.toDisp(g,u[0],u[1]);assert.ok(Math.abs(d[0]-x)<1e-9&&Math.abs(d[1]-y)<1e-9)}
  const a=C.annAt(g,10,20,60,30,{t:'box'}),c=C.corners(a).map(p=>C.toDisp(g,p[0],p[1]).map(Math.round));assert.deepStrictEqual(c,[[10,20],[70,20],[70,50],[10,50]]);
  const before=C.local(a,30,15);C.setAngle(a,37);const after=C.local(a,30,15);assert.ok(Math.hypot(before[0]-after[0],before[1]-after[1])<1e-9)}
});
test('page numbers: format, start, skipped cover',()=>{const n=Object.assign(C.newDoc().num,{on:true,fmt:'trang/N',start:1,skip:1});assert.strictEqual(C.numberText(n,0,5),'');assert.strictEqual(C.numberText(n,1,5),'Trang 1 / 4');assert.strictEqual(C.numberText(n,4,5),'Trang 4 / 4')});
test('search ignores accents unless the query has them',()=>{assert.deepStrictEqual(C.findAll('Độc lập – Tự do','doc lap'),[[0,7]]);assert.deepStrictEqual(C.findAll('ma mà','mà'),[[3,5]]);assert.strictEqual(C.findAll('ma mà','ma').length,2);assert.strictEqual(C.findAll('Độc LẬP'.normalize('NFD'),'lập').length,1)});

test('merge, reorder, delete, duplicate, rotate: read back with PDF.js',async()=>{
 const p=await project({a:await sample('A',4),b:await sample('B',2,{size:[500,300]})});const P=p.doc.pages;
 p.doc.pages=[P[3],P[4],P[0],Object.assign({},P[0],{id:'dup',rot:90}),P[5]];const r=await write(p),d=await read(r.bytes);
 assert.deepStrictEqual(d.pages.map(x=>x.text),['A-page-4','B-page-1','A-page-1','A-page-1','B-page-2']);assert.strictEqual(d.pages[3].rotate,90);assert.strictEqual(d.pages[2].rotate,0);assert.deepStrictEqual(d.pages[1].view,[0,0,500,300]);
 const n=(await L.PDFDocument.load(r.bytes)).getPageCount();assert.strictEqual(n,5)});
test('deleted pages are really gone from the file, with their form values',async()=>{
 const p=await project({a:await sample('SECRET',3,{form:true,link:true})});p.doc.pages.splice(1,1);
 for(const keep of [true,false]){const r=await write(p,null,{keep});const o=await L.PDFDocument.load(r.bytes);let all='';for(const [,ob] of o.context.enumerateIndirectObjects()){all+=String(ob);if(ob.contents)try{all+=rawText(L.decodePDFRawStream(ob).decode())}catch(e){}}
  const hex=s=>Buffer.from(s).toString('hex');assert.ok(new RegExp(hex('SECRET-page-1'),'i').test(all)||all.includes('SECRET-page-1'),'page 1 stays');
  for(const s of ['SECRET-page-2','value2','field2'])assert.ok(!all.includes(s)&&!new RegExp(hex(s),'i').test(all)&&!all.includes(L.PDFHexString.fromText(s).asString()),s+' is gone (keep='+keep+')')}});
test('keeping the main file: form fields, bookmarks and links survive; split files are standalone',async()=>{
 const p=await project({a:await sample('F',3,{form:true,link:true})});let d=await read((await write(p)).bytes);assert.strictEqual(d.outline.length,1);assert.strictEqual(d.outline[0].title,'Mục lục');
 const f=(await L.PDFDocument.load((await write(p)).bytes)).getForm().getFields();assert.strictEqual(f.length,3);
 const cache=new Map();for(const g of C.chunk(3,2)){d=await read((await write(p,g,{keep:false,cache})).bytes);assert.deepStrictEqual(d.pages.map(x=>x.text.split(' ')[0]),g.map(i=>'F-page-'+(i+1)))}});
test('Vietnamese text, number, watermark, shapes on rotated and duplicated pages',async()=>{
 const p=await project({a:await sample('R',2,{rotate:90})});const g=C.geom(p.infos.a[0],p.doc.pages[0]);assert.deepStrictEqual([g.W,g.H],[400,300]);
 p.doc.pages[0].ann=[C.annAt(g,50,60,200,20,{t:'text',text:'Cộng hòa xã hội chủ nghĩa Việt Nam\nĐã ký: Nguyễn Văn Ưởng',font:'times',size:14,color:'#0000aa'}),C.annAt(g,10,10,50,20,{t:'hl',color:'#ffee00',op:.5}),C.annAt(g,10,40,50,20,{t:'pen',pts:[[0,0],[.5,1],[1,0]],color:'#ff0000',lw:2}),C.annAt(g,10,80,50,20,{t:'box',color:'#ff0000'}),C.annAt(g,10,110,50,20,{t:'white'})];
 p.doc.pages.push(Object.assign({},p.doc.pages[1],{id:'dup',ann:[C.annAt(g,20,20,80,20,{t:'text',text:'chỉ bản sao',font:'arial',size:12,color:'#000000'})]}),{id:'blank',src:null,w:595,h:842,i:0,rot:0,crop:null,ann:[]});
 Object.assign(p.doc.num,{on:true,fmt:'trang/N'});Object.assign(p.doc.wm,{on:true,text:'BẢN NHÁP'});p.doc.meta.title='Tờ trình số 12';
 const d=await read((await write(p)).bytes);assert.strictEqual(d.n,4);assert.match(d.pages[0].text,/Cộng hòa xã hội chủ nghĩa Việt Nam/);assert.match(d.pages[0].text,/Nguyễn Văn Ưởng/);d.pages.forEach((q,i)=>{assert.match(q.text,new RegExp('Trang '+(i+1)+' / 4'));assert.match(q.text.replace(/ /g,''),/BẢNNHÁP/)});
 assert.ok(!/chỉ bản sao/.test(d.pages[1].text)&&/chỉ bản sao/.test(d.pages[2].text),'drawing on a copy leaves the original page alone');
 assert.strictEqual(d.info.Title,'Tờ trình số 12');const it=d.pages[0].items.find(x=>/Cộng/.test(x.str)),q=C.toDisp(g,it.transform[4],it.transform[5]);assert.ok(Math.abs(q[0]-50)<1&&Math.abs(q[1]-(60+14*C.ASC))<1,'text lands where it was placed')});
test('crop box is written',async()=>{const p=await project({a:await sample('C',1)});p.doc.pages[0].crop=[20,30,200,350];const d=await read((await write(p)).bytes);assert.deepStrictEqual(d.pages[0].view,[20,30,200,350])});
test('OCR layer: searchable words at the right place; covered words are dropped with the redaction',async()=>{
 const p=await project({a:await sample('O',1,{rotate:90})}),pg=p.doc.pages[0],g=C.geom(p.infos.a[0],pg);pg.ocr='o1';const w=(text,x,y)=>({text,bbox:{x,y,w:.2,h:.05}});
 const ocrs={o1:{g,lines:[{text:'Hợp đồng',bbox:{x:.1,y:.1,w:.4,h:.05},words:[w('Hợp',.1,.1),w('đồng',.3,.1)]},{text:'Mật',bbox:{x:.1,y:.5,w:.2,h:.05},words:[w('Mật',.1,.5)]}]}};
 let d=await read((await write(p,null,{ocrs})).bytes);assert.match(d.pages[0].text,/Hợp.*đồng.*Mật/);const it=d.pages[0].items.find(x=>/Hợp/.test(x.str)),q=C.toDisp(g,it.transform[4],it.transform[5]);assert.ok(Math.abs(q[0]-.1*g.W)<2&&Math.abs(q[1]-.15*g.H)<6,'word position '+q);
 pg.ann=[C.annAt(g,.08*g.W,.48*g.H,.3*g.W,.1*g.H,{t:'redact'})];assert.ok(C.isFlat(pg));await assert.rejects(write(p,null,{ocrs}),/Thiếu ảnh/);
 const png=require('./png.cjs');const img=png.encode({width:40,height:30,data:Buffer.alloc(40*30*4,255)});
 const r=await write(p,null,{ocrs,flats:{a0:{bytes:img,type:'image/png'}}});d=await read(r.bytes);assert.match(d.pages[0].text,/Hợp.*đồng/);assert.ok(!/Mật|O-page/.test(d.pages[0].text),'redacted page: '+d.pages[0].text);assert.deepStrictEqual(d.pages[0].view,[0,0,400,300])});
test('password: AES-256 file needs it, and a protected source is opened and re-saved without it',async()=>{
 const p=await project({a:await sample('P',2)});const r=await write(p,null,{password:'mật-khẩu1'});await assert.rejects(read(r.bytes),/password/i);const d=await read(r.bytes,'mật-khẩu1');assert.strictEqual(d.pages[1].text,'P-page-2');
 await assert.rejects(C.probe(L,r.bytes,'sai'));const q=await C.probe(L,r.bytes,'mật-khẩu1');assert.strictEqual(q.pages,2);assert.strictEqual((await L.PDFDocument.load(q.bytes)).getPageCount(),2,'the writer reads it back without a password');assert.ok(!/\/Encrypt/.test(rawText(q.bytes)));assert.strictEqual((await read(q.bytes)).pages[0].text,'P-page-1')});
test('images become A4 pages turned to match',async()=>{const png=require('./png.cjs');const e=(w,h)=>({type:'image/png',bytes:png.encode({width:w,height:h,data:Buffer.alloc(w*h*4,200)})});const d=await read(await C.imagesToPdf(L,[e(60,40),e(40,60)],'a4'));assert.deepStrictEqual(d.pages.map(p=>p.view.map(Math.round)),[[0,0,842,595],[0,0,595,842]])});
test('project data is sanitised',()=>{const d=C.sanitize({pages:[{src:'a',i:1,rot:-90,ann:[{t:'text',x:1,y:1,w:1,h:1},{t:'text',x:'z'}]},{bad:1}],num:{on:true,size:'x'}});assert.strictEqual(d.pages.length,1);assert.strictEqual(d.pages[0].rot,270);assert.strictEqual(d.pages[0].ann.length,1);assert.strictEqual(d.num.on,true);assert.strictEqual(d.num.size,11)});
test('PDF Studio is packaged, with its vendor files and licences',()=>{const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));assert.ok(pkg.build.files.includes('pdf/**/*'));for(const f of ['pdf.min.mjs','pdf.worker.min.mjs','pdf-lib.min.js','fontkit.min.js','LICENSE.pdfjs.txt','LICENSE.pdf-lib.txt','fonts/LICENSE.Arimo.txt','cmaps','standard_fonts'])assert.ok(fs.existsSync(V(f)),f)});
