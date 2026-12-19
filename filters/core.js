/* T17 Sketch Studio — filter core: math, blur, noise and field helpers.
   Original implementation. Runs in a window, a Web Worker or Node (vm) — no DOM access here. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array,Uint8ClampedArray=G.Uint8ClampedArray,Int32Array=G.Int32Array; // local aliases: fast in workers and Node vm
const E=G.T17Engine=G.T17Engine||{};

const clamp01=v=>v<0?0:v>1?1:v;
const clamp255=v=>v<0?0:v>255?255:v;
const lerp=(a,b,t)=>a+(b-a)*t;
function smoothstep(e0,e1,x){const t=clamp01((x-e0)/(e1-e0||1e-6));return t*t*(3-2*t)}

/* ---------- integer hash & value noise (deterministic, resolution independent) ---------- */
function hash2(x,y,s){
  let h=Math.imul(x|0,374761393)^Math.imul(y|0,668265263)^Math.imul((s|0)+1013,1442695041);
  h=Math.imul(h^(h>>>13),1274126177);h^=h>>>16;
  return (h>>>0)/4294967296;
}
function hash1(x,s){return hash2(x,(s|0)*31+7,s)}
function valueNoise(x,y,s){
  const xi=Math.floor(x),yi=Math.floor(y);let xf=x-xi,yf=y-yi;
  xf=xf*xf*(3-2*xf);yf=yf*yf*(3-2*yf);
  const a=hash2(xi,yi,s),b=hash2(xi+1,yi,s),c=hash2(xi,yi+1,s),d=hash2(xi+1,yi+1,s);
  return a+(b-a)*xf+(c-a)*yf+(a-b-c+d)*xf*yf;
}
/* fbm in [0,1], mean ~0.5. `scale` = feature size in "units" (1 unit = image long side / 1000). */
function noiseField(w,h,u,scale,octaves,seed){
  const px=u*scale/Math.pow(2.03,octaves-1),k=Math.floor(px/3);
  if(k>=2&&w>k*4&&h>k*4){ // smooth enough: compute on a grid k times coarser, then interpolate
    const w2=Math.ceil(w/k)+1,h2=Math.ceil(h/k)+1,small=noiseField(w2,h2,u/k,scale,octaves,seed),out=new Float32Array(w*h),ik=1/k;
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++)out[i]=sample(small,w2,h2,x*ik,y*ik);
    return out;
  }
  const out=new Float32Array(w*h),inv=1/(u*scale);let norm=0;
  for(let o=0;o<octaves;o++)norm+=Math.pow(.5,o);
  for(let y=0;y<h;y++){for(let x=0;x<w;x++){
    let sum=0,amp=1,f=1;
    for(let o=0;o<octaves;o++){sum+=amp*valueNoise(x*inv*f,y*inv*f,seed+o*101);amp*=.5;f*=2.03}
    out[y*w+x]=sum/norm;
  }}
  return out;
}

/* ---------- blurs ---------- */
function boxH(src,dst,w,h,r){
  const n=2*r+1,inv=1/n;
  for(let y=0;y<h;y++){const row=y*w;let s=0;
    for(let k=-r;k<=r;k++)s+=src[row+(k<0?0:k>=w?w-1:k)];
    for(let x=0;x<w;x++){dst[row+x]=s*inv;const add=x+r+1,sub=x-r;s+=src[row+(add>=w?w-1:add)]-src[row+(sub<0?0:sub)]}
  }
}
function boxV(src,dst,w,h,r){
  // row-major running sums: cache friendly (a column walk is ~4x slower on large images)
  const inv=1/(2*r+1),sums=new Float64Array(w);
  for(let k=-r;k<=r;k++){const row=(k<0?0:k>=h?h-1:k)*w;for(let x=0;x<w;x++)sums[x]+=src[row+x]}
  for(let y=0;y<h;y++){const o=y*w,add=y+r+1,sub=y-r,ra=(add>=h?h-1:add)*w,rs=(sub<0?0:sub)*w;
    for(let x=0;x<w;x++){dst[o+x]=sums[x]*inv;sums[x]+=src[ra+x]-src[rs+x]}}
}
function box(a,w,h,r){
  r=Math.round(r);const out=new Float32Array(a.length);
  if(r<1){out.set(a);return out}
  const t=new Float32Array(a.length);boxH(a,t,w,h,r);boxV(t,out,w,h,r);return out;
}
/* Gaussian approximated by three box passes. */
/* Exact separable Gaussian for small sigma (box approximation degenerates there). */
function gaussSmall(a,w,h,sigma){
  const r=Math.max(1,Math.ceil(sigma*3)),k=new Float32Array(2*r+1);let s=0;
  for(let i=-r;i<=r;i++){k[i+r]=Math.exp(-i*i/(2*sigma*sigma));s+=k[i+r]}for(let i=0;i<k.length;i++)k[i]/=s;
  const t=new Float32Array(a.length),out=new Float32Array(a.length);
  for(let y=0;y<h;y++){const row=y*w;for(let x=0;x<w;x++){let v=0;for(let j=-r;j<=r;j++){const xx=x+j<0?0:x+j>=w?w-1:x+j;v+=a[row+xx]*k[j+r]}t[row+x]=v}}
  for(let y=0;y<h;y++)for(let j=-r;j<=r;j++){const yy=(y+j<0?0:y+j>=h?h-1:y+j)*w,kk=k[j+r],row=y*w;for(let x=0;x<w;x++)out[row+x]+=t[yy+x]*kk}
  return out;
}
function gaussian(a,w,h,sigma){
  if(sigma>0.2&&sigma<2.2)return gaussSmall(a,w,h,sigma);
  const out=new Float32Array(a.length);
  if(!(sigma>0.2)){out.set(a);return out}
  const n=3,wIdeal=Math.sqrt(12*sigma*sigma/n+1);let wl=Math.floor(wIdeal);if(wl%2===0)wl--;
  const m=Math.round((12*sigma*sigma-n*wl*wl-4*n*wl-3*n)/(-4*wl-4));
  const t=new Float32Array(a.length);let cur=a;
  for(let i=0;i<n;i++){const r=((i<m?wl:wl+2)-1)>>1;if(r<1)continue;boxH(cur,t,w,h,r);boxV(t,out,w,h,r);cur=out}
  if(cur===a)out.set(a);
  return out;
}

