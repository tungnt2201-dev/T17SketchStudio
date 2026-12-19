/* T17 Sketch Focus — mask engine.
   Original implementation, no dependencies, no network.
   Shapes are stored in normalized image coordinates (0..1), so one mask can be
   rasterized at preview size and again at full export size with the same look.
   Works in the browser (window.T17FocusMask) and in Node (module.exports) for tests. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.T17FocusMask=api})(typeof self!=='undefined'?self:this,function(){
'use strict';

const clamp01=v=>v<0?0:v>1?1:v;

// ---------- mask model ----------
function createMask(){return {shapes:[],inverted:false}}
function cloneMask(m){return JSON.parse(JSON.stringify(m))}
function isEmpty(m){return !m||!m.shapes||m.shapes.length===0}
function rect(x0,y0,x1,y1){return {type:'rect',x0:Math.min(x0,x1),y0:Math.min(y0,y1),x1:Math.max(x0,x1),y1:Math.max(y0,y1)}}
function ellipse(cx,cy,rx,ry){return {type:'ellipse',cx,cy,rx:Math.abs(rx),ry:Math.abs(ry)}}
function ellipseFromBox(x0,y0,x1,y1){return ellipse((x0+x1)/2,(y0+y1)/2,(x1-x0)/2,(y1-y0)/2)}
// Closed polygon (click-by-click) or freehand lasso: points are [x,y] pairs.
function polygon(points){return {type:'polygon',points:points.map(p=>[p[0],p[1]])}}
function lasso(points,minDist){return {type:'lasso',points:simplify(points,minDist==null?.003:minDist)}}
// Drops points closer than minDist to the previous kept point (freehand input is dense).
function simplify(points,minDist){const out=[];for(const p of points){const q=out[out.length-1];if(!q||Math.hypot(p[0]-q[0],p[1]-q[1])>=minDist)out.push([p[0],p[1]])}return out}
const isPoly=s=>s.type==='polygon'||s.type==='lasso';

function bounds(s){
 if(s.type==='rect')return {x0:s.x0,y0:s.y0,x1:s.x1,y1:s.y1};
 if(s.type==='ellipse')return {x0:s.cx-s.rx,y0:s.cy-s.ry,x1:s.cx+s.rx,y1:s.cy+s.ry};
 if(isPoly(s)){let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;for(const [x,y] of s.points){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}return s.points.length?{x0,y0,x1,y1}:{x0:0,y0:0,x1:0,y1:0}}
 throw new Error('Unknown shape: '+s.type);
}

function contains(s,x,y){
 if(s.type==='rect')return x>=s.x0&&x<=s.x1&&y>=s.y0&&y<=s.y1;
 if(s.type==='ellipse'){if(s.rx<=0||s.ry<=0)return false;const dx=(x-s.cx)/s.rx,dy=(y-s.cy)/s.ry;return dx*dx+dy*dy<=1}
 if(isPoly(s)){const P=s.points;if(P.length<3)return false;let inside=false;
  for(let i=0,j=P.length-1;i<P.length;j=i++){const [xi,yi]=P[i],[xj,yj]=P[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)inside=!inside}
  return inside}
 return false;
}

// ---------- rasterization ----------
// Returns a Float32Array alpha map (1 = focus area) of size w*h, before feathering.
function rasterize(mask,w,h){
 const a=new Float32Array(w*h);
 if(mask&&mask.shapes)for(const s of mask.shapes)fillShape(a,w,h,s);
 if(mask&&mask.inverted)for(let i=0;i<a.length;i++)a[i]=1-a[i];
 return a;
}

function fillShape(a,w,h,s){
 if(isPoly(s))return fillPolygon(a,w,h,s.points);
 const b=bounds(s);
 const px0=Math.max(0,Math.floor(b.x0*w)),px1=Math.min(w-1,Math.ceil(b.x1*w));
 const py0=Math.max(0,Math.floor(b.y0*h)),py1=Math.min(h-1,Math.ceil(b.y1*h));
 if(px1<px0||py1<py0)return;
 for(let y=py0;y<=py1;y++){const ny=(y+.5)/h;for(let x=px0;x<=px1;x++)if(contains(s,(x+.5)/w,ny))a[y*w+x]=1}
}

// Even-odd scanline fill, sampled at pixel centres (fast even for dense lasso paths).
function fillPolygon(a,w,h,P){
 if(!P||P.length<3)return;
 const b=bounds({type:'polygon',points:P}),y0=Math.max(0,Math.floor(b.y0*h)),y1=Math.min(h-1,Math.ceil(b.y1*h)),xs=[];
 for(let y=y0;y<=y1;y++){
  const ny=(y+.5)/h;xs.length=0;
  for(let i=0,j=P.length-1;i<P.length;j=i++){const yi=P[i][1],yj=P[j][1];if((yi>ny)!==(yj>ny)){const xi=P[i][0],xj=P[j][0];xs.push((xi+(ny-yi)*(xj-xi)/(yj-yi))*w-.5)}}
  xs.sort((p,q)=>p-q);
  for(let k=0;k+1<xs.length;k+=2){const xa=Math.max(0,Math.ceil(xs[k])),xb=Math.min(w-1,Math.floor(xs[k+1]));for(let x=xa;x<=xb;x++)a[y*w+x]=1}
 }
}

// Separable running-sum box blur on one Float32 channel, edges clamped.
function boxBlur(src,w,h,r,out){
 r=Math.round(r);out=out||new Float32Array(src.length);
 if(r<1||w<1||h<1){out.set(src);return out}
 const tmp=new Float32Array(src.length),size=2*r+1;
 for(let y=0;y<h;y++){const row=y*w;let s=0;for(let k=-r;k<=r;k++)s+=src[row+Math.min(w-1,Math.max(0,k))];
  for(let x=0;x<w;x++){tmp[row+x]=s/size;s+=src[row+Math.min(w-1,x+r+1)]-src[row+Math.max(0,x-r)]}}
 for(let x=0;x<w;x++){let s=0;for(let k=-r;k<=r;k++)s+=tmp[Math.min(h-1,Math.max(0,k))*w+x];
  for(let y=0;y<h;y++){out[y*w+x]=s/size;s+=tmp[Math.min(h-1,y+r+1)*w+x]-tmp[Math.max(0,y-r)*w+x]}}
 return out;
}

// Three box passes approximate a Gaussian with sigma = radius/2.
function gaussianish(src,w,h,radius){
 if(!(radius>=.5))return Float32Array.from(src);
 const sigma=radius/2,r=Math.max(1,Math.round((Math.sqrt(4*sigma*sigma+1)-1)/2));
 let a=boxBlur(src,w,h,r);a=boxBlur(a,w,h,r);return boxBlur(a,w,h,r);
}

function feather(alpha,w,h,radius){const out=gaussianish(alpha,w,h,radius);for(let i=0;i<out.length;i++)out[i]=clamp01(out[i]);return out}

// Feather amount 0..1 is relative to the image size so preview and export match.
function featherPixels(amount,w,h){return clamp01(amount)*.08*Math.max(w,h)}

function alphaMap(mask,w,h,featherAmount){return feather(rasterize(mask,w,h),w,h,featherPixels(featherAmount||0,w,h))}

function alphaRange(a){let lo=1,hi=0;for(let i=0;i<a.length;i++){const v=a[i];if(v<lo)lo=v;if(v>hi)hi=v}return a.length?{min:lo,max:hi}:{min:0,max:0}}

// ---------- editing helpers ----------
function handles(s){
 if(s.type==='rect')return [[s.x0,s.y0],[s.x1,s.y0],[s.x1,s.y1],[s.x0,s.y1]];
 if(s.type==='ellipse')return [[s.cx+s.rx,s.cy],[s.cx,s.cy+s.ry],[s.cx-s.rx,s.cy],[s.cx,s.cy-s.ry]];
 if(s.type==='polygon')return s.points.map(p=>[p[0],p[1]]);
 return []; // lasso: move as a whole (too many points to grab one by one)
}

// Moves handle i to (x,y); returns the index of the handle now under the pointer.
function moveHandle(s,i,x,y){
 if(s.type==='rect'){const opp=handles(s)[(i+2)%4],n=rect(opp[0],opp[1],x,y);Object.assign(s,n);return nearestHandle(s,x,y)}
 if(s.type==='ellipse'){if(i%2===0)s.rx=Math.abs(x-s.cx);else s.ry=Math.abs(y-s.cy);return i}
 if(s.type==='polygon'&&s.points[i]){s.points[i]=[x,y];return i}
 return i;
}

function nearestHandle(s,x,y){let best=-1,bd=Infinity;handles(s).forEach(([hx,hy],i)=>{const d=(hx-x)**2+(hy-y)**2;if(d<bd){bd=d;best=i}});return best}

function translate(s,dx,dy){
 if(s.type==='rect'){s.x0+=dx;s.x1+=dx;s.y0+=dy;s.y1+=dy}
 else if(s.type==='ellipse'){s.cx+=dx;s.cy+=dy}
 else if(isPoly(s))for(const p of s.points){p[0]+=dx;p[1]+=dy}
 return s;
}

// Finds what lies under (x,y). tolX/tolY are the grab tolerance in normalized units.
function hitTest(mask,x,y,tolX,tolY,preferShape){
 if(isEmpty(mask))return null;
 const order=mask.shapes.map((_,i)=>i).reverse();
 if(preferShape!=null&&preferShape>=0&&preferShape<mask.shapes.length)order.unshift(preferShape);
 for(const si of order){const hs=handles(mask.shapes[si]);for(let hi=0;hi<hs.length;hi++)if(Math.abs(hs[hi][0]-x)<=tolX&&Math.abs(hs[hi][1]-y)<=tolY)return {shape:si,handle:hi}}
 for(const si of order)if(contains(mask.shapes[si],x,y))return {shape:si,handle:-1};
 return null;
}

function isUsable(s,minSize){if(isPoly(s)&&s.points.length<3)return false;const b=bounds(s);return (b.x1-b.x0)>=minSize&&(b.y1-b.y0)>=minSize}

return {createMask,cloneMask,isEmpty,rect,ellipse,ellipseFromBox,polygon,lasso,simplify,bounds,contains,rasterize,boxBlur,gaussianish,feather,featherPixels,alphaMap,alphaRange,handles,moveHandle,nearestHandle,translate,hitTest,isUsable,clamp01};
});
