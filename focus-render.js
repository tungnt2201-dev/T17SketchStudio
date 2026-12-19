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
 texture:.25,splatter:0,seed:17,
 feather:.35,
 keepOriginal:false,blur:.35,fade:.2,desaturate:.7,brightness:.2
};

const STYLES=[
 ['pencil','Pencil Focus'],
 ['ink','Pen & Ink Focus'],
 ['watercolor','Watercolor Focus'],
 ['inkwash','Ink Wash / Thủy mặc'],
 ['mixed','Mixed Sketch + Wash'],
 ['archline','Clean Line Art (Architectural)'],
 ['urban','Urban Sketch · Ink + Watercolor']
];

// Presets only set the keys they name; everything else keeps the user's value.
const PRESETS={
 classic:{label:'A · Sketch Focus Classic',values:{style:'pencil',strength:.78,detail:.55,contrast:.55,ink:'#22262e',paper:'#fbf8f1',wash:.3,colorKeep:0,feather:.35,keepOriginal:false,blur:.4,desaturate:.85,brightness:.3,fade:.15,texture:0.25,splatter:0}},
 watercolor:{label:'B · Watercolor Focus',values:{style:'watercolor',strength:.6,detail:.5,contrast:.5,ink:'#3a3f4a',paper:'#fbf7ee',wash:.75,colorKeep:.9,feather:.5,keepOriginal:false,blur:.15,desaturate:.4,brightness:.15,fade:.5,texture:0.45,splatter:0.3}},
 inkwash:{label:'C · Ink Wash / Thủy mặc',values:{style:'inkwash',strength:.8,detail:.5,contrast:.6,ink:'#141416',paper:'#f3eee2',wash:.7,colorKeep:0,feather:.55,keepOriginal:false,blur:.25,desaturate:1,brightness:.2,fade:.8,texture:0.5,splatter:0.15}},
 architectural:{label:'D · Architectural Focus',values:{style:'archline',strength:.85,detail:.7,contrast:.6,ink:'#5a3d26',paper:'#fbf6ea',wash:.2,colorKeep:0,feather:.2,keepOriginal:false,blur:.1,desaturate:1,brightness:.5,fade:.9,texture:0.2,splatter:0}},
 mixed:{label:'E · Mixed Sketch + Wash',values:{style:'mixed',strength:.7,detail:.55,contrast:.55,ink:'#2b2a33',paper:'#fbf7ef',wash:.6,colorKeep:.75,feather:.45,keepOriginal:false,blur:.3,desaturate:.6,brightness:.2,fade:.4,texture:0.35,splatter:0.2}},
 urban:{label:'F · Urban Sketch (nét mực + màu nước)',values:{style:'urban',strength:.8,detail:.6,contrast:.6,ink:'#16161a',paper:'#f7f8f6',wash:.75,colorKeep:1,feather:.6,keepOriginal:false,blur:.2,desaturate:.7,brightness:.35,fade:.88,texture:.3,splatter:.45}}
};
function applyPreset(id,current){const p=PRESETS[id];if(!p)throw new Error('Unknown preset: '+id);return settings(Object.assign({},current||{},p.values))}

function settings(over){return Object.assign({},DEFAULTS,over||{})}

function parseColor(hex,fallback){
 const m=/^#?([0-9a-f]{6})$/i.exec(String(hex||''));
 if(!m)return fallback||[0,0,0];
 const n=parseInt(m[1],16);return [n>>16&255,n>>8&255,n&255];
}

function makeBuffer(w,h){return {width:w,height:h,data:new Uint8ClampedArray(w*h*4)}}
function copyBuffer(b){return {width:b.width,height:b.height,data:new Uint8ClampedArray(b.data)}}

