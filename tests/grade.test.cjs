// Photo Grade (F6) colour engine: neutrality, tone order, looks, effects, .cube, EXIF, documents.
'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs'),path=require('node:path');
const G=require('../grade/grade-core.js'),LK=require('../grade/grade-looks.js');G.addLooks(LK.looks);
const img=(w,h,f)=>{const data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const c=f(x,y),i=(y*w+x)*4;data[i]=c[0];data[i+1]=c[1];data[i+2]=c[2];data[i+3]=c[3]==null?255:c[3]}return {width:w,height:h,data}};
const doc=(o)=>{const d=G.newDoc();for(const k in o||{})if(typeof o[k]==='object'&&o[k])Object.assign(d[k],o[k]);else d[k]=o[k];return d};
const at=(r,x,y)=>[...r.data.slice((y*r.width+x)*4,(y*r.width+x)*4+4)];
const ramp=img(256,16,x=>[x,x,x]),scene=img(320,200,(x,y)=>[(x*3+y)%256,(y*2+40)%256,(x+y*3)%256]);
const mean=(r,x0,y0,x1,y1)=>{const s=[0,0,0];let n=0;for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const c=at(r,x,y);for(let i=0;i<3;i++)s[i]+=c[i];n++}return s.map(v=>v/n)};
const lum=c=>.2126*c[0]+.7152*c[1]+.0722*c[2];

test('a neutral document returns the photo bit for bit',()=>{assert.deepEqual(G.render(scene,G.newDoc()).data,scene.data);assert.ok(G.isNeutral(G.newDoc()))});
test('the baked LUT path is neutral too: tiny edits stay within 1 level',()=>{const r=G.render(scene,doc({fx:{grain:0},p:{sharp:0},curve:{m:[[0,0],[.5,.5],[1,1]]}}));let m=0;for(let i=0;i<r.data.length;i++)m=Math.max(m,Math.abs(r.data[i]-scene.data[i]));assert.ok(m<=1,'max diff '+m)});
test('exposure and contrast keep tones in order, greys grey, black black and white white',()=>{
 for(const p of [{ev:2},{ev:-2},{contrast:100},{contrast:-100},{shadows:100,highlights:-100},{whites:60,blacks:-60}]){const r=G.render(ramp,doc({p}));let last=-9;
  for(let x=0;x<256;x+=4){const c=mean(r,Math.max(0,x-2),0,Math.min(256,x+3),16);assert.ok(Math.max(...c)-Math.min(...c)<1.5,JSON.stringify(p)+' grey at '+x+' '+c);assert.ok(c[0]>=last-1.2,JSON.stringify(p)+' order at '+x);last=c[0]}}
 assert.ok(at(G.render(ramp,doc({p:{ev:2}})),128,8)[0]>190);assert.ok(at(G.render(ramp,doc({p:{ev:3}})),255,8)[0]>=254);assert.ok(at(G.render(ramp,doc({p:{ev:3}})),0,8)[0]<=1)});
test('temperature warms and cools, and the eyedropper makes the picked colour neutral',()=>{
 const g=img(40,40,()=>[128,128,128]),w=at(G.render(g,doc({p:{temp:50}})),20,20),c=at(G.render(g,doc({p:{temp:-50}})),20,20);assert.ok(w[0]>w[2]+30&&c[2]>c[0]+30);
 for(const col of [[170,140,100],[110,140,170],[150,130,155]]){const o=at(G.render(img(40,40,()=>col),doc({p:G.neutralise(...col)})),20,20);assert.ok(Math.max(...o.slice(0,3))-Math.min(...o.slice(0,3))<=5,col+' -> '+o)}});
test('the colour mixer changes its own band and leaves others and greys alone',()=>{
 const p=img(120,40,x=>x<40?[60,100,200]:x<80?[200,70,50]:[128,128,128]),r=G.render(p,doc({hsl:{blue:[0,-100,0]}}));
 const b=at(r,20,20),o=at(r,60,20),g=at(r,100,20);assert.ok(Math.max(...b.slice(0,3))-Math.min(...b.slice(0,3))<25,'blue '+b);assert.ok(Math.abs(o[0]-200)<=3&&Math.abs(o[1]-70)<=3,'red '+o);assert.ok(Math.abs(g[0]-128)<=1)});
test('curves: no overshoot, ends respected, points sanitised',()=>{
 const t=G.curveTable([[0,0],[.4,.9],[.5,.92],[1,1]],256);for(let i=1;i<256;i++)assert.ok(t[i]>=t[i-1]-1e-6);assert.equal(t[0],0);assert.equal(t[255],1);
 assert.deepEqual(G.sanitize({curve:{m:[[9,9]]}}).curve.m,[[0,0],[1,1]])});
