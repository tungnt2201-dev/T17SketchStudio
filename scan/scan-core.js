/* T17 Smart Scan — image core (pure JavaScript, no dependencies, runs offline in a worker or in Node).
   Turns a photo of a document / handwritten page / sketch into a clean scan:
     page detection (paper vs background segmentation + convex hull + max-area quad + edge line fit)
     perspective rectification (homography), 90° rotation, deskew (projection-profile search)
     illumination flattening (closing-based paper background map with content guard, crease pass)
     denoise, ink enhancement, paper whitening, despeckle, Sauvola binarisation, blueprint rendering
     ruled / squared (ô ly) / grid / dot paper detection and removal that keeps pen strokes crossing the lines
     manual edits (erase / restore / protect) as vector operations, re-applied at any resolution.
   Every step reads the source and writes new buffers: the original photo is never modified. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.T17Scan=factory()})(typeof self!=='undefined'?self:this,function(){
'use strict';
const VERSION='1.0.0';
const clamp=(v,a,b)=>v<a?a:v>b?b:v;

/* ---------------- buffers ---------------- */
function makeImage(w,h,rgb){const d=new Uint8ClampedArray(w*h*4);const r=rgb?rgb[0]:255,g=rgb?rgb[1]:255,b=rgb?rgb[2]:255;for(let i=0;i<d.length;i+=4){d[i]=r;d[i+1]=g;d[i+2]=b;d[i+3]=255}return {width:w,height:h,data:d}}
function cloneImage(im){return {width:im.width,height:im.height,data:new Uint8ClampedArray(im.data)}}
function toGray(im){const n=im.width*im.height,d=im.data,g=new Float32Array(n);for(let i=0,j=0;i<n;i++,j+=4)g[i]=.299*d[j]+.587*d[j+1]+.114*d[j+2];return g}
function halve(im){const w=im.width>>1,h=im.height>>1,s=im.data,W=im.width,o=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const a=((2*y)*W+2*x)*4,b=a+W*4,k=(y*w+x)*4;for(let c=0;c<4;c++)o[k+c]=(s[a+c]+s[a+4+c]+s[b+c]+s[b+4+c]+2)>>2}
 return {width:w,height:h,data:o}}
function bilinearResize(im,w,h){const W=im.width,H=im.height,s=im.data,o=new Uint8ClampedArray(w*h*4),sx=W/w,sy=H/h;
 for(let y=0;y<h;y++){let fy=(y+.5)*sy-.5;if(fy<0)fy=0;const y0=Math.min(H-1,fy|0),y1=Math.min(H-1,y0+1),ty=fy-y0;
  for(let x=0;x<w;x++){let fx=(x+.5)*sx-.5;if(fx<0)fx=0;const x0=Math.min(W-1,fx|0),x1=Math.min(W-1,x0+1),tx=fx-x0;
   const a=(y0*W+x0)*4,b=(y0*W+x1)*4,c=(y1*W+x0)*4,e=(y1*W+x1)*4,k=(y*w+x)*4;
   for(let ch=0;ch<3;ch++){const top=s[a+ch]+(s[b+ch]-s[a+ch])*tx,bot=s[c+ch]+(s[e+ch]-s[c+ch])*tx;o[k+ch]=top+(bot-top)*ty}o[k+3]=255}}
 return {width:w,height:h,data:o}}
// Downscale by repeated 2x averaging (no aliasing) then bilinear for the remainder.
function resizeImage(im,w,h){w=Math.max(1,Math.round(w));h=Math.max(1,Math.round(h));if(w===im.width&&h===im.height)return cloneImage(im);
 let cur=im;while(cur.width>=w*2&&cur.height>=h*2&&cur.width>1&&cur.height>1)cur=halve(cur);return bilinearResize(cur,w,h)}
function fitLimit(w,h,limit){const s=limit?Math.min(1,limit/Math.max(w,h)):1;return [Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s)),s]}
function resizeF(f,w,h,nw,nh){const o=new Float32Array(nw*nh),sx=w/nw,sy=h/nh;
 for(let y=0;y<nh;y++){let fy=(y+.5)*sy-.5;if(fy<0)fy=0;const y0=Math.min(h-1,fy|0),y1=Math.min(h-1,y0+1),ty=fy-y0;
  for(let x=0;x<nw;x++){let fx=(x+.5)*sx-.5;if(fx<0)fx=0;const x0=Math.min(w-1,fx|0),x1=Math.min(w-1,x0+1),tx=fx-x0;
   const t=f[y0*w+x0]+(f[y0*w+x1]-f[y0*w+x0])*tx,b=f[y1*w+x0]+(f[y1*w+x1]-f[y1*w+x0])*tx;o[y*nw+x]=t+(b-t)*ty}}
 return o}

/* ---------------- filters on Float32 planes ---------------- */
function boxBlurF(f,w,h,r){if(r<1)return Float32Array.from(f);const t=new Float32Array(w*h),o=new Float32Array(w*h);
 for(let y=0;y<h;y++){const row=y*w;let s=0;for(let x=-r;x<=r;x++)s+=f[row+clamp(x,0,w-1)];
  for(let x=0;x<w;x++){t[row+x]=s/(2*r+1);s+=f[row+Math.min(w-1,x+r+1)]-f[row+Math.max(0,x-r)]}}
 const col=new Float32Array(w);for(let y=-r;y<=r;y++){const row=clamp(y,0,h-1)*w;for(let x=0;x<w;x++)col[x]+=t[row+x]}
 const n=2*r+1;for(let y=0;y<h;y++){const row=y*w,add=Math.min(h-1,y+r+1)*w,sub=Math.max(0,y-r)*w;for(let x=0;x<w;x++){o[row+x]=col[x]/n;col[x]+=t[add+x]-t[sub+x]}}
 return o}
function gaussF(f,w,h,r){let o=f;const b=Math.max(1,Math.round(r/1.7));for(let i=0;i<3;i++)o=boxBlurF(o,w,h,b);return o}
// van Herk / Gil-Werman running max/min (O(1) per pixel).
function runExt(line,n,r,isMax,out,g,hh){const k=2*r+1;
 for(let i=0;i<n;i++){g[i]=(i%k===0)?line[i]:(isMax?Math.max(g[i-1],line[i]):Math.min(g[i-1],line[i]))}
 for(let i=n-1;i>=0;i--){hh[i]=(i===n-1||(i+1)%k===0)?line[i]:(isMax?Math.max(hh[i+1],line[i]):Math.min(hh[i+1],line[i]))}
 for(let i=0;i<n;i++){const a=Math.max(0,i-r),b=Math.min(n-1,i+r);out[i]=isMax?Math.max(hh[a],g[b]):Math.min(hh[a],g[b])}}
function extFilter(f,w,h,r,isMax){if(r<1)return Float32Array.from(f);const o=new Float32Array(w*h),n=Math.max(w,h),line=new Float32Array(n),res=new Float32Array(n),g=new Float32Array(n),hh=new Float32Array(n);
 for(let y=0;y<h;y++){const row=y*w;for(let x=0;x<w;x++)line[x]=f[row+x];runExt(line,w,r,isMax,res,g,hh);for(let x=0;x<w;x++)o[row+x]=res[x]}
 for(let x=0;x<w;x++){for(let y=0;y<h;y++)line[y]=o[y*w+x];runExt(line,h,r,isMax,res,g,hh);for(let y=0;y<h;y++)o[y*w+x]=res[y]}
 return o}
const maxF=(f,w,h,r)=>extFilter(f,w,h,r,true),minF=(f,w,h,r)=>extFilter(f,w,h,r,false);
function otsu(vals,lo,hi){const B=256,hist=new Float64Array(B),sc=(B-1)/(hi-lo||1);let n=0;for(const v of vals){hist[clamp(Math.round((v-lo)*sc),0,B-1)]++;n++}
 let sum=0;for(let i=0;i<B;i++)sum+=i*hist[i];let sB=0,wB=0,best=0,th=0;
 for(let i=0;i<B;i++){wB+=hist[i];if(!wB)continue;const wF=n-wB;if(!wF)break;sB+=i*hist[i];const mB=sB/wB,mF=(sum-sB)/wF,v=wB*wF*(mB-mF)*(mB-mF);if(v>best){best=v;th=i}}
 return lo+(th+.5)/sc}
function percentile(arr,p,step){const s=[];const st=step||1;for(let i=0;i<arr.length;i+=st)s.push(arr[i]);s.sort((a,b)=>a-b);return s.length?s[clamp(Math.floor(p*(s.length-1)),0,s.length-1)]:0}

/* ---------------- connected components ---------------- */
// mask: Uint8Array (1 = foreground). Returns {labels:Int32Array, comps:[{id,area,x0,y0,x1,y1,sx,sy}]}.
function components(mask,w,h,maxComps){const lab=new Int32Array(w*h),comps=[],stack=new Int32Array(w*h);let id=0;
 for(let p=0;p<w*h;p++){if(!mask[p]||lab[p])continue;id++;if(maxComps&&id>maxComps)break;let sp=0;stack[sp++]=p;lab[p]=id;const c={id,area:0,x0:w,y0:h,x1:0,y1:0,sx:0,sy:0};
  while(sp){const q=stack[--sp],x=q%w,y=(q-x)/w;c.area++;c.sx+=x;c.sy+=y;if(x<c.x0)c.x0=x;if(x>c.x1)c.x1=x;if(y<c.y0)c.y0=y;if(y>c.y1)c.y1=y;
   if(x>0&&mask[q-1]&&!lab[q-1]){lab[q-1]=id;stack[sp++]=q-1}if(x<w-1&&mask[q+1]&&!lab[q+1]){lab[q+1]=id;stack[sp++]=q+1}
   if(y>0&&mask[q-w]&&!lab[q-w]){lab[q-w]=id;stack[sp++]=q-w}if(y<h-1&&mask[q+w]&&!lab[q+w]){lab[q+w]=id;stack[sp++]=q+w}}
  comps.push(c)}
 return {labels:lab,comps}}

