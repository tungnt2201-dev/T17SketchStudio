/* T17 Art Atelier — brush engine.
   A painter that lays individual brush strokes on a canvas buffer, coarse to fine:
   every layer compares the painting so far with a blurred reference and puts a stroke where they differ,
   each stroke starting at the worst spot of its grid cell, taking the reference colour there and
   travelling along the flow field until the colour it would paint stops matching (layered painterly
   rendering in the spirit of Hertzmann 1998; this implementation is original).
   Semantic awareness enters through per-pixel fields (see policy.js):
     rmin     smallest brush allowed here (px) — background stays loose, eyes get the finest brush
     thr      repaint threshold — detail regions get re-touched for small differences
     len      stroke length multiplier, opacity via `stroke`, bristle / relief via `texture`
     label    dominant region class — a stroke stops when it would cross into another region,
              so background strokes do not run over a face or a line of text
   Each stroke has bristle streaks, tapered dry ends and a paint height for impasto lighting. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array,Int32Array=G.Int32Array,Uint8ClampedArray=G.Uint8ClampedArray;
const A=G.T17Atelier=G.T17Atelier||{},E=G.T17Engine;
const {clamp01,smoothstep,hash2,valueNoise}=E;

/* ---------- colour: YIQ keeps hue rotation and chroma scaling cheap and stable ---------- */
function toYIQ(r,g,b){return [.299*r+.587*g+.114*b,.596*r-.274*g-.322*b,.211*r-.523*g+.312*b]}
function fromYIQ(y,i,q,o){o=o||[0,0,0];o[0]=clamp01(y+.956*i+.621*q);o[1]=clamp01(y-.272*i-.647*q);o[2]=clamp01(y-1.106*i+1.703*q);return o}
/* hue rotation (radians), chroma scale, value shift */
function shade(c,rot,sat,dv,o){const [y,i,q]=toYIQ(c[0],c[1],c[2]),cs=Math.cos(rot),sn=Math.sin(rot);return fromYIQ(y+dv,(i*cs-q*sn)*sat,(i*sn+q*cs)*sat,o)}
function mix(a,b,t){return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]}

/* ---------- painter ---------- */
function painter(w,h,ground){
  const N=w*h,P={w,h,N,R:new Float32Array(N),G:new Float32Array(N),B:new Float32Array(N),H:new Float32Array(N),
    cov:new Float32Array(4096),vv:new Float32Array(4096),ss:new Float32Array(4096),strokes:0};
  if(ground){for(let i=0;i<N;i++){P.R[i]=ground.R?ground.R[i]:ground[0];P.G[i]=ground.G?ground.G[i]:ground[1];P.B[i]=ground.B?ground.B[i]:ground[2]}}
  return P;
}
/* pts: flat [x0,y0,x1,y1,…] (px). o: {r, color:[r,g,b], alpha, bristle (0..1), bristles (count), thick (relief), dry (0..1), seed, soft, valueMod}
   Coverage is gathered in a small scratch buffer over the stroke's bounding box (max over its segments),
   then composited once, so joints are not painted twice and memory stays independent of image size. */
