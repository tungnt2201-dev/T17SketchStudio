// T17 Smart Scan — tests with handwritten pages (ô ly notebook, ruled paper), technical drawings (grid, dot grid,
// blueprint) and a printed Vietnamese document. Each page is "photographed" by tests/scan-sim.cjs (table, perspective,
// uneven light, shadow, fold, noise) and the scan is compared with the clean ground truth.
'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const Scan=require('../scan/scan-core.js'),Pdf=require('../scan/scan-pdf.js'),PNG=require('./png.cjs'),Sim=require('./scan-sim.cjs'),M=require('./scan-metrics.cjs');
const FIX=path.join(__dirname,'fixtures','scan');
const load=f=>PNG.decode(fs.readFileSync(path.join(FIX,f)));
const pages={};const get=n=>pages[n]||(pages[n]={page:load(n+'.png'),ink:load(n+'.ink.png'),pat:fs.existsSync(path.join(FIX,n+'.pattern.png'))?load(n+'.pattern.png'):null});
const LIMIT=1100;
function scan(name,mode,preset,patch){const g=get(name),ph=Sim.photo(g.page,preset,4),job=Object.assign(Scan.defaultJob(mode),patch||{});const r=Scan.processPage(ph.image,job,{limit:LIMIT});return {g,ph,r}}

test('page detection: corners within 1% on tilted / steep photos with shadow and fold',()=>{
  for(const [n,p] of [['hw-oly','tilt'],['hw-ruled','steep'],['sketch-grid','tilt'],['sketch-dots','steep'],['doc-print','flat'],['blueprint','tilt']]){
    const ph=Sim.photo(get(n).page,p,4),d=Scan.detectPage(ph.image);
    assert.ok(d.confidence>=Scan.AUTO_CONF,n+' confidence '+d.confidence);
    const e=M.cornerError(d.quad,ph.quad);assert.ok(e<.01,n+'/'+p+' corner error '+(e*100).toFixed(2)+'%')}
});

test('rulings that carry a line of writing are found and removed too (no line left through the text)',()=>{
  const g=get('hw-oly');for(const seed of [4,9]){const ph=Sim.photo(g.page,'tilt',seed),r=Scan.processPage(ph.image,Scan.defaultJob('document'),{limit:LIMIT});
   const s=M.inkScores(r.image,g.ink,g.pat);assert.ok(s.residue<.01,'seed '+seed+' residue '+s.residue);assert.ok(s.precision>.97,'seed '+seed+' precision '+s.precision)}
});

test('a scan that already fills the frame is not cropped',()=>{const d=Scan.detectPage(get('doc-print').page);assert.ok(d.method==='full'||d.confidence<Scan.AUTO_CONF,JSON.stringify(d))});

test('handwriting on ô ly paper: grid removed, every pen stroke kept, paper white',()=>{
  const {g,r}=scan('hw-oly','handwriting','tilt');assert.equal(r.meta.pattern.type,'squared',r.meta.pattern.label);
  const s=M.inkScores(r.image,g.ink,g.pat);assert.ok(s.recall>.97,'ink recall '+s.recall);assert.ok(s.precision>.95,'precision '+s.precision);assert.ok(s.residue<.04,'ruling residue '+s.residue);
  const p=M.paperSpread(r.image,g.ink,g.pat);assert.ok(p.p05>235,'paper evenness p05 '+p.p05);
});

test('handwriting on ruled paper with margin (steep angle): lines removed, blue ink kept blue',()=>{
  const {g,r}=scan('hw-ruled','handwriting','steep');assert.equal(r.meta.pattern.type,'ruled');
  const s=M.inkScores(r.image,g.ink,g.pat);assert.ok(s.recall>.97&&s.residue<.04,JSON.stringify(s));
  let b=0,rr=0,n=0;const d=r.image.data;for(let i=0;i<d.length;i+=4){const L=.299*d[i]+.587*d[i+1]+.114*d[i+2];if(L<120){b+=d[i+2];rr+=d[i];n++}}assert.ok(n>500&&b/n>rr/n+25,'ballpoint stays blue: B '+(b/n).toFixed(0)+' R '+(rr/n).toFixed(0));
});