// cheap deterministic hash noise in [0,1)
function hash(x,y,seed){let n=(Math.imul(x|0,374761393)+Math.imul(y|0,668265263)+Math.imul(seed|0,2147483647))|0;n=Math.imul(n^(n>>>13),1274126177);n^=n>>>16;return (n>>>0)/4294967296}
function valueNoise(x,y,seed){const xi=Math.floor(x),yi=Math.floor(y),xf=x-xi,yf=y-yi,u=xf*xf*(3-2*xf),v=yf*yf*(3-2*yf);
 const a=hash(xi,yi,seed),b=hash(xi+1,yi,seed),c=hash(xi,yi+1,seed),d=hash(xi+1,yi+1,seed);return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v}

// ---------- engine ----------
// Low-level image ops behind one small interface. The default is plain JS; an
// offline OpenCV.js adapter (or WebGL, WASM...) can replace any of these with
// registerEngine({name, gaussian, boxBlur, sobel}) without touching the styles.
const engine={
 name:'canvas-js',
 boxBlur:(a,w,h,r)=>Mask.boxBlur(a,w,h,r),
 gaussian:(a,w,h,r)=>Mask.gaussianish(a,w,h,r),
 // Sobel magnitude * scale, borders left at 0
 sobel(src,w,h,scale){const edge=new Float32Array(w*h);
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x,a=src[i-w-1],b=src[i-w],c=src[i-w+1],d=src[i-1],e=src[i+1],f=src[i+w-1],g=src[i+w],z=src[i+w+1];
   const dx=c+2*e+z-a-2*d-f,dy=f+2*g+z-a-2*b-c;edge[i]=Math.hypot(dx,dy)*.25*scale}
  return edge}
};
const DEFAULT_ENGINE=Object.assign({},engine);
function registerEngine(impl){if(!impl||typeof impl!=='object')throw new Error('engine must be an object');for(const k of ['boxBlur','gaussian','sobel'])if(impl[k]&&typeof impl[k]!=='function')throw new Error('engine.'+k+' must be a function');Object.assign(engine,DEFAULT_ENGINE,impl);return engine.name}
function resetEngine(){Object.assign(engine,DEFAULT_ENGINE)}

// ---------- analysis shared by inner styles ----------
function analyze(src,detail){
 const w=src.width,h=src.height,N=w*h,p=src.data,k=Math.max(w,h)/REFERENCE;
 const lum=new Float32Array(N);
 for(let i=0,j=0;i<N;i++,j+=4)lum[i]=p[j]*.299+p[j+1]*.587+p[j+2]*.114;
 const soft=engine.boxBlur(lum,w,h,Math.max(1,(1+2.5*(1-detail))*k));
 const broad=engine.gaussian(lum,w,h,(8+14*(1-detail))*k);
 // Sobel on the smoothed luminance; scaled by k so line strength is resolution-independent.
 const edge=engine.sobel(soft,w,h,k);
 return {w,h,N,k,lum,soft,broad,edge};
}

// colour-smoothed RGB for watercolour washes, computed on demand and kept on the analysis
function colorLayer(A,src){
 if(A.col)return A.col;const N=A.N,p=src.data,r=(3+5*(1-A.detail))*A.k,ch=new Float32Array(N),col=[];
 for(let c=0;c<3;c++){for(let i=0;i<N;i++)ch[i]=p[i*4+c];col.push(engine.gaussian(ch,A.w,A.h,r))}
 return A.col=col;
}

// Thin contour map for fine-liner styles: light smoothing, Sobel, then non-maximum
// suppression along the gradient so each edge becomes a one-pixel ridge, widened
// a little with resolution so preview and export look alike.
function thinLines(A){
 if(A.thin)return A.thin;
 const w=A.w,h=A.h,k=A.k,f=engine.boxBlur(A.lum,w,h,Math.max(1,.8*k)),mag=new Float32Array(w*h),dir=new Uint8Array(w*h),out=new Float32Array(w*h);
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x,a=f[i-w-1],b=f[i-w],c=f[i-w+1],d=f[i-1],e=f[i+1],g=f[i+w-1],m=f[i+w],z=f[i+w+1];
  const gx=c+2*e+z-a-2*d-g,gy=g+2*m+z-a-2*b-c;mag[i]=Math.hypot(gx,gy)*.25*k;
  const t=Math.atan2(gy,gx);let q=Math.round(((t<0?t+Math.PI:t))/(Math.PI/4))%4;dir[i]=q}
 const off=[1,w+1,w,w-1];
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x,o=off[dir[i]],v=mag[i];if(v>=mag[i+o]&&v>=mag[i-o])out[i]=v}
 const r=Math.round(.45*k);
 return A.thin=r>=1?(()=>{const b=engine.boxBlur(out,w,h,r),sc=(2*r+1)*.8;for(let i=0;i<b.length;i++)b[i]*=sc;return b})():out;
}