/* ---------------- geometry ---------------- */
function cross(o,a,b){return (a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0])}
function convexHull(pts){if(pts.length<3)return pts.slice();const p=pts.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]),lo=[],up=[];
 for(const q of p){while(lo.length>=2&&cross(lo[lo.length-2],lo[lo.length-1],q)<=0)lo.pop();lo.push(q)}
 for(let i=p.length-1;i>=0;i--){const q=p[i];while(up.length>=2&&cross(up[up.length-2],up[up.length-1],q)<=0)up.pop();up.push(q)}
 lo.pop();up.pop();return lo.concat(up)}
function polyArea(p){let a=0;for(let i=0;i<p.length;i++){const q=p[i],r=p[(i+1)%p.length];a+=q[0]*r[1]-r[0]*q[1]}return Math.abs(a)/2}
// Visvalingam reduction of a closed polygon to at most n vertices.
function reduceHull(h,n){const p=h.slice();while(p.length>n){let bi=0,ba=Infinity;for(let i=0;i<p.length;i++){const a=Math.abs(cross(p[(i-1+p.length)%p.length],p[i],p[(i+1)%p.length]));if(a<ba){ba=a;bi=i}}p.splice(bi,1)}return p}
function maxAreaQuad(h){const n=h.length;if(n<4)return null;let best=-1,bq=null;
 const tri=(a,b,c)=>Math.abs(cross(h[a],h[b],h[c]))/2;
 for(let i=0;i<n;i++)for(let k=i+2;k<n;k++){let bj=-1,ba=-1;for(let j=i+1;j<k;j++){const a=tri(i,j,k);if(a>ba){ba=a;bj=j}}let bl=-1,bb=-1;for(let l=k+1;l<n+i;l++){const L=l%n;if(L===i)continue;const a=tri(k,L,i);if(a>bb){bb=a;bl=L}}
  if(bj<0||bl<0)continue;if(ba+bb>best){best=ba+bb;bq=[i,bj,k,bl]}}
 return bq?bq.map(i=>h[i].slice()):null}
// Orders 4 points as TL, TR, BR, BL.
function orderQuad(q){const c=[q.reduce((s,p)=>s+p[0],0)/4,q.reduce((s,p)=>s+p[1],0)/4];const s=q.slice().sort((a,b)=>Math.atan2(a[1]-c[1],a[0]-c[0])-Math.atan2(b[1]-c[1],b[0]-c[0]));
 // s is clockwise in image coords starting from the most "left-up" angle; rotate so TL (min x+y) is first
 let k=0,m=Infinity;for(let i=0;i<4;i++){const v=s[i][0]+s[i][1];if(v<m){m=v;k=i}}return [0,1,2,3].map(i=>s[(k+i)%4])}
function fitLine(pts){let mx=0,my=0;for(const p of pts){mx+=p[0];my+=p[1]}mx/=pts.length;my/=pts.length;let sxx=0,syy=0,sxy=0;for(const p of pts){const dx=p[0]-mx,dy=p[1]-my;sxx+=dx*dx;syy+=dy*dy;sxy+=dx*dy}
 const th=.5*Math.atan2(2*sxy,sxx-syy);return {p:[mx,my],d:[Math.cos(th),Math.sin(th)]}}
function intersect(a,b){const det=a.d[0]*b.d[1]-a.d[1]*b.d[0];if(Math.abs(det)<1e-9)return null;const t=((b.p[0]-a.p[0])*b.d[1]-(b.p[1]-a.p[1])*b.d[0])/det;return [a.p[0]+a.d[0]*t,a.p[1]+a.d[1]*t]}
function isConvexQuad(q){let s=0;for(let i=0;i<4;i++){const c=cross(q[i],q[(i+1)%4],q[(i+2)%4]);if(Math.abs(c)<1e-9)return false;const sg=Math.sign(c);if(!s)s=sg;else if(sg!==s)return false}return true}
function solve(A,b){const n=b.length;for(let i=0;i<n;i++){let p=i;for(let r=i+1;r<n;r++)if(Math.abs(A[r][i])>Math.abs(A[p][i]))p=r;[A[i],A[p]]=[A[p],A[i]];[b[i],b[p]]=[b[p],b[i]];const d=A[i][i];if(Math.abs(d)<1e-12)return null;
  for(let r=i+1;r<n;r++){const f=A[r][i]/d;for(let c=i;c<n;c++)A[r][c]-=f*A[i][c];b[r]-=f*b[i]}}
 const x=new Array(n);for(let i=n-1;i>=0;i--){let s=b[i];for(let c=i+1;c<n;c++)s-=A[i][c]*x[c];x[i]=s/A[i][i]}return x}
// Homography H (3x3, row-major, h33=1) mapping src points to dst points.
function homography(src,dst){const A=[],b=[];for(let i=0;i<4;i++){const [x,y]=src[i],[u,v]=dst[i];A.push([x,y,1,0,0,0,-u*x,-u*y]);b.push(u);A.push([0,0,0,x,y,1,-v*x,-v*y]);b.push(v)}
 const h=solve(A,b);return h?h.concat([1]):null}
function applyH(H,x,y){const z=H[6]*x+H[7]*y+H[8];return [(H[0]*x+H[1]*y+H[2])/z,(H[3]*x+H[4]*y+H[5])/z]}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const PAPER={a4:Math.SQRT2,letter:11/8.5,legal:14/8.5};
// Output size (long side ≤ limit) for a quad in pixel coords. aspect: auto | free | a4 | letter | legal.
// True width/height of a rectangle seen in perspective (pinhole camera, principal point at the image centre,
// unknown focal length; Zhang & He, "Whiteboard scanning"). Returns null when the view is nearly frontal.
function rectAspect(q,iw,ih){const c=[iw/2,ih/2],m=[q[0],q[1],q[3],q[2]].map(p=>[p[0]-c[0],p[1]-c[1],1]);
 const X=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],D=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 const k2=D(X(m[0],m[3]),m[2])/D(X(m[1],m[3]),m[2]),k3=D(X(m[0],m[3]),m[1])/D(X(m[2],m[3]),m[1]);
 const n2=[k2*m[1][0]-m[0][0],k2*m[1][1]-m[0][1],k2-1],n3=[k3*m[2][0]-m[0][0],k3*m[2][1]-m[0][1],k3-1];
 if(Math.abs(n2[2])<1e-4||Math.abs(n3[2])<1e-4)return null;const f2=-(n2[0]*n3[0]+n2[1]*n3[1])/(n2[2]*n3[2]);
 const diag=Math.hypot(iw,ih);if(!(f2>diag*diag*.09&&f2<diag*diag*25))return null;// implausible focal length: near-frontal or bad quad
 const r=Math.sqrt((n2[0]*n2[0]+n2[1]*n2[1]+f2*n2[2]*n2[2])/(n3[0]*n3[0]+n3[1]*n3[1]+f2*n3[2]*n3[2]));return isFinite(r)&&r>.1&&r<10?r:null}
function quadSize(q,aspect,limit,iw,ih){let W=Math.max(dist(q[0],q[1]),dist(q[3],q[2])),H=Math.max(dist(q[0],q[3]),dist(q[1],q[2]));
 if(iw&&ih){const wr=rectAspect(q,iw,ih);if(wr){const area=W*H;W=Math.sqrt(area*wr);H=W/wr}}
 const r=H/W,land=r<1,rr=land?1/r:r;let target=null;
 if(aspect&&PAPER[aspect])target=PAPER[aspect];else if(aspect!=='free'){for(const v of Object.values(PAPER))if(Math.abs(rr-v)/v<.045){target=v;break}}
 if(target){const area=W*H;if(land){H=Math.sqrt(area/target);W=H*target}else{W=Math.sqrt(area/target);H=W*target}}
 const [w,h]=fitLimit(W,H,limit);return [w,h,target]}
function warpPerspective(im,q,W,H){
 // pre-shrink the source when the page is much larger than the output (avoids aliasing)
 const qa=polyArea(q),ratio=Math.sqrt(qa/(W*H));let src=im,sc=1;
 if(ratio>1.8){sc=1.3/ratio;src=resizeImage(im,im.width*sc,im.height*sc);sc=src.width/im.width}
 const qs=q.map(p=>[p[0]*sc,p[1]*sc]),Hm=homography([[0,0],[W,0],[W,H],[0,H]],qs);if(!Hm)throw new Error('Khung giấy không hợp lệ');
 const sw=src.width,sh=src.height,s=src.data,o=new Uint8ClampedArray(W*H*4);
 for(let y=0;y<H;y++){const yy=y+.5;for(let x=0;x<W;x++){const xx=x+.5,z=Hm[6]*xx+Hm[7]*yy+Hm[8];let fx=(Hm[0]*xx+Hm[1]*yy+Hm[2])/z-.5,fy=(Hm[3]*xx+Hm[4]*yy+Hm[5])/z-.5;const k=(y*W+x)*4;
  if(fx<-1||fy<-1||fx>sw||fy>sh){o[k]=o[k+1]=o[k+2]=255;o[k+3]=255;continue}
  fx=clamp(fx,0,sw-1);fy=clamp(fy,0,sh-1);const x0=fx|0,y0=fy|0,x1=Math.min(sw-1,x0+1),y1=Math.min(sh-1,y0+1),tx=fx-x0,ty=fy-y0;
  const a=(y0*sw+x0)*4,b=(y0*sw+x1)*4,c=(y1*sw+x0)*4,e=(y1*sw+x1)*4;
  for(let ch=0;ch<3;ch++){const t=s[a+ch]+(s[b+ch]-s[a+ch])*tx,bt=s[c+ch]+(s[e+ch]-s[c+ch])*tx;o[k+ch]=t+(bt-t)*ty}o[k+3]=255}}
 return {width:W,height:H,data:o}}