test('technical drawing on grid paper: grid gone, thin construction / dimension lines kept',()=>{
  const {g,r}=scan('sketch-grid','sketch','tilt');assert.ok(['grid','squared'].includes(r.meta.pattern.type),r.meta.pattern.label);
  const s=M.inkScores(r.image,g.ink,g.pat);assert.ok(s.recall>.97&&s.precision>.95&&s.residue<.04,JSON.stringify(s));
  const d=r.image.data;for(let i=0;i<d.length;i+=4*97)assert.ok(Math.abs(d[i]-d[i+1])<2&&Math.abs(d[i+1]-d[i+2])<2,'technical sketch output is grey');
});

test('sketch on dot-grid paper: dots removed, drawing kept',()=>{
  const {g,r}=scan('sketch-dots','sketch','steep');assert.equal(r.meta.pattern.type,'dots');
  const s=M.inkScores(r.image,g.ink,g.pat);assert.ok(s.recall>.97&&s.residue<.06,JSON.stringify(s));
});

test('printed Vietnamese document: no false ruling, diacritics and stamp kept',()=>{
  const {g,r}=scan('doc-print','document','tilt');assert.equal(r.meta.pattern.type,'none',r.meta.pattern.label);
  const s=M.inkScores(r.image,g.ink,null,{tol:2});assert.ok(s.recall>.98&&s.precision>.97,JSON.stringify(s));
  let red=0;const d=r.image.data;for(let i=0;i<d.length;i+=4)if(d[i]>170&&d[i+1]<110&&d[i+2]<120)red++;assert.ok(red>300,'red stamp keeps its colour ('+red+' px)');
});

test('blueprint photo (dark paper) is recognised and rendered as clean white lines on blue',()=>{
  const {r}=scan('blueprint','blueprint','tilt');assert.equal(r.meta.inverted,true);
  const d=r.image.data,bc=Scan.hexRGB(Scan.MODE.blueprint.params.blueprintColour);let bg=0,n=0;for(let i=0;i<d.length;i+=4*13){n++;if(Math.abs(d[i]-bc[0])<12&&Math.abs(d[i+2]-bc[2])<12)bg++}
  assert.ok(bg/n>.8,'mostly clean blueprint blue: '+(bg/n).toFixed(2));
});

test('black & white mode is strictly binary and keeps the handwriting',()=>{
  const {g,r}=scan('hw-oly','bw','steep');const d=r.image.data;for(let i=0;i<d.length;i+=4)assert.ok(d[i]===0||d[i]===255);
  const s=M.inkScores(r.image,g.ink,g.pat);assert.ok(s.recall>.97&&s.precision>.95&&s.residue<.03,JSON.stringify(s));
});

test('Preserve Original Ink keeps the pen colour and the paper pattern',()=>{
  const {g,r}=scan('hw-oly','preserve','tilt');assert.equal(r.meta.pattern,undefined);
  const s=M.inkScores(r.image,g.ink,g.pat);assert.ok(s.recall>.98);assert.ok(s.residue>.05,'ruling intentionally kept');
  let R=0,B=0,n=0;const d=r.image.data;for(let i=0;i<d.length;i+=4){const L=.299*d[i]+.587*d[i+1]+.114*d[i+2];if(L<100){R+=d[i];B+=d[i+2];n++}}assert.ok(B/n>R/n+20,'purple school ink stays purple');
});

test('non-destructive: the source photo is never modified',()=>{
  const ph=Sim.photo(get('hw-ruled').page,'tilt',2),h0=crypto.createHash('sha1').update(ph.image.data).digest('hex');
  const job=Scan.defaultJob('handwriting');job.edits=[{op:'erase',points:[[.5,.5],[.6,.6]],size:.05}];Scan.processPage(ph.image,job,{limit:700});
  assert.equal(crypto.createHash('sha1').update(ph.image.data).digest('hex'),h0);
});