test('every look is valid, distinct, keeps the photo recognisable, and has a group',()=>{
 const ids=new Set(),groups=new Set(LK.GROUPS.map(g=>g.id)),bands=G.BANDS.map(b=>b[0]).join();assert.ok(LK.looks.length>=36);
 for(const l of LK.looks){assert.ok(!ids.has(l.id));ids.add(l.id);assert.ok(groups.has(l.group),l.id);assert.ok(l.label&&l.desc,l.id);if(l.hsl)assert.equal(Object.keys(l.hsl).join(),bands,l.id);if(l.mix)for(let i=0;i<3;i++)assert.ok(Math.abs(l.mix[i*3]+l.mix[i*3+1]+l.mix[i*3+2]-1)<.011,l.id+' mix row '+i);for(const k in l.fx)assert.ok(k in G.FX,l.id+' '+k);
  const r=G.render(ramp,doc({look:l.id}));let last=-9,diff=0;for(let x=2;x<254;x+=6){const y=lum(mean(r,x-2,2,x+2,14));assert.ok(y>=last-1.5,l.id+' tone order at '+x);last=y;diff+=Math.abs(y-x)}
  assert.ok(lum(at(r,2,8))<45&&lum(at(r,253,8))>205,l.id+' keeps black and white');
  if(l.mono&&!l.wheels){const c=at(G.render(scene,doc({look:l.id})),77,50);assert.ok(Math.max(...c.slice(0,3))-Math.min(...c.slice(0,3))<=1,l.id+' is black and white')}}});
test('look strength: 0 leaves the photo unchanged, 50 is between',()=>{
 const o=G.render(scene,doc({look:'velvia50',amount:0}));let m=0;for(let i=0;i<o.data.length;i++)m=Math.max(m,Math.abs(o.data[i]-scene.data[i]));assert.ok(m<=1);
 const f=img(30,30,()=>[90,140,90]),a=at(G.render(f,doc({look:'sepia',amount:50})),9,9),b=at(G.render(f,doc({look:'sepia'})),9,9);assert.ok(Math.abs(a[2]-(90+b[2])/2)<=3)});
test('grain: right strength, no brightness shift, same at preview and export size, none in monochrome colour',()=>{
 const sd=(r,x0,x1)=>{const v=[];for(let y=0;y<r.height;y++)for(let x=x0;x<x1;x++)v.push(lum(at(r,x,y)));const m=v.reduce((a,b)=>a+b)/v.length;return [m,Math.sqrt(v.reduce((a,b)=>a+(b-m)**2,0)/v.length)]};
 const g=(w)=>img(w,w/2,()=>[110,110,110]),d=doc({fx:{grain:60,grainSize:50}});const [m1,s1]=sd(G.render(g(800),d),0,800),[m2,s2]=sd(G.render(g(1600),d),0,1600);assert.ok(Math.abs(m1-110)<1&&Math.abs(m2-110)<1);assert.ok(s1>5&&s2>8&&s2<40&&s1<=s2+1,s1+' '+s2);
 const c=at(G.render(g(400),doc({look:'trix400',fx:{grain:60}})),33,44);assert.ok(Math.max(...c.slice(0,3))-Math.min(...c.slice(0,3))<=1)});
test('halation glows red only around lights; vignette darkens corners, not the centre; bloom brightens',()=>{
 const night=img(400,300,(x,y)=>Math.hypot(x-200,y-150)<14?[255,250,235]:[14,16,26]),h=G.render(night,doc({fx:{halation:80}})),n=at(h,200,169),far=at(h,30,30);assert.ok(n[0]>n[2]+40&&n[0]>n[1]+25,'ring '+n);assert.ok(Math.abs(far[0]-14)<=3,'far '+far);
 const b=G.render(night,doc({fx:{bloom:80}}));assert.ok(lum(at(b,200,170))>lum(at(night,200,170))+10);
 const v=G.render(img(300,200,()=>[180,180,180]),doc({fx:{vignette:80}}));assert.ok(at(v,2,2)[0]<110&&at(v,150,100)[0]>177);const u=G.render(img(300,200,()=>[100,100,100]),doc({fx:{vignette:-80}}));assert.ok(at(u,2,2)[0]>130)});
