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
