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
 size=Math.max(size,minH*1.5);
 const graphics=[],core=[],marks=[];
 for(const c of comps){const fill=c.area/(c.w*c.h);
  if(c.area<3&&c.h<3){continue}// specks
  if(c.h>size*3.4||c.w>size*26||(c.w>size*7&&c.h<size*.25)||(c.w>size*7&&fill<.12&&c.h<size*.6)||(c.w>size*7&&c.h>size*2.2&&fill<.08)||(c.h>size*2.6&&c.w<size*.35)){graphics.push(c);continue}
  if(c.h>=size*.62||c.w>=size*1.1)core.push(c);else marks.push(c)}
 if(opt.method!=='chain'){const L=bands(core,marks,size,w,h,opt);if(L)return finishSeg(L,{w,h,g,labels,size,t,graphics})}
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
 return finishSeg(L,{w,h,g,labels,size,t,graphics})}
function finishSeg(L,o){L.sort((a,b)=>{const ov=Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0);if(ov>Math.min(a.y1-a.y0,b.y1-b.y0)*.5)return a.x0-b.x0;return (a.y0+a.y1)-(b.y0+b.y1)});
 return {w:o.w,h:o.h,gray:o.g,labels:o.labels,size:o.size,threshold:o.t,lines:L.map(l=>({x0:l.x0,y0:l.y0,x1:l.x1,y1:l.y1,ids:l.ids,parts:l.n})),graphics:o.graphics.length,graphicIds:new Set(o.graphics.map(c=>c.id))}}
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
 // marks: small parts in the valley belong to the line below when close to it (accents), else nearest
 for(const m of marks){let b=bandOf(m.my);const i=B.indexOf(b);if(i<B.length-1){const nb=B[i+1];if(m.my>b.peak&&(nb.peak-m.my)<(m.my-b.peak)*1.3)b=nb}b.cs.push(m)}
 const L=[];for(const b of B){if(!b.cs.length)continue;const cs=b.cs.slice().sort((a,c)=>a.x0-c.x0);let cur=null;
  for(const c of cs){if(cur&&c.x0-cur.x1>size*(opt.maxGap||9)){L.push(cur);cur=null}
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
 const W=Math.max(8,Math.round(cw*s)),H=Math.max(8,Math.round(ch*s)),out=new Uint8ClampedArray(W*H*4);
 for(let y=0;y<H;y++){const fy=clamp((y+.5)/s-.5,0,ch-1),y0=Math.floor(fy),y1=Math.min(ch-1,y0+1),ty=fy-y0;
  for(let x=0;x<W;x++){const fx=clamp((x+.5)/s-.5,0,cw-1),x0=Math.floor(fx),x1=Math.min(cw-1,x0+1),tx=fx-x0;
   const all=opt.mask===false,v=(px,py)=>all||grow[py*cw+px]?seg.gray[(py+Y0)*seg.w+px+X0]:255;
   const val=(v(x0,y0)*(1-tx)+v(x1,y0)*tx)*(1-ty)+(v(x0,y1)*(1-tx)+v(x1,y1)*tx)*ty;
   const k=(y*W+x)*4;out[k]=out[k+1]=out[k+2]=val;out[k+3]=255}}
 return {width:W,height:H,data:out,scale:s,x0:X0,y0:Y0}}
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
return {VERSION,normalise,segment,lineImage,pageImage,otsu,components};
});
