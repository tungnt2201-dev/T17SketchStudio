/* T17 Semantic Vision — pixel masks (segmentation results) in the Semantic Scene.
   A raster mask covers a normalised box of the image ({x,y,w,h}) with a small soft alpha grid
   (≤ 256 px on the long side, 16 grey levels, run-length encoded, base64) so a scene with several
   segments stays a few KB of JSON. Also converts masks to editable polygons for Sketch Focus.
   Works in the browser (window.T17RasterMask), in the worker (importScripts) and in Node (tests). */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.T17RasterMask=api})(typeof self!=='undefined'?self:this,function(){
'use strict';
const MAX_SIDE=256,LEVELS=15,r4=v=>Math.round(v*1e4)/1e4,clamp01=v=>v<0?0:v>1?1:v;
const B64='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64enc(bytes){let s='';for(let i=0;i<bytes.length;i+=3){const a=bytes[i],b=i+1<bytes.length?bytes[i+1]:0,c=i+2<bytes.length?bytes[i+2]:0,n=(a<<16)|(b<<8)|c;
 s+=B64[n>>18&63]+B64[n>>12&63]+(i+1<bytes.length?B64[n>>6&63]:'=')+(i+2<bytes.length?B64[n&63]:'=')}return s}
function b64dec(s){s=String(s).replace(/[^A-Za-z0-9+/]/g,'');const out=new Uint8Array(Math.floor(s.length*3/4));let o=0;
 for(let i=0;i<s.length;i+=4){const v=k=>k<s.length?B64.indexOf(s[k]):0,n=(v(i)<<18)|(v(i+1)<<12)|(v(i+2)<<6)|v(i+3);
  out[o++]=n>>16&255;if(i+2<s.length)out[o++]=n>>8&255;if(i+3<s.length)out[o++]=n&255}return out.subarray(0,o)}
// RLE of quantised levels: [level, run-1] byte pairs (run ≤ 256).
function rle(levels){const out=[];for(let i=0;i<levels.length;){const v=levels[i];let n=1;while(i+n<levels.length&&levels[i+n]===v&&n<256)n++;out.push(v,n-1);i+=n}return new Uint8Array(out)}
function unrle(bytes,size){const out=new Uint8Array(size);let o=0;for(let i=0;i+1<bytes.length&&o<size;i+=2){const v=Math.min(LEVELS,bytes[i]),n=bytes[i+1]+1;out.fill(v,o,Math.min(size,o+n));o+=n}return out}