function rotate90(im,k){k=((k%4)+4)%4;if(!k)return im;const w=im.width,h=im.height,W=k===2?w:h,H=k===2?h:w,s=im.data,o=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let X,Y;if(k===1){X=h-1-y;Y=x}else if(k===2){X=w-1-x;Y=h-1-y}else{X=y;Y=w-1-x}const a=(y*w+x)*4,b=(Y*W+X)*4;o[b]=s[a];o[b+1]=s[a+1];o[b+2]=s[a+2];o[b+3]=255}
 return {width:W,height:H,data:o}}
function rotateSmall(im,deg,fill){if(Math.abs(deg)<.01)return im;const w=im.width,h=im.height,s=im.data,o=new Uint8ClampedArray(w*h*4),a=deg*Math.PI/180,c=Math.cos(a),sn=Math.sin(a),cx=w/2,cy=h/2,f=fill||[255,255,255];
 for(let y=0;y<h;y++){const dy=y+.5-cy;for(let x=0;x<w;x++){const dx=x+.5-cx;let fx=c*dx+sn*dy+cx-.5,fy=-sn*dx+c*dy+cy-.5;const k=(y*w+x)*4;o[k+3]=255;
  if(fx<-.5||fy<-.5||fx>w-.5||fy>h-.5){o[k]=f[0];o[k+1]=f[1];o[k+2]=f[2];continue}
  fx=clamp(fx,0,w-1);fy=clamp(fy,0,h-1);const x0=fx|0,y0=fy|0,x1=Math.min(w-1,x0+1),y1=Math.min(h-1,y0+1),tx=fx-x0,ty=fy-y0,p=(y0*w+x0)*4,q=(y0*w+x1)*4,r=(y1*w+x0)*4,t=(y1*w+x1)*4;
  for(let ch=0;ch<3;ch++){const u=s[p+ch]+(s[q+ch]-s[p+ch])*tx,v=s[r+ch]+(s[t+ch]-s[r+ch])*tx;o[k+ch]=u+(v-u)*ty}}}
 return {width:w,height:h,data:o}}
function cropImage(im,r){const x0=clamp(Math.round(r[0]*im.width),0,im.width-1),y0=clamp(Math.round(r[1]*im.height),0,im.height-1),x1=clamp(Math.round(r[2]*im.width),x0+1,im.width),y1=clamp(Math.round(r[3]*im.height),y0+1,im.height);
 const w=x1-x0,h=y1-y0,o=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)o.set(im.data.subarray(((y0+y)*im.width+x0)*4,((y0+y)*im.width+x1)*4),y*w*4);return {width:w,height:h,data:o}}

/* ---------------- page detection ---------------- */
// Returns {quad:[[x,y]x4] normalised TL,TR,BR,BL, confidence 0..1, method}.
function detectPage(im){
 const [w,h]=fitLimit(im.width,im.height,420),sm=resizeImage(im,w,h),d=sm.data,n=w*h;
 const L=new Float32Array(n),P=new Float32Array(n);
 for(let i=0,j=0;i<n;i++,j+=4){const r=d[j],g=d[j+1],b=d[j+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b);L[i]=.299*r+.587*g+.114*b;P[i]=L[i]-1.1*(mx-mn)}
 // feature 2: colour distance from the table (median colour of a thin image border)
 const bs=[[],[],[]],bw=Math.max(2,Math.round(Math.min(w,h)*.02));for(let y=0;y<h;y++)for(let x=0;x<w;x++){if(x>=bw&&y>=bw&&x<w-bw&&y<h-bw)continue;const j=(y*w+x)*4;bs[0].push(d[j]);bs[1].push(d[j+1]);bs[2].push(d[j+2])}
 // chromaticity (shadow-invariant) plus a little brightness difference
 const med=bs.map(a=>{a.sort((p,q)=>p-q);return a[a.length>>1]}),ms=med[0]+med[1]+med[2]+1,mc=[med[0]/ms,med[1]/ms],mL=.299*med[0]+.587*med[1]+.114*med[2],D=new Float32Array(n);
 for(let i=0,j=0;i<n;i++,j+=4){const r=d[j],g=d[j+1],b=d[j+2],sm2=r+g+b+1;D[i]=520*Math.hypot(r/sm2-mc[0],g/sm2-mc[1])*Math.min(1,sm2/60)+.25*Math.abs(L[i]-mL)}
 const full={quad:[[0,0],[1,0],[1,1],[0,1]],confidence:.2,method:'full'},cands=[];
 for(const [F0,pols] of [[P,[1,-1]],[D,[1]]]){
 const Pb=gaussF(F0,w,h,Math.max(2,Math.round(Math.max(w,h)*.008)));
 let lo=Infinity,hi=-Infinity;for(const v of Pb){if(v<lo)lo=v;if(v>hi)hi=v}
 if(hi-lo<18)continue;
 const th=otsu(Pb,lo,hi);
 for(const pol of pols){
  const m=new Uint8Array(n);for(let i=0;i<n;i++)m[i]=(pol>0?Pb[i]>th:Pb[i]<th)?1:0;
  // open then close (removes small specks, fills text holes)
  const r=Math.max(2,Math.round(Math.max(w,h)*.01));let f=new Float32Array(n);for(let i=0;i<n;i++)f[i]=m[i];
  f=maxF(minF(f,w,h,r),w,h,r);f=minF(maxF(f,w,h,r*2),w,h,r*2);for(let i=0;i<n;i++)m[i]=f[i]>.5?1:0;
  const {labels,comps}=components(m,w,h,4000);
  for(const c of comps){const a=c.area/n;if(a<.06)continue;const tb=(c.x0<=1)+(c.y0<=1)+(c.x1>=w-2)+(c.y1>=h-2);
   // per-row extremes are enough for the convex hull; boundary pixels for the line fit
   const ext=[],bnd=[];for(let y=c.y0;y<=c.y1;y++){let a0=-1,a1=-1;for(let x=c.x0;x<=c.x1;x++)if(labels[y*w+x]===c.id){if(a0<0)a0=x;a1=x}if(a0>=0){ext.push([a0,y],[a1+1,y])}}
   for(let x=c.x0;x<=c.x1;x++){let b0=-1,b1=-1;for(let y=c.y0;y<=c.y1;y++)if(labels[y*w+x]===c.id){if(b0<0)b0=y;b1=y}if(b0>=0)bnd.push([x,b0],[x,b1+1])}
   const hull=reduceHull(convexHull(ext),60);let q=maxAreaQuad(hull);if(!q)continue;q=orderQuad(q);
   q=refineQuad(q,ext.concat(bnd),w,h)||q;
   const qa=polyArea(q),rect=Math.min(1,c.area/qa),cx=c.sx/c.area/w-.5,cy=c.sy/c.area/h-.5,central=1-Math.min(.6,Math.hypot(cx,cy));
   // inside vs outside contrast
   let si=0,ni=0,so=0,no=0;for(let i=0;i<n;i+=3){if(labels[i]===c.id){si+=Pb[i];ni++}else{so+=Pb[i];no++}}
   const contrast=ni&&no?Math.abs(si/ni-so/no)/(hi-lo):0;
   let score=Math.min(a,.92)*rect*rect*central*(.5+contrast);if(tb>=3)score*=.35;if(tb===4)score*=.3;
   cands.push({q,score,rect,a,tb,contrast,pol,feat:F0===D?"D":"P"})}
 }}
 if(!cands.length)return full;cands.sort((x,y)=>y.score-x.score);if(detectPage.debug)console.log(cands.map(c=>[c.score.toFixed(3),c.rect.toFixed(2),c.a.toFixed(2),c.tb,c.contrast.toFixed(2),c.pol,c.feat].join(" ")));const b=cands[0];
 if(b.tb===4||b.a>.97)return full;
 const conf=clamp(b.rect*1.1-.1,0,1)*clamp(b.contrast*2.2,0,1)*(b.tb>=2?.7:1);
 let quad=b.q.map(p=>[p[0]/w,p[1]/h]);const snapped=snapEdges(im,quad);if(snapped)quad=snapped;
 return {quad:quad.map(p=>[clamp(p[0],0,1),clamp(p[1],0,1)]),confidence:Math.round(clamp(conf,.05,.99)*100)/100,method:snapped?'segment+edges':'segment'};
}
// Sub-pixel refinement at higher resolution: along each side, find the strongest step of the
// paper/table contrast on the normal, then fit a robust line through those points.
function snapEdges(im,quadN){const [w,h]=fitLimit(im.width,im.height,1100),sm=resizeImage(im,w,h),d=sm.data,n=w*h,F=new Float32Array(n);
 // contrast feature = luminance minus saturation, but also colour: use the per-pixel RGB and compare along the normal
 for(let i=0,j=0;i<n;i++,j+=4){const r=d[j],g=d[j+1],b=d[j+2];F[i]=.299*r+.587*g+.114*b-.6*(Math.max(r,g,b)-Math.min(r,g,b))}
 const G=gaussF(F,w,h,1.2),q=quadN.map(p=>[p[0]*w,p[1]*h]),diag=Math.hypot(w,h),R=Math.max(6,Math.round(diag*.018)),lines=[];
 const at=(x,y)=>{if(x<0||y<0||x>w-1.001||y>h-1.001)return NaN;const x0=x|0,y0=y|0,tx=x-x0,ty=y-y0,i=y0*w+x0;return (G[i]*(1-tx)+G[i+1]*tx)*(1-ty)+(G[i+w]*(1-tx)+G[i+w+1]*tx)*ty};
 const cx=(q[0][0]+q[1][0]+q[2][0]+q[3][0])/4,cy=(q[0][1]+q[1][1]+q[2][1]+q[3][1])/4;
 for(let s=0;s<4;s++){const a=q[s],b=q[(s+1)%4],L=dist(a,b),ux=(b[0]-a[0])/L,uy=(b[1]-a[1])/L;let nx=uy,ny=-ux;
  const mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2;if((cx-mx)*nx+(cy-my)*ny>0){nx=-nx;ny=-ny} // normal points outwards
  const pts=[];for(let k=0;k<=48;k++){const t=.08+.84*k/48,px=a[0]+ux*L*t,py=a[1]+uy*L*t;let best=0,bo=null;
   for(let o=-R;o<=R;o+=.5){const v1=at(px+nx*(o-1.5),py+ny*(o-1.5)),v2=at(px+nx*(o+1.5),py+ny*(o+1.5));if(isNaN(v1)||isNaN(v2))continue;const gr=Math.abs(v1-v2);if(gr>best){best=gr;bo=o}}
   if(bo!==null&&best>6)pts.push([px+nx*bo,py+ny*bo])}
  if(pts.length<12)return null;let ln=fitLine(pts);
  for(let it=0;it<2;it++){const res=pts.map(p=>Math.abs((p[0]-ln.p[0])*ln.d[1]-(p[1]-ln.p[1])*ln.d[0])),srt=res.slice().sort((x,y)=>x-y),thr=Math.max(1,srt[srt.length>>1]*2.5),keep=pts.filter((p,i)=>res[i]<=thr);if(keep.length<8)break;ln=fitLine(keep)}
  lines.push(ln)}
 const r=[];for(let i=0;i<4;i++){const p=intersect(lines[(i+3)%4],lines[i]);if(!p||dist(p,q[i])>diag*.04)return null;r.push(p)}
 if(!isConvexQuad(r))return null;return r.map(p=>[p[0]/w,p[1]/h])}
