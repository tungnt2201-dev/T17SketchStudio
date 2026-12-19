// Logic tests for Sketch Focus: mask engine, feathering, compositing, export naming.
// Pure JS buffers, no browser or native modules.
const test=require('node:test');const assert=require('node:assert/strict');
const Mask=require('../focus-mask.js');const FR=require('../focus-render.js');

function photo(w,h){const b=FR.makeBuffer(w,h),d=b.data;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,v=x<w/2?50:205,box=x>w*.3&&x<w*.7&&y>h*.3&&y<h*.7;d[i]=box?180:v;d[i+1]=box?60:Math.min(255,v+20);d[i+2]=box?40:Math.max(0,v-25);d[i+3]=255}return b}
const sum=a=>a.reduce((s,v)=>s+v,0);
const meanRGB=(b,x0,y0,x1,y1)=>{let s=0,n=0;for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=(y*b.width+x)*4;s+=b.data[i]+b.data[i+1]+b.data[i+2];n++}return s/n/3};

test('rectangle mask rasterizes exact pixel area',()=>{
 const m=Mask.createMask();m.shapes.push(Mask.rect(.25,.25,.75,.75));
 const a=Mask.rasterize(m,40,40);assert.equal(sum(a),20*20);assert.equal(a[0],0);assert.equal(a[20*40+20],1);
});

test('circle mask area is close to pi r^2',()=>{
 const m=Mask.createMask();m.shapes.push(Mask.ellipse(.5,.5,.4,.4));
 const a=Mask.rasterize(m,100,100),expected=Math.PI*40*40;assert(Math.abs(sum(a)-expected)/expected<.02);
});

test('ellipse from box and invert',()=>{
 const m=Mask.createMask();m.shapes.push(Mask.ellipseFromBox(.9,.8,.1,.2));m.inverted=true;
 const a=Mask.rasterize(m,50,50);assert.equal(a[0],1);assert.equal(a[25*50+25],0);
});

test('feather produces a smooth monotone ramp across the edge',()=>{
 const m=Mask.createMask();m.shapes.push(Mask.rect(0,0,.5,1));
 const w=200,h=20,a=Mask.alphaMap(m,w,h,.5),row=a.subarray(10*w,11*w);
 assert(row[0]>.99&&row[w-1]<.01,'ends stay solid');
 const mid=row[100];assert(mid>.3&&mid<.7,'edge is half transparent: '+mid);
 for(let x=1;x<w;x++)assert(row[x]<=row[x-1]+1e-6,'monotone');
 let partial=0;for(const v of row)if(v>.02&&v<.98)partial++;assert(partial>10,'ramp is wide, not a hard cut');
 for(const v of a)assert(v>=0&&v<=1);
});

test('feather radius scales with image size',()=>{assert.equal(Mask.featherPixels(.5,1000,500),Mask.featherPixels(.5,500,1000));assert(Mask.featherPixels(.5,2000,100)>Mask.featherPixels(.5,1000,100))});

test('blend uses alpha linearly',()=>{
 const A=FR.makeBuffer(2,1),B=FR.makeBuffer(2,1);A.data.set([200,100,0,255,200,100,0,255]);B.data.set([0,0,100,255,0,0,100,255]);
 const o=FR.blend(A,B,Float32Array.from([1,.5]));assert.deepEqual([...o.data],[200,100,0,255,100,50,50,255]);
});

test('inner area is stylized, outer area is blurred/faded',()=>{
 const src=photo(80,60),m=Mask.createMask();m.shapes.push(Mask.rect(.05,.05,.45,.95));
 for(const [style] of FR.STYLES){
  const {image,alpha}=FR.render(src,m,{style,feather:.05,blur:.5,fade:.6,desaturate:1,brightness:.3});
  assert.equal(image.data.length,src.data.length);
  assert(alpha[30*80+10]>.95&&alpha[30*80+70]<.05);
  // Outer right side: fade + brighten pulls it towards paper, so it is lighter than the source.
  assert(meanRGB(image,60,10,78,50)>meanRGB(src,60,10,78,50)-1,style+': outer lighter');
  // Inner differs from the source (stylized).
  let diff=0;for(let y=5;y<55;y++)for(let x=6;x<34;x++){const i=(y*80+x)*4;diff+=Math.abs(image.data[i]-src.data[i])}
  assert(diff/(50*28)>20,style+': inner visibly stylized');
 }
});

test('keep original leaves outer untouched',()=>{
 const src=photo(40,40),m=Mask.createMask();m.shapes.push(Mask.rect(0,0,.25,.25));
 const {image}=FR.render(src,m,{keepOriginal:true,feather:0});const i=(35*40+35)*4;
 assert.deepEqual([...image.data.subarray(i,i+4)],[...src.data.subarray(i,i+4)]);
});

test('empty mask does not crash and returns the outer treatment',()=>{
 const src=photo(30,20);const r=FR.render(src,Mask.createMask(),{});assert.equal(r.image.width,30);assert.equal(Mask.alphaRange(r.alpha).max,0);
 const r2=FR.render(src,null,{});assert.equal(r2.image.height,20);
});