// alpha: Float32Array (0..1) of W×H. Returns a raster mask or null when (almost) empty.
function fromAlpha(alpha,W,H,opts){
 const th=(opts&&opts.threshold)||.5,pad=(opts&&opts.pad)||2;let x0=W,y0=H,x1=-1,y1=-1,n=0;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(alpha[y*W+x]>=th){n++;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
 if(n<((opts&&opts.minPixels)||12))return null;
 x0=Math.max(0,x0-pad);y0=Math.max(0,y0-pad);x1=Math.min(W-1,x1+pad);y1=Math.min(H-1,y1+pad);
 const bw=x1-x0+1,bh=y1-y0+1,s=Math.min(1,MAX_SIDE/Math.max(bw,bh)),w=Math.max(1,Math.round(bw*s)),h=Math.max(1,Math.round(bh*s)),lv=new Uint8Array(w*h);
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){ // box-average the source pixels of each cell
  const sx0=x0+Math.floor(i*bw/w),sx1=x0+Math.max(Math.floor(i*bw/w)+1,Math.floor((i+1)*bw/w)),sy0=y0+Math.floor(j*bh/h),sy1=y0+Math.max(Math.floor(j*bh/h)+1,Math.floor((j+1)*bh/h));
  let sum=0,c=0;for(let y=sy0;y<sy1;y++)for(let x=sx0;x<sx1;x++){sum+=alpha[y*W+x];c++}lv[j*w+i]=Math.round(clamp01(sum/c)*LEVELS)}
 return {type:'raster',box:{x:r4(x0/W),y:r4(y0/H),w:r4(bw/W),h:r4(bh/H)},w,h,data:b64enc(rle(lv)),coverage:r4(n/(W*H))};
}
const cache=new WeakMap();
function grid(m){let g=cache.get(m);if(!g){const lv=unrle(b64dec(m.data),m.w*m.h);g=new Float32Array(lv.length);for(let i=0;i<lv.length;i++)g[i]=lv[i]/LEVELS;cache.set(m,g)}return g}
function valid(m){return !!(m&&m.type==='raster'&&m.box&&Number.isInteger(m.w)&&Number.isInteger(m.h)&&m.w>0&&m.h>0&&m.w<=1024&&m.h<=1024&&typeof m.data==='string'&&m.data.length>0)}
// Bilinear sample of the mask into a W×H alpha map (max-combined into `into` when given).
function sample(m,W,H,into){
 const out=into||new Float32Array(W*H);if(!valid(m))return out;const g=grid(m),b=m.box;
 const px0=Math.max(0,Math.floor(b.x*W)),px1=Math.min(W,Math.ceil((b.x+b.w)*W)),py0=Math.max(0,Math.floor(b.y*H)),py1=Math.min(H,Math.ceil((b.y+b.h)*H));
 for(let y=py0;y<py1;y++){const gy=((y+.5)/H-b.y)/b.h*m.h-.5,j=Math.floor(gy),fy=gy-j,j0=Math.max(0,Math.min(m.h-1,j)),j1=Math.max(0,Math.min(m.h-1,j+1));
  for(let x=px0;x<px1;x++){const gx=((x+.5)/W-b.x)/b.w*m.w-.5,i=Math.floor(gx),fx=gx-i,i0=Math.max(0,Math.min(m.w-1,i)),i1=Math.max(0,Math.min(m.w-1,i+1));
   const v=(g[j0*m.w+i0]*(1-fx)+g[j0*m.w+i1]*fx)*(1-fy)+(g[j1*m.w+i0]*(1-fx)+g[j1*m.w+i1]*fx)*fy;const k=y*W+x;if(v>out[k])out[k]=v}}
 return out;
}
function area(m){if(!valid(m))return 0;const g=grid(m);let s=0;for(const v of g)if(v>=.5)s++;return s/g.length*m.box.w*m.box.h}
function contains(m,x,y){if(!valid(m))return false;const b=m.box;if(x<b.x||y<b.y||x>b.x+b.w||y>b.y+b.h)return false;const i=Math.min(m.w-1,Math.floor((x-b.x)/b.w*m.w)),j=Math.min(m.h-1,Math.floor((y-b.y)/b.h*m.h));return grid(m)[j*m.w+i]>=.5}

