/* T17 stroke engine: turns line fields into hand-drawn strokes (pressure, wobble, breaks)
   and builds hatching layers and directional stroke textures. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array,Uint8ClampedArray=G.Uint8ClampedArray,Int32Array=G.Int32Array; // local aliases: fast in workers and Node vm
const E=G.T17Engine;const {noiseField,warp,clamp01,smoothstep,hash1,hash2,lic,normalize,valueNoise}=E;

/* Hand-drawn treatment of a line field (0..1):
   - wobble: lines are re-sampled through a smooth displacement field (no ruler-straight edges)
   - pressure: slow variation of darkness/weight along the drawing
   - breaks: occasional lifts of the pen, more with roughness */
function handLine(line,w,h,u,o){
  const rough=o.roughness||0,seed=o.seed||1,N=line.length;
  let L=line;
  if(rough>.02){
    const dx=noiseField(w,h,u,22,2,seed+11),dy=noiseField(w,h,u,22,2,seed+23);
    L=warp(line,w,h,dx,dy,(.6+2.4*rough)*u);
  }
  const pr=noiseField(w,h,u,55,2,seed+37),gap=noiseField(w,h,u,9+8*rough,2,seed+51),out=new Float32Array(N);
  const gapT=rough*.36,minP=1-(o.pressure==null?.45:o.pressure);
  for(let i=0;i<N;i++){
    const p=minP+(1-minP)*smoothstep(.2,.8,pr[i]);
    const b=gapT>0?smoothstep(gapT-.06,gapT+.06,gap[i]):1;
    out[i]=clamp01(L[i]*p*(.25+.75*b)*(o.gain||1));
  }
  return out;
}

/* One layer of straight-ish hatching. Returns coverage 0..1 where `gate` (0..1) allows it.
   Each line has its own offset, length segments, gaps, taper and weight, so the result
   reads as individual strokes rather than a ruled pattern. */
function hatchLayer(w,h,u,o){
  const ang=o.angle*Math.PI/180,c=Math.cos(ang),s=Math.sin(ang),sp=Math.max(2.2,o.spacing),seed=o.seed||1;
  const gate=o.gate,dark=o.dark,thick=o.thickness,wob=(o.wobble==null?.8:o.wobble)*sp*.45;
  const segBase=sp*(o.segment||9),gapP=o.gaps==null?.14:o.gaps,out=new Float32Array(w*h),inv=1/(u*30);
  const thr=o.threshold==null?0:o.threshold,soft=o.soft==null?.06:o.soft;
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    let g=gate?gate[i]:1;if(g<=.001&&thr<=0)continue;
    const uu=x*c+y*s+(valueNoise(x*inv,y*inv,seed)-.5)*2*wob,vv=-x*s+y*c;
    const idx=Math.floor(uu/sp),f=uu/sp-idx,lr=hash1(idx,seed+3);
    const segLen=segBase*(.6+.8*lr),vo=vv+lr*segLen*7.3,si=Math.floor(vo/segLen),t=vo/segLen-si,sr=hash2(idx,si,seed+5);
    if(sr<gapP)continue;
    if(thr>0){const d=dark?dark[i]:1,j=(hash2(idx,si,seed+9)-.5)*.12;g*=smoothstep(thr-soft,thr+soft,d+j);if(g<=.001)continue}
    const taper=smoothstep(0,.14,t)*smoothstep(1,.86,t);
    const center=.5+(sr-.5)*.25,dist=Math.abs(f-center)*sp;
    const dk=dark?dark[i]:1,hw=thick*(.45+.75*dk)*(.65+.35*taper)*(.8+.4*hash2(si,idx,seed+7));
    const cov=clamp01(hw-dist+.5)*(.55+.45*taper)*(.75+.25*sr);
    out[i]=cov*g;
  }
  return out;
}

/* Directional stroke texture (graphite / charcoal / brush streaks) along a flow field.
   Sparse dots smeared by LIC give short visible strokes; dense noise gives smooth grain. */
function streaks(w,h,u,fl,o){
  const N=w*h,seed=o.seed||1,dens=o.density==null?.5:o.density,src=new Float32Array(N),cell=Math.max(1,u*(o.cell||1));
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    const r=hash2(Math.floor(x/cell),Math.floor(y/cell),seed);src[i]=r<dens?1:0;
  }
  return normalize(lic(src,w,h,fl.tx,fl.ty,(o.length||10)*u,Math.max(1,u*.8)),.02,.98);
}
/* Constant-direction flow field (for straight hatching / brush texture). */
function constFlow(w,h,deg){
  const N=w*h,a=deg*Math.PI/180,tx=new Float32Array(N).fill(Math.cos(a)),ty=new Float32Array(N).fill(Math.sin(a));return {tx,ty};
}
/* Combine coverages like layered ink: 1 - Π(1 - c). */
function stack(layers,N){
  const out=new Float32Array(N).fill(1);
  for(const l of layers){if(!l)continue;const a=l.a,k=l.k==null?1:l.k;for(let i=0;i<N;i++)out[i]*=1-clamp01(a[i]*k)}
  for(let i=0;i<N;i++)out[i]=1-out[i];return out;
}
Object.assign(E,{handLine,hatchLayer,streaks,constFlow,stack});
})(typeof globalThis!=='undefined'?globalThis:this);