// Fit a straight line to the boundary points of each side (ignoring the corners) and intersect them:
// gives accurate corners even when a corner is curled, torn or covered by a finger.
function refineQuad(q,pts,w,h){const diag=Math.hypot(w,h),tol=diag*.03,lines=[];
 for(let i=0;i<4;i++){const a=q[i],b=q[(i+1)%4],L=dist(a,b);if(L<5)return null;const ux=(b[0]-a[0])/L,uy=(b[1]-a[1])/L,sel=[];
  for(const p of pts){const t=((p[0]-a[0])*ux+(p[1]-a[1])*uy)/L;if(t<.12||t>.88)continue;const dd=Math.abs((p[0]-a[0])*uy-(p[1]-a[1])*ux);if(dd<tol)sel.push(p)}
  if(sel.length<6)return null;lines.push(fitLine(sel))}
 const r=[];for(let i=0;i<4;i++){const p=intersect(lines[(i+3)%4],lines[i]);if(!p||dist(p,q[i])>diag*.08)return null;r.push(p)}
 return isConvexQuad(r)?r:null}

/* ---------------- illumination ---------------- */
// Paper background map: per-channel closing (removes ink thinner than the radius) + blur, at low resolution.
// Areas that are far darker than the surrounding paper (photos, solid fills, big dark shapes) are treated as
// content: their background is interpolated from the paper around them instead of flattening them to white.
function backgroundMap(im,opt){opt=opt||{};const [w,h]=fitLimit(im.width,im.height,opt.size||560),sm=resizeImage(im,w,h),n=w*h,d=sm.data;
 const r=Math.max(2,Math.round(Math.max(w,h)*(opt.radius||.014))),guard=opt.guard==null?.6:opt.guard,ch=[];
 for(let c=0;c<3;c++){let f=new Float32Array(n);for(let i=0;i<n;i++)f[i]=d[i*4+c];f=minF(maxF(f,w,h,r),w,h,r);ch.push(f)}
 const Lb=new Float32Array(n);for(let i=0;i<n;i++)Lb[i]=.299*ch[0][i]+.587*ch[1][i]+.114*ch[2][i];
 const er=Math.max(r*4,Math.round(Math.max(w,h)*.1)),env=gaussF(maxF(Lb,w,h,er),w,h,r*3),valid=new Float32Array(n);let bad=0;
 for(let i=0;i<n;i++){valid[i]=Lb[i]>=guard*env[i]?1:0;if(!valid[i])bad++}
 if(bad){const R=r*5,vb=boxBlurF(valid,w,h,R);for(let c=0;c<3;c++){const f=ch[c],m=new Float32Array(n);for(let i=0;i<n;i++)m[i]=f[i]*valid[i];const mb=boxBlurF(m,w,h,R);
   let gs=0,gn=0;for(let i=0;i<n;i++)if(valid[i]){gs+=f[i];gn++}const g=gn?gs/gn:255;
   for(let i=0;i<n;i++)if(!valid[i])f[i]=vb[i]>.02?mb[i]/vb[i]:g}}
 for(let c=0;c<3;c++)ch[c]=gaussF(ch[c],w,h,r);
 let paper=[0,0,0],pn=0;for(let i=0;i<n;i+=2){if(valid[i]){paper[0]+=ch[0][i];paper[1]+=ch[1][i];paper[2]+=ch[2][i];pn++}}paper=paper.map(v=>pn?v/pn:255);
 return {w,h,ch,paper,content:bad/n}}
// Divides the image by its paper background. strength 0..1; keepTint keeps the average paper colour.
function flatten(im,bg,strength,keepTint){const W=im.width,H=im.height,s=im.data,o=new Uint8ClampedArray(s.length),bw=bg.w,bh=bg.h,sx=bw/W,sy=bh/H,st=clamp(strength,0,1);
 const tgt=keepTint?bg.paper:[255,255,255];
 for(let y=0;y<H;y++){let fy=(y+.5)*sy-.5;if(fy<0)fy=0;const y0=Math.min(bh-1,fy|0),y1=Math.min(bh-1,y0+1),ty=fy-y0;
  for(let x=0;x<W;x++){let fx=(x+.5)*sx-.5;if(fx<0)fx=0;const x0=Math.min(bw-1,fx|0),x1=Math.min(bw-1,x0+1),tx=fx-x0,k=(y*W+x)*4;
   for(let c=0;c<3;c++){const f=bg.ch[c],a=f[y0*bw+x0],b=f[y0*bw+x1],e=f[y1*bw+x0],g=f[y1*bw+x1],v=(a+(b-a)*tx)*(1-ty)+(e+(g-e)*tx)*ty;
    const bgv=Math.max(8,v*st+bg.paper[c]*(1-st));o[k+c]=s[k+c]/bgv*tgt[c]}o[k+3]=255}}
 return {width:W,height:H,data:o}}

/* ---------------- enhancement ---------------- */
function edgeAwareSmooth(im,amount){if(amount<=0)return im;const w=im.width,h=im.height,s=im.data,n=w*h,L=toGray(im),Lb=boxBlurF(L,w,h,1),o=new Uint8ClampedArray(s);
 const planes=[0,1,2].map(c=>{const f=new Float32Array(n);for(let i=0;i<n;i++)f[i]=s[i*4+c];return boxBlurF(f,w,h,1)});
 for(let i=0;i<n;i++){const e=Math.abs(L[i]-Lb[i]),k=amount*clamp(1-e/18,0,1);if(k<=0)continue;for(let c=0;c<3;c++)o[i*4+c]=s[i*4+c]+(planes[c][i]-s[i*4+c])*k}
 return {width:w,height:h,data:o}}
function unsharp(im,amount,radius){if(amount<=0)return im;const w=im.width,h=im.height,s=im.data,n=w*h,L=toGray(im),Lb=gaussF(L,w,h,radius||1.5),o=new Uint8ClampedArray(s);
 for(let i=0;i<n;i++){const dl=(L[i]-Lb[i])*amount*1.6;if(dl===0)continue;for(let c=0;c<3;c++)o[i*4+c]=s[i*4+c]+dl}
 return {width:w,height:h,data:o}}
