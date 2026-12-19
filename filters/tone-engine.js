/* T17 tone engine: edge-preserving abstraction, tone mapping and tonal bands.
   Guided filter after He, Sun & Tang (2010), implemented from the published equations. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array,Uint8ClampedArray=G.Uint8ClampedArray,Int32Array=G.Int32Array; // local aliases: fast in workers and Node vm
const E=G.T17Engine;const {box,gaussian,percentile,clamp01,smoothstep}=E;

/* Guided filter with grey guide I. Smooths p while keeping I's edges. */
function guided(I,p,w,h,r,eps){
  const N=I.length,mI=box(I,w,h,r),mP=p===I?mI:box(p,w,h,r),tmp=new Float32Array(N);
  for(let i=0;i<N;i++)tmp[i]=I[i]*p[i];const mIP=box(tmp,w,h,r);
  let mII=mIP;if(p!==I){for(let i=0;i<N;i++)tmp[i]=I[i]*I[i];mII=box(tmp,w,h,r)}
  const a=new Float32Array(N),b=new Float32Array(N);
  for(let i=0;i<N;i++){const v=mII[i]-mI[i]*mI[i],c=mIP[i]-mI[i]*mP[i];a[i]=c/(v+eps);b[i]=mP[i]-a[i]*mI[i]}
  const mA=box(a,w,h,r),mB=box(b,w,h,r),q=new Float32Array(N);
  for(let i=0;i<N;i++)q[i]=mA[i]*I[i]+mB[i];
  return q;
}
/* Iterated self-guided smoothing: flattens texture and noise, keeps big light/dark shapes. */
function abstractTone(L,w,h,u,simplify){
  const r=Math.max(1,Math.round((1.5+7*simplify)*u)),eps=.0008+.018*simplify*simplify;
  let A=guided(L,L,w,h,r,eps);
  if(simplify>.35)A=guided(A,A,w,h,Math.max(1,Math.round(r*.6)),eps*.7);
  return A;
}
/* Robust auto-levels + S-curve contrast; returns new array in 0..1. */
function toneMap(L,contrast,lo,hi){
  const a=percentile(L,lo==null?.005:lo),b=percentile(L,hi==null?.995:hi),d=Math.max(.08,b-a);
  const k=1+contrast*3.2,out=new Float32Array(L.length),s0=1/(1+Math.exp(k*.5)),s1=1/(1+Math.exp(-k*.5));
  /* Key adaptation: drawings are high-key. A dark photo (night, back-light) is lifted so its
     median sits near a light mid-tone instead of turning the whole sheet into a dark mass. */
  const med=clamp01((percentile(L,.5)-a)/d),g=Math.min(1.25,Math.max(.42,Math.log(.6)/Math.log(Math.min(.97,Math.max(.03,med)))));
  for(let i=0;i<L.length;i++){const v=Math.pow(clamp01((L[i]-a)/d),g);out[i]=((1/(1+Math.exp(-k*(v-.5))))-s0)/(s1-s0)}
  return out;
}
/* Darkness (0 = paper, 1 = darkest) with a highlight cut so whites stay clean paper,
   and a gamma that controls how deep shadows go. */
function darkness(T,highlight,depth){
  const out=new Float32Array(T.length),g=1.35-.75*depth,cut=highlight;
  for(let i=0;i<T.length;i++){const d=clamp01((1-T[i]-cut)/(1-cut));out[i]=Math.pow(d,g)}
  return out;
}
/* Soft tonal bands (adaptive posterisation) with smooth transitions. */
function bands(T,levels,softness){
  const out=new Float32Array(T.length),n=Math.max(2,levels)-1,s=Math.max(.02,softness)*.5;
  for(let i=0;i<T.length;i++){const v=T[i]*n,b=Math.floor(v),f=v-b;out[i]=(b+smoothstep(.5-s,.5+s,f))/n}
  return out;
}
/* Mix a field with its broad blur: groups values into bigger tonal masses. */
function mass(D,w,h,u,radius,amount){
  if(amount<=0)return D;const B=gaussian(D,w,h,radius*u),out=new Float32Array(D.length);
  for(let i=0;i<D.length;i++)out[i]=D[i]+(B[i]-D[i])*amount;return out;
}
Object.assign(E,{guided,abstractTone,toneMap,darkness,bands,mass});
})(typeof globalThis!=='undefined'?globalThis:this);
