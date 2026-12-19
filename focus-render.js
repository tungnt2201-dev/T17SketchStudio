/* T17 Sketch Focus — render & compositing.
   Classical offline stylization (no AI, no network). Original implementation.
   Images are plain buffers {width,height,data:Uint8ClampedArray RGBA}, the same
   shape as Canvas ImageData, so the pipeline runs in the browser and in Node tests.
   Pipeline: source -> alpha map (mask + feather) -> inner style -> outer effect -> blend. */
(function(root,factory){
 const Mask=typeof module==='object'&&module.exports?require('./focus-mask.js'):root.T17FocusMask;
 const api=factory(Mask);
 if(typeof module==='object'&&module.exports)module.exports=api;else root.T17FocusRender=api;
})(typeof self!=='undefined'?self:this,function(Mask){
'use strict';

const clamp=v=>v<0?0:v>255?255:v, clamp01=v=>v<0?0:v>1?1:v;
const smoothstep=(a,b,v)=>{const t=clamp01((v-a)/(b-a));return t*t*(3-2*t)};
const REFERENCE=900; // effect scales are tuned for a ~900px preview and scaled for export

const DEFAULTS={
 style:'pencil',strength:.75,detail:.55,contrast:.55,ink:'#1d2433',paper:'#faf6ec',
 wash:.5,colorKeep:0,
 feather:.35,
 keepOriginal:false,blur:.35,fade:.2,desaturate:.7,brightness:.2
};

const STYLES=[
 ['pencil','Pencil Focus'],
 ['ink','Pen & Ink Focus']
];

function settings(over){return Object.assign({},DEFAULTS,over||{})}

function parseColor(hex,fallback){
 const m=/^#?([0-9a-f]{6})$/i.exec(String(hex||''));
 if(!m)return fallback||[0,0,0];
 const n=parseInt(m[1],16);return [n>>16&255,n>>8&255,n&255];
}

function makeBuffer(w,h){return {width:w,height:h,data:new Uint8ClampedArray(w*h*4)}}
function copyBuffer(b){return {width:b.width,height:b.height,data:new Uint8ClampedArray(b.data)}}

// cheap deterministic hash noise in [0,1)
function hash(x,y,seed){let n=(x|0)*374761393+(y|0)*668265263+(seed|0)*2147483647;n=(n^(n>>>13))*1274126177;n=n^(n>>>16);return (n>>>0)/4294967296}
function valueNoise(x,y,seed){const xi=Math.floor(x),yi=Math.floor(y),xf=x-xi,yf=y-yi,u=xf*xf*(3-2*xf),v=yf*yf*(3-2*yf);
 const a=hash(xi,yi,seed),b=hash(xi+1,yi,seed),c=hash(xi,yi+1,seed),d=hash(xi+1,yi+1,seed);return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v}

// ---------- analysis shared by inner styles ----------
function analyze(src,detail){
 const w=src.width,h=src.height,N=w*h,p=src.data,k=Math.max(w,h)/REFERENCE;
 const lum=new Float32Array(N);
 for(let i=0,j=0;i<N;i++,j+=4)lum[i]=p[j]*.299+p[j+1]*.587+p[j+2]*.114;
 const soft=Mask.boxBlur(lum,w,h,Math.max(1,(1+2.5*(1-detail))*k));
 const broad=Mask.gaussianish(lum,w,h,(8+14*(1-detail))*k);
 const edge=new Float32Array(N);
 // Sobel on the smoothed luminance; scaled by k so line strength is resolution-independent.
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x,a=soft[i-w-1],b=soft[i-w],c=soft[i-w+1],d=soft[i-1],e=soft[i+1],f=soft[i+w-1],g=soft[i+w],z=soft[i+w+1];
  const dx=c+2*e+z-a-2*d-f,dy=f+2*g+z-a-2*b-c;edge[i]=Math.hypot(dx,dy)*.25*k}
 return {w,h,N,k,lum,soft,broad,edge};
}

// ---------- inner styles ----------
// Each style returns ink coverage (0..1) per pixel; colour layer is shared.
const INNER={
 pencil(A,s,x,y,i){
  const L=A.light(A.lum[i]),tone=1-L/255;
  const dodge=255*A.lum[i]/Math.max(14,255-(255-A.broad[i])*.72),pencilTone=clamp01(1-dodge/255);
  const E=smoothstep(10-7*s.detail,46-20*s.detail,A.edge[i]*A.sharp);
  const local=Math.max(0,A.broad[i]-A.soft[i])/255;
  const grain=valueNoise((x+y)/(1.3*A.k),(x-y)/(9*A.k),7); // elongated diagonal graphite strokes
  return clamp01((Math.pow(tone,.9)*.4+pencilTone*.3+E*.62+local*.35)*A.st*(.78+.44*grain));
 },
 ink(A,s,x,y,i){
  const L=A.light(A.soft[i]),tone=1-L/255,k=A.k;
  const line=smoothstep(14-8*s.detail,34-14*s.detail,A.edge[i]*A.sharp);
  const step=(12-4*s.detail)*k,wob=1.4*k*Math.sin(y/(17*k)),jit=valueNoise(x/(6*k),y/(6*k),3);
  // anti-aliased hatch line: coverage falls off with distance to the nearest stroke centre
  const hatch=(p,st)=>{const m=((p%st)+st)%st,d=Math.min(m,st-m);return clamp01(.55*k+.5-d)};
  const g=(lo,v)=>smoothstep(lo,lo+.12,v);
  let hat=hatch(x+y+wob,step)*.6*g(.36,tone)+hatch(x-y-wob,step*.9)*.55*g(.58,tone)+hatch(y+wob*.5,step*.75)*.5*g(.8,tone);
  hat*=.75+.5*jit;
  return clamp01(Math.max(line,Math.min(.95,hat))*A.st+tone*.05);
 }
};

function renderInner(src,s,analysis){
 const A=analysis||analyze(src,s.detail),w=A.w,h=A.h,p=src.data,out=makeBuffer(w,h),o=out.data;
 const fn=INNER[s.style]||INNER.pencil,ink=parseColor(s.ink,[29,36,51]),paper=parseColor(s.paper,[250,246,236]);
 A.sharp=.65+s.contrast*1.6;A.st=.45+s.strength*.85;A.light=v=>clamp(128+(v-128)*A.sharp);
 const keep=clamp01(s.colorKeep);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x,j=i*4,a=fn(A,s,x,y,i);
  for(let c=0;c<3;c++){const base=paper[c]+(p[j+c]-paper[c])*keep;o[j+c]=clamp(base*(1-a)+ink[c]*a)}
  o[j+3]=255;
 }
 return out;
}