// ---------- inner styles ----------
// Each style returns ink coverage (0..1) per pixel. Styles with their own
// colour layer (washes) also define base(), which writes the paper/pigment colour.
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
 },
 watercolor(A,s,x,y,i){
  // soft, broken pencil-like contour over the wash
  const E=smoothstep(12-7*s.detail,40-16*s.detail,A.edge[i]*A.sharp),brk=valueNoise(x/(4*A.k),y/(4*A.k),11);
  return clamp01(E*.5*A.st*(.5+.8*brk));
 },
 inkwash(A,s,x,y,i){
  const k=A.k,t=1-A.light(A.soft[i]*.55+A.broad[i]*.45)/255;
  // a few ink dilutions, softly stepped, with bleeding blooms and paper granulation
  const levels=4,q=Math.floor(t*levels)/levels,soft=q+smoothstep(.35,.65,t*levels-Math.floor(t*levels))/levels;
  const bloom=valueNoise(x/(28*k),y/(28*k),5),gran=valueNoise(x/(1.6*k),y/(1.6*k),9);
  const wash=Math.pow(clamp01(soft),1.15)*(.3+.6*s.wash)*(.8+.4*bloom)*(.9+.2*gran);
  const dry=valueNoise(x/(2.5*k),y/(7*k),13);
  const line=smoothstep(12-7*s.detail,32-12*s.detail,A.edge[i]*A.sharp)*(.55+.6*dry);
  return clamp01(1-(1-wash*A.st)*(1-clamp01(line*A.st)));
 },
 mixed(A,s,x,y,i){return clamp01(INNER.pencil(A,s,x,y,i)*.8)},
 // Urban sketch: thin, wobbly, broken fine-liner lines sampled at a slightly
 // displaced position (hand tremor), plus grey ink wash in the deep shadows.
 urban(A,s,x,y,i){
  const k=A.k,w=A.w,h=A.h,T=A.thin;
  const dx=(valueNoise(x/(22*k),y/(22*k),31)-.5)*3*k,dy=(valueNoise(x/(22*k),y/(22*k),32)-.5)*3*k;
  const xs=Math.min(w-1,Math.max(0,Math.round(x+dx))),ys=Math.min(h-1,Math.max(0,Math.round(y+dy))),j=ys*w+xs;
  const brk=valueNoise(x/(7*k),y/(7*k),33);
  const line=smoothstep(18-10*s.detail,42-18*s.detail,T[j]*A.sharp)*(brk>.3?1:.15);
  const t=1-A.light(A.broad[i]*.6+A.soft[i]*.4)/255,bloom=valueNoise(x/(30*k),y/(30*k),35);
  const shadow=Math.pow(smoothstep(.4,.9,t),1.3)*(.18+.25*s.wash)*(.6+.8*bloom);
  return clamp01(1-(1-clamp01(line*(.55+.5*A.st)))*(1-shadow));
 },
 archline(A,s,x,y,i){
  const L=A.light(A.soft[i]),tone=1-L/255,k=A.k;
  const line=smoothstep(10-6*s.detail,24-10*s.detail,A.edge[i]*A.sharp);
  // very light shading only in deep shadows, as thin parallel strokes
  const st=7*k,m=((x+y*.25)%st+st)%st,d=Math.min(m,st-m),hat=clamp01(.45*k+.5-d)*smoothstep(.62,.8,tone)*.45;
  return clamp01(Math.max(line,hat)*A.st);
 }
};