function stroke(P,pts,o){
  const {w,h}=P,r=Math.max(.6,o.r),soft=o.soft==null?.9:o.soft,R0=r+soft+1;
  if(pts.length===2)pts=[pts[0],pts[1],pts[0]+.01,pts[1]];
  let bx0=Infinity,by0=Infinity,bx1=-Infinity,by1=-Infinity;
  for(let k=0;k<pts.length;k+=2){if(pts[k]<bx0)bx0=pts[k];if(pts[k]>bx1)bx1=pts[k];if(pts[k+1]<by0)by0=pts[k+1];if(pts[k+1]>by1)by1=pts[k+1]}
  bx0=Math.max(0,Math.floor(bx0-R0));by0=Math.max(0,Math.floor(by0-R0));bx1=Math.min(w-1,Math.ceil(bx1+R0));by1=Math.min(h-1,Math.ceil(by1+R0));
  if(bx1<bx0||by1<by0)return 0;
  const bw=bx1-bx0+1,bh=by1-by0+1,area=bw*bh;
  if(P.cov.length<area){const n=1<<Math.ceil(Math.log2(area));P.cov=new Float32Array(n);P.vv=new Float32Array(n);P.ss=new Float32Array(n)}
  const cov=P.cov,vv=P.vv,ss=P.ss;cov.fill(0,0,area);
  let total=0;
  for(let k=0;k+3<pts.length;k+=2){
    const ax=pts[k],ay=pts[k+1],dx=pts[k+2]-ax,dy=pts[k+3]-ay,L=Math.hypot(dx,dy)||1e-3,L2=L*L,ux=dx/L,uy=dy/L;
    const x0=Math.max(bx0,Math.floor(Math.min(ax,ax+dx)-R0)),x1=Math.min(bx1,Math.ceil(Math.max(ax,ax+dx)+R0)),y0=Math.max(by0,Math.floor(Math.min(ay,ay+dy)-R0)),y1=Math.min(by1,Math.ceil(Math.max(ay,ay+dy)+R0));
    for(let y=y0;y<=y1;y++){const py=y+.5-ay,row=(y-by0)*bw-bx0;for(let x=x0;x<=x1;x++){const px=x+.5-ax;let t=(px*dx+py*dy)/L2;t=t<0?0:t>1?1:t;
      const ex=px-t*dx,ey=py-t*dy,d2=ex*ex+ey*ey,ro=r+soft;if(d2>=ro*ro)continue;
      const d=Math.sqrt(d2),c=d<=r-soft?1:(ro-d)/(2*soft),li=row+x;
      if(c>cov[li]){cov[li]=c;vv[li]=px*uy-py*ux;ss[li]=total+t*L}}}
    total+=L;
  }
  const col=o.color,al=o.alpha==null?1:o.alpha,br=o.bristle||0,nb=o.bristles||Math.max(3,r*.9),th=o.thick||0,dry=o.dry||0,seed=o.seed||1,inv=1/(r*2.2),Ltot=Math.max(total,r);
  const {R,G:Gc,B,H}=P,valMod=o.valueMod==null?.18:o.valueMod;let n=0;
  for(let y=by0;y<=by1;y++){const row=(y-by0)*bw;for(let x=bx0;x<=bx1;x++){const li=row+x-bx0,cv=cov[li];if(cv<=0)continue;
    const i=y*w+x,v=vv[li]/r,s=ss[li];
    const bn=valueNoise((v+1)*nb*.5,s*inv,seed),bristle=1-br+br*(.35+.65*bn);
    let a=cv*al*bristle;
    if(dry>0){const e=smoothstep(.55,1,s/Ltot)*dry;if(e>0)a*=1-e*smoothstep(.3,.75,hash2(x,y,seed)*.6+bn*.6)}
    if(a<=.003)continue;const vm=1+(bn-.5)*valMod*br;n++;
    R[i]+=(col[0]*vm-R[i])*a;Gc[i]+=(col[1]*vm-Gc[i])*a;B[i]+=(col[2]*vm-B[i])*a;
    if(th>0){const prof=(1-v*v*.6)*(.55+.45*bn);H[i]+=(th*prof-H[i])*a*.85}
  }}
  P.strokes++;return n;
}

/* Reference fields for one layer (blurred colour), cached by sigma. */
function blurred(src,w,h,sigma){if(sigma<.4)return src;return {R:E.gaussian(src.R,w,h,sigma),G:E.gaussian(src.G,w,h,sigma),B:E.gaussian(src.B,w,h,sigma)}}

/* One coarse-to-fine layer of strokes.
   o: {r, ref:{R,G,B}, flow:{tx,ty}, grid (×r), lenMin, lenMax (×r), first, thr (number), fields:{rmin?,thr?,len?,stroke?,texture?,label?},
       colorOf(i,[r,g,b],rnd)->[r,g,b], dirOf(i,tx,ty,rnd)->[dx,dy] (optional), curve (0..1 smoothing of direction), alpha, bristle, thick, dry, seed, maxStrokes} */