// Outer contours (marching squares on the 0.5 level, Douglas–Peucker simplified) as normalised polygons,
// largest first — used for Convert to Selection (Sketch Focus edits polygons, not pixel grids).
function toPolygons(m,opts){
 if(!valid(m))return [];const g=grid(m),W=m.w+2,H=m.h+2,on=new Uint8Array(W*H);
 for(let j=0;j<m.h;j++)for(let i=0;i<m.w;i++)on[(j+1)*W+i+1]=g[j*m.w+i]>=.5?1:0;
 const seen=new Uint8Array(W*H),polys=[],DIRS=[[1,0],[0,1],[-1,0],[0,-1]];
 for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){
  if(!on[y*W+x]||on[y*W+x-1]||seen[y*W+x])continue; // left edge of a region not traced yet
  // flood the component so inner starts are skipped
  const st=[y*W+x];seen[y*W+x]=1;let cnt=0;while(st.length){const k=st.pop();cnt++;for(const [dx,dy] of DIRS){const n=k+dx+dy*W;if(on[n]&&!seen[n]){seen[n]=1;st.push(n)}}}
  // Moore-neighbour tracing of the outer boundary (pixel centres), clockwise in image coordinates
  const N8=[[-1,0],[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1]],at=(px,py)=>on[py*W+px]===1;
  const pts=[[x,y]];let cx=x,cy=y,bdir=0; // backtrack = west neighbour (empty by construction)
  const sx=x,sy=y;let firstB=-1;
  for(let guard=0;guard<8*W*H;guard++){let found=-1;
   for(let k=1;k<=8;k++){const d=(bdir+k)%8,nx=cx+N8[d][0],ny=cy+N8[d][1];if(at(nx,ny)){found=d;break}}
   if(found<0)break; // single pixel
   const nx=cx+N8[found][0],ny=cy+N8[found][1];
   // new backtrack: the neighbour checked just before `found`, seen from the new pixel
   const pd=(found+7)%8,bx=cx+N8[pd][0],by=cy+N8[pd][1];bdir=N8.findIndex(q=>q[0]===bx-nx&&q[1]===by-ny);
   if(cx===sx&&cy===sy){if(firstB<0)firstB=found;else if(found===firstB)break}
   cx=nx;cy=ny;if(cx===sx&&cy===sy)continue;pts.push([cx,cy])}
  if(pts.length>=4)polys.push({pts,cnt});
 }
 const b=m.box,tol=(opts&&opts.tolerance)||.9,minCells=(opts&&opts.minCells)||6;
 return polys.filter(p=>p.cnt>=minCells).sort((a,c)=>c.cnt-a.cnt).slice(0,(opts&&opts.max)||8).map(p=>dp(p.pts,tol).map(([px,py])=>[r4(clamp01(b.x+(px-.5)/m.w*b.w)),r4(clamp01(b.y+(py-.5)/m.h*b.h))])).filter(p=>p.length>=3);
}
function dp(pts,tol){if(pts.length<=4)return pts;const keep=new Uint8Array(pts.length);keep[0]=keep[pts.length-1]=1;const st=[[0,pts.length-1]];
 while(st.length){const [a,b]=st.pop();let md=-1,mi=-1;const [ax,ay]=pts[a],[bx,by]=pts[b],L=Math.hypot(bx-ax,by-ay)||1;
  for(let i=a+1;i<b;i++){const d=Math.abs((bx-ax)*(ay-pts[i][1])-(ax-pts[i][0])*(by-ay))/L;if(d>md){md=d;mi=i}}
  if(md>tol){keep[mi]=1;st.push([a,mi],[mi,b])}}
 return pts.filter((_,i)=>keep[i]);
}
// Untrusted JSON -> clean raster mask (or null).
function sanitize(m){
 if(!m||m.type!=='raster'||!m.box)return null;const n=v=>isFinite(v)?clamp01(+v):0;
 const o={type:'raster',box:{x:n(m.box.x),y:n(m.box.y),w:n(m.box.w),h:n(m.box.h)},w:Math.max(1,Math.min(1024,parseInt(m.w)||0)),h:Math.max(1,Math.min(1024,parseInt(m.h)||0)),data:String(m.data||'').slice(0,800000).replace(/[^A-Za-z0-9+/=]/g,''),coverage:n(m.coverage)};
 return valid(o)?o:null;
}
function translate(m,a,b){ // follows a bbox move/resize: a -> b (normalised boxes)
 if(!valid(m)||!a.w||!a.h)return m;const sx=b.w/a.w,sy=b.h/a.h;
 return Object.assign({},m,{box:{x:r4(b.x+(m.box.x-a.x)*sx),y:r4(b.y+(m.box.y-a.y)*sy),w:r4(m.box.w*sx),h:r4(m.box.h*sy)}});
}
return {fromAlpha,sample,area,contains,toPolygons,sanitize,valid,translate,grid,b64enc,b64dec,rle,unrle,LEVELS};
});