// Paper whitening + ink strengthening on a flattened image. Keeps hue: each channel's distance from white is scaled.
function inkLevels(im,p){const w=im.width,h=im.height,s=im.data,n=w*h,o=new Uint8ClampedArray(s.length);
 const tW=.02+.2*clamp(p.clean,0,1),bp=.18*clamp(p.boost,0,1),gam=1/(1+1.6*clamp(p.boost,0,1)),sat=p.sat==null?1:p.sat,ink=new Float32Array(n);
 for(let i=0,j=0;i<n;i++,j+=4){const r=s[j],g=s[j+1],b=s[j+2],L=.299*r+.587*g+.114*b,dk=1-L/255;let dn=(dk-tW)/Math.max(.05,1-tW-bp);dn=dn<=0?0:dn>=1?1:Math.pow(dn,gam);ink[i]=dn;
  if(dk<=.002){o[j]=o[j+1]=o[j+2]=255;o[j+3]=255;continue}
  const k=dn/dk,Ln=255*(1-dn);let R=255-(255-r)*k,G=255-(255-g)*k,B=255-(255-b)*k;const Lm=.299*R+.587*G+.114*B;
  R=Ln+(R-Lm)*sat;G=Ln+(G-Lm)*sat;B=Ln+(B-Lm)*sat;o[j]=R;o[j+1]=G;o[j+2]=B;o[j+3]=255}
 return {image:{width:w,height:h,data:o},ink}}
function sauvola(L,w,h,win,k){const W=w+1,I=new Float64Array(W*(h+1)),I2=new Float64Array(W*(h+1)),o=new Uint8Array(w*h);
 for(let y=0;y<h;y++){let s=0,s2=0;for(let x=0;x<w;x++){const v=L[y*w+x];s+=v;s2+=v*v;I[(y+1)*W+x+1]=I[y*W+x+1]+s;I2[(y+1)*W+x+1]=I2[y*W+x+1]+s2}}
 const r=win>>1;for(let y=0;y<h;y++){const y0=Math.max(0,y-r),y1=Math.min(h,y+r+1);for(let x=0;x<w;x++){const x0=Math.max(0,x-r),x1=Math.min(w,x+r+1),N=(x1-x0)*(y1-y0);
  const S=I[y1*W+x1]-I[y0*W+x1]-I[y1*W+x0]+I[y0*W+x0],S2=I2[y1*W+x1]-I2[y0*W+x1]-I2[y1*W+x0]+I2[y0*W+x0],m=S/N,sd=Math.sqrt(Math.max(0,S2/N-m*m));
  o[y*w+x]=L[y*w+x]<m*(1+k*(sd/128-1))?1:0}}
 return o}
// Removes small isolated ink specks (dust, noise, paper fibres) but keeps dots of i / j, periods and diacritics,
// which are darker and compact.
function despeckle(im,ink,amount,protect){if(amount<=0)return 0;const w=im.width,h=im.height,n=w*h,m=new Uint8Array(n);for(let i=0;i<n;i++)m[i]=ink[i]>.22?1:0;
 const {labels,comps}=components(m,w,h),base=Math.max(w,h)*.0032,amin=base*base*(.4+1.6*amount),s=im.data;let removed=0;
 const kill=new Uint8Array(comps.length+1);
 // Vietnamese diacritics, i/j dots and punctuation sit right next to a letter: small marks close to a bigger
 // stroke are writing, not dirt. Map of "near a real stroke" = big components dilated by ~1 x-height.
 const big=new Float32Array(n);let anyBig=false;for(const c of comps)if(c.area>amin*1.5){anyBig=true;for(let y=c.y0;y<=c.y1;y++)for(let x=c.x0;x<=c.x1;x++){const i=y*w+x;if(labels[i]===c.id)big[i]=1}}
 const near=anyBig?maxF(big,w,h,Math.max(3,Math.round(Math.max(w,h)*.011))):big;
 for(const c of comps){if(c.area>amin)continue;
  const cx=Math.round(c.sx/c.area),cy=Math.round(c.sy/c.area);if(near[cy*w+cx]>0)continue;let sum=0;for(let y=c.y0;y<=c.y1;y++)for(let x=c.x0;x<=c.x1;x++){const i=y*w+x;if(labels[i]===c.id)sum+=ink[i]}
  const mean=sum/c.area,tiny=c.area<amin*.25;if(tiny||mean<.45+.25*(1-amount)){kill[c.id]=1;removed++}}
 if(!removed)return 0;for(let i=0;i<n;i++){const l=labels[i];if(l&&kill[l]&&!(protect&&protect[i])){s[i*4]=s[i*4+1]=s[i*4+2]=255;ink[i]=0}}
 return removed}

/* ---------------- deskew ---------------- */
// Projection-profile search: the rotation that makes text lines / ruled lines most horizontal gives the
// most "peaky" row histogram. Returns degrees to rotate (clockwise positive in image coords).
function estimateSkew(im,range){range=range||8;const [w,h]=fitLimit(im.width,im.height,900),sm=resizeImage(im,w,h),L=toGray(sm),bg=gaussF(maxF(L,w,h,6),w,h,6),pts=[];
 for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){const i=y*w+x;if(L[i]<bg[i]*.78)pts.push(x-w/2,y-h/2)}
 if(pts.length<200)return 0;
 const step=Math.max(1,Math.floor(pts.length/2/60000))*2,H2=Math.ceil(Math.hypot(w,h))+4,hist=new Float32Array(H2);
 const score=a=>{const r=a*Math.PI/180,c=Math.cos(r),s=Math.sin(r);hist.fill(0);for(let i=0;i<pts.length;i+=step){const yy=-s*pts[i]+c*pts[i+1]+H2/2;hist[yy|0]++}let e=0;for(let i=1;i<H2;i++){const d=hist[i]-hist[i-1];e+=d*d}return e};
 let best=0,bs=-1;for(let a=-range;a<=range+1e-9;a+=.5){const v=score(a);if(v>bs){bs=v;best=a}}
 for(let a=best-.5;a<=best+.5+1e-9;a+=.1){const v=score(a);if(v>bs){bs=v;best=a}}
 const flat=score(0);if(bs<flat*1.04)return 0; // no clear improvement: leave it
 return Math.round(-best*10)/10}

/* ---------------- paper pattern (ruled / ô ly / grid / dots) ---------------- */
function darknessMap(im){const n=im.width*im.height,s=im.data,d=new Float32Array(n);for(let i=0,j=0;i<n;i++,j+=4)d[i]=1-(.299*s[j]+.587*s[j+1]+.114*s[j+2])/255;return d}
// Median of darkness for each line of the plane (rows when axis 0, columns when axis 1), in [from,to) along the line.
function lineMedians(d,w,h,axis,from,to){const N=axis?w:h,out=new Float32Array(N),B=64,hist=new Uint32Array(B);
 for(let j=0;j<N;j++){hist.fill(0);let cnt=0;for(let i=from;i<to;i+=2){const v=axis?d[i*w+j]:d[j*w+i];hist[Math.min(B-1,(v<0?0:v)*B|0)]++;cnt++}
  let acc=0,m=0;for(let b=0;b<B;b++){acc+=hist[b];if(acc*2>=cnt){m=(b+.5)/B;break}}out[j]=m}
 return out}
function findBands(prof,thr,maxThick){const bands=[];let s=-1;for(let j=0;j<=prof.length;j++){const on=j<prof.length&&prof[j]>thr;if(on&&s<0)s=j;else if(!on&&s>=0){const e=j-1;if(e-s+1<=maxThick){let wsum=0,c=0,pk=0;for(let k=s;k<=e;k++){wsum+=prof[k];c+=k*prof[k];pk=Math.max(pk,prof[k])}bands.push({c:c/wsum,a:s,b:e,peak:pk})}s=-1}}return bands}
function spacingOf(bands){if(bands.length<4)return null;const ds=[];for(let i=1;i<bands.length;i++)ds.push(bands[i].c-bands[i-1].c);const s=ds.slice().sort((a,b)=>a-b),med=s[s.length>>1];
 let ok=0;for(const d of ds){const k=Math.round(d/med);if(k>=1&&Math.abs(d-k*med)<med*.18)ok++}return {spacing:med,regular:ok/ds.length}}
function axisLines(d,w,h,axis){const len=axis?h:w,N=axis?w:h,S=8,strips=[];
 // average of strip medians: a ruling that drifts by a few pixels across the page still gives a sharp peak
 const full=new Float32Array(N),K=6;for(let k=0;k<K;k++){const a=Math.round(len*(.04+.92*k/K)),b=Math.round(len*(.04+.92*(k+1)/K)),pr=lineMedians(d,w,h,axis,a,b);for(let j=0;j<N;j++)full[j]+=pr[j]/K}
 // local paper floor (median of the profile) so tinted paper does not count as a line
 const floor=percentile(full,.5),thr=Math.max(.035,floor+.03),maxT=Math.max(3,Math.round(N*.006));
 const edge=Math.max(2,N*.012),bands=findBands(full,thr,maxT).filter(b=>b.c>edge&&b.c<N-1-edge);if(!bands.length)return {bands:[],spacing:null,regular:0};
 const sp=spacingOf(bands)||{spacing:null,regular:0};
 // strip-wise centres (lines on a slightly curved page are not perfectly straight)
 for(let s=0;s<S;s++){const a=Math.round(len*s/S),b=Math.round(len*(s+1)/S);strips.push({mid:(a+b)/2,prof:lineMedians(d,w,h,axis,a,b)})}
 for(const bd of bands){bd.cs=[];bd.dark=bd.peak;for(const st of strips){let best=bd.c,bv=-1;const R=Math.max(2,Math.round((sp.spacing||N*.02)*.3));for(let j=Math.max(0,Math.round(bd.c)-R);j<=Math.min(N-1,Math.round(bd.c)+R);j++)if(st.prof[j]>bv){bv=st.prof[j];best=j}
   bd.cs.push([st.mid,bv>thr*.7?best:bd.c]);if(bv>thr*.7)bd.cover=(bd.cover||0)+1/S}
  bd.half=Math.max(1,(bd.b-bd.a+1)/2+.8)}
 // a paper ruling runs across the whole page, margin to margin (a line of text stops short of the edges)
 let long=bands.filter(b=>(b.cover||0)>=.75);const sp2=spacingOf(long)||{spacing:null,regular:0};
 return {bands:long,spacing:sp2.spacing,regular:sp2.regular,floor}}