function layer(P,o){
  const {w,h,R,G:Gc,B}=P,ref=o.ref,r=o.r,F=o.fields||{},fl=o.flow,seed=o.seed||1;
  const grid=Math.max(1,Math.round(r*(o.grid||1))),gw=Math.ceil(w/grid),gh=Math.ceil(h/grid),cells=new Int32Array(gw*gh);
  for(let i=0;i<cells.length;i++)cells[i]=i;
  for(let i=cells.length-1;i>0;i--){const j=Math.floor(hash2(i,seed,r*7|0)*(i+1)),t=cells[i];cells[i]=cells[j];cells[j]=t} // random order, deterministic
  const step=Math.max(1,r*.75),lenMax=o.lenMax||8,lenMin=o.lenMin==null?1:o.lenMin,curve=o.curve==null?.5:o.curve,samp=Math.max(1,Math.floor(grid/3));
  const thr0=o.thr==null?.1:o.thr,label=F.label,pts=[],c3=[0,0,0];let made=0;const maxS=o.maxStrokes||Infinity;
  const err=(i)=>Math.abs(R[i]-ref.R[i])+Math.abs(Gc[i]-ref.G[i])+Math.abs(B[i]-ref.B[i]);
  for(let ci=0;ci<cells.length&&made<maxS;ci++){
    const cx=(cells[ci]%gw)*grid,cy=Math.floor(cells[ci]/gw)*grid;let best=-1,bi=-1,sum=0,cnt=0;
    for(let y=cy;y<Math.min(h,cy+grid);y+=samp)for(let x=cx;x<Math.min(w,cx+grid);x+=samp){const i=y*w+x,e=err(i);sum+=e;cnt++;if(e>best){best=e;bi=i}}
    if(bi<0)continue;
    if(F.rmin&&F.rmin[bi]>r*1.08)continue;                          // brush too fine for this region
    if(F.gate&&F.gate[bi]<hash2(cells[ci],seed,91))continue;         // optional stochastic gate (0..1)
    const thr=F.thr?F.thr[bi]:thr0;
    if(!o.first&&sum/cnt<thr)continue;
    const rnd=hash2(cells[ci],seed,13),x0=bi%w,y0=(bi-x0)/w;
    let col=[ref.R[bi],ref.G[bi],ref.B[bi]];if(o.colorOf)col=o.colorOf(bi,col,rnd);
    pts.length=0;pts.push(x0+.5,y0+.5);
    const lm=(F.len?Math.max(.15,F.len[bi]):1)*lenMax,lab=label?label[bi]:0;
    let px=x0+.5,py=y0+.5,lx=0,ly=0;
    for(let k=0;k<lm;k++){
      const ix=Math.min(w-1,Math.max(0,px|0)),iy=Math.min(h-1,Math.max(0,py|0)),j=iy*w+ix;
      let dx=fl?fl.tx[j]:1,dy=fl?fl.ty[j]:0;if(o.dirOf){const d=o.dirOf(j,dx,dy,rnd);dx=d[0];dy=d[1]}
      if(k>0){if(dx*lx+dy*ly<0){dx=-dx;dy=-dy}dx=lx*curve+dx*(1-curve);dy=ly*curve+dy*(1-curve);const l=Math.hypot(dx,dy)||1;dx/=l;dy/=l}
      else if(rnd<.5){dx=-dx;dy=-dy}
      const nx=px+dx*step,ny=py+dy*step;if(nx<0||ny<0||nx>=w||ny>=h)break;
      const q=(ny|0)*w+(nx|0);
      if(label&&label[q]!==lab)break;                                  // do not paint across a region boundary
      if(k>=lenMin){const dr=Math.abs(ref.R[q]-col[0])+Math.abs(ref.G[q]-col[1])+Math.abs(ref.B[q]-col[2]),dc=Math.abs(ref.R[q]-R[q])+Math.abs(ref.G[q]-Gc[q])+Math.abs(ref.B[q]-B[q]);if(dr>dc+.02)break}
      pts.push(nx,ny);px=nx;py=ny;lx=dx;ly=dy;
    }
    const st=F.stroke?F.stroke[bi]:1,tx=F.texture?F.texture[bi]:1;
    stroke(P,pts,{r:r*(o.width||1)*(o.rJit?1+(rnd-.5)*o.rJit:1),color:col,alpha:clamp01((o.alpha==null?1:o.alpha)*(.45+.55*st)),bristle:(o.bristle||0)*(.3+.7*tx),bristles:o.bristles,thick:(o.thick||0)*(.25+.75*tx)*(.5+.5*st),dry:o.dry,seed:seed*131+ci,valueMod:o.valueMod});
    made++;
  }
  return made;
}