// ---------- outer area ----------
function blurRGB(buf,radius){
 if(!(radius>=.5))return copyBuffer(buf);
 const w=buf.width,h=buf.height,N=w*h,p=buf.data,out=copyBuffer(buf),o=out.data,ch=new Float32Array(N);
 for(let c=0;c<3;c++){for(let i=0;i<N;i++)ch[i]=p[i*4+c];const b=Mask.gaussianish(ch,w,h,radius);for(let i=0;i<N;i++)o[i*4+c]=b[i]}
 return out;
}

function renderOuter(src,s){
 if(s.keepOriginal)return copyBuffer(src);
 const w=src.width,h=src.height,out=blurRGB(src,clamp01(s.blur)*.025*Math.max(w,h)),o=out.data;
 const des=clamp01(s.desaturate),br=Math.max(-1,Math.min(1,s.brightness)),fade=clamp01(s.fade),paper=parseColor(s.paper,[250,246,236]);
 for(let j=0;j<o.length;j+=4){
  let r=o[j],g=o[j+1],b=o[j+2];const L=r*.299+g*.587+b*.114;
  r+=(L-r)*des;g+=(L-g)*des;b+=(L-b)*des;
  if(br>=0){r+=(255-r)*br;g+=(255-g)*br;b+=(255-b)*br}else{r*=1+br;g*=1+br;b*=1+br}
  r+=(paper[0]-r)*fade;g+=(paper[1]-g)*fade;b+=(paper[2]-b)*fade;
  o[j]=clamp(r);o[j+1]=clamp(g);o[j+2]=clamp(b);o[j+3]=255;
 }
 return out;
}

// ---------- compositing ----------
function blend(inner,outer,alpha){
 const w=outer.width,h=outer.height,out=makeBuffer(w,h),o=out.data,a=inner.data,b=outer.data;
 for(let i=0,j=0;i<w*h;i++,j+=4){const t=alpha[i];o[j]=b[j]+(a[j]-b[j])*t;o[j+1]=b[j+1]+(a[j+1]-b[j+1])*t;o[j+2]=b[j+2]+(a[j+2]-b[j+2])*t;o[j+3]=255}
 return out;
}

// Full pipeline. mask may be empty: the result is then the outer treatment only.
function render(src,mask,over){
 const s=settings(over),w=src.width,h=src.height;
 const alpha=Mask.alphaMap(mask,w,h,s.feather),range=Mask.alphaRange(alpha);
 const outer=range.min>=1?null:renderOuter(src,s);
 const inner=range.max<=0?null:renderInner(src,s);
 if(!inner)return {image:outer,alpha};
 if(!outer)return {image:inner,alpha};
 return {image:blend(inner,outer,alpha),alpha};
}

function pad(n){return String(n).padStart(2,'0')}
function fileName(original,style,format,date){
 const d=date||new Date(),base=String(original||'image').replace(/\.[^.]+$/,'').replace(/[^\w\-.]+/g,'-').replace(/^-+|-+$/g,'')||'image';
 const ext=format==='jpeg'||format==='jpg'?'jpg':format==='webp'?'webp':'png';
 const ts=d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'-'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds());
 return base+'_sketch-focus_'+style+'_'+ts+'.'+ext;
}

return {DEFAULTS,STYLES,settings,parseColor,makeBuffer,copyBuffer,analyze,renderInner,renderOuter,blurRGB,blend,render,fileName,hash,valueNoise};
});