// A ruling that carries a line of writing is widened and darkened by the letters, so it is dropped as
// "not a faint paper line"; on a regular pattern the gap it leaves is a whole multiple of the spacing,
// so it is put back where the neighbouring rulings say it must be (their per-strip drift interpolated).
function fillGaps(list,sp){if(!sp||list.length<4)return list;list=list.slice().sort((x,y)=>x.c-y.c);const add=[];
 for(let i=1;i<list.length;i++){const A=list[i-1],B=list[i],gap=B.c-A.c,k=Math.round(gap/sp);if(k<2||k>4||Math.abs(gap-k*sp)>sp*.3)continue;
  for(let j=1;j<k;j++){const u=j/k,c=A.c+gap*u,ha=Math.min(A.half,B.half);add.push({c,a:Math.round(c-ha+.8),b:Math.round(c+ha-.8),peak:Math.min(A.dark,B.dark),dark:Math.min(A.dark,B.dark),half:ha,filled:true,
   cs:A.cs.map((p,s)=>[p[0],p[1]+(B.cs[s][1]-p[1])*u])})}}
 return add.length?list.concat(add).sort((x,y)=>x.c-y.c):list}
function bandCentre(bd,t){const cs=bd.cs;if(t<=cs[0][0])return cs[0][1];for(let i=1;i<cs.length;i++)if(t<=cs[i][0]){const a=cs[i-1],b=cs[i],u=(t-a[0])/(b[0]-a[0]);return a[1]+(b[1]-a[1])*u}return cs[cs.length-1][1]}
function lineColour(im,d,bands,axis){const w=im.width,h=im.height,s=im.data;let r=0,g=0,b=0,n=0;for(const bd of bands){const len=axis?h:w;for(let t=0;t<len;t+=7){const j=Math.round(bandCentre(bd,t));if(j<0||j>=(axis?w:h))continue;const i=axis?t*w+j:j*w+t;if(d[i]<.03||d[i]>.6)continue;r+=s[i*4];g+=s[i*4+1];b+=s[i*4+2];n++}}return n?[r/n,g/n,b/n]:null}
function detectDots(d,w,h){const n=w*h,m=new Uint8Array(n);for(let i=0;i<n;i++)m[i]=d[i]>.12?1:0;const {comps}=components(m,w,h,200000),S=Math.max(w,h),maxA=Math.pow(S*.0045,2),maxB=S*.007,minA=Math.max(2,Math.pow(S*.0007,2)),dots=[];
 for(const c of comps){if(c.area>maxA||c.area<minA||c.x1-c.x0>maxB||c.y1-c.y0>maxB)continue;dots.push([c.sx/c.area,c.sy/c.area,c.id])}
 if(dots.length<40)return null;
 // nearest-neighbour spacing on a coarse grid
 const cell=Math.max(4,S*.02),grid=new Map(),key=(x,y)=>(x|0)+','+(y|0);for(const p of dots){const k=key(p[0]/cell,p[1]/cell);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(p)}
 const nn=[];for(const p of dots){let best=Infinity;const gx=p[0]/cell|0,gy=p[1]/cell|0;for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){const L=grid.get((gx+a)+','+(gy+b));if(L)for(const q of L)if(q!==p){const dd=Math.hypot(q[0]-p[0],q[1]-p[1]);if(dd<best)best=dd}}if(best<Infinity)nn.push(best)}
 if(nn.length<30)return null;nn.sort((a,b)=>a-b);const med=nn[nn.length>>1];let ok=0;for(const v of nn)if(Math.abs(v-med)<med*.2)ok++;
 const regular=ok/nn.length,area=w*h/(med*med);if(regular<.55||dots.length<area*.25||med<S*.008)return null;
 return {spacing:med,regular,count:dots.length,ids:new Set(dots.map(p=>p[2]))}}
// Returns {type:'none'|'ruled'|'squared'|'grid'|'dots', label, h, v, dots, spacing, colour, confidence}.
function detectPattern(im){const w=im.width,h=im.height,d=darknessMap(im);
 const H=axisLines(d,w,h,0),V=axisLines(d,w,h,1);
 const okH=H.bands.length>=4&&H.regular>=.5,okV=V.bands.length>=4&&V.regular>=.5;
 // printed tables and borders are dark; paper rulings are faint
 // and thin compared with their spacing
 const faint=(b,sp)=>b.filter(x=>x.dark<.5&&(x.b-x.a+1)<=Math.max(4,(sp||0)*.35));let hb=okH?faint(H.bands,H.spacing):[],vb=okV?faint(V.bands,V.spacing):[];
 if(hb.length<4)hb=[];if(vb.length<4)vb=[];hb=fillGaps(hb,H.spacing);vb=fillGaps(vb,V.spacing);
 // a single vertical margin line on ruled paper
 if(hb.length&&!vb.length){const m=V.bands.filter(b=>b.dark<.5&&b.b-b.a<6);if(m.length&&m.length<=2)vb=m}
 const out={type:'none',label:'Giấy trơn',h:hb,v:vb,dots:null,spacing:null,colour:null,confidence:0,w,h_:h};
 if(hb.length&&vb.length>=4){const r=V.spacing/H.spacing;out.type=(r>3.4&&r<4.6)?'squared':'grid';out.label=out.type==='squared'?'Giấy ô ly (4 dòng kẻ trong mỗi ô)':'Giấy kẻ ô vuông (grid)';out.spacing=H.spacing;out.confidence=Math.min(H.regular,V.regular)}
 else if(hb.length){out.type='ruled';out.label='Giấy kẻ ngang'+(vb.length?' có lề':'');out.spacing=H.spacing;out.confidence=H.regular}
 else{const dots=detectDots(d,w,h);if(dots){out.type='dots';out.label='Giấy chấm (dot grid)';out.dots=dots;out.spacing=dots.spacing;out.confidence=dots.regular;out.v=vb=[]}
  else if(vb.length>=4){out.type='ruled';out.label='Giấy kẻ dọc';out.spacing=V.spacing;out.confidence=V.regular}}
 if(out.type!=='none'){out.colour=lineColour(im,d,hb.length?hb:vb,hb.length?0:1);out.lines=hb.length+vb.length;out.label+=(out.lines?' · '+out.lines+' đường':'')+(out.dots?' · '+out.dots.count+' chấm':'')}
 return out}
// 1-D running max/min along one axis (0 = horizontal, 1 = vertical).
function ext1(f,w,h,r,isMax,axis){const o=new Float32Array(w*h),N=axis?h:w,M=axis?w:h,line=new Float32Array(N),res=new Float32Array(N),g=new Float32Array(N),hh=new Float32Array(N);
 for(let j=0;j<M;j++){for(let i=0;i<N;i++)line[i]=axis?f[i*w+j]:f[j*w+i];runExt(line,N,r,isMax,res,g,hh);for(let i=0;i<N;i++){if(axis)o[i*w+j]=res[i];else o[j*w+i]=res[i]}}
 return o}