// Pigment layer for wash styles: blurred colours diluted towards the paper,
// darker at pigment edges, with low-frequency blooms (no stroke simulation).
function washBase(A,s,x,y,i,paper,out,amount){
 const col=A.col,k=A.k,bloom=valueNoise(x/(34*k),y/(34*k),21),gran=valueNoise(x/(1.8*k),y/(1.8*k),23);
 const edgeDark=1-.22*smoothstep(3,22,Math.abs(A.soft[i]-A.broad[i]));
 const r=col[0][i],g=col[1][i],b=col[2][i],Lc=r*.299+g*.587+b*.114;
 // flat wash layers: luminance softly stepped into 5 bands, highlights left as bare paper
 const t=Lc/255*5,fl=Math.floor(t),Lq=(fl+smoothstep(.3,.7,t-fl))/5*255,flat=Lq/Math.max(1,Lc);
 const light=.3+.7*smoothstep(.03,.32,1-Lc/255);
 const sat=(.25+.75*clamp01(s.colorKeep))*(s.style==='urban'?1.7:1.35),inten=clamp01(amount*light*(.75+.5*bloom)*(.93+.14*gran));
 const rgb=[r,g,b];
 for(let c=0;c<3;c++){const pig=clamp((Lc+(rgb[c]-Lc)*sat)*flat*edgeDark);out[c]=paper[c]+(pig-paper[c])*inten}
}
const WASH_STYLES={watercolor:s=>.35+.6*s.wash,mixed:s=>.25+.55*s.wash,urban:s=>.4+.6*s.wash};
// Urban sketch colour is laid loosely: the wash is sampled with a large, slow offset
// so pigment drifts across the pen lines instead of filling them exactly.
const WASH_SHIFT={urban(A,x,y){const k=A.k,ox=(valueNoise(x/(60*k),y/(60*k),41)-.5)*16*k,oy=(valueNoise(x/(60*k),y/(60*k),42)-.5)*16*k;
 return Math.min(A.h-1,Math.max(0,Math.round(y+oy)))*A.w+Math.min(A.w-1,Math.max(0,Math.round(x+ox)))}};

// region (optional) limits work to the mask's bounding box, used for big exports.
function renderInner(src,s,analysis,region){
 const A=analysis||analyze(src,s.detail);A.detail=s.detail;const w=A.w,h=A.h,p=src.data,out=makeBuffer(w,h),o=out.data;
 const fn=INNER[s.style]||INNER.pencil,ink=parseColor(s.ink,[29,36,51]),paper=parseColor(s.paper,[250,246,236]);
 A.sharp=.65+s.contrast*1.6;A.st=.45+s.strength*.85;A.light=v=>clamp(128+(v-128)*A.sharp);
 const keep=clamp01(s.colorKeep),washOf=WASH_STYLES[s.style],washAmt=washOf?washOf(s):0,base=[0,0,0];
 if(washOf)colorLayer(A,src);if(s.style==='urban')thinLines(A);
 const R=region||{x0:0,y0:0,x1:w-1,y1:h-1};
 for(let y=R.y0;y<=R.y1;y++)for(let x=R.x0;x<=R.x1;x++){
  const i=y*w+x,j=i*4,a=fn(A,s,x,y,i);
  if(washOf)washBase(A,s,x,y,WASH_SHIFT[s.style]?WASH_SHIFT[s.style](A,x,y):i,paper,base,washAmt);
  else for(let c=0;c<3;c++)base[c]=paper[c]+(p[j+c]-paper[c])*keep;
  for(let c=0;c<3;c++)o[j+c]=clamp(base[c]*(1-a)+ink[c]*a);
  o[j+3]=255;
 }
 return out;
}

