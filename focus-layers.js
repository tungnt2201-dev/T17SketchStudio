/* T17 Sketch Focus — region layers (v0.7).
   Several focus regions, each with its own filter (the 7 Sketch Focus styles or any of the
   Studio styles from window.T17Filters), stacked bottom -> top over a background, and joined
   to what lies below with a transition:
     feather   mép mềm          — Gaussian-feathered mask edge
     linear    gradient tuyến tính — the region fades in along a direction across its bounds
     radial    gradient tỏa tròn  — full in the middle of the region, fading towards its rim
     luminosity hòa theo độ sáng  — the region shows mainly in the dark (or light) parts of the photo
     bleed     loang màu nước   — an irregular, noise-driven edge with darker pigment at the front
   Classical image processing only (no AI, no network). Pure buffers, so it runs in Node tests.
   Studio filters are slow (~1 s at preview size), so their results are cached per source and
   can be pre-rendered off-thread: missing(...) lists the jobs, putStudio(...) stores a result. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const Mask=node?require('./focus-mask.js'):root.T17FocusMask,FR=node?require('./focus-render.js'):root.T17FocusRender;
 const api=factory(Mask,FR,root);
 if(node)module.exports=api;else root.T17FocusLayers=api;
})(typeof self!=='undefined'?self:this,function(Mask,FR,root){
'use strict';
const clamp=v=>v<0?0:v>255?255:v,clamp01=v=>v<0?0:v>1?1:v;
const smoothstep=(a,b,v)=>{const t=clamp01((v-a)/(b-a||1e-6));return t*t*(3-2*t)};

const TRANSITIONS=[
 ['feather','Mép mềm (feather)'],
 ['linear','Gradient tuyến tính'],
 ['radial','Gradient tỏa tròn'],
 ['luminosity','Hòa theo độ sáng'],
 ['bleed','Loang màu nước']
];
const TRANSITION_DEFAULTS={type:'feather',amount:.35,angle:0,luma:.5,lumaMode:'dark',spread:.6};
const COLORS=['#4c8dff','#ff8a3d','#3ccf7a','#e05cff','#ffd34d','#36c5d6','#ff5c7a','#a3e635'];
// Per-layer keys of the Sketch Focus inner styles; everything else (paper, outer, texture,
// splatter, seed, background) is shared by the whole picture.
const LAYER_KEYS=['style','strength','detail','contrast','ink','wash','colorKeep'];

let nextId=1;
function pick(o,keys){const r={};if(o)for(const k of keys)if(o[k]!==undefined)r[k]=o[k];return r}
function createLayer(opts){
 const o=opts||{},d=FR.DEFAULTS,settings={};for(const k of LAYER_KEYS)settings[k]=d[k];
 const L={id:o.id||('L'+(nextId++)+'-'+Date.now().toString(36)),name:o.name||'Vùng',visible:o.visible!==false,opacity:o.opacity==null?1:clamp01(+o.opacity),
  mask:o.mask?Mask.cloneMask(o.mask):Mask.createMask(),filter:o.filter||'focus:'+settings.style,
  settings:Object.assign(settings,pick(o.settings,LAYER_KEYS)),params:Object.assign({},o.params||{}),
  transition:Object.assign({},TRANSITION_DEFAULTS,o.transition||{}),color:o.color||null};
 if(L.filter.startsWith('focus:'))L.settings.style=L.filter.slice(6);
 return L;
}
function cloneLayer(L,over){return createLayer(Object.assign(JSON.parse(JSON.stringify(L)),{id:null},over||{}))}
function colorOf(L,i){return L.color||COLORS[i%COLORS.length]}
const isStudio=f=>typeof f==='string'&&f.startsWith('studio:');
const studioId=f=>f.slice(7);

// ---------- filters catalogue ----------
function studioAPI(){return api.studio||(root&&root.T17Filters)||null}
function filterList(){
 const out=[{group:'Sketch Focus',items:FR.STYLES.map(([id,l])=>['focus:'+id,l])}];
 const F=studioAPI();
 if(F&&F.groups)for(const g of F.groups)out.push({group:'Studio · '+g.label,items:g.styles.map(id=>['studio:'+id,(F.styles.find(s=>s[0]===id)||[id,id])[1]])});
 return out;
}
function filterLabel(f){for(const g of filterList())for(const [id,l] of g.items)if(id===f)return l;return f}
function studioCfg(id,params){const F=studioAPI();return F&&F.resolve?F.resolve(id,params||{}):Object.assign({},params)}
function studioKey(id,cfg){return id+'|'+JSON.stringify(cfg)}

// ---------- transitions ----------
function shapesBounds(mask){
 if(!mask||mask.inverted||!mask.shapes.length)return {x0:0,y0:0,x1:1,y1:1};
 let x0=1,y0=1,x1=0,y1=0;for(const s of mask.shapes){const b=Mask.bounds(s);x0=Math.min(x0,b.x0);y0=Math.min(y0,b.y0);x1=Math.max(x1,b.x1);y1=Math.max(y1,b.y1)}
 return {x0:Math.max(0,x0),y0:Math.max(0,y0),x1:Math.min(1,x1),y1:Math.min(1,y1)};
}
function luminance(src,blur){
 const N=src.width*src.height,p=src.data,l=new Float32Array(N);for(let i=0,j=0;i<N;i++,j+=4)l[i]=(p[j]*.299+p[j+1]*.587+p[j+2]*.114)/255;
 return blur>=.5?Mask.gaussianish(l,src.width,src.height,blur):l;
}
// Low-frequency fractal noise in [0,1], scaled with the image so preview and export match.
function fbm(x,y,k,seed){return FR.valueNoise(x/(46*k),y/(46*k),seed)*.55+FR.valueNoise(x/(17*k),y/(17*k),seed+1)*.3+FR.valueNoise(x/(6*k),y/(6*k),seed+2)*.15}

// Returns {alpha:Float32Array(0..1), edge?:Float32Array} for one layer, before opacity.
function transitionAlpha(L,w,h,lumFn,seed){
 const t=Object.assign({},TRANSITION_DEFAULTS,L.transition),mask=L.mask,N=w*h,M=Math.max(w,h),k=M/900;
 if(Mask.isEmpty(mask)&&!mask.inverted)return {alpha:new Float32Array(N)};
 const hard=Mask.rasterize(mask,w,h),amt=clamp01(+t.amount||0);
 if(t.type==='feather')return {alpha:Mask.feather(hard,w,h,Mask.featherPixels(amt,w,h))};
 if(t.type==='linear'||t.type==='radial'){
  const a=Mask.feather(hard,w,h,Mask.featherPixels(.04,w,h)),b=shapesBounds(mask),bx0=b.x0*w,by0=b.y0*h,bx1=b.x1*w,by1=b.y1*h;
  if(t.type==='linear'){
   const th=(+t.angle||0)*Math.PI/180,dx=Math.cos(th),dy=Math.sin(th),c=[[bx0,by0],[bx1,by0],[bx0,by1],[bx1,by1]].map(([x,y])=>x*dx+y*dy),lo=Math.min(...c),hi=Math.max(...c),span=Math.max(1,hi-lo),width=Math.max(.03,amt);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(a[i]>0)a[i]*=smoothstep(0,width,((x+.5)*dx+(y+.5)*dy-lo)/span)}
  }else{
   const cx=(bx0+bx1)/2,cy=(by0+by1)/2,rx=Math.max(1,(bx1-bx0)/2),ry=Math.max(1,(by1-by0)/2),inner=1-Math.max(.03,amt);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(a[i]>0){const d=Math.hypot((x+.5-cx)/rx,(y+.5-cy)/ry);a[i]*=1-smoothstep(inner,1,d)}}
  }
  return {alpha:a};
 }
 if(t.type==='luminosity'){
  const a=Mask.feather(hard,w,h,Mask.featherPixels(amt*.6,w,h)),lum=lumFn(),th=clamp01(+t.luma),soft=.18,dark=t.lumaMode!=='light';
  for(let i=0;i<N;i++)if(a[i]>0){const v=smoothstep(th-soft,th+soft,lum[i]);a[i]*=dark?1-v:v}
  return {alpha:a};
 }
 if(t.type==='bleed'){
  // Wide soft ramp pushed around by fractal noise, then re-hardened: the edge wanders in and
  // out like pigment running into damp paper. The front of the run gets darker (edge map).
  const wide=Mask.feather(hard,w,h,Math.max(2,Mask.featherPixels(Math.max(.1,amt),w,h))),sp=clamp01(+t.spread),a=new Float32Array(N),sd=(seed|0)*31+5;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,v=wide[i];if(v<=0||v>=1){a[i]=v>=1?1:0;continue}
   const n=fbm(x,y,k,sd)-.5;a[i]=smoothstep(.44,.56,v+n*(.25+.9*sp))}
  const soft=Mask.gaussianish(a,w,h,Math.max(.6,1.1*k)),edge=new Float32Array(N);
  for(let i=0;i<N;i++){const v=clamp01(soft[i]);soft[i]=v;edge[i]=v>0&&v<1?Math.min(1,v*(1-v)*4.2):0}
  const e2=Mask.gaussianish(edge,w,h,Math.max(.6,2*k));for(let i=0;i<N;i++)e2[i]=clamp01(e2[i])*soft[i];
  return {alpha:soft,edge:e2};
 }
 return {alpha:Mask.feather(hard,w,h,Mask.featherPixels(amt,w,h))};
}

// ---------- compositor ----------
// doc = {layers:[bottom..top], background:{filter:'soft'|'studio:<id>', params}}
// s   = the shared Sketch Focus settings (paper, outer area, texture, splatter, seed).
function createCompositor(options){
 const opt=options||{},crop=!!opt.crop;
 let src=null,lum=null,outer=null,outerKey='';
 const analyses=new Map(),inner=new Map(),alphas=new Map(),studio=new Map();let paper=null,paperKey='';
 function reset(source){src=source;lum=null;outer=null;outerKey='';analyses.clear();inner.clear();alphas.clear();studio.clear();paper=null;paperKey=''}
 function useSource(source){if(source!==src)reset(source)}
 function getStudio(source,id,cfg){
  useSource(source);const key=studioKey(id,cfg);let r=studio.get(key);
  if(r){studio.delete(key);studio.set(key,r);return r}
  if(opt.studio==='async')return null; // caller pre-renders through missing()/putStudio()
  const F=studioAPI();if(!F)return null;
  r=F.renderImageData(source,id,cfg,{});putStudio(source,key,r);return r;
 }
 function putStudio(source,key,buf){useSource(source);studio.set(key,{width:buf.width,height:buf.height,data:buf.data});while(studio.size>10)studio.delete(studio.keys().next().value)}
 // Studio renders this doc still needs (for off-thread rendering).
 function missing(source,doc){
  useSource(source);const jobs=[],seen=new Set();
  const want=(f,params)=>{if(!isStudio(f))return;const id=studioId(f),cfg=studioCfg(id,params),key=studioKey(id,cfg);if(!studio.has(key)&&!seen.has(key)){seen.add(key);jobs.push({key,id,cfg})}};
  const bg=doc.background||{};want(bg.filter,bg.params);
  for(const L of doc.layers)if(L.visible&&!(Mask.isEmpty(L.mask)&&!L.mask.inverted))want(L.filter,L.params);
  return jobs;
 }
 function layerAlpha(L,w,h,seed){
  const key=L.id+'|'+JSON.stringify(L.mask)+'|'+JSON.stringify(L.transition)+'|'+w+'x'+h+(L.transition.type==='bleed'?'|'+seed:'');
  let a=alphas.get(key);if(a)return a;
  a=transitionAlpha(L,w,h,()=>lum||(lum=luminance(src,Math.max(1,Math.max(w,h)/450))),seed);a.box=FR_alphaBox(a.alpha,w,h);
  alphas.set(key,a);while(alphas.size>24)alphas.delete(alphas.keys().next().value);return a;
 }
 function focusInner(source,L,s,over,region){
  const st=FR.settings(Object.assign({},s,L.settings,over||{}));const dk=String(st.detail);
  let A=analyses.get(dk);if(!A){A=FR.analyze(source,st.detail);analyses.set(dk,A);while(analyses.size>3)analyses.delete(analyses.keys().next().value)}
  const key=LAYER_KEYS.map(k=>st[k]).join('|')+'|'+st.paper+(region?'|'+JSON.stringify(region):'');
  let r=inner.get(key);if(r)return r;r=FR.renderInner(source,st,A,region);inner.set(key,r);while(inner.size>12)inner.delete(inner.keys().next().value);return r;
 }
 function background(source,doc,s){
  const bg=doc.background||{};
  if(isStudio(bg.filter)){const id=studioId(bg.filter),r=getStudio(source,id,studioCfg(id,bg.params));if(r)return r}
  const k=['keepOriginal','blur','fade','desaturate','brightness','paper'].map(x=>s[x]).join('|');
  if(k!==outerKey){outer=FR.renderOuter(source,s);outerKey=k}return outer;
 }
 // over: {calm:0..1, texture, splatter} — Semantic Vision's calmer variant for faces. Returns {image, alpha(union), pending}.
 function render(source,doc,settings,over){
  useSource(source);const s=FR.settings(Object.assign({},settings,over&&{texture:over.texture!=null?over.texture:settings.texture,splatter:over.splatter!=null?over.splatter:settings.splatter}));
  const w=source.width,h=source.height,N=w*h,union=new Float32Array(N);
  const calm=over&&over.calm>0?clamp01(+over.calm):0;
  const image=FR.copyBuffer(background(source,doc,s)),o=image.data;let pending=0,colourful=false,topStyle='pencil';
  for(const L of doc.layers){
   if(!L.visible||!(L.opacity>0))continue;
   const A=layerAlpha(L,w,h,s.seed);if(!A.box)continue;
   let pix;
   if(isStudio(L.filter)){
    const id=studioId(L.filter);pix=getStudio(source,id,studioCfg(id,L.params));if(!pix){pending++;continue}
    if(calm>0){const mix=calm*.9;
     if(mix>0){const c=new Uint8ClampedArray(pix.data),sd=source.data;for(let j=0;j<c.length;j+=4)for(let q=0;q<3;q++)c[j+q]=c[j+q]+(sd[j+q]-c[j+q])*mix;pix={width:w,height:h,data:c}}}
    if(/loose|urban|watercolor|softwater|wash|mixed|colorpencil/.test(id))colourful=true;topStyle=id;
   }else{
    const region=crop?A.box:null,ls=L.settings,co=calm>0?{strength:(+ls.strength||0)*(1-calm),detail:Math.min(1,(+ls.detail||0)+(1-(+ls.detail||0))*.78*calm),contrast:(+ls.contrast||0)*(1-.44*calm)}:null;
    pix=focusInner(source,L,s,co,region);
    const st=L.settings.style;if(st==='watercolor'||st==='mixed'||st==='urban')colourful=true;topStyle=st;
   }
   const a=A.alpha,e=A.edge,op=clamp01(L.opacity),p=pix.data,b=A.box,dark=e?.32*(.4+.6*clamp01(+L.transition.spread)):0;
   for(let y=b.y0;y<=b.y1;y++)for(let x=b.x0;x<=b.x1;x++){const i=y*w+x,t=a[i]*op;if(!(t>0))continue;const j=i*4,f=e?1-dark*e[i]:1;
    o[j]=o[j]+(p[j]*f-o[j])*t;o[j+1]=o[j+1]+(p[j+1]*f-o[j+1])*t;o[j+2]=o[j+2]+(p[j+2]*f-o[j+2])*t;if(t>union[i])union[i]=t}
  }
  for(let j=3;j<o.length;j+=4)o[j]=255;
  FR.applySplatter(image,source,union,Object.assign({},s,{style:colourful?'watercolor':topStyle}));
  if(s.texture>0){if(paperKey!==String(s.seed)+w){paper=FR.paperMap(w,h,s.seed|0);paperKey=String(s.seed)+w}FR.applyTexture(image,s.texture,paper)}
  return {image,alpha:union,pending};
 }
 return {render,missing,putStudio,reset:()=>reset(null)};
}
function FR_alphaBox(alpha,w,h){let x0=w,y0=h,x1=-1,y1=-1;for(let y=0;y<h;y++){const row=y*w;for(let x=0;x<w;x++)if(alpha[row+x]>0){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}}return x1<0?null:{x0,y0,x1,y1}}

// A one-layer doc that renders like the classic single-mask Sketch Focus.
function fromClassic(mask,s){
 const st=FR.settings(s),L=createLayer({name:'Vùng 1',mask,filter:'focus:'+st.style,settings:st,transition:{type:'feather',amount:st.feather}});
 return {layers:[L],background:{filter:'soft',params:{}}};
}

const api={TRANSITIONS,TRANSITION_DEFAULTS,COLORS,LAYER_KEYS,createLayer,cloneLayer,colorOf,isStudio,studioId,filterList,filterLabel,studioCfg,transitionAlpha,shapesBounds,createCompositor,fromClassic,studio:null};
return api;
});
