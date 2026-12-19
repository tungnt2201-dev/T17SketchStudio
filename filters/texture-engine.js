/* T17 texture engine: paper tooth, fibres, watercolour paper, graphite grain, splatter. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array,Uint8ClampedArray=G.Uint8ClampedArray,Int32Array=G.Int32Array; // local aliases: fast in workers and Node vm
const E=G.T17Engine;const {noiseField,hash2,clamp01,smoothstep}=E;

/* Paper height field in 0..1 (1 = peak of the tooth). kind: 'drawing' | 'cold' (watercolour) | 'smooth' */
function paper(w,h,u,kind,seed){
  seed=seed||1;const N=w*h,out=new Float32Array(N);
  const fine=noiseField(w,h,u,kind==='cold'?2.6:1.3,2,seed+201);
  const mid=noiseField(w,h,u,kind==='cold'?9:5,2,seed+211);
  const fib=noiseField(w,h,u,14,1,seed+223);
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    let v;
    if(kind==='cold'){v=.55*fine[i]+.45*mid[i];v=smoothstep(.2,.8,v)}
    else if(kind==='smooth'){v=.5+.25*(fine[i]-.5)+.15*(mid[i]-.5)}
    else{
      // drawing paper: fine tooth + faint elongated fibres
      const fx=Math.abs(Math.sin((x*.08+fib[i]*9)/u))*.15;
      v=.62*fine[i]+.28*mid[i]+fx;
    }
    out[i]=clamp01(v);
  }
  return out;
}
/* Ink splatter / dry-brush flecks: sparse small round marks. Returns coverage. */
function splatter(w,h,u,amount,seed,mask){
  const N=w*h,out=new Float32Array(N);if(amount<=0)return out;
  const count=Math.round(amount*45*(w*h)/(1e6*u*u)+amount*6);
  for(let k=0;k<count;k++){
    const cx=hash2(k,1,seed)*w,cy=hash2(k,2,seed)*h;
    if(mask&&mask[(cy|0)*w+(cx|0)]<.15)continue;
    const big=hash2(k,3,seed),r=(big>.93?2.2+big*3:.5+big*1.3)*u;
    const sat=1+Math.round(big*4);
    for(let s=0;s<sat;s++){
      const ox=s?(hash2(k,10+s,seed)-.5)*r*7:0,oy=s?(hash2(k,20+s,seed)-.5)*r*7:0,rr=s?r*(.25+.35*hash2(k,30+s,seed)):r;
      const x0=Math.max(0,Math.floor(cx+ox-rr-1)),x1=Math.min(w-1,Math.ceil(cx+ox+rr+1)),y0=Math.max(0,Math.floor(cy+oy-rr-1)),y1=Math.min(h-1,Math.ceil(cy+oy+rr+1));
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const d=Math.hypot(x-cx-ox,y-cy-oy);const c=clamp01(rr-d+.5);const i=y*w+x;if(c>out[i])out[i]=c}
    }
  }
  return out;
}
/* Organic border mask (1 inside, fading to 0 near the image edge) — used to leave
   unpainted paper around washes, as urban sketchers do. */
function vignetteMask(w,h,u,amount,seed){
  const N=w*h,out=new Float32Array(N),n=noiseField(w,h,u,140,3,seed+301);
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    // elliptical distance (no rectangular frame) perturbed by large soft noise
    const dx=(x/(w-1)-.5)*2,dy=(y/(h-1)-.5)*2,d=1-Math.sqrt(dx*dx*.8+dy*dy*.8);
    out[i]=smoothstep(.0,.2+.35*amount,d+(n[i]-.5)*.9*amount);
  }
  return out;
}
Object.assign(E,{paper,splatter,vignetteMask});
})(typeof globalThis!=='undefined'?globalThis:this);