// ---------- outer area ----------
function blurRGB(buf,radius){
 if(!(radius>=.5))return copyBuffer(buf);
 const w=buf.width,h=buf.height,N=w*h,p=buf.data,out=copyBuffer(buf),o=out.data,ch=new Float32Array(N);
 for(let c=0;c<3;c++){for(let i=0;i<N;i++)ch[i]=p[i*4+c];const b=engine.gaussian(ch,w,h,radius);for(let i=0;i<N;i++)o[i*4+c]=b[i]}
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

// ---------- paper texture & splatter (applied to the composite) ----------
function mulberry32(seed){let t=seed>>>0;return ()=>{t=t+0x6D2B79F5>>>0;let r=Math.imul(t^t>>>15,1|t);r^=r+Math.imul(r^r>>>7,61|r);return ((r^r>>>14)>>>0)/4294967296}}

// Grain + soft fibres, scaled like the styles so preview and export match. Values around 1.
function paperMap(w,h,seed){
 const k=Math.max(w,h)/REFERENCE,m=new Float32Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const fine=valueNoise(x/(1.4*k),y/(1.4*k),seed),mid=valueNoise(x/(7*k),y/(7*k),seed+1),fib=valueNoise(x/(26*k),y/(2.2*k),seed+2);
  m[y*w+x]=(fine-.5)*.55+(mid-.5)*.35+(fib-.5)*.25;
 }
 return m;
}
function applyTexture(buf,amount,map){
 if(!(amount>0))return buf;const d=buf.data,a=clamp01(amount)*.16;
 for(let i=0,j=0;i<map.length;i++,j+=4){const f=1+map[i]*a;d[j]=clamp(d[j]*f);d[j+1]=clamp(d[j+1]*f);d[j+2]=clamp(d[j+2]*f)}
 return buf;
}

// Pigment droplets around and inside the focus area. Positions come from a seeded
// generator in normalized space, so the same splatter appears in preview and export.
function applySplatter(buf,src,alpha,s){
 const amt=clamp01(s.splatter);if(!(amt>0))return buf;
 const w=buf.width,h=buf.height,d=buf.data,M=Math.max(w,h),rnd=mulberry32((s.seed|0)*7919+1),ink=parseColor(s.ink,[29,36,51]);
 const colourful=s.style==='watercolor'||s.style==='mixed'||s.style==='urban',count=Math.round(amt*140);
 const dot=(cx,cy,r,col,op)=>{
  const x0=Math.max(0,Math.floor(cx-r-1)),x1=Math.min(w-1,Math.ceil(cx+r+1)),y0=Math.max(0,Math.floor(cy-r-1)),y1=Math.min(h-1,Math.ceil(cy+r+1)),seed=(cx*13+cy*7)|0;
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
   const dx=x+.5-cx,dy=y+.5-cy,ang=Math.atan2(dy,dx),edge=r*(.85+.3*valueNoise(ang*1.6+3,seed*.01,seed)),q=Math.hypot(dx,dy)/edge;
   if(q>=1.15)continue;const cov=op*smoothstep(1.15,.85,q),ring=1-.18*smoothstep(.55,.95,q),j=(y*w+x)*4;
   for(let c=0;c<3;c++)d[j+c]=clamp(d[j+c]+(col[c]*ring-d[j+c])*cov);
  }};
 let placed=0;
 for(let tries=0;placed<count&&tries<count*12;tries++){
  const nx=rnd(),ny=rnd(),u=rnd(),r=(.0015+.009*u*u)*M,op=.22+.35*rnd();
  const px=Math.min(w-1,Math.floor(nx*w)),py=Math.min(h-1,Math.floor(ny*h)),a=alpha[py*w+px];
  // most drops sit in the feathered transition, some inside, none far outside
  const keep=a<.04?0:a<.96?.85:.3;if(rnd()>keep)continue;
  let col=ink;
  if(colourful){const j=(py*w+px)*4,r0=src.data[j],g0=src.data[j+1],b0=src.data[j+2],L=r0*.299+g0*.587+b0*.114;col=[r0,g0,b0].map(v=>clamp(L+(v-L)*1.5))}
  dot(nx*w,ny*h,r,col,op);placed++;
  if(rnd()<.45)for(let n=2+Math.floor(rnd()*3);n>0;n--){const t=rnd()*Math.PI*2,dd=r*(1.6+2*rnd());dot(nx*w+Math.cos(t)*dd,ny*h+Math.sin(t)*dd,r*(.18+.2*rnd()),col,op*.9)}
 }
 return buf;
}