/* ---------- gradients & sampling ---------- */
function sobel(a,w,h){
  const gx=new Float32Array(a.length),gy=new Float32Array(a.length);
  for(let y=0;y<h;y++){const ym=y>0?y-1:0,yp=y<h-1?y+1:h-1;
    for(let x=0;x<w;x++){const xm=x>0?x-1:0,xp=x<w-1?x+1:w-1;
      const tl=a[ym*w+xm],t=a[ym*w+x],tr=a[ym*w+xp],l=a[y*w+xm],r=a[y*w+xp],bl=a[yp*w+xm],b=a[yp*w+x],br=a[yp*w+xp];
      gx[y*w+x]=(tr+2*r+br-tl-2*l-bl)*.125;gy[y*w+x]=(bl+2*b+br-tl-2*t-tr)*.125;
    }}
  return {gx,gy};
}
function sample(a,w,h,x,y){
  if(x<0)x=0;else if(x>w-1.001)x=w-1.001;if(y<0)y=0;else if(y>h-1.001)y=h-1.001;
  const xi=x|0,yi=y|0,xf=x-xi,yf=y-yi,i=yi*w+xi;
  const p=a[i],q=a[i+1<a.length?i+1:i],r=a[i+w<a.length?i+w:i],s=a[i+w+1<a.length?i+w+1:i];
  return p+(q-p)*xf+(r-p)*yf+(p-q-r+s)*xf*yf;
}
/* Displace a field by two displacement fields (pixels). */
function warp(a,w,h,dx,dy,amp){
  const out=new Float32Array(a.length);
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++)out[i]=sample(a,w,h,x+(dx[i]-.5)*2*amp,y+(dy[i]-.5)*2*amp);
  return out;
}


/* ---------- resampling (used to compute smooth, low-frequency fields at a working resolution) ---------- */
function resize(a,w,h,w2,h2){
  const out=new Float32Array(w2*h2),sx=w/w2,sy=h/h2;
  let src=a;if(sx>1.5||sy>1.5)src=gaussian(a,w,h,.45*Math.max(sx,sy));
  for(let y=0,i=0;y<h2;y++){const fy=(y+.5)*sy-.5;for(let x=0;x<w2;x++,i++)out[i]=sample(src,w,h,(x+.5)*sx-.5,fy)}
  return out;
}