/* ---------- flow fields ---------- */
/* Curl of a smooth noise potential: divergence-free, swirling directions (Van Gogh skies). scale in units. */
function curlFlow(w,h,u,scale,seed){
  const p=E.noiseField(w,h,u,scale,3,seed),tx=new Float32Array(w*h),ty=new Float32Array(w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,xm=x>0?i-1:i,xp=x<w-1?i+1:i,ym=y>0?i-w:i,yp=y<h-1?i+w:i;
    const gx=p[xp]-p[xm],gy=p[yp]-p[ym],l=Math.hypot(gx,gy)||1e-6;tx[i]=gy/l;ty[i]=-gx/l}
  return {tx,ty};
}
/* Blend two direction fields per pixel (sign-aligned, as orientations). wt: Float32Array or number. */
function blendFlow(a,b,wt,N){
  const tx=new Float32Array(N),ty=new Float32Array(N);
  for(let i=0;i<N;i++){const t=typeof wt==='number'?wt:wt[i];let bx=b.tx[i],by=b.ty[i];if(a.tx[i]*bx+a.ty[i]*by<0){bx=-bx;by=-by}
    const x=a.tx[i]*(1-t)+bx*t,y=a.ty[i]*(1-t)+by*t,l=Math.hypot(x,y)||1;tx[i]=x/l;ty[i]=y/l}
  return {tx,ty};
}
/* Bend the flow along structure hints (finger bones, limbs, text lines): within a hint's radius, strokes
   follow its axis. hints in normalised coordinates; strength 0..1 (per hint .weight also applies). */
function hintFlow(fl,w,h,hints,strength){
  if(!hints||!hints.length||!(strength>0))return fl;
  const tx=Float32Array.from(fl.tx),ty=Float32Array.from(fl.ty);
  for(const ht of hints){const ax=ht.a[0]*w,ay=ht.a[1]*h,bx=ht.b[0]*w,by=ht.b[1]*h,dx=bx-ax,dy=by-ay,L=Math.hypot(dx,dy);if(L<2)continue;
    const ux=dx/L,uy=dy/L,r=Math.max(2,ht.r*w),k0=strength*(ht.weight==null?1:ht.weight);if(k0<=0)continue;
    for(let y=Math.max(0,Math.floor(Math.min(ay,by)-r));y<=Math.min(h-1,Math.ceil(Math.max(ay,by)+r));y++)
      for(let x=Math.max(0,Math.floor(Math.min(ax,bx)-r));x<=Math.min(w-1,Math.ceil(Math.max(ax,bx)+r));x++){
        const px=x-ax,py=y-ay,t=Math.max(0,Math.min(1,(px*dx+py*dy)/(L*L))),ex=px-t*dx,ey=py-t*dy,d=Math.hypot(ex,ey);if(d>r)continue;
        const i=y*w+x,k=k0*(1-d/r);let vx=ux,vy=uy;if(tx[i]*vx+ty[i]*vy<0){vx=-vx;vy=-vy}const nx=tx[i]*(1-k)+vx*k,ny=ty[i]*(1-k)+vy*k,l=Math.hypot(nx,ny)||1;tx[i]=nx/l;ty[i]=ny/l}}
  return {tx,ty,coh:fl.coh};
}