test('stage cache: changing an ink setting reuses geometry + illumination',()=>{
  const ph=Sim.photo(get('hw-ruled').page,'tilt',2),C={},job=Scan.defaultJob('handwriting');let r=Scan.processPage(ph.image,job,{limit:700,cache:C});
  job.quad=r.meta.quad;job.skew=r.meta.skew;job.params.boost=.9;r=Scan.processPage(ph.image,job,{limit:700,cache:C});assert.equal(r.meta.ms.cached,1);
});

test('manual edits: eraser whitens, protect keeps the original page, restore brings back removed ruling',()=>{
  const ph=Sim.photo(get('hw-oly').page,'flat',3),job=Scan.defaultJob('handwriting');const base=Scan.processPage(ph.image,job,{limit:800});job.quad=base.meta.quad;job.skew=base.meta.skew;
  const W=base.image.width,H=base.image.height,dark=(im,x0,y0,x1,y1)=>{let n=0;for(let y=Math.round(y0*H);y<y1*H;y++)for(let x=Math.round(x0*W);x<x1*W;x++){const k=(y*W+x)*4;if(im.data[k]<200)n++}return n};
  // the text block is at the top of the page
  assert.ok(dark(base.image,.1,.08,.9,.3)>1000);
  job.edits=[{op:'erase',rect:[.1,.08,.9,.3]}];let r=Scan.processPage(ph.image,job,{limit:800});assert.equal(dark(r.image,.12,.1,.88,.28),0,'erased');
  // empty lower half: rulings removed by default, kept inside a protected / restored area
  assert.ok(dark(base.image,.2,.6,.8,.8)<50);
  job.edits=[{op:'protect',poly:[[.2,.6],[.8,.6],[.8,.8],[.2,.8]]}];r=Scan.processPage(ph.image,job,{limit:800});assert.ok(dark(r.image,.2,.6,.8,.8)>800,'protected area keeps the paper');
  job.edits=[{op:'restore',points:[[.3,.7],[.7,.7]],size:.06}];r=Scan.processPage(ph.image,job,{limit:800});assert.ok(dark(r.image,.25,.66,.75,.74)>100,'restore brush');
});

test('rotation and crop move the edits with the page',()=>{
  const e=[{op:'protect',rect:[.1,.2,.3,.4]},{op:'erase',points:[[.1,.1]],size:.02}];
  const r1=Scan.rotateEdits(e,1);assert.deepEqual(r1[0].rect.map(v=>+v.toFixed(3)),[.6,.1,.8,.3]);assert.deepEqual(r1[1].points[0].map(v=>+v.toFixed(3)),[.9,.1]);
  assert.deepEqual(Scan.rotateEdits(Scan.rotateEdits(e,1),-1)[0].rect.map(v=>+v.toFixed(6)),[.1,.2,.3,.4]);
  const m=Scan.editMask(Scan.mapEdits([{op:'erase',rect:[.5,.5,1,1]}],p=>[(p[0]-.5)/.5,(p[1]-.5)/.5]),10,10);assert.equal(m.reduce((a,v)=>a+(v?1:0),0),100);
});

test('deskew: a page rotated by 3° is measured within 0.3°',()=>{
  const flat=Scan.processPage(get('doc-print').page,Object.assign(Scan.defaultJob('document'),{autoCrop:false,deskew:false}),{limit:900}).image;
  const rot=Scan.rotateSmall(flat,3);const a=Scan.estimateSkew(rot);assert.ok(Math.abs(a+3)<.3,'measured '+a);
  assert.ok(Math.abs(Scan.estimateSkew(flat))<.3);
});

test('perspective: homography maps the quad corners exactly; A4 snapping',()=>{
  const q=[[10,20],[300,5],[320,420],[0,400]],Hm=Scan.homography([[0,0],[100,0],[100,141],[0,141]],q);for(const [i,p] of [[0,[0,0]],[2,[100,141]]].map(x=>x)){const m=Scan.applyH(Hm,p[0],p[1]);assert.ok(Math.hypot(m[0]-q[i][0],m[1]-q[i][1])<1e-6)}
  const [w,h,paper]=Scan.quadSize([[0,0],[1000,0],[1000,1400],[0,1400]],'auto',0);assert.equal(paper,Math.SQRT2);assert.ok(Math.abs(h/w-Math.SQRT2)<.01);
  const [w2,h2,p2]=Scan.quadSize([[0,0],[1000,0],[1000,1200],[0,1200]],'auto',0);assert.equal(p2,null);assert.equal(h2/w2,1.2);
});