test('shadows are lifted locally without greying the picture, alpha is preserved, 1 px images work',()=>{
 const p=img(300,200,(x)=>x<150?[30,32,40]:[210,205,200]),r=G.render(p,doc({p:{shadows:80}}));assert.ok(at(r,60,100)[0]>42);assert.ok(Math.abs(at(r,240,100)[0]-210)<=4);
 assert.equal(at(G.render(img(20,20,()=>[9,99,199,77]),doc({look:'gold200'})),5,5)[3],77);
 for(const [w,h] of [[1,1],[1,40],[40,1],[9,9]])G.render(img(w,h,()=>[120,90,60]),doc({look:'toycam',p:{clarity:50,sharp:50,shadows:20},fx:Object.assign({},G.looks.get('toycam').fx,{dust:50}),stamp:{on:true}}))});
test('date stamp prints orange in the lower right corner only',()=>{const r=G.render(img(600,400,()=>[20,20,20]),doc({stamp:{on:true,text:"'98 12 25"}}));let hit=0,left=0;for(let y=0;y<400;y++)for(let x=0;x<600;x++){const c=at(r,x,y);if(c[0]>200&&c[2]<90){if(x>380&&y>330)hit++;else left++}}assert.ok(hit>60);assert.equal(left,0)});
test('.cube round trip matches the engine; bad files are refused',()=>{
 const d=doc({look:'kodachrome64',p:{contrast:20}}),c=G.parseCube(G.toCube(d,'x "y"'));assert.equal(c.size,33);G.addCube('cube:t','T',c.size,c.data);
 const a=G.render(scene,d),b=G.render(scene,doc({look:'cube:t'}));let m=0;for(let i=0;i<a.data.length;i++)m=Math.max(m,Math.abs(a.data[i]-b.data[i]));assert.ok(m<=2,'max '+m);
 for(const s of ['','LUT_3D_SIZE 2\n0 0 0','LUT_1D_SIZE 4\n0 0 0','LUT_3D_SIZE 500','0 0 0'])assert.throws(()=>G.parseCube(s))});
test('documents from outside are clamped, never trusted',()=>{const d=G.sanitize({look:5,amount:9e9,p:{ev:'x',contrast:1e9},hsl:{red:[1e9]},fx:{grain:-5},stamp:{on:1,text:'<b>12</b>'},wheels:{s:[-30,500,0]},curve:null});assert.equal(d.look,null);assert.equal(d.amount,150);assert.equal(d.p.ev,0);assert.equal(d.p.contrast,100);assert.deepEqual(d.hsl.red,[100,0,0]);assert.equal(d.fx.grain,0);assert.equal(d.stamp.text,'12');assert.deepEqual(d.wheels.s,[330,100,0]);assert.deepEqual(G.sanitize(null),G.newDoc())});
test('auto: brightens a dark photo, leaves a good one nearly alone',()=>{const dark=img(200,150,(x,y)=>{const v=10+(x+y)*.18;return [v,v,v]}),a=G.auto(dark);assert.ok(a.ev>.4&&a.whites>20);const ok=G.auto(img(256,64,x=>[x,x,x]));assert.equal(ok.ev,0);assert.equal(ok.temp,0)});
test('EXIF survives a JPEG export with orientation reset and the thumbnail dropped',()=>{
 const t=[0x4D,0x4D,0,42,0,0,0,8, 0,2, 1,0x12,0,3,0,0,0,1,0,6,0,0, 1,0x0F,0,2,0,0,0,4,0x54,0x31,0x37,0, 0,0,0,99],seg=[0xFF,0xE1,0,2+6+t.length,69,120,105,102,0,0,...t],src=Uint8Array.from([0xFF,0xD8,...seg,0xFF,0xDA,0,2]),out=Uint8Array.from([0xFF,0xD8,0xFF,0xE0,0,4,1,1,0xFF,0xDB,0,2]);
 const r=G.withExif(out,src);assert.equal(r.length,out.length+seg.length);assert.equal(r[8+10+8+2+9],1);assert.deepEqual([...r.slice(8+seg.length-4,8+seg.length)],[0,0,0,0]);assert.deepEqual([...r.slice(-4)],[0xFF,0xDB,0,2]);assert.equal(G.withExif(out,Uint8Array.from([0xFF,0xD8,0xFF,0xE1,255,255,69,120,105,102])).length>=out.length,true);assert.equal(G.withExif(out,out),out)});
test('the mode is wired: files packaged, F6, worker imports, project save',()=>{
 const rd=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8'),pkg=JSON.parse(rd('package.json')),html=rd('index.html'),app=rd('app.js');assert.ok(pkg.build.files.includes('grade/**/*'));for(const f of ['grade-core.js','grade-looks.js','grade-ui.js'])assert.ok(html.includes('grade/'+f));
 assert.match(app,/keys:\['F6'\]/);assert.match(app,/GradeUI\.serializePage/);assert.match(app,/GradeUI\.loadPage/);assert.ok(html.includes('id="gradeStage"')&&html.includes('id="gradePanel"'))});