/* ---------- finishing ---------- */
/* Impasto: light the paint height field from the upper left; ridges catch light, troughs darken. */
function impasto(P,amount,u){
  if(!(amount>0))return;const {w,h,R,G:Gc,B}=P,H=E.gaussian(P.H,w,h,Math.max(.6,.6*u)),k=amount*2.2;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,xm=x>0?i-1:i,xp=x<w-1?i+1:i,ym=y>0?i-w:i,yp=y<h-1?i+w:i;
    const gx=H[xp]-H[xm],gy=H[yp]-H[ym],l=(-gx-gy)*k;const sp=Math.max(0,l)*.5;
    R[i]=clamp01(R[i]*(1+l)+sp*.25);Gc[i]=clamp01(Gc[i]*(1+l)+sp*.25);B[i]=clamp01(B[i]*(1+l)+sp*.22)}
}
/* Canvas weave (twill) showing through thin paint. */
function canvasWeave(P,amount,u,seed){
  if(!(amount>0))return;const {w,h,R,G:Gc,B,H}=P,p=Math.max(2.2,2.6*u),n=E.noiseField(w,h,u,2.5,2,seed||5);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,a=Math.sin((x+y*.35)/p*Math.PI),b=Math.sin((y-x*.35)/p*Math.PI);
    const t=((a*b)*.5+(n[i]-.5)*.6)*amount*.09*(1-clamp01(H[i]*1.4));R[i]=clamp01(R[i]+t);Gc[i]=clamp01(Gc[i]+t);B[i]=clamp01(B[i]+t*.9)}
}
/* Structure protection: put the photo's own fine luminance structure (eyes, lips, letters, finger creases)
   back over the paint, scaled by the per-pixel protect field. Colour stays the painting's. */
function restore(P,L0,protect,u,gain){
  // Replaces the painting's local detail (painting minus its own blur) by the photo's local detail, keeping the
  // painting's local tone: eyes, letters and finger creases come back without grey halos where the artist's
  // overall tone differs from the photo (light paper, high key).
  const {w,h,N,R,G:Gc,B}=P,s1=Math.max(.5,.55*u),s2=Math.max(2,3.2*u),b1=E.gaussian(L0,w,h,s1),b2=E.gaussian(L0,w,h,s2),g=gain==null?1:gain;
  const Lp=new Float32Array(N);for(let i=0;i<N;i++)Lp[i]=.2126*R[i]+.7152*Gc[i]+.0722*B[i];
  const bp=E.gaussian(Lp,w,h,s2);
  for(let i=0;i<N;i++){const p=protect[i];if(p<=.01)continue;
    const d=((b1[i]-b2[i])*(.9+.5*g)-(Lp[i]-bp[i]))*Math.min(1,p*1.15);
    R[i]=clamp01(R[i]+d);Gc[i]=clamp01(Gc[i]+d);B[i]=clamp01(B[i]+d)}
}
/* Dark contour strokes along the image's major lines; edgeF scales them per pixel. */
function contours(P,line,edgeF,color,amount){
  if(!(amount>0))return;const {N,R,G:Gc,B}=P;
  for(let i=0;i<N;i++){const a=clamp01(line[i]*amount*(edgeF?edgeF[i]:1));if(a<=.01)continue;R[i]+=(color[0]-R[i])*a;Gc[i]+=(color[1]-Gc[i])*a;B[i]+=(color[2]-B[i])*a}
}
function toRGBA(P){const {N,R,G:Gc,B}=P,out=new Uint8ClampedArray(N*4);for(let i=0,k=0;i<N;i++,k+=4){out[k]=R[i]*255+.5;out[k+1]=Gc[i]*255+.5;out[k+2]=B[i]*255+.5;out[k+3]=255}return out}

Object.assign(A,{brush:{painter,stroke,layer,blurred,curlFlow,blendFlow,hintFlow,impasto,canvasWeave,restore,contours,toRGBA},color:{toYIQ,fromYIQ,shade,mix}});
})(typeof globalThis!=='undefined'?globalThis:this);