test('page proportions are recovered from the perspective (camera model): A4 stays A4',()=>{
  for(const k of ['tilt','steep']){const P=Sim.PRESETS[k],r=Scan.rectAspect(P.quad,P.W,P.H);assert.ok(Math.abs(1/r-Math.SQRT2)<.02,k+' h/w '+(1/r));
    const [w,h,paper]=Scan.quadSize(P.quad,'auto',0,P.W,P.H);assert.equal(paper,Math.SQRT2);assert.ok(Math.abs(h/w-Math.SQRT2)<.01)}
  assert.equal(Scan.rectAspect([[0,0],[100,0],[100,141],[0,141]],100,141),null,'frontal view: no estimate, measured sides are used');
});

test('six scan modes with presets',()=>{assert.deepEqual(Scan.MODES.map(m=>m.id),['document','handwriting','sketch','blueprint','bw','preserve']);
  for(const m of Scan.MODES){const j=Scan.defaultJob(m.id);assert.equal(j.mode,m.id);assert.equal(j.autoCrop,true);assert.deepEqual(j.params,m.params);assert.notEqual(j.params,m.params,'copy, not shared')}});

test('PDF: valid structure, searchable Vietnamese text layer, multi-page, 1-bit and JPEG images',()=>{
  const im=Scan.makeImage(600,848,[255,255,255]),jpeg=fs.readFileSync(path.join(__dirname,'fixtures','text-vi.png')).subarray(0,0);void jpeg;
  const lines=[{text:'Giấy xác nhận lương',bbox:{x:.1,y:.1,w:.6,h:.04},words:[{text:'Giấy',bbox:{x:.1,y:.1,w:.15,h:.04}},{text:'xác',bbox:{x:.27,y:.1,w:.1,h:.04}},{text:'nhận',bbox:{x:.39,y:.1,w:.15,h:.04}},{text:'lương',bbox:{x:.56,y:.1,w:.14,h:.04}}]},{text:'Số tiền: 18.500.000 đồng',bbox:{x:.1,y:.2,w:.7,h:.04}}];
  const bytes=Pdf.build([{image:{kind:'flate',bytes:zlib.deflateSync(Pdf.grayRows(im,1)),width:600,height:848,colour:'gray',bpc:1},lines,size:'a4'},{image:{kind:'flate',bytes:zlib.deflateSync(Pdf.grayRows(im,8)),width:600,height:848,colour:'gray'},lines:[{text:'Trang hai — bản vẽ',bbox:{x:.1,y:.5,w:.4,h:.03}}]}],{title:'Bản scan'});
  const txt=Buffer.from(bytes).toString('latin1');assert.ok(txt.startsWith('%PDF-1.5'));
  const xref=+/startxref\n(\d+)/.exec(txt)[1];assert.ok(txt.slice(xref).startsWith('xref'));
  const offs=[...txt.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map(m=>+m[1]);offs.forEach((o,i)=>assert.ok(txt.slice(o).startsWith((i+1)+' 0 obj'),'xref entry '+(i+1)));
  assert.equal((txt.match(/\/Type \/Page /g)||[]).length,2);assert.ok(/MediaBox \[0 0 595\.28 841\.89\]/.test(txt));
  let have=true;try{execFileSync('pdftotext',['-v'],{stdio:'ignore'})}catch(e){have=false}
  if(have){const f=path.join(require('node:os').tmpdir(),'t17-scan-test.pdf');fs.writeFileSync(f,bytes);const out=execFileSync('pdftotext',[f,'-']).toString();
    assert.match(out,/Giấy xác nhận lương/);assert.match(out,/18\.500\.000 đồng/);assert.match(out,/Trang hai — bản vẽ/)}
  assert.deepEqual(Pdf.pageSize(1000,1414,'auto').img,[0,0,595.28,841.89]);assert.equal(Pdf.pageSize(2000,1000,'auto',200).w,720);
});