// Removes the detected pattern without touching the writing:
//  - only inside a zone that follows each detected ruling (works on slightly curved pages)
//  - a pixel belongs to the ruling if a long straight opening along the ruling direction keeps it and the
//    opening is faint (paper rulings are faint; a long dark pen or pencil line is drawing, not paper)
//  - ink on top of the ruling is darker than the ruling itself (top-hat residual) and is kept
//  - where a stroke crosses the ruling (ink on both sides), the gap is bridged by interpolation.
function removePattern(im,pat,strength,protect){if(!pat||pat.type==='none')return {removed:0};const w=im.width,h=im.height,s=im.data,d=darknessMap(im),st=clamp(strength==null?1:strength,0,1);let removed=0;
 const darks=[].concat(pat.h||[],pat.v||[]).map(b=>b.dark).sort((x,y)=>x-y),ld=darks.length?Math.max(.05,darks[darks.length>>1]):.2;
 const lineMax=Math.min(.75,ld*1.7+.12*st+.05),inkRes=.1+.12*(1-st),inkThr=Math.max(.18,ld*1.3+.06),S=Math.max(w,h),rL=Math.max(5,Math.round(S*.009));
 // both directions are measured on the untouched page (removing one set first would cut the other into dashes)
 const rm=new Uint8Array(w*h);
 const mark=(bands,axis)=>{if(!bands.length)return;const len=axis?h:w,N=axis?w:h,zone=new Uint8Array(w*h),sp=pat.spacing||N*.03;
  for(const bd of bands){const ext=bd.half+Math.max(2,Math.min(sp*.22,S*.006));for(let t=0;t<len;t++){const c=bandCentre(bd,t),j0=Math.max(0,Math.floor(c-ext)),j1=Math.min(N-1,Math.ceil(c+ext));for(let j=j0;j<=j1;j++)zone[axis?t*w+j:j*w+t]=1}}
  const open=ext1(ext1(d,w,h,rL,false,axis),w,h,rL,true,axis),bit=axis?2:1;
  for(let i=0;i<w*h;i++){if(!zone[i]||d[i]<.025||(protect&&protect[i]))continue;const o=open[i];if(o<.03||o>lineMax)continue;if(d[i]-o>inkRes)continue;rm[i]|=bit}};
 mark(pat.h||[],0);mark(pat.v||[],1);
 // fill: bridge strokes that cross a ruling (ink on both sides, across the ruling), otherwise paper white
 const out=new Uint8ClampedArray(s);
 for(let i=0;i<w*h;i++){const r=rm[i];if(!r)continue;const x=i%w,y=(i-x)/w;let done=false;
  for(const axis of [0,1]){if(!(r&(axis?2:1)))continue;const st2=axis?1:w,pos=axis?x:y,lim=axis?w:h;let a=-1,b=-1;
   for(let k=1;k<=8&&pos-k>=0;k++){const q=i-k*st2;if(!rm[q]){a=q;break}}for(let k=1;k<=8&&pos+k<lim;k++){const q=i+k*st2;if(!rm[q]){b=q;break}}
   if(a>=0&&b>=0&&d[a]>inkThr&&d[b]>inkThr){const da=(i-a)/st2,db=(b-i)/st2,u=da/(da+db);for(let c=0;c<3;c++)out[i*4+c]=s[a*4+c]+(s[b*4+c]-s[a*4+c])*u;done=true;break}}
  if(!done){out[i*4]=out[i*4+1]=out[i*4+2]=255}removed++}
 s.set(out);for(let i=0;i<w*h;i++)if(rm[i])d[i]=1-(.299*s[i*4]+.587*s[i*4+1]+.114*s[i*4+2])/255;
 if(pat.dots){const m=new Uint8Array(w*h);for(let i=0;i<w*h;i++)m[i]=d[i]>.07?1:0;const {labels,comps}=components(m,w,h),maxA=Math.pow(S*.0045,2),maxB=S*.007;
  const kill=new Uint8Array(comps.length+1);for(const c of comps)if(c.area<=maxA&&c.x1-c.x0<=maxB&&c.y1-c.y0<=maxB){// dark compact blobs are punctuation, not printed dots
    let sum=0;for(let y=c.y0;y<=c.y1;y++)for(let x=c.x0;x<=c.x1;x++){const i=y*w+x;if(labels[i]===c.id)sum+=d[i]}if(sum/c.area<.55)kill[c.id]=1}
  for(let i=0;i<w*h;i++){const l=labels[i];if(l&&kill[l]&&!(protect&&protect[i])){s[i*4]=s[i*4+1]=s[i*4+2]=255;removed++}}}
 return {removed}}

/* ---------------- manual edits (vector, normalised page coordinates) ---------------- */
function rasterPoly(poly,w,h,m,val){if(!poly||poly.length<3)return;const P=poly.map(p=>[p[0]*w,p[1]*h]);let y0=h,y1=0;for(const p of P){y0=Math.min(y0,p[1]);y1=Math.max(y1,p[1])}
 for(let y=Math.max(0,Math.floor(y0));y<=Math.min(h-1,Math.ceil(y1));y++){const yc=y+.5,xs=[];for(let i=0,j=P.length-1;i<P.length;j=i++){const a=P[i],b=P[j];if((a[1]>yc)!==(b[1]>yc))xs.push(a[0]+(yc-a[1])/(b[1]-a[1])*(b[0]-a[0]))}
  xs.sort((a,b)=>a-b);for(let k=0;k+1<xs.length;k+=2){const xa=Math.max(0,Math.ceil(xs[k]-.5)),xb=Math.min(w-1,Math.floor(xs[k+1]-.5));for(let x=xa;x<=xb;x++)m[y*w+x]=val}}}
function rasterStroke(pts,size,w,h,m,val){const r=Math.max(.5,size*Math.max(w,h)/2),P=pts.map(p=>[p[0]*w,p[1]*h]);
 const seg=(a,b)=>{const x0=Math.max(0,Math.floor(Math.min(a[0],b[0])-r)),x1=Math.min(w-1,Math.ceil(Math.max(a[0],b[0])+r)),y0=Math.max(0,Math.floor(Math.min(a[1],b[1])-r)),y1=Math.min(h-1,Math.ceil(Math.max(a[1],b[1])+r));
  const dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy;for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const px=x+.5-a[0],py=y+.5-a[1];const t=L2?clamp((px*dx+py*dy)/L2,0,1):0;if(Math.hypot(px-t*dx,py-t*dy)<=r)m[y*w+x]=val}};
 if(P.length===1)seg(P[0],P[0]);for(let i=1;i<P.length;i++)seg(P[i-1],P[i])}
// Later edits win. Returns Uint8Array codes: 0 none, 1 erase, 2 restore, 3 protect.
const EDIT_CODE={erase:1,restore:2,protect:3};
function editMask(edits,w,h){const m=new Uint8Array(w*h);let any=false;for(const e of edits||[]){const v=EDIT_CODE[e.op];if(!v)continue;any=true;if(e.poly)rasterPoly(e.poly,w,h,m,v);else if(e.points)rasterStroke(e.points,e.size||.02,w,h,m,v);else if(e.rect){const r=e.rect;rasterPoly([[r[0],r[1]],[r[2],r[1]],[r[2],r[3]],[r[0],r[3]]],w,h,m,v)}}return any?m:null}
// Maps normalised page coordinates (before crop) through a crop rectangle and back.
function mapEdits(edits,fn){return (edits||[]).map(e=>{const o=Object.assign({},e);if(e.poly)o.poly=e.poly.map(fn);if(e.points)o.points=e.points.map(fn);if(e.rect){const a=fn([e.rect[0],e.rect[1]]),b=fn([e.rect[2],e.rect[3]]);o.rect=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])]}return o})}
function rotateEdits(edits,k){k=((k%4)+4)%4;const f=[p=>p,p=>[1-p[1],p[0]],p=>[1-p[0],1-p[1]],p=>[p[1],1-p[0]]][k];return k?mapEdits(edits,f):edits}

