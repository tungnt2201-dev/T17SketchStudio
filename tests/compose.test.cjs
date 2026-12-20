// T17 Doc Compose core: blend modes, adjustments, colour to transparent, geometry, documents.
'use strict';
const test=require('node:test'),assert=require('node:assert');
const C=require('../compose/compose-core.js');
const img=(w,h,f)=>{const d=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const c=f(x,y),i=(y*w+x)*4;d[i]=c[0];d[i+1]=c[1];d[i+2]=c[2];d[i+3]=c[3]==null?255:c[3]}return {width:w,height:h,data:d}};
const px=(im,x,y)=>{const i=(y*im.width+x)*4;return [...im.data.slice(i,i+4)]};
const near=(a,b,t,msg)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<=(t||1)),(msg||'')+' '+JSON.stringify(a)+' vs '+JSON.stringify(b));

test('every blend mode has a canvas operation and a formula',()=>{
 const ops=new Set(['source-over','multiply','screen','overlay','darken','lighten','color-dodge','color-burn','hard-light','soft-light','difference','exclusion','hue','saturation','color','luminosity']);
 assert.strictEqual(C.BLENDS.length,16);for(const b of C.BLENDS){assert.ok(ops.has(b[2]),b[0]);const r=C.blendPixel(b[0],[120,80,200,255],[200,40,90,255]);assert.strictEqual(r.length,4);assert.strictEqual(r[3],255)}
 assert.strictEqual(C.blendOp('overlay'),'overlay');assert.strictEqual(C.blendOp('nope'),'source-over');
});
test('blend formulas match Photoshop / W3C reference values',()=>{
 const B=[128,128,128,255],S=[255,0,64,255];
 near(C.blendPixel('normal',B,S),[255,0,64,255]);
 near(C.blendPixel('multiply',[200,100,50,255],[128,255,0,255]),[100,100,0,255]);
 near(C.blendPixel('screen',[200,100,50,255],[128,0,255,255]),[228,100,255,255]);
 // overlay = hard-light with layers swapped: dark backdrop multiplies, light backdrop screens
 near(C.blendPixel('overlay',[64,192,128,255],[128,128,200,255]),[64,192,200,255],2);
 near(C.blendPixel('overlay',[64,64,64,255],[255,255,255,255]),[128,128,128,255],1);
 near(C.blendPixel('difference',[200,100,50,255],[50,100,200,255]),[150,0,150,255]);
 near(C.blendPixel('darken',[200,100,50,255],[50,150,200,255]),[50,100,50,255]);
 near(C.blendPixel('lighten',[200,100,50,255],[50,150,200,255]),[200,150,200,255]);
 // luminosity keeps the backdrop colour's hue, takes the source brightness
 const l=C.blendPixel('luminosity',[255,0,0,255],[255,255,255,255]);assert.ok(l[0]>=l[1]&&l[0]>=l[2]);
 // half-transparent source mixes half way
 near(C.blendPixel('normal',[0,0,0,255],[255,255,255,128]),[128,128,128,255],1);
 // over a transparent backdrop every mode behaves like normal
 for(const b of C.BLEND_IDS)near(C.blendPixel(b,[0,0,0,0],[10,200,30,255]),[10,200,30,255],1,b);
});
test('multiply keeps black ink and drops white paper (the default for cut text)',()=>{
 const base=img(4,1,x=>[200,60,60]),top=img(4,1,x=>x<2?[255,255,255]:[20,20,20]);
 const r=C.blendImages(base,top,'multiply',1);near(px(r,0,0),[200,60,60,255]);assert.ok(px(r,3,0)[0]<30);
});
test('Hue / Saturation / Lightness, RGB and brightness / contrast',()=>{
 const red=img(1,1,()=>[220,30,30]);
 const h=C.adjust(red,{hue:120});const p=px(h,0,0);assert.ok(p[1]>p[0]&&p[1]>p[2],'red +120° turns green '+p);
 const g=px(C.adjust(red,{sat:-100}),0,0);assert.ok(Math.abs(g[0]-g[1])<2&&Math.abs(g[1]-g[2])<2,'desaturated is gray');
 assert.ok(px(C.adjust(red,{light:100}),0,0).every(v=>v>250),'lightness +100 is white');
 assert.ok(px(C.adjust(red,{light:-100}),0,0).slice(0,3).every(v=>v<3),'lightness -100 is black');
 near(px(C.adjust(img(1,1,()=>[100,100,100]),{r:20,g:-20,b:0}),0,0),[151,49,100,255]);
 near(px(C.adjust(img(1,1,()=>[100,100,100]),{invert:true}),0,0),[155,155,155,255]);
 const c=px(C.adjust(img(2,1,x=>x?[160,160,160]:[96,96,96]),{contrast:50}),0,0);assert.ok(c[0]<96);
 // identity copies
 const id=C.adjust(red,{});near(px(id,0,0),px(red,0,0));assert.notStrictEqual(id.data,red.data);
 assert.ok(C.isIdentityAdj(C.ADJ_DEFAULT));assert.ok(!C.isIdentityAdj({hue:5}));
});
test('re-ink: black strokes become blue, paper stays light',()=>{
 const im=img(2,1,x=>x?[255,255,255]:[10,10,10]),r=C.adjust(im,{tint:true,tintColor:'#1f3fbf',tintAmount:1});
 near(px(r,0,0),[37,70,193,255],8);near(px(r,1,0),[255,255,255,255],1);
});
test('colour to transparent: white paper goes, ink stays without a white halo',()=>{
 const im=img(4,1,x=>[[255,255,255],[245,243,240],[128,128,128],[0,0,0]][x]);
 const r=C.keyOut(im,{on:true,color:'#ffffff',tol:10,soft:30});
 assert.strictEqual(px(r,0,0)[3],0,'pure white transparent');assert.strictEqual(px(r,1,0)[3],0,'off-white paper within tolerance');
 assert.strictEqual(px(r,3,0)[3],255,'black ink opaque');near(px(r,3,0),[0,0,0,255]);
 const g=px(r,2,0);assert.ok(g[3]===255&&g[0]<=128,'mid gray stays dark '+g);
 // anti-aliased edge (light gray) becomes semi-transparent dark ink, not light gray
 const e=px(C.keyOut(img(1,1,()=>[200,200,200]),{color:'#ffffff',tol:5,soft:60}),0,0);assert.ok(e[3]>0&&e[3]<255&&e[0]<200,'edge un-mixed '+e);
 // off = copy; other key colours (black background)
 assert.strictEqual(px(C.keyOut(im,{on:false}),0,0)[3],255);
 const b=C.keyOut(img(2,1,x=>x?[255,255,255]:[0,0,0]),{color:'#000000',tol:10,soft:20});assert.strictEqual(px(b,0,0)[3],0);assert.strictEqual(px(b,1,0)[3],255);
 // light paper key: lighter spots (uneven light on a photo) are paper too, not opaque white
 const lp=C.keyOut(img(2,1,x=>x?[252,251,250]:[40,40,40]),{color:'#e8e4d9',tol:10,soft:30});assert.strictEqual(px(lp,1,0)[3],0);assert.strictEqual(px(lp,0,0)[3],255);
 // a coloured key (green screen) still removes only that colour
 const gs=C.keyOut(img(2,1,x=>x?[0,255,0]:[255,255,255]),{color:'#00ff00',tol:10,soft:20});assert.strictEqual(px(gs,1,0)[3],0);assert.strictEqual(px(gs,0,0)[3],255);
 // defaults: white
 assert.strictEqual(C.KEY_DEFAULT.color,'#ffffff');assert.strictEqual(C.KEY_DEFAULT.on,true);
});
test('border colour finds the paper of a cut',()=>{
 const im=img(40,30,(x,y)=>x>8&&x<30&&y>8&&y<20?[20,20,20]:[236,230,214]);assert.strictEqual(C.borderColor(im),'#ece6d6');
});
test('processLayer keys first, then adjusts colour',()=>{
 const im=img(2,1,x=>x?[250,250,250]:[0,0,0]),r=C.processLayer(im,{key:{on:true,color:'#ffffff',tol:10,soft:20},adj:{tint:true,tintColor:'#c01818',tintAmount:1}});
 assert.strictEqual(px(r,1,0)[3],0);const p=px(r,0,0);assert.ok(p[0]>150&&p[1]<60&&p[3]===255,'red stamp ink '+p);
});
test('geometry: page <-> source round trip with scale, rotation and flips',()=>{
 const L={x:500,y:400,scale:2,rot:30,flipX:true};
 for(const [u,v] of [[0,0],[100,50],[37,12]]){const [px_,py]=C.toPage(L,100,50,u,v),[uu,vv]=C.toSource(L,100,50,px_,py);assert.ok(Math.abs(uu-u)<1e-6&&Math.abs(vv-v)<1e-6)}
 const c=C.corners({x:50,y:25,scale:1,rot:0},100,50);assert.deepStrictEqual(c.map(p=>p.map(Math.round)),[[0,0],[100,0],[100,50],[0,50]]);
 const b=C.bounds(C.corners({x:0,y:0,scale:1,rot:90},100,50));assert.ok(Math.abs(b.w-50)<1e-6&&Math.abs(b.h-100)<1e-6);
});
test('hit test: topmost visible unlocked layer; opaque pixel wins over a box',()=>{
 const d=C.newDoc('a4');const s1={id:'a',w:100,h:100},s2={id:'b',w:100,h:100};
 const A=C.newLayer(d,s1,{x:100,y:100}),B=C.newLayer(d,s2,{x:150,y:150});d.layers.push(A,B);const sz=L=>({w:100,h:100});
 assert.strictEqual(C.hitTest(d,sz,160,160),B);assert.strictEqual(C.hitTest(d,sz,60,60),A);assert.strictEqual(C.hitTest(d,sz,900,900),null);
 assert.strictEqual(C.hitTest(d,sz,120,120,(L)=>L===B?0:255),A,'transparent pixel of B lets A be picked');
 assert.strictEqual(C.hitTest(d,sz,120,120,()=>0),B,'only boxes: topmost');
 B.locked=true;assert.strictEqual(C.hitTest(d,sz,140,140),A);assert.strictEqual(C.hitTest(d,sz,190,190),null);assert.strictEqual(C.hitTest(d,sz,160,160,null,{includeLocked:true}),B);
 A.visible=false;assert.strictEqual(C.hitTest(d,sz,60,60),null);
});
test('cut rectangle and lasso',()=>{
 const im=img(20,10,(x,y)=>[x*10,y*20,0]);
 const r=C.cut(im,{rect:{x:2,y:3,w:5,h:4}});assert.strictEqual(r.width,5);assert.strictEqual(r.height,4);assert.strictEqual(r.x,2);near(px(r,0,0),[20,60,0,255]);
 const t=C.cut(im,{poly:[[0,0],[10,0],[0,10]]});assert.strictEqual(px(t,1,1)[3],255);assert.strictEqual(px(t,9,8)[3],0,'outside the triangle is transparent');
 assert.strictEqual(C.cut(im,{rect:{x:5,y:5,w:1,h:1}}),null);
 assert.ok(C.cut(im,{rect:{x:-5,y:-5,w:100,h:100}}).width===20,'clamped to the image');
});
test('documents: pages, sanitize, sources in use, background placement',()=>{
 const d=C.newDoc('a4');assert.deepStrictEqual([d.w,d.h],[2480,3508]);const l=C.newDoc('a4',true);assert.deepStrictEqual([l.w,l.h],[3508,2480]);
 const L=C.newLayer(d,{id:'s1',w:10,h:10});L.blend='overlay';L.adj.hue=30;d.layers.push(L);d.sel=L.id;
 const back=C.sanitize(JSON.parse(JSON.stringify(d)));assert.deepStrictEqual(back,d);
 const bad=C.sanitize({w:'x',layers:[{src:'s',blend:'evil',opacity:9,scale:-1,adj:{hue:'a',tintColor:'javascript:'},key:{color:'red'}},{nosrc:1}],bg:{kind:'??'}});
 assert.strictEqual(bad.layers.length,1);assert.strictEqual(bad.layers[0].blend,'normal');assert.strictEqual(bad.layers[0].opacity,1);assert.strictEqual(bad.layers[0].scale,.01);
 assert.strictEqual(bad.layers[0].adj.tintColor,C.ADJ_DEFAULT.tintColor);assert.strictEqual(bad.layers[0].key.color,'#ffffff');assert.strictEqual(bad.bg.kind,'paper');
 assert.ok(C.sanitize(null).layers.length===0);
 d.bg={kind:'image',src:'bg1',color:'#ffffff',fit:'cover'};const u=C.usedSources(d,['{"layers":[{"src":"old"}]}']);assert.deepStrictEqual([...u].sort(),['bg1','old','s1']);
 const c=C.bgRect({w:200,h:100,bg:{fit:'contain'}},100,100);assert.deepStrictEqual(c,{x:50,y:0,w:100,h:100});
 const v=C.bgRect({w:200,h:100,bg:{fit:'cover'}},100,100);assert.deepStrictEqual(v,{x:0,y:-50,w:200,h:200});
 assert.strictEqual(C.sanitize({custom:true,w:500,h:600}).custom,true);
});
test('colour helpers',()=>{
 assert.deepStrictEqual(C.hexToRgb('#1f3fbf'),[31,63,191]);assert.deepStrictEqual(C.hexToRgb('#fff'),[255,255,255]);assert.deepStrictEqual(C.hexToRgb('nope'),[255,255,255]);
 assert.strictEqual(C.rgbToHex([31,63,191]),'#1f3fbf');
 const [h,s,l]=C.rgbToHsl(31,63,191);near(C.hslToRgb(h,s,l).map(Math.round),[31,63,191]);
});