test('tiny, zero-size and edge-touching masks do not crash',()=>{
 const src=photo(25,17),cases=[Mask.rect(.5,.5,.5001,.5001),Mask.rect(.2,.2,.2,.2),Mask.ellipse(.5,.5,0,0),Mask.rect(-.3,-.3,.1,1.4),Mask.ellipse(1,1,.3,.3),Mask.rect(2,2,3,3)];
 for(const s of cases){const m=Mask.createMask();m.shapes.push(s);const r=FR.render(src,m,{feather:.5});assert.equal(r.image.data.length,25*17*4);for(const v of r.alpha)assert(Number.isFinite(v))}
 const one=FR.makeBuffer(1,1);one.data.set([10,20,30,255]);const m=Mask.createMask();m.shapes.push(Mask.rect(0,0,1,1));assert.equal(FR.render(one,m,{}).image.data[3],255);
});

test('editing helpers: move, resize, hit test',()=>{
 const m=Mask.createMask();m.shapes.push(Mask.rect(.2,.2,.4,.4),Mask.ellipse(.7,.7,.1,.1));
 assert.deepEqual(Mask.hitTest(m,.4,.4,.01,.01),{shape:0,handle:2});
 assert.deepEqual(Mask.hitTest(m,.7,.72,.01,.01),{shape:1,handle:-1});
 assert.equal(Mask.hitTest(m,.05,.95,.01,.01),null);
 Mask.translate(m.shapes[0],.1,0);assert.ok(Math.abs(m.shapes[0].x0-.3)<1e-9);
 const idx=Mask.moveHandle(m.shapes[0],2,.1,.1);assert.deepEqual(Mask.handles(m.shapes[0])[idx],[.1,.1]);
 Mask.moveHandle(m.shapes[1],0,.9,.7);assert.ok(Math.abs(m.shapes[1].rx-.2)<1e-9);
});

test('export file name follows originalname_sketch-focus_style_timestamp.ext',()=>{
 const d=new Date(2026,11,19,8,5,9);
 assert.equal(FR.fileName('Ảnh chân dung.JPG','pencil','jpeg',d).replace(/^.*?_sketch/,'x_sketch'),'x_sketch-focus_pencil_20261219-080509.jpg');
 assert.equal(FR.fileName('street.photo.png','ink','webp',d),'street.photo_sketch-focus_ink_20261219-080509.webp');
 assert.equal(FR.fileName('a.png','ink','png',d),'a_sketch-focus_ink_20261219-080509.png');
});

test('polygon mask: triangle area and concave shape',()=>{
 const m=Mask.createMask();m.shapes.push(Mask.polygon([[0,0],[1,0],[0,1]]));
 const a=Mask.rasterize(m,100,100);assert(Math.abs(sum(a)-5000)<=100,'triangle ~ half: '+sum(a));
 const c=Mask.createMask();c.shapes.push(Mask.polygon([[.1,.1],[.9,.1],[.9,.9],[.5,.4],[.1,.9]]));
 const b=Mask.rasterize(c,50,50);assert.equal(b[20*50+25],1);assert.equal(b[40*50+25],0,'notch of concave polygon stays outside');
 assert.ok(Mask.contains(c.shapes[0],.2,.5));assert.ok(!Mask.contains(c.shapes[0],.5,.8));
});

test('lasso simplifies dense freehand points and fills like a polygon',()=>{
 const pts=[];for(let t=0;t<2*Math.PI;t+=.001)pts.push([.5+.3*Math.cos(t),.5+.3*Math.sin(t)]);
 const l=Mask.lasso(pts);assert(l.points.length<pts.length/3);
 const m=Mask.createMask();m.shapes.push(l);const a=Mask.rasterize(m,100,100),exp=Math.PI*30*30;assert(Math.abs(sum(a)-exp)/exp<.03);
 Mask.translate(l,.1,0);assert(Mask.bounds(l).x1>.89);assert.deepEqual(Mask.handles(l),[]);
});

test('degenerate polygons do not crash',()=>{
 const m=Mask.createMask();m.shapes.push(Mask.polygon([]),Mask.polygon([[.1,.1],[.2,.2]]),Mask.polygon([[.5,.5],[.5,.5],[.5,.5]]),Mask.lasso([[0,0]]));
 const r=FR.render(photo(20,20),m,{feather:.3});assert.equal(Mask.alphaRange(r.alpha).max,0);
 assert.ok(!Mask.isUsable(Mask.polygon([[0,0],[1,1]]),.01));
});

