/* T17 OCR page preparation (pure JS, no dependencies; runs in the OCR worker and in Node for tests/benchmark).
   1. normalise(): grey + divide by the paper background (removes shadows / uneven light / tinted paper).
   2. binarise + connected components, estimate the writing size (median letter height).
   3. segment(): text lines found from the components themselves, so drawings, arrows, boxes and
      ruled lines are left out (they are too tall, too long or too thin to be letters), and a sloping
      handwritten line is followed from left to right. Diacritics, dots and commas (small parts) are
      attached to the line they belong to.
   4. lineImage(): one clean grey image per line: only that line's ink is copied (neighbouring lines and
      sketches never enter the crop), scaled so letters are ~ the size Tesseract reads best.
   UMD: self.T17OcrPrep in workers / window, module.exports in Node. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.T17OcrPrep=factory()})(typeof self!=='undefined'?self:this,function(){
'use strict';
const VERSION='1.0.0';
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
function grayOf(im){const n=im.width*im.height,d=im.data,g=new Float32Array(n);for(let i=0,j=0;i<n;i++,j+=4)g[i]=.299*d[j]+.587*d[j+1]+.114*d[j+2];return g}
function blur(f,w,h,r){if(r<1)return f;const t=new Float32Array(w*h),o=new Float32Array(w*h);
 for(let y=0;y<h;y++){const row=y*w;let s=0;for(let x=-r;x<=r;x++)s+=f[row+clamp(x,0,w-1)];for(let x=0;x<w;x++){t[row+x]=s/(2*r+1);s+=f[row+clamp(x+r+1,0,w-1)]-f[row+clamp(x-r,0,w-1)]}}
 const acc=new Float32Array(w);for(let x=0;x<w;x++){let s=0;for(let y=-r;y<=r;y++)s+=t[clamp(y,0,h-1)*w+x];acc[x]=s}
 for(let y=0;y<h;y++){const a=clamp(y+r+1,0,h-1)*w,b=clamp(y-r,0,h-1)*w;for(let x=0;x<w;x++){o[y*w+x]=acc[x]/(2*r+1);acc[x]+=t[a+x]-t[b+x]}}
 return o}
// Paper brightness map: per block the bright end (90th percentile) of the pixels, smoothed and interpolated.
function background(g,w,h){const B=Math.max(8,Math.round(Math.max(w,h)/72)),bw=Math.ceil(w/B),bh=Math.ceil(h/B),m=new Float32Array(bw*bh),hist=new Uint32Array(64);
 for(let by=0;by<bh;by++)for(let bx=0;bx<bw;bx++){hist.fill(0);let n=0;const x0=bx*B,y0=by*B,x1=Math.min(w,x0+B),y1=Math.min(h,y0+B);
  for(let y=y0;y<y1;y+=1)for(let x=x0;x<x1;x+=1){hist[g[y*w+x]>>2]++;n++}
  let k=63,c=0;const want=n*.1;while(k>0&&c+hist[k]<want){c+=hist[k];k--}m[by*bw+bx]=k*4+2}
 // fill blocks that are mostly ink (dark) with their neighbours, then smooth
 let sm=blur(m,bw,bh,2);for(let i=0;i<m.length;i++)if(m[i]<sm[i]*.8)m[i]=sm[i];sm=blur(m,bw,bh,1);
 const o=new Float32Array(w*h);
 for(let y=0;y<h;y++){const fy=clamp((y+.5)/B-.5,0,bh-1),y0=Math.floor(fy),y1=Math.min(bh-1,y0+1),ty=fy-y0;
  for(let x=0;x<w;x++){const fx=clamp((x+.5)/B-.5,0,bw-1),x0=Math.floor(fx),x1=Math.min(bw-1,x0+1),tx=fx-x0;
   o[y*w+x]=(sm[y0*bw+x0]*(1-tx)+sm[y0*bw+x1]*tx)*(1-ty)+(sm[y1*bw+x0]*(1-tx)+sm[y1*bw+x1]*tx)*ty}}
 return o}
function normalise(im){const w=im.width,h=im.height,g=grayOf(im),bg=background(g,w,h),n=new Float32Array(w*h);
 for(let i=0;i<w*h;i++)n[i]=clamp(255*g[i]/Math.max(40,bg[i]),0,255);return {w,h,gray:n}}
function otsu(f){const hist=new Float64Array(256);for(const v of f)hist[v|0]++;let sum=0,n=f.length;for(let i=0;i<256;i++)sum+=i*hist[i];
 let sB=0,wB=0,best=0,t=128;for(let i=0;i<256;i++){wB+=hist[i];if(!wB)continue;const wF=n-wB;if(!wF)break;sB+=i*hist[i];const mB=sB/wB,mF=(sum-sB)/wF,v=wB*wF*(mB-mF)*(mB-mF);if(v>best){best=v;t=i}}return t}
function components(mask,w,h){const lab=new Int32Array(w*h),comps=[],stack=new Int32Array(w*h);let id=0;
 for(let p=0;p<w*h;p++){if(!mask[p]||lab[p])continue;id++;let sp=0;stack[sp++]=p;lab[p]=id;const c={id,area:0,x0:w,y0:h,x1:0,y1:0,sy:0};
  while(sp){const q=stack[--sp],x=q%w,y=(q-x)/w;c.area++;c.sy+=y;if(x<c.x0)c.x0=x;if(x>c.x1)c.x1=x;if(y<c.y0)c.y0=y;if(y>c.y1)c.y1=y;
   for(let dy=-1;dy<=1;dy++){const yy=y+dy;if(yy<0||yy>=h)continue;for(let dx=-1;dx<=1;dx++){const xx=x+dx;if(xx<0||xx>=w)continue;const r=yy*w+xx;if(mask[r]&&!lab[r]){lab[r]=id;stack[sp++]=r}}}}
  c.w=c.x1-c.x0+1;c.h=c.y1-c.y0+1;c.cx=(c.x0+c.x1)/2;c.cy=(c.y0+c.y1)/2;c.my=c.sy/c.area;comps.push(c)}
 return {labels:lab,comps}}
function median(a){if(!a.length)return 0;const s=a.slice().sort((x,y)=>x-y);return s[s.length>>1]}
// Finds the text lines of a page. Returns {w,h,gray,labels,size,lines:[{x0,y0,x1,y1,ids:Set}],graphics}
function segment(im,opt){opt=opt||{};const N=im.gray?im:normalise(im),w=N.w,h=N.h,g=N.gray;
 const t=clamp(otsu(g),90,215),mask=new Uint8Array(w*h);for(let i=0;i<w*h;i++)mask[i]=g[i]<t?1:0;
 const {labels,comps}=components(mask,w,h);
 const minH=Math.max(3,Math.round(Math.min(w,h)*.004));
 const cand=comps.filter(c=>c.h>=minH&&c.area>=minH*2&&c.h<h*.25&&c.w<w*.6);
 let size=median(cand.filter(c=>c.w<c.h*6).map(c=>c.h))||median(cand.map(c=>c.h))||16;
 // big handwriting breaks into many small pieces (loops, dots, accents) that pull the median down: the
 // ink-weighted median follows the letters that carry the writing
 let bigHand=false;if(opt.inkSize!==false){const ps=cand.filter(c=>c.w<c.h*6).sort((a,b)=>a.h-b.h),tot=ps.reduce((a,c)=>a+c.area,0);let acc=0,wm=size;for(const c of ps){acc+=c.area;if(acc>=tot/2){wm=c.h;break}}
  const tall=cand.filter(c=>c.h>size*3.4&&c.h<size*8&&c.w<size*4&&c.w>size*.5),ink=tall.reduce((a,c)=>a+c.area,0);
  if(wm>size*1.4&&tall.length>=2&&ink>=tot*.15){size=Math.min(wm,size*2.2);bigHand=true}}
 size=Math.max(size,minH*1.5);
 const graphics=[],core=[],marks=[];
 for(const c of comps){const fill=c.area/(c.w*c.h);
  if(c.area<3&&c.h<3){continue}// specks
  if(c.h>size*3.4||c.w>size*26||(c.w>size*7&&c.h<size*.25)||(c.w>size*7&&fill<.12&&c.h<size*.6)||(c.w>size*7&&c.h>size*2.2&&fill<.08)||(c.h>size*2.6&&c.w<size*.35)){graphics.push(c);continue}
  if(c.h>=size*.62||c.w>=size*1.1)core.push(c);else marks.push(c)}
 if(opt.method!=='chain'){const gid=new Set(graphics.map(c=>c.id));
 // is there a stroke of the drawing crossing rows y0..y1 somewhere between columns x0 and x1?
 const wallAt=(x0,x1,y0,y1)=>{y0=Math.max(0,Math.round(y0));y1=Math.min(h-1,Math.round(y1));if(y1-y0<2)return false;
  for(let x=Math.max(0,Math.round(x0));x<=Math.min(w-1,Math.round(x1));x++){let n=0;for(let y=y0;y<=y1;y++){const id=labels[y*w+x];if(id&&gid.has(id))n++}if(n>=(y1-y0+1)*.7)return true}return false};
 // columns first (XY-cut on blank vertical strips: two-page spreads, drawing beside notes, two text columns),
 // then row bands inside each column, so rows of one column do not disturb the other
 const cols=opt.columns===false?[[0,w]]:columns(core,size,w);let L=[];
 cols.forEach(([a,b],k)=>{const inC=c=>c.cx>=a&&c.cx<b;let cc=core.filter(inC),mc=marks.filter(inC);
  // rows tilted inside this column (page not flat, notes written at an angle): band on de-tilted positions
  // (shift by whole pixels, offset so every shifted row stays inside the profile)
  const tn=opt.tilt===false?0:tiltOf(cc,size),x0=(a+b)/2,off=Math.ceil(Math.abs(tn)*Math.max(x0-a,b-x0))+1,sh=c=>{const d=Math.round(tn*(c.cx-x0))-off;return Object.assign({},c,{y0:c.y0-d,y1:c.y1-d,my:c.my-d,cy:c.cy-d,orig:c})};
  if(tn){cc=cc.map(sh);mc=mc.map(sh)}
  const Lc=bands(cc,mc,size,w,tn?h+2*off:h,Object.assign({},opt,{wallAt:tn?(xa,xb,ya,yb)=>{const d=Math.round(tn*((xa+xb)/2-x0))-off;return wallAt(xa,xb,ya+d,yb+d)}:wallAt}));
  if(Lc)for(const l of Lc){if(tn){l.cs=l.cs.map(c=>c.orig);l.x0=Math.min(...l.cs.map(c=>c.x0));l.x1=Math.max(...l.cs.map(c=>c.x1));l.y0=Math.min(...l.cs.map(c=>c.y0));l.y1=Math.max(...l.cs.map(c=>c.y1));l.tilt=tn}l.col=k;L.push(l)}});
 if(!L.length)L=null;if(L){if(opt.vertical!==false)L=vertical(L,core,marks,size,w,h,Object.assign({},opt,{cols}));return finishSeg(L,{w,h,g,labels,size,t,graphics,cols,bigHand})}}
 // left-to-right chaining: a component joins the line whose current centre height (near it) matches best
 core.sort((a,b)=>a.x0-b.x0);const lines=[];
 for(const c of core){let best=null,bd=Infinity;
  for(const L of lines){const gap=c.x0-L.x1;if(gap>size*(opt.maxGap||9))continue;if(gap< -size*3&&(c.cy<L.y0||c.cy>L.y1))continue;
   const yc=L.ys.length?L.ys.reduce((a,b)=>a+b,0)/L.ys.length:L.cy,dy=Math.abs(c.cy-yc),tol=Math.max(size*.62,Math.min(c.h,L.hh)*.55);
   const ov=Math.min(c.y1,L.y1)-Math.max(c.y0,L.y0);if(dy>tol&&ov<Math.min(c.h,L.hh)*.4)continue;
   const d=dy+Math.max(0,gap)*.05;if(d<bd){bd=d;best=L}}
  if(!best){best={x0:c.x0,y0:c.y0,x1:c.x1,y1:c.y1,ids:new Set(),cs:[],ys:[],cy:c.cy,hh:c.h,n:0};lines.push(best)}
  best.ids.add(c.id);best.cs.push(c);best.x0=Math.min(best.x0,c.x0);best.x1=Math.max(best.x1,c.x1);best.y0=Math.min(best.y0,c.y0);best.y1=Math.max(best.y1,c.y1);
  best.ys.push(c.cy);if(best.ys.length>4)best.ys.shift();best.n++;best.hh=(best.hh*(best.n-1)+c.h)/best.n}
 // merge fragments of the same line (a line broken by a wide gap or by a big letter)
 lines.sort((a,b)=>a.x0-b.x0);
 for(let i=0;i<lines.length;i++)for(let j=i+1;j<lines.length;j++){const A=lines[i],B=lines[j];if(!A||!B)continue;
  const ov=Math.min(A.y1,B.y1)-Math.max(A.y0,B.y0),mh=Math.min(A.y1-A.y0,B.y1-B.y0);
  const yA=(A.y0+A.y1)/2,yB=(B.y0+B.y1)/2;if(ov>mh*.6&&Math.abs(yA-yB)<size*.7&&(B.x0-A.x1)<size*14){for(const id of B.ids)A.ids.add(id);A.cs.push(...B.cs);A.x0=Math.min(A.x0,B.x0);A.x1=Math.max(A.x1,B.x1);A.y0=Math.min(A.y0,B.y0);A.y1=Math.max(A.y1,B.y1);A.n+=B.n;lines[j]=null}}
 let L=lines.filter(Boolean);
 // weak "lines" made only of accents / stray strokes (handwritten tone marks can be large and float well
 // above the letters) are dissolved: each part joins the nearest real line, preferring the line below it.
 const inkOf=l=>l.cs.reduce((a,c)=>a+c.area,0),medInk=median(L.map(inkOf));
 const weak=l=>l.cs.length<=8&&(Math.max(...l.cs.map(c=>c.h))<size*1.05||inkOf(l)<medInk*.18);
 if(L.length>1){const strong=L.filter(l=>!weak(l));if(strong.length){for(const l of L){if(!weak(l))continue;
  for(const c of l.cs){let best=null,bd=Infinity;for(const S of strong){if(c.cx<S.x0-size*2||c.cx>S.x1+size*2)continue;const d=c.cy<S.y0?(S.y0-c.cy)*.7:c.cy>S.y1?(c.cy-S.y1):0;if(d<bd){bd=d;best=S}}
   if(best&&bd<size*2.2){best.ids.add(c.id);best.cs.push(c);best.x0=Math.min(best.x0,c.x0);best.x1=Math.max(best.x1,c.x1);best.y0=Math.min(best.y0,c.y0);best.y1=Math.max(best.y1,c.y1)}}}
  L=strong}}
 // marks: diacritics above (up to ~0.9 letter height), dots / commas below
 for(const m of marks){let best=null,bd=Infinity;for(const ln of L){if(m.cx<ln.x0-size*.6||m.cx>ln.x1+size*.6)continue;
   const d=m.cy<ln.y0?(ln.y0-m.cy)*.8:m.cy>ln.y1?(m.cy-ln.y1)*1.6:0;if(d>size*1.2)continue;if(d<bd){bd=d;best=ln}}
  if(best){best.ids.add(m.id);best.y0=Math.min(best.y0,m.y0);best.y1=Math.max(best.y1,m.y1);best.x0=Math.min(best.x0,m.x0);best.x1=Math.max(best.x1,m.x1)}}
 // drop lone noise "lines" (one tiny part), sort top to bottom then left to right
 L=L.filter(l=>l.n>1||(l.x1-l.x0)>size*.8&&(l.y1-l.y0)>size*.6);
 return finishSeg(L,{w,h,g,labels,size,t,graphics,bigHand})}
// Dominant row tilt (tan of the angle) of a set of letter parts: the angle in ±3° whose row histogram of part
// centres is sharpest. 0 when the rows are level (within ~0.5°) or there is too little writing.
function tiltOf(cs,size){cs=cs.filter(c=>c.h>=size*.6&&c.h<=size*1.7&&c.w<=size*2.5);if(cs.length<16)return 0;const x0=cs.reduce((a,c)=>a+c.cx,0)/cs.length,bin=Math.max(2,size*.35);
 const sharp=t=>{const H=new Map();for(const c of cs){const k=Math.round((c.my-t*(c.cx-x0))/bin);H.set(k,(H.get(k)||0)+c.area)}let s=0;for(const v of H.values())s+=v*v;return s};
 let best=0,bs=sharp(0);for(let d=-3;d<=3;d+=.25){if(!d)continue;const t=Math.tan(d*Math.PI/180),v=sharp(t);if(v>bs){bs=v;best=t}}
 if(bs<sharp(0)*1.15)return 0; // not clearly better than level
 return Math.abs(best)<Math.tan(.6*Math.PI/180)?0:best}
// Column boundaries: blank vertical strips (letter parts' height summed per column below 3% of the busiest
// column) at least ~1.2 letters wide, with real writing on both sides. Returns [[x0,x1),...] left to right.
function columns(core,size,w){const occ=new Float32Array(w);for(const c of core)for(let x=c.x0;x<=c.x1;x++)occ[x]+=c.h;
 const sm=new Float32Array(w),r=Math.max(1,Math.round(size*.2));for(let x=0;x<w;x++){let a=0,n=0;for(let k=Math.max(0,x-r);k<=Math.min(w-1,x+r);k++){a+=occ[k];n++}sm[x]=a/n}
 const top=Math.max(...sm),lim=top*.03,runs=[];let s0=-1;for(let x=0;x<=w;x++){const z=x<w&&sm[x]<=lim;if(z&&s0<0)s0=x;if(!z&&s0>=0){runs.push([s0,x]);s0=-1}}
 const total=core.reduce((a,c)=>a+c.area,0),cuts=[];
 for(const [a,b] of runs){if(a===0||b===w||b-a<size*1.2)continue;const m=(a+b)/2,left=core.filter(c=>c.cx<m),right=core.filter(c=>c.cx>=m);
  const la=left.reduce((s,c)=>s+c.area,0),ra=right.reduce((s,c)=>s+c.area,0);if(left.length>=4&&right.length>=4&&la>total*.08&&ra>total*.08)cuts.push(Math.round(m))}
 const xs=[0,...cuts,w];return xs.slice(1).map((x,i)=>[xs[i],x])}
// Labels written along a vertical street / edge of a drawing (letters rotated 90°): their parts end up as
// one-letter "lines" of the row bands. Parts of such weak lines (and parts no line took) are banded again
// in transposed coordinates; a vertical run of >= 3 letters becomes a line with rot:90 (the recogniser tries
// both reading directions and keeps the more confident one).
function vertical(L,core,marks,size,w,h,opt){
 const solid=l=>l.n>=3&&(l.x1-l.x0)>=size*2.2,isCore=c=>c.h>=size*.62||c.w>=size*1.1,used=new Set(),weak=L.filter(l=>!solid(l));
 for(const l of L)for(const c of l.cs)used.add(c.id);
 const pool=[...core.filter(c=>!used.has(c.id)),...marks.filter(c=>!used.has(c.id)),...weak.flatMap(l=>l.cs)];if(pool.length<3)return L;
 const T=c=>({id:c.id,area:c.area,x0:c.y0,x1:c.y1,y0:c.x0,y1:c.x1,w:c.h,h:c.w,cx:c.cy,cy:c.cx,my:c.cx,orig:c,core:c.w>=size*.62||c.h>=size*1.1});// letter height of a rotated label = its width on the page
 const tc=pool.map(T),V=bands(tc.filter(c=>c.core),tc.filter(c=>!c.core),size,h,w,Object.assign({},opt,{wallAt:null}));if(!V)return L;
 const acc=V.filter(l=>l.cs.filter(c=>c.core).length>=3&&(l.x1-l.x0)>=size*2.5&&(l.y1-l.y0)<=size*2.4);if(!acc.length)return L;
 const taken=new Set();for(const l of acc)for(const c of l.cs)taken.add(c.id);
 const out=[];for(const l of L){if(solid(l)||!l.cs.some(c=>taken.has(c.id))){out.push(l);continue}
  const cs=l.cs.filter(c=>!taken.has(c.id));if(!cs.some(isCore))continue;
  out.push({x0:Math.min(...cs.map(c=>c.x0)),y0:Math.min(...cs.map(c=>c.y0)),x1:Math.max(...cs.map(c=>c.x1)),y1:Math.max(...cs.map(c=>c.y1)),ids:new Set(cs.map(c=>c.id)),cs,n:cs.length})}
 for(const l of acc){const cx=(l.y0+l.y1)/2;out.push({x0:l.y0,y0:l.x0,x1:l.y1,y1:l.x1,ids:new Set(l.cs.map(c=>c.id)),cs:l.cs.map(c=>c.orig),n:l.n,rot:90,col:Math.max(0,(opt.cols||[]).findIndex(([a,b])=>cx>=a&&cx<b))})}
 return out}
// Rotates a line image by 90° (dir 1 = clockwise, -1 = counter-clockwise).
function rotate90(im,dir){const W=im.width,H=im.height,o=new Uint8ClampedArray(W*H*4),s=im.data;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){const nx=dir>0?H-1-y:y,ny=dir>0?x:W-1-x,a=(y*W+x)*4,b=(ny*H+nx)*4;o[b]=s[a];o[b+1]=s[a+1];o[b+2]=s[a+2];o[b+3]=s[a+3]}
 return Object.assign({},im,{width:H,height:W,data:o})}
function finishSeg(L,o){L.sort((a,b)=>{if((a.col||0)!==(b.col||0))return (a.col||0)-(b.col||0);const ov=Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0);if(ov>Math.min(a.y1-a.y0,b.y1-b.y0)*.5)return a.x0-b.x0;return (a.y0+a.y1)-(b.y0+b.y1)});
 return {w:o.w,h:o.h,gray:o.g,labels:o.labels,size:o.size,bigHand:!!o.bigHand,threshold:o.t,columns:o.cols||[[0,o.w]],lines:L.map(l=>({x0:l.x0,y0:l.y0,x1:l.x1,y1:l.y1,ids:l.ids,parts:l.n,rot:l.rot||0,col:l.col||0,tilt:l.tilt||0})),graphics:o.graphics.length,graphicIds:new Set(o.graphics.map(c=>c.id))}}
// Line bands from the row profile of the writing (graphics removed), in vertical strips so gently sloping
// lines are followed; every part goes to the band holding most of its ink (its mean row), then a band is cut
// where its parts are far apart horizontally (two columns / a label beside the text).
function bands(core,marks,size,w,h,opt){const all=core.concat(marks);if(!core.length)return null;
 const P=new Float32Array(h);for(const c of all){const a=c.area/(c.h);for(let y=c.y0;y<=c.y1;y++)P[y]+=a}
 const r=Math.max(1,Math.round(size*.22)),S=new Float32Array(h);let acc=0;for(let y=0;y<h;y++){acc+=P[y];if(y-2*r-1>=0)acc-=P[y-2*r-1];S[Math.max(0,y-r)]=acc/(2*r+1)}
 // peaks: local maxima at least ~0.7 letter apart; valleys: lowest point between two peaks
 const peaks=[];const win=Math.max(2,Math.round(size*.35));
 for(let y=0;y<h;y++){if(S[y]<=0)continue;let m=true;for(let k=Math.max(0,y-win);k<=Math.min(h-1,y+win);k++)if(S[k]>S[y]||(S[k]===S[y]&&k<y)){m=false;break}if(m)peaks.push(y)}
 const top=Math.max(...peaks.map(y=>S[y]));const pk=peaks.filter(y=>S[y]>top*.12);if(!pk.length)return null;
 // merge peaks whose valley is not deep (same line: x-height and accent rows)
 const keep=[pk[0]];for(let i=1;i<pk.length;i++){const a=keep[keep.length-1],b=pk[i];let v=Infinity;for(let y=a;y<=b;y++)v=Math.min(v,S[y]);
  if((v>Math.min(S[a],S[b])*.45&&b-a<size*1.15)||b-a<size*.75){if(S[b]>S[a])keep[keep.length-1]=b}else keep.push(b)}
 const cuts=[0];for(let i=1;i<keep.length;i++){let v=Infinity,vy=keep[i-1];for(let y=keep[i-1];y<=keep[i];y++)if(S[y]<v){v=S[y];vy=y}cuts.push(vy)}cuts.push(h);
 const B=keep.map((p,i)=>({lo:cuts[i],hi:cuts[i+1],peak:p,cs:[]}));
 const bandOf=y=>{for(const b of B)if(y>=b.lo&&y<b.hi)return b;return B[B.length-1]};
 for(const c of core)bandOf(c.my).cs.push(c);
 // parts far from their band's peak (a label alone in a big blank area, an edge mark of the page) get bands of
 // their own instead of stretching the line over the whole gap
 const extra=[];for(const b of B){const far=b.cs.filter(c=>Math.abs(c.my-b.peak)>size*1.5);if(!far.length)continue;b.cs=b.cs.filter(c=>!far.includes(c));
  far.sort((p,q)=>p.my-q.my);let cur=null;for(const c of far){if(!cur||c.my-cur.last>size*.9){cur={lo:c.my,hi:c.my,peak:c.my,last:c.my,cs:[]};extra.push(cur)}cur.cs.push(c);cur.last=c.my;cur.peak=(cur.peak*(cur.cs.length-1)+c.my)/cur.cs.length}}
 if(extra.length){B.push(...extra);B.sort((p,q)=>p.peak-q.peak)}
 // marks: small parts in the valley belong to the line below when close to it (accents), else nearest
 for(const m of marks){let b=null,bd=Infinity;for(const q of B){if(!q.cs.length)continue;const d=m.my<q.peak?(q.peak-m.my)*.77:(m.my-q.peak);
   // only bands with writing near this mark horizontally
   if(!q.cs.some(c=>c.x1>=m.x0-size*1.5&&c.x0<=m.x1+size*1.5))continue;if(d<bd){bd=d;b=q}}
  if(b&&bd<size*1.8)b.cs.push(m)}
 const L=[];for(const b of B){if(!b.cs.length)continue;const cs=b.cs.slice().sort((a,c)=>a.x0-c.x0);let cur=null;
  // a vertical stroke of the drawing (street edge, table rule, notebook gutter) between two parts also ends the line
  const wall=(a,b)=>!!opt.wallAt&&opt.wallAt(a.x1+1,b.x0-1,(Math.max(a.y0,b.y0)+Math.min(a.y1,b.y1))/2-size*.35,(Math.max(a.y0,b.y0)+Math.min(a.y1,b.y1))/2+size*.35);
  for(const c of cs){if(cur&&(c.x0-cur.x1>size*(opt.maxGap||9)||(c.x0-cur.x1>size*.3&&wall(cur,c)))){L.push(cur);cur=null}
   if(!cur)cur={x0:c.x0,y0:c.y0,x1:c.x1,y1:c.y1,ids:new Set(),cs:[],n:0};cur.ids.add(c.id);cur.cs.push(c);cur.n++;cur.x0=Math.min(cur.x0,c.x0);cur.x1=Math.max(cur.x1,c.x1);cur.y0=Math.min(cur.y0,c.y0);cur.y1=Math.max(cur.y1,c.y1)}
  if(cur)L.push(cur)}
 return L.filter(l=>l.cs.some(c=>c.h>=size*.62||c.w>=size*1.1)&&((l.x1-l.x0)>size*.8||l.n>1))}
// Clean grey crop of one line (only its own ink), scaled so the median letter is `target` px tall.
function lineImage(seg,line,opt){opt=opt||{};const target=opt.target||34,s=clamp(target/seg.size,.5,4),pad=Math.round(seg.size*.6);
 const X0=Math.max(0,line.x0-pad),Y0=Math.max(0,line.y0-pad),X1=Math.min(seg.w-1,line.x1+pad),Y1=Math.min(seg.h-1,line.y1+pad);
 const cw=X1-X0+1,ch=Y1-Y0+1,keep=new Uint8Array(cw*ch);
 for(let y=Y0;y<=Y1;y++)for(let x=X0;x<=X1;x++){const id=seg.labels[y*seg.w+x];if(id&&line.ids.has(id))keep[(y-Y0)*cw+(x-X0)]=1}
 // grow the kept ink by 1 px so anti-aliased edges stay
 const grow=new Uint8Array(cw*ch);for(let y=0;y<ch;y++)for(let x=0;x<cw;x++){if(!keep[y*cw+x])continue;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const yy=y+dy,xx=x+dx;if(yy>=0&&yy<ch&&xx>=0&&xx<cw)grow[yy*cw+xx]=1}}
 // long loops and tails (Đ, y, g in big handwriting) make a line box much taller than its letters, and the
 // recogniser shrinks the whole box to ~32 px: for such tall lines keep the rows holding the bulk of the ink
 let cy0=0,cy1=ch-1;if(opt.clipTails!==false&&seg.bigHand&&line.y1-line.y0>seg.size*2.4){const P=new Float32Array(ch);let tot=0;for(let y=0;y<ch;y++){let n=0;for(let x=0;x<cw;x++)n+=keep[y*cw+x];P[y]=n;tot+=n}
  if(tot){let a=0,acc=0;while(a<ch-1&&acc+P[a]<tot*.1)acc+=P[a++];let b=ch-1;acc=0;while(b>0&&acc+P[b]<tot*.1)acc+=P[b--];const core=Math.max(1,b-a),mg=core*.35;
   if(ch>core+2*mg+2){cy0=Math.max(0,Math.round(a-mg));cy1=Math.min(ch-1,Math.round(b+mg))}}}
 const W=Math.max(8,Math.round(cw*s)),H=Math.max(8,Math.round((cy1-cy0+1)*s)),out=new Uint8ClampedArray(W*H*4);
 for(let y=0;y<H;y++){const fy=clamp((y+.5)/s-.5+cy0,cy0,cy1),y0=Math.floor(fy),y1=Math.min(cy1,y0+1),ty=fy-y0;
  for(let x=0;x<W;x++){const fx=clamp((x+.5)/s-.5,0,cw-1),x0=Math.floor(fx),x1=Math.min(cw-1,x0+1),tx=fx-x0;
   const all=opt.mask===false,v=(px,py)=>all||grow[py*cw+px]?seg.gray[(py+Y0)*seg.w+px+X0]:255;
   const val=(v(x0,y0)*(1-tx)+v(x1,y0)*tx)*(1-ty)+(v(x0,y1)*(1-tx)+v(x1,y1)*tx)*ty;
   const k=(y*W+x)*4;out[k]=out[k+1]=out[k+2]=val;out[k+3]=255}}
 const li={width:W,height:H,data:out,scale:s,x0:X0,y0:Y0+cy0};return line.tilt&&opt.level!==false?level(li,line.tilt,Math.round(target*.5)):li}
// Levels a tilted line by a vertical shear (small angles: same as a rotation for the recogniser), then trims the
// blank rows, keeping `pad` px above and below the ink.
function level(li,t,pad){const W=li.width,H=li.height,d=li.data,o=new Uint8ClampedArray(W*H*4);let top=H,bot=-1;
 for(let x=0;x<W;x++){const sh=t*(x-W/2);for(let y=0;y<H;y++){const sy=y+sh,y0=Math.floor(sy),f=sy-y0,k=(y*W+x)*4;
   const a=y0>=0&&y0<H?d[(y0*W+x)*4]:255,b=y0+1>=0&&y0+1<H?d[((y0+1)*W+x)*4]:255,v=a*(1-f)+b*f;o[k]=o[k+1]=o[k+2]=v;o[k+3]=255;if(v<160){if(y<top)top=y;if(y>bot)bot=y}}}
 if(bot<0)return Object.assign(li,{data:o});const y0=Math.max(0,top-pad),y1=Math.min(H-1,bot+pad),h=y1-y0+1;
 return Object.assign({},li,{height:h,data:o.slice(y0*W*4,(y1+1)*W*4),leveled:t,shiftY:y0})}
// Whole page, normalised and rescaled for Tesseract's own page layout analysis (used for printed pages).
function pageImage(seg,opt){opt=opt||{};const target=opt.target||30,max=opt.max||5200;
 const s=opt.scale==='legacy'?(Math.max(seg.w,seg.h)<700?Math.min(2,1000/Math.max(seg.w,seg.h)):1):clamp(target/seg.size,.5,3);const k=Math.min(s,max/Math.max(seg.w,seg.h));
 let G=seg.gray;if(opt.dropGraphics&&seg.graphicIds&&seg.graphicIds.size){G=Float32Array.from(G);const L=seg.labels,gi=seg.graphicIds,w=seg.w;
  for(let i=0;i<G.length;i++)if(L[i]&&gi.has(L[i])){G[i]=255;}
  // also clear the 1-px anti-aliased rim around removed strokes
  for(let i=w+1;i<G.length-w-1;i++)if(!L[i]&&G[i]<255&&((L[i-1]&&gi.has(L[i-1]))||(L[i+1]&&gi.has(L[i+1]))||(L[i-w]&&gi.has(L[i-w]))||(L[i+w]&&gi.has(L[i+w]))))G[i]=255}
 const W=Math.round(seg.w*k),H=Math.round(seg.h*k),out=new Uint8ClampedArray(W*H*4);
 for(let y=0;y<H;y++){const fy=clamp((y+.5)/k-.5,0,seg.h-1),y0=Math.floor(fy),y1=Math.min(seg.h-1,y0+1),ty=fy-y0;
  for(let x=0;x<W;x++){const fx=clamp((x+.5)/k-.5,0,seg.w-1),x0=Math.floor(fx),x1=Math.min(seg.w-1,x0+1),tx=fx-x0,w=seg.w;
   const v=(G[y0*w+x0]*(1-tx)+G[y0*w+x1]*tx)*(1-ty)+(G[y1*w+x0]*(1-tx)+G[y1*w+x1]*tx)*ty,i=(y*W+x)*4;out[i]=out[i+1]=out[i+2]=v;out[i+3]=255}}
 return {width:W,height:H,data:out,scale:k}}
return {VERSION,normalise,segment,lineImage,pageImage,otsu,components,rotate90};
});