/* ---------- morphology & cleanup on binary masks (Uint8Array 0/1) ---------- */
function morph(mask,w,h,r,isMax){
  r=Math.round(r);if(r<1)return mask.slice();
  const t=new Uint8Array(mask.length),out=new Uint8Array(mask.length);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=isMax?0:1;
    for(let k=-r;k<=r;k++){const xx=x+k<0?0:x+k>=w?w-1:x+k,m=mask[y*w+xx];if(isMax){if(m){v=1;break}}else if(!m){v=0;break}}
    t[y*w+x]=v}
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=isMax?0:1;
    for(let k=-r;k<=r;k++){const yy=y+k<0?0:y+k>=h?h-1:y+k,m=t[yy*w+x];if(isMax){if(m){v=1;break}}else if(!m){v=0;break}}
    out[y*w+x]=v}
  return out;
}
const dilate=(m,w,h,r)=>morph(m,w,h,r,true),erode=(m,w,h,r)=>morph(m,w,h,r,false);
/* Grey-level max filter (for line weight). */
function maxFilter(a,w,h,r){
  r=Math.round(r);if(r<1)return a.slice();
  const t=new Float32Array(a.length),out=new Float32Array(a.length);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=0;for(let k=-r;k<=r;k++){const xx=x+k<0?0:x+k>=w?w-1:x+k,m=a[y*w+xx];if(m>v)v=m}t[y*w+x]=v}
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=0;for(let k=-r;k<=r;k++){const yy=y+k<0?0:y+k>=h?h-1:y+k,m=t[yy*w+x];if(m>v)v=m}out[y*w+x]=v}
  return out;
}
/* Keep weak pixels only when 8-connected to a strong pixel; drop components smaller than minArea. */
function hysteresis(weak,strong,w,h,minArea){
  const N=w*h,out=new Uint8Array(N),seen=new Uint8Array(N),stack=new Int32Array(N),comp=new Int32Array(N);
  for(let s=0;s<N;s++){
    if(!weak[s]||seen[s])continue;
    let top=0,n=0,hasStrong=false;stack[top++]=s;seen[s]=1;
    while(top){const i=stack[--top];comp[n++]=i;if(strong[i])hasStrong=true;
      const x=i%w,y=(i-x)/w;
      for(let dy=-1;dy<=1;dy++){const yy=y+dy;if(yy<0||yy>=h)continue;
        for(let dx=-1;dx<=1;dx++){const xx=x+dx;if(xx<0||xx>=w)continue;const j=yy*w+xx;if(weak[j]&&!seen[j]){seen[j]=1;stack[top++]=j}}}
    }
    if(hasStrong&&n>=minArea)for(let k=0;k<n;k++)out[comp[k]]=1;
  }
  return out;
}

/* ---------- statistics ---------- */
function percentile(a,p,onlyPositive){
  const step=Math.max(1,Math.floor(a.length/40000)),vals=[];
  for(let i=0;i<a.length;i+=step){const v=a[i];if(!onlyPositive||v>1e-6)vals.push(v)}
  if(!vals.length)return 0;
  vals.sort((x,y)=>x-y);return vals[Math.min(vals.length-1,Math.floor(p*vals.length))];
}
function mean(a){let s=0;for(let i=0;i<a.length;i++)s+=a[i];return s/(a.length||1)}

/* Line integral convolution: smear `field` along the unit vector field (tx,ty) over `len` pixels. */
function lic(field,w,h,tx,ty,len,step){
  step=step||1;const n=Math.max(1,Math.round(len/step)),out=new Float32Array(field.length),wts=new Float32Array(n+1);
  let wsum=1;for(let k=1;k<=n;k++){wts[k]=1-k/(n+1);wsum+=2*wts[k]}
  const wm=w-1,hm=h-1;
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    let sum=field[i],ws=1;
    for(let d=0;d<2;d++){let px=x,py=y,vx=d?-tx[i]:tx[i],vy=d?-ty[i]:ty[i];
      for(let k=1;k<=n;k++){px+=vx*step;py+=vy*step;if(px<0||py<0||px>wm||py>hm)break;
        const j=((py+.5)|0)*w+((px+.5)|0),nx=tx[j],ny=ty[j];
        if(nx*vx+ny*vy<0){vx=-nx;vy=-ny}else{vx=nx;vy=ny}
        sum+=field[j]*wts[k];ws+=wts[k]}
    }
    out[i]=sum/ws;
  }
  return out;
}
/* Rescale a field so that its p-low..p-high range maps to 0..1 */
function normalize(a,lo,hi){
  const l=percentile(a,lo==null?.01:lo),hgh=percentile(a,hi==null?.99:hi),d=hgh-l||1,out=new Float32Array(a.length);
  for(let i=0;i<a.length;i++)out[i]=clamp01((a[i]-l)/d);return out;
}

/* ---------- colours ---------- */
const INK={black:[20,20,22],navy:[24,37,64],sepia:[78,52,33],brown:[92,62,40],indigo:[38,44,92]};
const PAPER={ivory:[249,244,232],white:[255,255,255],cream:[243,234,212],gray:[232,231,226],warm:[246,236,222]};
function rgbOf(table,key,fallback){return table[key]||table[fallback]}

/* Memo cache for intermediate fields of one source image. */
function makeCache(){const m=new Map();return {get(key,fn){if(!m.has(key))m.set(key,fn());return m.get(key)},size:()=>m.size}}

Object.assign(E,{clamp01,clamp255,lerp,smoothstep,hash2,hash1,valueNoise,noiseField,box,gaussian,sobel,sample,warp,
  resize,dilate,erode,maxFilter,hysteresis,percentile,mean,lic,normalize,INK,PAPER,rgbOf,makeCache});
})(typeof globalThis!=='undefined'?globalThis:this);