test('presets: at least 4, each applies its values and renders',()=>{
 const ids=Object.keys(FR.PRESETS);assert(ids.length>=4);
 for(const need of ['classic','watercolor','inkwash','architectural'])assert(ids.includes(need));
 const styles=FR.STYLES.map(s=>s[0]);
 const src=photo(48,36),m=Mask.createMask();m.shapes.push(Mask.ellipse(.5,.5,.3,.35));
 const outs=new Set();
 for(const id of ids){
  const s=FR.applyPreset(id,{seed:5,ink:'#000000'});
  for(const [k,v] of Object.entries(FR.PRESETS[id].values))assert.equal(s[k],v,id+'.'+k);
  assert.ok(styles.includes(s.style));
  const r=FR.render(src,m,s);let t=0;for(let i=0;i<r.image.data.length;i+=4)t+=r.image.data[i];outs.add(Math.round(t/1000));
 }
 assert(outs.size>=4,'presets give visibly different results');
 assert.throws(()=>FR.applyPreset('nope'));
});

test('cached renderer gives the same result as a fresh render',()=>{
 const src=photo(40,30),m=Mask.createMask();m.shapes.push(Mask.rect(.2,.2,.6,.7));
 const R=FR.createRenderer(),s={style:'watercolor',feather:.3};
 R.render(src,m,s);m.shapes[0].x1=.8;const a=R.render(src,m,s).image.data,b=FR.render(src,m,s).image.data;
 assert.deepEqual([...a],[...b]);
 const c=R.render(src,m,Object.assign({},s,{blur:0,fade:0})).image.data,d=FR.render(src,m,Object.assign({},s,{blur:0,fade:0})).image.data;assert.deepEqual([...c],[...d]);
});

test('paper texture is deterministic, subtle and resolution-scaled',()=>{
 const a=FR.paperMap(60,40,3),b=FR.paperMap(60,40,3),c=FR.paperMap(60,40,4);
 assert.deepEqual([...a],[...b]);assert.notDeepEqual([...a],[...c]);
 for(const v of a)assert(Math.abs(v)<.6);
 const buf=FR.makeBuffer(60,40);buf.data.fill(200);FR.applyTexture(buf,1,a);let lo=255,hi=0;for(let i=0;i<buf.data.length;i+=4){lo=Math.min(lo,buf.data[i]);hi=Math.max(hi,buf.data[i])}
 assert(hi>lo&&lo>150,'visible but light grain: '+lo+'..'+hi);
});

test('splatter is seeded, stays near the focus area and can be turned off',()=>{
 const src=photo(120,90),m=Mask.createMask();m.shapes.push(Mask.ellipse(.5,.5,.2,.2));
 const base={style:'watercolor',texture:0,feather:.3},off=FR.render(src,m,Object.assign({},base,{splatter:0})).image;
 const on1=FR.render(src,m,Object.assign({},base,{splatter:1,seed:9})).image,on2=FR.render(src,m,Object.assign({},base,{splatter:1,seed:9})).image,on3=FR.render(src,m,Object.assign({},base,{splatter:1,seed:10})).image;
 assert.deepEqual([...on1.data],[...on2.data]);assert.notDeepEqual([...on1.data],[...on3.data]);
 const alpha=Mask.alphaMap(m,120,90,.3);let changed=0,far=0;
 for(let i=0;i<alpha.length;i++){if(on1.data[i*4]!==off.data[i*4]){changed++;if(alpha[i]===0){const x=i%120,y=i/120|0;if(Math.hypot(x-60,y-45)>45)far++}}}
 assert(changed>50,'drops are drawn');assert.equal(far,0,'no drops far from the focus area');
});

test('export crop renders the same pixels as a full render',()=>{
 const src=photo(64,48),m=Mask.createMask();m.shapes.push(Mask.polygon([[.1,.2],[.6,.1],[.5,.8]]));
 for(const style of ['pencil','inkwash']){const s={style,splatter:.5,texture:.3};assert.deepEqual([...FR.createRenderer({crop:true}).render(src,m,s).image.data],[...FR.render(src,m,s).image.data])}
});

test('engine can be swapped (OpenCV.js-ready) and reset',()=>{
 let calls=0;const name=FR.registerEngine({name:'test-engine',gaussian:(a,w,h,r)=>{calls++;return Mask.gaussianish(a,w,h,r)}});
 assert.equal(name,'test-engine');const m=Mask.createMask();m.shapes.push(Mask.rect(.2,.2,.8,.8));FR.render(photo(20,20),m,{blur:.5});assert(calls>0);
 assert.throws(()=>FR.registerEngine({sobel:42}));FR.resetEngine();assert.equal(FR.engine.name,'canvas-js');
});

test('urban sketch style: thin lines, colour kept, no crash on tiny images',()=>{
 const src=photo(90,70),m=Mask.createMask();m.shapes.push(Mask.rect(0,0,1,1));
 const s=FR.applyPreset('urban',{texture:0,splatter:0});const img=FR.render(src,m,s).image;
 let dark=0,colour=0;for(let i=0;i<img.data.length;i+=4){const r=img.data[i],g=img.data[i+1],b=img.data[i+2];if(r+g+b<150)dark++;if(Math.max(r,g,b)-Math.min(r,g,b)>40)colour++}
 const N=90*70;assert(dark>0&&dark<N*.2,'some, but thin, ink lines: '+dark);assert(colour>N*.05,'watercolour keeps colour: '+colour);
 const one=FR.makeBuffer(2,2);one.data.fill(128);FR.render(one,m,s);
});