function alphaBox(alpha,w,h){let x0=w,y0=h,x1=-1,y1=-1;for(let y=0;y<h;y++){const row=y*w;for(let x=0;x<w;x++)if(alpha[row+x]>0){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}}return x1<0?null:{x0,y0,x1,y1}}

const INNER_KEYS=['style','strength','detail','contrast','ink','paper','wash','colorKeep'];
const OUTER_KEYS=['keepOriginal','blur','fade','desaturate','brightness','paper'];
const keyOf=(s,keys)=>keys.map(k=>s[k]).join('|');

// A renderer keeps the layers of one source image, so moving the mask only
// re-feathers and re-blends, and outer sliders do not re-run the inner style.
// options.crop: render the inner style only inside the mask's bounding box (export path).
function createRenderer(options){
 const crop=!!(options&&options.crop);
 let src=null,analysis=null,analysisKey='',inner=null,innerKey='',outer=null,outerKey='',alpha=null,alphaKey='',paper=null,paperKey='';
 function render(source,mask,over){
  const s=settings(over),w=source.width,h=source.height;
  if(source!==src){src=source;analysis=inner=outer=alpha=paper=null;analysisKey=innerKey=outerKey=alphaKey=paperKey=''}
  const ak=JSON.stringify(mask||null)+'|'+s.feather;
  if(ak!==alphaKey){alpha=Mask.alphaMap(mask,w,h,s.feather);alpha.range=Mask.alphaRange(alpha);alphaKey=ak}
  const range=alpha.range;
  if(range.min<1){const k=keyOf(s,OUTER_KEYS);if(k!==outerKey){outer=renderOuter(source,s);outerKey=k}}
  if(range.max>0){
   if(String(s.detail)!==analysisKey){analysis=analyze(source,s.detail);analysisKey=String(s.detail);innerKey=''}
   const region=crop?alphaBox(alpha,w,h):null,k=keyOf(s,INNER_KEYS)+(region?'|'+JSON.stringify(region):'');
   if(k!==innerKey){inner=renderInner(source,s,analysis,region);innerKey=k}
  }
  const image=range.max<=0?copyBuffer(outer):range.min>=1?copyBuffer(inner):blend(inner,outer,alpha);
  applySplatter(image,source,alpha,s);
  if(s.texture>0){if(paperKey!==String(s.seed)){paper=paperMap(w,h,s.seed|0);paperKey=String(s.seed)}applyTexture(image,s.texture,paper)}
  return {image,alpha};
 }
 return {render,reset(){src=null}};
}

// Full pipeline, stateless. mask may be empty: the result is then the outer treatment only.
function render(src,mask,over){return createRenderer().render(src,mask,over)}

function pad(n){return String(n).padStart(2,'0')}
function fileName(original,style,format,date){
 const d=date||new Date(),base=String(original||'image').replace(/\.[^.]+$/,'').replace(/[^\w\-.]+/g,'-').replace(/^-+|-+$/g,'')||'image';
 const ext=format==='jpeg'||format==='jpg'?'jpg':format==='webp'?'webp':'png';
 const ts=d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'-'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds());
 return base+'_sketch-focus_'+style+'_'+ts+'.'+ext;
}

return {DEFAULTS,STYLES,PRESETS,applyPreset,createRenderer,engine,registerEngine,resetEngine,paperMap,applyTexture,applySplatter,mulberry32,settings,parseColor,makeBuffer,copyBuffer,analyze,renderInner,renderOuter,blurRGB,blend,render,fileName,hash,valueNoise};
});