/* ---------------- modes & presets ---------------- */
const MODES=[
 {id:'document',label:'Document',vi:'Tài liệu in / văn bản',desc:'Nền trắng, chữ đen sắc, giữ màu con dấu và chữ ký',params:{flatten:1,crease:.5,clean:.7,denoise:.35,despeckle:.45,boost:.35,sharpen:.45,sat:.75,colour:'colour',pattern:'auto',patternStrength:.8,threshold:.5}},
 {id:'handwriting',label:'Handwriting',vi:'Chữ viết tay / vở / sổ tay',desc:'Làm đậm nét bút, giữ màu mực, tự xóa dòng kẻ / ô ly',params:{flatten:1,crease:.6,clean:.6,denoise:.3,despeckle:.35,boost:.6,sharpen:.35,sat:1.15,colour:'colour',pattern:'auto',patternStrength:.9,threshold:.5}},
 {id:'sketch',label:'Technical Sketch',vi:'Bản vẽ kỹ thuật / phác thảo',desc:'Giữ nét chì mảnh, đường dựng hình, kích thước; ảnh xám',params:{flatten:1,crease:.5,clean:.4,denoise:.2,despeckle:.2,boost:.55,sharpen:.55,sat:0,colour:'gray',pattern:'auto',patternStrength:.75,threshold:.5}},
 {id:'blueprint',label:'Blueprint',vi:'Bản vẽ xanh (blueprint)',desc:'Nét trắng trên nền xanh; ảnh chụp blueprint thật cũng được làm sạch',params:{flatten:1,crease:.5,clean:.55,denoise:.3,despeckle:.35,boost:.5,sharpen:.4,sat:0,colour:'blueprint',pattern:'auto',patternStrength:.8,threshold:.5,blueprintColour:'#1d4f91'}},
 {id:'bw',label:'Black & White',vi:'Đen trắng (in, fax, lưu trữ)',desc:'Nhị phân hóa thích nghi (Sauvola), gọn nhẹ, rõ khi in',params:{flatten:1,crease:.6,clean:.6,denoise:.3,despeckle:.55,boost:.4,sharpen:.3,sat:0,colour:'bw',pattern:'auto',patternStrength:.9,threshold:.5}},
 {id:'preserve',label:'Preserve Original Ink',vi:'Giữ nguyên mực gốc',desc:'Chỉ nắn giấy và cân sáng; giữ màu mực, độ đậm nhạt, nét bút thật',params:{flatten:.9,crease:.3,clean:.2,denoise:.1,despeckle:0,boost:0,sharpen:0,sat:1,colour:'colour',pattern:'off',patternStrength:.6,threshold:.5}}
];
const MODE=Object.fromEntries(MODES.map(m=>[m.id,m]));
const AUTO_CONF=.6; // below this the detected page is only proposed, not applied
const GEOMETRY_DEFAULTS={autoCrop:true,deskew:true,aspect:'auto',rotate:0,angle:0};
function defaultJob(mode){const m=MODE[mode]||MODE.document;return Object.assign({version:1,mode:m.id,quad:null,quadSource:null,skew:null,crop:null,edits:[],params:Object.assign({},m.params)},GEOMETRY_DEFAULTS)}
function hexRGB(h){const m=/^#?([0-9a-f]{6})$/i.exec(h||'');if(!m)return [29,79,145];const v=parseInt(m[1],16);return [v>>16&255,v>>8&255,v&255]}

/* ---------------- pipeline ---------------- */
// src: RGBA image of the original photo (any resolution). job: see defaultJob(). opts.limit: long side of the output.
// Returns {image, base (geometry only), meta}.
function processPage(src,job,opts){opts=opts||{};const T={},t0=Date.now();let t=t0;const lap=k=>{const n=Date.now();T[k]=n-t;t=n};
 const p=Object.assign({},(MODE[job.mode]||MODE.document).params,job.params||{}),meta={};
 // stages 1-3 depend only on geometry + illumination settings: cached between slider moves (opts.cache)
 const C=opts.cache||null,key1=(q,sk)=>JSON.stringify([opts.limit,q,job.aspect,job.rotate,job.deskew?sk:0,job.angle,p.flatten,p.crease,p.colour==='blueprint',p.colour==='colour'&&p.clean<.25]),k1=key1(job.quad||(job.autoCrop?'auto':null),job.skew);
 let flat;
 if(C&&C.k1s&&C.k1s.includes(k1)){flat=C.flat;Object.assign(meta,C.meta1);T.cached=1}
 else{
 // 1. page geometry
 let quad=job.quad;if(!quad&&job.autoCrop){const det=detectPage(src);quad=det.method==='full'||det.confidence<AUTO_CONF?null:det.quad;meta.detected=det}
 meta.quad=quad;let img;
 if(quad){const q=quad.map(v=>[v[0]*src.width,v[1]*src.height]),[W,H,paper]=quadSize(q,job.aspect,opts.limit,src.width,src.height);meta.paper=paper;img=warpPerspective(src,q,W,H)}
 else{const [W,H]=fitLimit(src.width,src.height,opts.limit);img=resizeImage(src,W,H)}
 lap('geometry');
 img=rotate90(img,job.rotate||0);
 // 2. illumination: inverted (blueprint photo) pages are turned positive first
 let inverted=false;if(p.colour==='blueprint'){const L=toGray(img),med=percentile(L,.5,7);let b=0,r=0;for(let i=0;i<img.data.length;i+=28){b+=img.data[i+2];r+=img.data[i]}if(med<120&&b>r*1.15){inverted=true;const d=img.data;img={width:img.width,height:img.height,data:new Uint8ClampedArray(d.length)};for(let i=0;i<d.length;i+=4){img.data[i]=255-d[i];img.data[i+1]=255-d[i+1];img.data[i+2]=255-d[i+2];img.data[i+3]=255}}}
 meta.inverted=inverted;
 flat=img;
 if(p.flatten>0){const bg=backgroundMap(img,{guard:.42+.2*(1-p.flatten)});flat=flatten(img,bg,p.flatten,p.colour==='colour'&&p.clean<.25);meta.content=Math.round(bg.content*100)/100;meta.paperColour=bg.paper.map(Math.round);
  if(p.crease>0){const bg2=backgroundMap(flat,{size:Math.min(2200,Math.max(flat.width,flat.height)),radius:.0034,guard:.7});flat=flatten(flat,bg2,p.crease,false)}}
 lap('illumination');
 // 3. deskew (measured once on the preview, reused at export)
 let skew=job.skew;if(job.deskew&&skew==null)skew=estimateSkew(flat);if(!job.deskew)skew=0;meta.skew=skew||0;
 const ang=(skew||0)+(job.angle||0);if(Math.abs(ang)>.05)flat=rotateSmall(flat,ang);
 lap('deskew');
 if(C){C.k1s=[k1,key1(quad,meta.skew)];C.flat=flat;C.meta1=Object.assign({},meta);C.k2=null}
 }
 const quad=meta.quad;
 // 4. crop
 if(job.crop){flat=cropImage(flat,job.crop)}
 const w=flat.width,h=flat.height,edits=job.crop?mapEdits(job.edits,q=>[(q[0]-job.crop[0])/(job.crop[2]-job.crop[0]),(q[1]-job.crop[1])/(job.crop[3]-job.crop[1])]):job.edits,em=editMask(edits,w,h);
 const prot=em?Uint8Array.from(em,v=>v===3?1:0):null;
 const keep=cloneImage(flat); // flattened, geometry-corrected: used by Restore and Protect
 // 5. paper pattern
 let work=cloneImage(flat);
 if(p.pattern!=='off'){const k2=(C&&C.k1s?C.k1s[1]:k1)+JSON.stringify(job.crop);let pat;if(C&&C.k2===k2)pat=C.pat;else{pat=detectPattern(work);if(C){C.k2=k2;C.pat=pat}}meta.pattern=summarisePattern(pat);
  if(pat.type!=='none'&&(p.pattern==='on'||pat.confidence>=.5))meta.patternRemoved=removePattern(work,pat,p.patternStrength,prot).removed}
 lap('pattern');
 // 6. denoise / sharpen / levels / colour mode
 work=edgeAwareSmooth(work,p.denoise*.8);work=unsharp(work,p.sharpen,Math.max(1,Math.max(w,h)/1400));
 const lv=inkLevels(work,{clean:p.clean,boost:p.boost,sat:p.colour==='colour'?p.sat:0});let out=lv.image;
 if(p.colour!=='bw')meta.specks=despeckle(out,lv.ink,p.despeckle,prot);
 if(p.colour==='bw'){const L=toGray(work),win=Math.max(15,Math.round(Math.max(w,h)*.025))|1,k=.08+.3*(1-clamp(p.threshold,0,1)),bin=sauvola(L,w,h,win,k),ink=new Float32Array(w*h),d=out.data;
  for(let i=0;i<w*h;i++){const on=bin[i]&&lv.ink[i]>.04;ink[i]=on?Math.max(.23,lv.ink[i]):0;const v=on?0:255;d[i*4]=d[i*4+1]=d[i*4+2]=v}
  meta.specks=despeckle(out,ink,p.despeckle,prot)}
 else if(p.colour==='gray'){const d=out.data;for(let i=0;i<d.length;i+=4){const v=.299*d[i]+.587*d[i+1]+.114*d[i+2];d[i]=d[i+1]=d[i+2]=v}}
 else if(p.colour==='blueprint'){const bc=hexRGB(p.blueprintColour),d=out.data;for(let i=0;i<d.length;i+=4){const a=1-(.299*d[i]+.587*d[i+1]+.114*d[i+2])/255,k=Math.pow(a,.8);for(let c=0;c<3;c++)d[i+c]=bc[c]+(250-bc[c])*k}}
 lap('render');
 // 7. manual edits
 if(em){const d=out.data,kd=keep.data,pc=p.colour==='blueprint'?hexRGB(p.blueprintColour):[255,255,255];
  for(let i=0;i<w*h;i++){const v=em[i];if(!v)continue;const k=i*4;
   if(v===1){d[k]=pc[0];d[k+1]=pc[1];d[k+2]=pc[2]}
   else if(v===2||v===3){if(p.colour==='blueprint'){const a=1-(.299*kd[k]+.587*kd[k+1]+.114*kd[k+2])/255;for(let c=0;c<3;c++)d[k+c]=pc[c]+(250-pc[c])*a}
    else if(p.colour==='colour'||v===3){d[k]=kd[k];d[k+1]=kd[k+1];d[k+2]=kd[k+2]}
    else{const L=.299*kd[k]+.587*kd[k+1]+.114*kd[k+2];d[k]=d[k+1]=d[k+2]=p.colour==='bw'&&v===2?(L<150?0:255):L}}}
  meta.edits=edits.length}
 // 8. page border: a pixel or two of table can survive at the very edge of a cut-out page
 if(quad&&!job.crop){const d=out.data,bw2=Math.max(2,Math.round(Math.max(w,h)*.004)),pc=p.colour==='blueprint'?hexRGB(p.blueprintColour):[255,255,255];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){if(x>=bw2&&y>=bw2&&x<w-bw2&&y<h-bw2){x=w-bw2-1;continue}const k=(y*w+x)*4;d[k]=pc[0];d[k+1]=pc[1];d[k+2]=pc[2]}}
 lap('edits');T.total=Date.now()-t0;meta.ms=T;meta.width=w;meta.height=h;meta.version=VERSION;
 return {image:out,meta}}
function summarisePattern(p){if(!p)return null;return {type:p.type,label:p.label,lines:p.lines||0,spacing:p.spacing?Math.round(p.spacing*10)/10:null,dots:p.dots?p.dots.count:0,colour:p.colour&&p.colour.map(Math.round),confidence:Math.round((p.confidence||0)*100)/100}}
// The perspective-corrected page with no cleaning (for the before/after view).
function geometryOnly(src,job,opts){const quad=job.quad;let img;
 if(quad){const q=quad.map(v=>[v[0]*src.width,v[1]*src.height]),[W,H]=quadSize(q,job.aspect,opts&&opts.limit,src.width,src.height);img=warpPerspective(src,q,W,H)}else{const [W,H]=fitLimit(src.width,src.height,opts&&opts.limit);img=resizeImage(src,W,H)}
 img=rotate90(img,job.rotate||0);const ang=(job.deskew?job.skew||0:0)+(job.angle||0);if(Math.abs(ang)>.05)img=rotateSmall(img,ang,[128,128,128]);if(job.crop)img=cropImage(img,job.crop);return img}

return {rectAspect,VERSION,AUTO_CONF,MODES,MODE,GEOMETRY_DEFAULTS,defaultJob,processPage,geometryOnly,detectPage,detectPattern,removePattern,estimateSkew,backgroundMap,flatten,warpPerspective,homography,applyH,quadSize,orderQuad,
 rotate90,rotateSmall,cropImage,resizeImage,fitLimit,toGray,darknessMap,inkLevels,sauvola,despeckle,editMask,mapEdits,rotateEdits,rasterPoly,rasterStroke,components,convexHull,maxAreaQuad,polyArea,makeImage,cloneImage,boxBlurF,gaussF,maxF,minF,otsu,summarisePattern,hexRGB};
});
