/* T17 Semantic Vision — turns recognition results into masks and region-aware rendering.
   Face: the face is rendered a second time with a calmer stroke setup and blended in through a
   feathered face-shaped mask (landmark oval when available, ellipse from the box otherwise), so eyes,
   nose and mouth are not buried under hatching/splatter. Text: Preserve (original pixels, filter skipped),
   Stylize (style kept, letters re-inked for legibility) or Hide (covered with a blur of the surroundings;
   this is NOT inpainting / background reconstruction). Works in the browser and in Node (tests). */
(function(root,factory){const M=typeof module==='object'&&module.exports?require('../focus-mask.js'):root.T17FocusMask;const S=typeof module==='object'&&module.exports?require('./semantic-scene.js'):root.T17Semantic;
 const api=factory(M,S);if(typeof module==='object'&&module.exports)module.exports=api;else root.T17SemanticApply=api})(typeof self!=='undefined'?self:this,function(Mask,Scene){
'use strict';
const clamp01=v=>v<0?0:v>1?1:v;
const DEFAULTS={enabled:true,faceFeather:.5,textFeather:.25,faceCalm:.7};

function active(scene,kind,mode){return scene?scene.objects.filter(o=>o.protect&&o.protect.enabled&&o.protect.amount>0&&(kind?o.kind===kind||(o.kind==='group'&&o.members&&o.members.some(m=>m.kind===kind)):true)&&(!mode||o.protect.mode===mode)):[]}
function hasWork(scene,settings){return !!(settings&&settings.enabled!==false&&scene&&active(scene).length)}
// Weighted mask: each object contributes its own protect.amount (max over overlapping objects).
function maskOf(objs,w,h,featherPx,shapeFn){
 const a=new Float32Array(w*h);
 for(const o of objs){const one=Mask.rasterize({shapes:(shapeFn||Scene.shapesOf)(o),inverted:false},w,h),k=clamp01(o.protect.amount);for(let i=0;i<a.length;i++){const v=one[i]*k;if(v>a[i])a[i]=v}}
 return featherPx>.5?Mask.feather(a,w,h,featherPx):a;
}
function featureShapes(o){const f=o.features;if(!f)return [];return Object.values(f).filter(p=>p&&p.length>=3).map(points=>({type:'polygon',points}))}
function boxSize(objs,w,h){if(!objs.length)return 0;const v=objs.map(o=>Math.min(o.bbox.w*w,o.bbox.h*h)).sort((a,b)=>a-b);return v[v.length>>1]}

// Calmer variant of the active style for face regions: fewer, finer strokes, no splatter.
function calmConfig(cfg,amount){
 const a=clamp01(amount==null?.7:amount),c=Object.assign({},cfg),m=(k,f)=>{if(typeof c[k]==='number')c[k]=clamp01(c[k]*f)};
 m('density',1-.55*a);m('roughness',1-.6*a);m('grain',1-.5*a);m('splatter',1-a);m('simplify',1-.4*a);m('edge',1-.25*a);
 if(typeof c.detail==='number')c.detail=clamp01(c.detail+(1-c.detail)*.35*a);
 return c;
}
function blurRGB(src,w,h,r){const n=w*h,out=new Uint8ClampedArray(src.length),ch=new Float32Array(n);
 for(let k=0;k<3;k++){for(let i=0;i<n;i++)ch[i]=src[i*4+k];let b=Mask.boxBlur(ch,w,h,r);b=Mask.boxBlur(b,w,h,r);for(let i=0;i<n;i++)out[i*4+k]=b[i]}
 for(let i=0;i<n;i++)out[i*4+3]=src[i*4+3];return out}

// styled/calm/original: Uint8ClampedArray RGBA of the same w*h. calm may be null (no faces).
function composite({styled,calm,original,w,h,scene,settings}){
 const st=Object.assign({},DEFAULTS,settings||{}),out=new Uint8ClampedArray(styled);
 const dim=Math.max(w,h),faces=active(scene,'face','face'),pres=active(scene,null,'preserve'),styl=active(scene,null,'stylize'),hide=active(scene,null,'hide');
 const info={faces:faces.length,preserve:pres.length,stylize:styl.length,hide:hide.length};
 if(faces.length&&calm){
  const fs=boxSize(faces,w,h),fa=maskOf(faces,w,h,Math.max(2,fs*.12*st.faceFeather*2)),fe=maskOf(faces,w,h,Math.max(1.5,fs*.04),featureShapes);
  for(let i=0,p=0;i<fa.length;i++,p+=4){const a=Math.max(fa[i],fe[i]);if(a<=0)continue;for(let k=0;k<3;k++)out[p+k]=out[p+k]+(calm[p+k]-out[p+k])*a}
 }
 const tf=o=>Math.max(1,boxSize(o,w,h)*.35*st.textFeather*2+dim*.0015);
 if(styl.length){const a=maskOf(styl,w,h,tf(styl));
  for(let i=0,p=0;i<a.length;i++,p+=4){if(a[i]<=0)continue;const L=(original[p]*.299+original[p+1]*.587+original[p+2]*.114)/255,dark=clamp01((.6-L)/.28)*a[i];
   for(let k=0;k<3;k++)out[p+k]=out[p+k]*(1-.88*dark)+original[p+k]*.12*dark}}
 if(pres.length){const a=maskOf(pres,w,h,tf(pres));for(let i=0,p=0;i<a.length;i++,p+=4){const v=a[i];if(v<=0)continue;for(let k=0;k<3;k++)out[p+k]=out[p+k]+(original[p+k]-out[p+k])*v}}
 if(hide.length){const r=Math.max(4,Math.round(boxSize(hide,w,h)*.9)),bl=blurRGB(styled,w,h,r),a=maskOf(hide,w,h,tf(hide));
  for(let i=0,p=0;i<a.length;i++,p+=4){const v=a[i];if(v<=0)continue;for(let k=0;k<3;k++)out[p+k]=out[p+k]+(bl[p+k]-out[p+k])*v}}
 return {data:out,info};
}

// Binary/soft mask image (white = region) for "Convert to Mask" export and layers.
function maskImage(objs,w,h,featherPx){const a=maskOf(objs.map(o=>Object.assign({},o,{protect:{enabled:true,amount:1}})),w,h,featherPx||0),d=new Uint8ClampedArray(w*h*4);
 for(let i=0,p=0;i<a.length;i++,p+=4){const v=Math.round(a[i]*255);d[p]=d[p+1]=d[p+2]=v;d[p+3]=255}return d}
// Layer with only the region pixels of `src` (transparent elsewhere), e.g. a separate text layer.
function layerImage(objs,src,w,h,featherPx){const a=maskOf(objs.map(o=>Object.assign({},o,{protect:{enabled:true,amount:1}})),w,h,featherPx||0),d=new Uint8ClampedArray(src);
 for(let i=0;i<a.length;i++)d[i*4+3]=Math.round(src[i*4+3]*a[i]);return d}

return {DEFAULTS,hasWork,active,calmConfig,composite,maskImage,layerImage,maskOf,featureShapes};
});
