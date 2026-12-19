/* T17 composite engine: ink/graphite on paper, and a transparent pigment model for washes.
   Pigment density modulation follows the idea in Bousseau et al. 2006 ("Interactive watercolor
   rendering with temporal coherence and abstraction"), implemented independently. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array,Uint8ClampedArray=G.Uint8ClampedArray,Int32Array=G.Int32Array; // local aliases: fast in workers and Node vm
const E=G.T17Engine;const {clamp01,clamp255}=E;

/* Paper colour with a subtle shade in the valleys of its tooth. */
function paperRGB(paper,P,amount,i){const k=P?1-amount*.09*(1-P[i]):1;return [paper[0]*k,paper[1]*k,paper[2]*k]}

/* Monochrome medium: coverage 0..1 of `ink` over `paper`. */
function mono(w,h,cov,ink,paper,P,ptAmount){
  const N=w*h,out=new Uint8ClampedArray(N*4);
  for(let i=0,k=0;i<N;i++,k+=4){const c=clamp01(cov[i]),pr=paperRGB(paper,P,ptAmount,i);
    out[k]=pr[0]+(ink[0]-pr[0])*c;out[k+1]=pr[1]+(ink[1]-pr[1])*c;out[k+2]=pr[2]+(ink[2]-pr[2])*c;out[k+3]=255}
  return out;
}
/* Transparent pigment: colour (0..1 transmittance) with density d (1 = as is, >1 darker/more pigment,
   <1 lighter). Classic C' = C - (C - C^2)(d - 1). */
function pigment(c,d){const v=c-(c-c*c)*(d-1);return v<0?0:v>1?1:v}

/* Layer RGB washes (0..1 fields) over paper by multiplication, then ink coverage on top. */
function wash(w,h,R,Gr,B,paper,P,ptAmount,lineCov,ink){
  const N=w*h,out=new Uint8ClampedArray(N*4);
  for(let i=0,k=0;i<N;i++,k+=4){const pr=paperRGB(paper,P,ptAmount,i);
    let r=pr[0]*R[i],g=pr[1]*Gr[i],b=pr[2]*B[i];
    if(lineCov){const c=clamp01(lineCov[i]);r+=(ink[0]-r)*c;g+=(ink[1]-g)*c;b+=(ink[2]-b)*c}
    out[k]=clamp255(r);out[k+1]=clamp255(g);out[k+2]=clamp255(b);out[k+3]=255}
  return out;
}
Object.assign(E,{mono,pigment,wash,paperRGB});
})(typeof globalThis!=='undefined'?globalThis:this);
