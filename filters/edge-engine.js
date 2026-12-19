/* T17 edge engine: multi-scale difference-of-Gaussians contours, edge hierarchy,
   hysteresis cleanup and a structure-tensor flow field for stroke direction. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array,Uint8ClampedArray=G.Uint8ClampedArray,Int32Array=G.Int32Array; // local aliases: fast in workers and Node vm
const E=G.T17Engine;const {gaussian,sobel,percentile,clamp01,smoothstep,hysteresis,dilate,erode}=E;

/* Dark-side DoG response (>0 where a pixel is darker than its surroundings at scale sigma). */
function dogResponse(A,w,h,sigma){
  const g1=gaussian(A,w,h,sigma),g2=gaussian(A,w,h,sigma*1.6),out=new Float32Array(A.length);
  for(let i=0;i<A.length;i++){const d=g2[i]-g1[i];out[i]=d>0?d:0}
  /* Normalise by a robust global maximum, then compress (sqrt) so that contours in low-contrast
     areas (a face against a light wall, a building against the sky) survive next to very strong ones. */
  const p=Math.max(.012,percentile(out,.985,true));
  for(let i=0;i<out.length;i++)out[i]=Math.sqrt(clamp01(out[i]/p));
  return out;
}
function gradMag(A,w,h){
  const {gx,gy}=sobel(A,w,h),m=new Float32Array(A.length);
  for(let i=0;i<A.length;i++)m[i]=Math.hypot(gx[i],gy[i]);
  const p=Math.max(.01,percentile(m,.97));for(let i=0;i<m.length;i++)m[i]=Math.sqrt(clamp01(m[i]/p));return m;
}
/* Edge hierarchy. A = abstracted tone (0..1, light=1), L = detailed tone.
   Returns {major, minor, line}: major contours (thick, from coarse scale and strong gradients),
   minor contours (thin, fine scale) and their combination after small-fragment cleanup. */
function hierarchy(A,L,w,h,u,o){
  const detail=o.detail,coarseS=Math.max(1.1,(1.6+1.8*(o.weight||.5))*u),fineS=Math.max(.75,(.55+.5*(1-detail))*u);
  const dC=dogResponse(A,w,h,coarseS),dF=dogResponse(L,w,h,fineS),gm=E.maxFilter(gradMag(A,w,h),w,h,Math.max(1,coarseS)); // gradient peak sits beside the dark-side DoG peak
  const N=A.length,major=new Float32Array(N),minor=new Float32Array(N);
  const tM=o.majorThreshold==null?.3:o.majorThreshold,tm=(o.minorThreshold==null?.2:o.minorThreshold)+(1-detail)*.26;
  for(let i=0;i<N;i++){
    major[i]=smoothstep(tM,tM+.35,dC[i])*smoothstep(.12,.4,gm[i]);
    minor[i]=smoothstep(tm,tm+.3,dF[i]);
  }
  /* Cleanup: keep strokes that connect to a strong seed and are long enough. */
  const weak=new Uint8Array(N),strong=new Uint8Array(N);
  for(let i=0;i<N;i++){const v=Math.max(major[i],minor[i]*.8);weak[i]=v>.08?1:0;strong[i]=v>.4?1:0}
  const minArea=Math.round((o.minArea==null?30:o.minArea)*(1.2-detail)*u*u)+3;
  let keep=hysteresis(weak,strong,w,h,minArea);
  if(o.close){keep=erode(dilate(keep,w,h,Math.max(1,Math.round(.8*u))),w,h,Math.max(1,Math.round(.8*u)))}
  const soft=gaussian(Float32Array.from(keep),w,h,.6*u),line=new Float32Array(N);
  const wm=o.minorWeight==null?.65:o.minorWeight;
  for(let i=0;i<N;i++){const k=clamp01(soft[i]*1.6);major[i]*=k;minor[i]*=k;line[i]=Math.max(major[i],minor[i]*wm)}
  return {major,minor,line,keep};
}
/* Ridge thinning: keep only the crest of a line field (non-maximum suppression across the line),
   giving fine-liner strokes about one unit wide regardless of the blur scale that found them. */
function ridge(F,w,h,u){
  const {gx,gy}=sobel(F,w,h),out=new Float32Array(F.length);
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x,v=F[i];if(v<.05)continue;
    let nx=gx[i],ny=gy[i];const l=Math.hypot(nx,ny);if(l<1e-6){out[i]=v;continue}nx/=l;ny/=l;
    const a=E.sample(F,w,h,x+nx,y+ny),b=E.sample(F,w,h,x-nx,y-ny);if(v>=a&&v>=b)out[i]=v}
  const g=gaussian(out,w,h,Math.max(.5,.45*u));for(let i=0;i<g.length;i++)g[i]=clamp01(g[i]*(1.6+.4/u));
  return g;
}
/* Edge tangent flow. Blends the image's own contour direction (where coherent)
   with a preferred hand-hatching angle elsewhere. Returns unit vectors tx,ty and coherence. */
function flow(A,w,h,u,o){
  const sm=gaussian(A,w,h,1.2*u),{gx,gy}=sobel(sm,w,h),N=A.length;
  const jxx=new Float32Array(N),jxy=new Float32Array(N),jyy=new Float32Array(N);
  for(let i=0;i<N;i++){jxx[i]=gx[i]*gx[i];jxy[i]=gx[i]*gy[i];jyy[i]=gy[i]*gy[i]}
  const s=(o.smooth||4)*u,Jxx=gaussian(jxx,w,h,s),Jxy=gaussian(jxy,w,h,s),Jyy=gaussian(jyy,w,h,s);
  const tx=new Float32Array(N),ty=new Float32Array(N),coh=new Float32Array(N);
  const base=(o.angle==null?-55:o.angle)*Math.PI/180,bc=Math.cos(2*base),bs=Math.sin(2*base),follow=o.follow==null?.8:o.follow;
  const eAvg=Math.max(1e-7,percentile(Jxx,.9)+percentile(Jyy,.9));
  for(let i=0;i<N;i++){
    const a=Jxx[i],b=Jxy[i],c=Jyy[i],tr=a+c,df=Math.sqrt((a-c)*(a-c)+4*b*b);
    const ch=tr>1e-9?df/tr:0,strength=clamp01(tr/eAvg);coh[i]=ch;
    // gradient angle doubled = atan2(2b, a-c); tangent is perpendicular -> add PI in doubled space
    let vx=-(a-c),vy=-2*b;const len=Math.hypot(vx,vy)||1;vx/=len;vy/=len;
    const wgt=follow*smoothstep(.15,.6,ch)*smoothstep(.02,.25,strength);
    const mx=vx*wgt+bc*(1-wgt),my=vy*wgt+bs*(1-wgt),ang=.5*Math.atan2(my,mx);
    tx[i]=Math.cos(ang);ty[i]=Math.sin(ang);
  }
  return {tx,ty,coh};
}
Object.assign(E,{dogResponse,gradMag,hierarchy,flow,ridge});
})(typeof globalThis!=='undefined'?globalThis:this);
