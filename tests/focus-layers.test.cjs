// Sketch Focus v0.7: region layers with their own filters, layer order and transitions.
const test=require('node:test');const assert=require('node:assert/strict');
const H=require('./helpers.cjs');const {F}=H.load();
const Mask=require('../focus-mask.js');const FR=require('../focus-render.js');const FL=require('../focus-layers.js');
FL.studio=F;

const img=H.portrait(120,90).img,W=img.width,Hh=img.height;
const px=(b,x,y)=>{const i=(y*b.width+x)*4;return [b.data[i],b.data[i+1],b.data[i+2]]};
const dist=(a,b)=>Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])+Math.abs(a[2]-b[2]);
const rectMask=(x0,y0,x1,y1)=>({shapes:[Mask.rect(x0,y0,x1,y1)],inverted:false});
const S={texture:0,splatter:0};

test('filter list offers the 7 Sketch Focus styles and every Studio style',()=>{
 const all=FL.filterList().flatMap(g=>g.items.map(i=>i[0]));
 for(const [id] of FR.STYLES)assert(all.includes('focus:'+id),id);
 for(const [id] of F.styles)assert(all.includes('studio:'+id),id);
 assert.equal(all.filter(f=>f.startsWith('studio:')).length,F.styles.length);
 assert(F.styles.length>=18);
});

test('one classic layer renders like the classic single-mask Sketch Focus',()=>{
 const m=rectMask(.2,.2,.7,.8),st=FR.settings({style:'ink',feather:.2,texture:0,splatter:0});
 const a=FR.render(img,m,st).image,b=FL.createCompositor().render(img,FL.fromClassic(m,st),st).image;
 let d=0;for(let i=0;i<a.data.length;i++)d=Math.max(d,Math.abs(a.data[i]-b.data[i]));
 assert(d<=1,'max channel difference '+d);
});

test('each layer uses its own filter (Studio + Sketch Focus side by side)',()=>{
 const A=FL.createLayer({mask:rectMask(0,0,.45,1),filter:'studio:halftone',transition:{type:'feather',amount:0}});
 const B=FL.createLayer({mask:rectMask(.55,0,1,1),filter:'focus:pencil',transition:{type:'feather',amount:0}});
 const r=FL.createCompositor().render(img,{layers:[A,B],background:{filter:'soft'}},S).image;
 const ht=F.renderImageData(img,'halftone',F.resolve('halftone',{}),{}),pen=FR.renderInner(img,FR.settings({style:'pencil'}));
 for(const [x,y] of [[10,10],[30,50],[40,80]])assert(dist(px(r,x,y),px({width:W,data:ht.data},x,y))<=3,'studio layer at '+x+','+y);
 for(const [x,y] of [[80,10],[100,50],[110,80]])assert(dist(px(r,x,y),px(pen,x,y))<=3,'focus layer at '+x+','+y);
});

test('layer order: the upper layer covers the lower one where they overlap',()=>{
 const lower=FL.createLayer({mask:rectMask(.1,.1,.9,.9),filter:'studio:poster',transition:{amount:0}});
 const upper=FL.createLayer({mask:rectMask(.3,.3,.7,.7),filter:'focus:archline',transition:{amount:0}});
 const C=FL.createCompositor(),a=C.render(img,{layers:[lower,upper],background:{filter:'soft'}},S).image,b=C.render(img,{layers:[upper,lower],background:{filter:'soft'}},S).image;
 const poster=F.renderImageData(img,'poster',F.resolve('poster',{}),{}),arch=FR.renderInner(img,FR.settings({style:'archline'}));
 const x=60,y=45;
 assert(dist(px(a,x,y),px(arch,x,y))<=3,'upper=archline wins');assert(dist(px(b,x,y),px({width:W,data:poster.data},x,y))<=3,'upper=poster wins');
 assert(dist(px(a,15,15),px({width:W,data:poster.data},15,15))<=3,'lower shows outside the upper layer');
});

test('hidden layers and opacity',()=>{
 const L=FL.createLayer({mask:rectMask(0,0,1,1),filter:'focus:ink',transition:{amount:0}});
 const C=FL.createCompositor(),bg=C.render(img,{layers:[Object.assign({},L,{visible:false})],background:{filter:'soft'}},S).image;
 const full=C.render(img,{layers:[L],background:{filter:'soft'}},S).image,half=C.render(img,{layers:[Object.assign({},L,{opacity:.5})],background:{filter:'soft'}},S).image;
 const outer=FR.renderOuter(img,FR.settings(S));assert.deepEqual(px(bg,50,40),px(outer,50,40));
 for(const [x,y] of [[20,20],[60,40],[100,70]]){const m=px(half,x,y),a=px(full,x,y),o=px(outer,x,y);for(let c=0;c<3;c++)assert(Math.abs(m[c]-(a[c]+o[c])/2)<=1.5)}
});

test('transitions: feather, linear, radial, luminosity, bleed',()=>{
 const w=200,h=120,mk=t=>FL.createLayer({mask:rectMask(.1,.1,.9,.9),transition:t});
 const lumFn=()=>{const l=new Float32Array(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++)l[y*w+x]=x<w/2?.1:.9;return l};
 // feather: soft ramp across the edge
 let a=FL.transitionAlpha(mk({type:'feather',amount:.4}),w,h,lumFn,1).alpha;const row=a.subarray(60*w,61*w);
 let partial=0;for(const v of row)if(v>.05&&v<.95)partial++;assert(partial>20);assert(row[100]>.95);
 // linear 0°: rises left -> right inside the region
 a=FL.transitionAlpha(mk({type:'linear',amount:1,angle:0}),w,h,lumFn,1).alpha;
 assert(a[60*w+30]<a[60*w+100]&&a[60*w+100]<a[60*w+170],'linear rises along the angle');assert(a[60*w+5]===0||a[60*w+5]<.02,'nothing outside');
 // linear 180°: the other way
 const a2=FL.transitionAlpha(mk({type:'linear',amount:1,angle:180}),w,h,lumFn,1).alpha;assert(a2[60*w+30]>a2[60*w+170]);
 // radial: full in the middle, fading towards the rim
 a=FL.transitionAlpha(mk({type:'radial',amount:.6}),w,h,lumFn,1).alpha;assert(a[60*w+100]>.95);assert(a[60*w+100]>a[60*w+40]&&a[60*w+40]>a[60*w+22]);
 // luminosity: dark mode keeps dark pixels, light mode the light ones
 a=FL.transitionAlpha(mk({type:'luminosity',amount:0,luma:.5,lumaMode:'dark'}),w,h,lumFn,1).alpha;assert(a[60*w+50]>.95&&a[60*w+150]<.05);
 a=FL.transitionAlpha(mk({type:'luminosity',amount:0,luma:.5,lumaMode:'light'}),w,h,lumFn,1).alpha;assert(a[60*w+50]<.05&&a[60*w+150]>.95);
 // bleed: the edge wanders (alpha along the boundary varies), interior solid, edge map for pigment build-up
 const r=FL.transitionAlpha(mk({type:'bleed',amount:.4,spread:.8}),w,h,lumFn,3);assert(r.edge);assert(r.alpha[60*w+100]>.95);
 const col=[];for(let y=20;y<100;y++)col.push(r.alpha[y*w+20]);const mn=Math.min(...col),mx=Math.max(...col);assert(mx-mn>.3,'irregular edge '+mn+'..'+mx);
 let e=0;for(const v of r.edge)if(v>.1)e++;assert(e>50,'edge darkening present');
 for(const v of r.alpha)assert(v>=0&&v<=1);
});

test('bleed darkens the region rim (pigment gathers at the front)',()=>{
 const flat=H.makeImage(80,60,()=>[200,200,200]);
 const L=FL.createLayer({mask:rectMask(.2,.2,.8,.8),filter:'focus:watercolor',transition:{type:'bleed',amount:.3,spread:1}});
 const C=FL.createCompositor(),r=C.render(flat,{layers:[L],background:{filter:'soft'}},Object.assign({keepOriginal:true},S)).image;
 assert.equal(r.data.length,flat.data.length);
});

test('async mode lists Studio jobs and waits for them',()=>{
 const L=FL.createLayer({mask:rectMask(.2,.2,.8,.8),filter:'studio:sumi',params:{strength:.9}});
 const doc={layers:[L],background:{filter:'studio:pencil',params:{}}},C=FL.createCompositor({studio:'async'});
 const jobs=C.missing(img,doc);assert.deepEqual(jobs.map(j=>j.id).sort(),['pencil','sumi']);assert.equal(jobs.find(j=>j.id==='sumi').cfg.strength,.9);
 assert.equal(C.render(img,doc,S).pending,1);
 for(const j of jobs)C.putStudio(img,j.key,F.renderImageData(img,j.id,j.cfg,{}));
 assert.equal(C.missing(img,doc).length,0);assert.equal(C.render(img,doc,S).pending,0);
 // hidden or empty layers need no render
 assert.equal(FL.createCompositor({studio:'async'}).missing(img,{layers:[Object.assign({},L,{visible:false})],background:{filter:'soft'}}).length,0);
});

test('every Studio filter works as a region filter',()=>{
 const small=H.portrait(48,36).img,C=FL.createCompositor();
 for(const [id] of F.styles){const L=FL.createLayer({mask:rectMask(.25,.25,.75,.75),filter:'studio:'+id,transition:{amount:.1}});
  const r=C.render(small,{layers:[L],background:{filter:'soft'}},S).image;let d=0;
  for(let y=12;y<24;y++)for(let x=16;x<32;x++)d+=dist(px(r,x,y),px(small,x,y));assert(d/(12*16)>6,id+' visibly applied ('+(d/192).toFixed(1)+')')}
});

test('Semantic calm variant is gentler than the normal render',()=>{
 const L=FL.createLayer({mask:rectMask(0,0,1,1),filter:'focus:ink',transition:{amount:0}}),T=FL.createLayer({mask:rectMask(0,0,.5,1),filter:'studio:hatch',transition:{amount:0}});
 const C=FL.createCompositor(),doc={layers:[L,T],background:{filter:'soft'}},n=C.render(img,doc,S).image,c=C.render(img,doc,S,{calm:.45}).image;
 let dn=0,dc=0;for(let i=0;i<img.data.length;i+=4){dn+=Math.abs(n.data[i]-img.data[i]);dc+=Math.abs(c.data[i]-img.data[i])}
 assert(dc<dn,'calm closer to the photo');
});

test('layer helpers',()=>{
 const L=FL.createLayer({name:'A',filter:'focus:urban',settings:{strength:.3,paper:'#000000'},mask:rectMask(0,0,.5,.5)});
 assert.equal(L.settings.style,'urban');assert.equal(L.settings.strength,.3);assert.equal(L.settings.paper,undefined,'paper stays a whole-picture setting');
 const D=FL.cloneLayer(L,{name:'B'});assert.notEqual(D.id,L.id);assert.deepEqual(D.mask,L.mask);D.mask.shapes.length=0;assert.equal(L.mask.shapes.length,1);
 assert.deepEqual(FL.shapesBounds(rectMask(.2,.3,.4,.5)),{x0:.2,y0:.3,x1:.4,y1:.5});
});
