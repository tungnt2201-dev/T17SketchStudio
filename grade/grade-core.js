/* T17 Photo Grade — colour engine (F6, "Màu ảnh"). The photo stays a photo: only light, colour and
   film / camera character change. Classical image processing, offline, DOM-free (worker + Node safe).

   Pipeline: lens fringe -> local highlights / shadows / clarity (edge-aware base from a guided filter)
   -> one baked 3D LUT holding every pure colour step (exposure, white balance, tone, 8-band colour
   mixer, look, curves, colour wheels, fade) -> sharpen -> glow (halation, bloom, light leak)
   -> vignette -> grain -> dust and date stamp.
   Effects are sized relative to the long edge, so the preview and the full-size export match.

   Units: sliders are -100..100 (0 = neutral) or 0..100; ev is in stops; hues are degrees. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.T17Grade=api})(typeof self!=='undefined'?self:this,function(){
'use strict';
const VERSION='1.0.0',LUT_N=33;
const clamp=(v,a,b)=>v<a?a:v>b?b:v,clamp01=v=>v<0?0:v>1?1:v;
const smooth=(a,b,x)=>{const t=clamp01((x-a)/(b-a));return t*t*(3-2*t)};
const toLin=v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4);
const toEnc=v=>v<=.0031308?v*12.92:1.055*Math.pow(v,1/2.4)-.055;
const luma=(r,g,b)=>.2126*r+.7152*g+.0722*b;

/* ---------------- document: the edit settings of one photo ---------------- */
// key: [label, min, max, step]
const PARAMS={
 ev:['Phơi sáng (EV)',-3,3,.05],contrast:['Tương phản',-100,100,1],highlights:['Vùng sáng',-100,100,1],shadows:['Vùng tối',-100,100,1],whites:['Điểm trắng',-100,100,1],blacks:['Điểm đen',-100,100,1],
 temp:['Nhiệt độ màu',-100,100,1],tint:['Sắc xanh lá / hồng',-100,100,1],vibrance:['Độ rực dịu (Vibrance)',-100,100,1],saturation:['Độ bão hòa',-100,100,1],
 clarity:['Độ trong (Clarity)',-100,100,1],sharp:['Độ nét',-100,100,1]};
const FX={
 grain:['Hạt film',0,100,1],grainSize:['Cỡ hạt',0,100,1],fade:['Phai màu (Fade)',0,100,1],vignette:['Tối góc / sáng góc',-100,100,1],halation:['Quầng đỏ quanh đèn (Halation)',0,100,1],
 bloom:['Lóa sáng mềm (Bloom)',0,100,1],leak:['Lọt sáng (Light leak)',0,100,1],dust:['Bụi và xước film',0,100,1],fringe:['Viền tím ống kính cũ',0,100,1]};
const FX_DEF={grain:0,grainSize:35,fade:0,vignette:0,halation:0,bloom:0,leak:0,dust:0,fringe:0};
const BANDS=[['red','Đỏ',29],['orange','Cam / da',58],['yellow','Vàng',105],['green','Xanh lá',142],['aqua','Xanh ngọc',190],['blue','Xanh dương',258],['purple','Tím',303],['magenta','Hồng',345]];
const WHEELS=[['s','Vùng tối'],['m','Trung gian'],['h','Vùng sáng']],CURVES=['m','r','g','b'];
const line=()=>[[0,0],[1,1]];
function newDoc(){
 const p={};for(const k in PARAMS)p[k]=0;const hsl={};for(const b of BANDS)hsl[b[0]]=[0,0,0];
 return {v:1,look:null,amount:100,p,curve:{m:line(),r:line(),g:line(),b:line()},hsl,wheels:{s:[0,0,0],m:[0,0,0],h:[0,0,0],balance:0},fx:Object.assign({},FX_DEF),stamp:{on:false,text:"'98 12 25"},seed:7};
}
const STAMP_OK=/[^0-9' .:\-]/g;
const num=(v,a,b,d)=>{v=+v;return isFinite(v)?clamp(v,a,b):d};
function cleanPoints(a){
 if(!Array.isArray(a))return line();
 const out=a.filter(q=>Array.isArray(q)&&isFinite(q[0])&&isFinite(q[1])).map(q=>[clamp01(+q[0]),clamp01(+q[1])]).sort((x,y)=>x[0]-y[0]).filter((q,i,s)=>!i||q[0]-s[i-1][0]>.004).slice(0,16);
 return out.length<2?line():out;
}
/* Accepts anything (project files, clipboard, presets) and returns a valid document. */
function sanitize(d){
 const o=newDoc();if(!d||typeof d!=='object')return o;
 o.look=typeof d.look==='string'?d.look.slice(0,80):null;o.amount=num(d.amount,0,150,100);
 for(const k in PARAMS)if(d.p)o.p[k]=num(d.p[k],PARAMS[k][1],PARAMS[k][2],0);
 for(const k of CURVES)if(d.curve)o.curve[k]=cleanPoints(d.curve[k]);
 for(const b of BANDS){const v=d.hsl&&d.hsl[b[0]];if(Array.isArray(v))o.hsl[b[0]]=[0,1,2].map(i=>num(v[i],-100,100,0))}
 for(const w of WHEELS){const v=d.wheels&&d.wheels[w[0]];if(Array.isArray(v))o.wheels[w[0]]=[((num(v[0],-1e6,1e6,0)%360)+360)%360,num(v[1],0,100,0),num(v[2],-100,100,0)]}
 o.wheels.balance=num(d.wheels&&d.wheels.balance,-100,100,0);
 for(const k in FX)if(d.fx)o.fx[k]=num(d.fx[k],FX[k][1],FX[k][2],FX_DEF[k]);
 if(d.stamp)o.stamp={on:!!d.stamp.on,text:String(d.stamp.text==null?'':d.stamp.text).replace(STAMP_OK,'').slice(0,16)};if(d.stamp&&d.stamp.auto)o.stamp.auto=true;
 o.seed=Math.round(num(d.seed,1,9999,7));return o;
}
const isLine=c=>c.length===2&&!c[0][0]&&!c[0][1]&&c[1][0]===1&&c[1][1]===1;
function colourNeutral(d){return !d.look&&Object.keys(PARAMS).every(k=>['highlights','shadows','clarity','sharp'].includes(k)||!d.p[k])&&CURVES.every(k=>isLine(d.curve[k]))&&BANDS.every(b=>d.hsl[b[0]].every(v=>!v))&&WHEELS.every(w=>!d.wheels[w[0]][1]&&!d.wheels[w[0]][2])&&!d.fx.fade}
function isNeutral(d){const f=d.fx;return colourNeutral(d)&&!d.p.highlights&&!d.p.shadows&&!d.p.clarity&&!d.p.sharp&&!f.grain&&!f.vignette&&!f.halation&&!f.bloom&&!f.leak&&!f.dust&&!f.fringe&&!(d.stamp.on&&d.stamp.text.trim())}

/* ---------------- colour maths ---------------- */
// OKLab (Björn Ottosson, public domain formulas), from / to linear sRGB
function linToLab(r,g,b,o){
 const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
 o[0]=.2104542553*l+.793617785*m-.0040720468*s;o[1]=1.9779984951*l-2.428592205*m+.4505937099*s;o[2]=.0259040371*l+.7827717662*m-.808675766*s;
}
function labToLin(L,a,b,o){
 let l=L+.3963377774*a+.2158037573*b,m=L-.1055613458*a-.0638541728*b,s=L-.0894841775*a-1.291485548*b;l=l*l*l;m=m*m*m;s=s*s*s;
 o[0]=4.0767416621*l-3.3077115913*m+.2309699292*s;o[1]=-1.2684380046*l+2.6097574011*m-.3413193965*s;o[2]=-.0041960863*l-.7034186147*m+1.707614701*s;
}
// out-of-gamut linear colour: pull towards its own grey just enough to fit (keeps hue and brightness)
function gamut(o){
 const y=clamp01(luma(o[0],o[1],o[2]));let t=1;
 for(let i=0;i<3;i++){const v=o[i];if(v<0)t=Math.min(t,y/(y-v+1e-9));else if(v>1)t=Math.min(t,(1-y)/(v-y+1e-9))}
 if(t<1)for(let i=0;i<3;i++)o[i]=y+(o[i]-y)*t;
 for(let i=0;i<3;i++)o[i]=clamp01(o[i]);
}
// monotone cubic through control points -> 1024-entry table (no overshoot, so a curve never inverts tones)
function curveTable(pts,n){
 n=n||1024;const k=pts.length,x=pts.map(p=>p[0]),y=pts.map(p=>p[1]),d=[],m=new Array(k).fill(0),out=new Float32Array(n);
 for(let i=0;i<k-1;i++)d.push((y[i+1]-y[i])/Math.max(1e-6,x[i+1]-x[i]));
 m[0]=d[0];m[k-1]=d[k-2];for(let i=1;i<k-1;i++)m[i]=d[i-1]*d[i]<=0?0:2*d[i-1]*d[i]/(d[i-1]+d[i]);
 for(let i=0;i<k-1;i++){if(!d[i]){m[i]=m[i+1]=0;continue}const a=m[i]/d[i],b=m[i+1]/d[i],s=a*a+b*b;if(s>9){const t=3/Math.sqrt(s);m[i]=t*a*d[i];m[i+1]=t*b*d[i]}}
 let j=0;for(let i=0;i<n;i++){const v=i/(n-1);if(v<=x[0]){out[i]=y[0];continue}if(v>=x[k-1]){out[i]=y[k-1];continue}
  while(j<k-2&&v>x[j+1])j++;const h=x[j+1]-x[j],t=(v-x[j])/h,t2=t*t,t3=t2*t;out[i]=clamp01((2*t3-3*t2+1)*y[j]+(t3-2*t2+t)*h*m[j]+(3*t2-2*t3)*y[j+1]+(t3-t2)*h*m[j+1])}
 return out;
}
const look1=(t,v)=>{v=clamp01(v)*(t.length-1);const i=v|0;return i>=t.length-1?t[t.length-1]:t[i]+(t[i+1]-t[i])*(v-i)};
/* 8-band mixer on (L,C,h): cosine blend between the two nearest band centres. */
function bandShift(hsl,h,out){
 let i=BANDS.length-1;for(let k=0;k<BANDS.length;k++)if(h<BANDS[k][2]){i=k-1;break}
 const a=(i+BANDS.length)%BANDS.length,b=(a+1)%BANDS.length;let ha=BANDS[a][2],hb=BANDS[b][2],x=h;if(hb<ha){hb+=360;if(x<ha)x+=360}
 const w=.5-.5*Math.cos(Math.PI*clamp01((x-ha)/(hb-ha))),p=hsl[BANDS[a][0]]||[0,0,0],q=hsl[BANDS[b][0]]||[0,0,0];
 for(let k=0;k<3;k++)out[k]=p[k]+(q[k]-p[k])*w;
}
const DEG=Math.PI/180;
function hueRGB(h){const f=n=>{const k=(n+h/60)%6;return 1-Math.max(0,Math.min(1,Math.min(k,4-k)))};return [f(5),f(3),f(1)]}
// colour wheels: hue + strength + brightness for shadows / midtones / highlights, on encoded rgb
function wheelPlan(w){
 const out=[];for(const [k] of WHEELS){const v=w&&w[k];if(!v||!v[1]&&!v[2])continue;const c=hueRGB(v[0]),y=luma(c[0],c[1],c[2]);out.push({k,c:c.map(q=>(q-y)*v[1]/100*.3),l:(v[2]||0)/100*.22})}
 return out.length?{list:out,mid:.5-((w.balance||0)/100)*.25}:null;
}
function applyWheels(pl,o){
 const y=clamp01(luma(o[0],o[1],o[2])),t=y<pl.mid?.5*y/pl.mid:.5+.5*(y-pl.mid)/(1-pl.mid);
 for(const q of pl.list){const w=q.k==='s'?(1-t)*(1-t):q.k==='h'?t*t:4*t*(1-t)*.8;for(let i=0;i<3;i++)o[i]+=w*(q.c[i]+q.l)}
 for(let i=0;i<3;i++)o[i]=clamp01(o[i]);
}

/* ---------------- looks: film stocks, cameras, cinema (data in grade-looks.js) and imported .cube ---------------- */
const LOOKS=new Map(),CUBES=new Map();
function addLooks(list){for(const l of list)LOOKS.set(l.id,l)}
function addCube(id,name,size,data){CUBES.set(id,{id,name,size,data,sig:id})}
const hasLook=id=>LOOKS.has(id)||CUBES.has(id);
function compileLook(id){
 if(!id)return null;const cube=CUBES.get(id);
 if(cube)return o=>{sampleLut(cube.data,cube.size,o[0],o[1],o[2],o);for(let i=0;i<3;i++)o[i]=clamp01(o[i])};
 const k=LOOKS.get(id);if(!k)return null;
 const M=k.mix,cv=k.curve?curveTable(k.curve):null,cr=k.r?curveTable(k.r):null,cg=k.g?curveTable(k.g):null,cb=k.b?curveTable(k.b):null,wh=wheelPlan(k.wheels),lab=[0,0,0],bs=[0,0,0];
 const sat=k.sat==null?1:k.sat,dens=k.density||0,hd=k.hiDesat||0,sd=k.shDesat||0,colour=k.hsl||sat!==1||dens||hd||sd;
 return o=>{
  let r=toLin(o[0]),g=toLin(o[1]),b=toLin(o[2]);
  if(k.mono){const y=clamp01(r*k.mono[0]+g*k.mono[1]+b*k.mono[2]);o[0]=o[1]=o[2]=toEnc(y)}
  else if(M){o[0]=M[0]*r+M[1]*g+M[2]*b;o[1]=M[3]*r+M[4]*g+M[5]*b;o[2]=M[6]*r+M[7]*g+M[8]*b;gamut(o);for(let i=0;i<3;i++)o[i]=toEnc(o[i])}
  if(!k.mono&&colour){
   linToLab(toLin(o[0]),toLin(o[1]),toLin(o[2]),lab);let L=lab[0],C=Math.hypot(lab[1],lab[2]),h=Math.atan2(lab[2],lab[1])/DEG;if(h<0)h+=360;
   if(k.hsl){bandShift(k.hsl,h,bs);h+=bs[0]*.3;C*=Math.max(0,1+bs[1]/100);L+=bs[2]/100*.18*Math.min(1,C/.12)}
   C*=sat*(1-hd*smooth(.72,1,L))*(1-sd*(1-smooth(.12,.45,L)));L-=dens*C*(1-L*.4);
   labToLin(clamp01(L),C*Math.cos(h*DEG),C*Math.sin(h*DEG),o);gamut(o);for(let i=0;i<3;i++)o[i]=toEnc(o[i]);
  }
  if(cv)for(let i=0;i<3;i++)o[i]=look1(cv,o[i]);
  if(cr)o[0]=look1(cr,o[0]);if(cg)o[1]=look1(cg,o[1]);if(cb)o[2]=look1(cb,o[2]);
  if(wh)applyWheels(wh,o);
 };
}

/* ---------------- the pure colour part of a document, as a function and as a 3D LUT ---------------- */
const T_R=.55,T_B=-.70,T_G=-.42; // log gains per 100 units of temp (red, blue) and tint (green)
function compileColour(d){
 const p=d.p,ev=Math.pow(2,p.ev),t=p.temp/100,u=p.tint/100;let gr=Math.exp(T_R*t),gg=Math.exp(T_G*u),gb=Math.exp(T_B*t);const gy=luma(gr,gg,gb);gr/=gy;gg/=gy;gb/=gy;
 const wb=!!(p.temp||p.tint),c=p.contrast/100,wh=p.whites/100,bl=p.blacks/100,tone=c||wh||bl;
 const toneT=tone?Float32Array.from({length:1024},(_,i)=>{const x=i/1023;return clamp01(x+c*1.8*x*(1-x)*(x-.48)+wh*.24*x*x*x+bl*.2*Math.pow(1-x,5)*(bl>0?1:Math.min(1,x*8+.2)))}):null;
 const vib=p.vibrance/100,sat=p.saturation/100,hslOn=BANDS.some(b=>d.hsl[b[0]].some(v=>v)),mixOn=vib||sat||hslOn;
 const lk=d.amount>0?compileLook(d.look):null,am=d.amount/100,cu=CURVES.map(k=>isLine(d.curve[k])?null:curveTable(d.curve[k])),wheels=wheelPlan(d.wheels),fade=d.fx.fade/100;
 const lab=[0,0,0],bs=[0,0,0];
 return o=>{
  if(p.ev||wb){
   for(let i=0;i<3;i++){let v=toLin(o[i]);v=ev>1?v*ev/(1+v*(ev-1)):v*ev;o[i]=v} // brightening rolls off towards white instead of clipping
   if(wb){o[0]*=gr;o[1]*=gg;o[2]*=gb;const mx=Math.max(o[0],o[1],o[2]);if(mx>1)for(let i=0;i<3;i++)o[i]/=mx}
   for(let i=0;i<3;i++)o[i]=toEnc(o[i]);
  }
  if(toneT)for(let i=0;i<3;i++)o[i]=look1(toneT,o[i]);
  if(mixOn){
   linToLab(toLin(o[0]),toLin(o[1]),toLin(o[2]),lab);let L=lab[0],C=Math.hypot(lab[1],lab[2]),h=Math.atan2(lab[2],lab[1])/DEG;if(h<0)h+=360;
   if(hslOn){bandShift(d.hsl,h,bs);h+=bs[0]*.3;L=clamp01(L+bs[2]/100*.2*Math.min(1,C/.1));C*=Math.max(0,1+bs[1]/100)}
   if(vib){const skin=1-.5*Math.max(0,1-Math.abs(h-58)/30);C*=1+(vib>0?vib*.9*(1-smooth(.02,.22,C))*skin:vib*.7)}
   C*=1+sat;labToLin(L,C*Math.cos(h*DEG),C*Math.sin(h*DEG),o);gamut(o);for(let i=0;i<3;i++)o[i]=toEnc(o[i]);
  }
  if(lk){const r=o[0],g=o[1],b=o[2];lk(o);if(am!==1){o[0]=clamp01(r+(o[0]-r)*am);o[1]=clamp01(g+(o[1]-g)*am);o[2]=clamp01(b+(o[2]-b)*am)}}
  if(cu[0])for(let i=0;i<3;i++)o[i]=look1(cu[0],o[i]);
  for(let i=0;i<3;i++)if(cu[i+1])o[i]=look1(cu[i+1],o[i]);
  if(wheels)applyWheels(wheels,o);
  if(fade)for(let i=0;i<3;i++)o[i]=fade*.17+o[i]*(1-fade*.23);
 };
}
function bake(d,n){
 n=n||LUT_N;const f=compileColour(d),out=new Float32Array(n*n*n*3),o=[0,0,0],s=1/(n-1);let k=0;
 for(let b=0;b<n;b++)for(let g=0;g<n;g++)for(let r=0;r<n;r++){o[0]=r*s;o[1]=g*s;o[2]=b*s;f(o);out[k++]=o[0];out[k++]=o[1];out[k++]=o[2]}
 return out;
}
const lutKey=d=>JSON.stringify([d.look,d.amount,d.p,d.curve,d.hsl,d.wheels,d.fx.fade]);
// tetrahedral interpolation: keeps the grey axis neutral
function sampleLut(T,n,r,g,b,o){
 const m=n-1;r=clamp01(r)*m;g=clamp01(g)*m;b=clamp01(b)*m;let i=r|0,j=g|0,k=b|0;if(i===m)i--;if(j===m)j--;if(k===m)k--;const x=r-i,y=g-j,z=b-k,R=3,G=3*n,B=3*n*n,a=(i+(j+k*n)*n)*3,e=a+R+G+B;
 let p,q,w0,w1,w2,w3;
 if(x>=y){if(y>=z){p=a+R;q=p+G;w0=1-x;w1=x-y;w2=y-z;w3=z}else if(x>=z){p=a+R;q=p+B;w0=1-x;w1=x-z;w2=z-y;w3=y}else{p=a+B;q=p+R;w0=1-z;w1=z-x;w2=x-y;w3=y}}
 else{if(z>=y){p=a+B;q=p+G;w0=1-z;w1=z-y;w2=y-x;w3=x}else if(z>=x){p=a+G;q=p+B;w0=1-y;w1=y-z;w2=z-x;w3=x}else{p=a+G;q=p+R;w0=1-y;w1=y-x;w2=x-z;w3=z}}
 o[0]=T[a]*w0+T[p]*w1+T[q]*w2+T[e]*w3;o[1]=T[a+1]*w0+T[p+1]*w1+T[q+1]*w2+T[e+1]*w3;o[2]=T[a+2]*w0+T[p+2]*w1+T[q+2]*w2+T[e+2]*w3;
}

/* ---------------- small maps (about 600 px) ---------------- */
function boxBlur(a,w,h,r,tmp){ // one box pass in x then y, edges repeated; running sums
 r=Math.max(1,Math.round(r));const n=1/(2*r+1);tmp=tmp||new Float32Array(a.length);
 for(let y=0;y<h;y++){const o=y*w;let s=a[o]*(r+1);for(let x=1;x<=r;x++)s+=a[o+Math.min(w-1,x)];for(let x=0;x<w;x++){tmp[o+x]=s*n;s+=a[o+Math.min(w-1,x+r+1)]-a[o+Math.max(0,x-r)]}}
 const col=new Float32Array(w);for(let x=0;x<w;x++)col[x]=tmp[x]*(r+1);for(let y=1;y<=r;y++){const o=Math.min(h-1,y)*w;for(let x=0;x<w;x++)col[x]+=tmp[o+x]}
 for(let y=0;y<h;y++){const o=y*w,p=Math.min(h-1,y+r+1)*w,q=Math.max(0,y-r)*w;for(let x=0;x<w;x++){a[o+x]=col[x]*n;col[x]+=tmp[p+x]-tmp[q+x]}}
 return a;
}
const blur3=(a,w,h,r)=>{const t=new Float32Array(a.length);boxBlur(a,w,h,r,t);boxBlur(a,w,h,r,t);return boxBlur(a,w,h,r,t)};
function shrink(D,w,h,mw,mh){ // area average to a small rgb map, 0..1
 const o=new Float32Array(mw*mh*3),cnt=new Float32Array(mw*mh),xi=new Int32Array(w);for(let x=0;x<w;x++)xi[x]=Math.min(mw-1,x*mw/w|0);
 const st=Math.max(1,Math.floor(w/mw/4)); // up to 4 samples per cell side is enough for a blurred map
 for(let y=0;y<h;y+=st){const m=Math.min(mh-1,y*mh/h|0)*mw;for(let x=0;x<w;x+=st){const i=(y*w+x)*4,k=m+xi[x];o[k*3]+=D[i];o[k*3+1]+=D[i+1];o[k*3+2]+=D[i+2];cnt[k]++}}
 for(let k=0;k<cnt.length;k++){const n=1/(255*Math.max(1,cnt[k]));o[k*3]*=n;o[k*3+1]*=n;o[k*3+2]*=n}
 return o;
}
function mapSize(w,h,long){const s=Math.min(1,long/Math.max(w,h));return [Math.max(2,Math.round(w*s)),Math.max(2,Math.round(h*s))]}
// fast guided filter (He & Sun): base brightness that follows edges, so local changes leave no halo
function guided(small,mw,mh){
 const n=mw*mh,I=new Float32Array(n),I2=new Float32Array(n);for(let i=0;i<n;i++){const v=luma(small[i*3],small[i*3+1],small[i*3+2]);I[i]=v;I2[i]=v*v}
 const r=Math.max(2,Math.max(mw,mh)*.03),eps=.012;boxBlur(I,mw,mh,r);boxBlur(I2,mw,mh,r);
 const a=new Float32Array(n),b=new Float32Array(n);for(let i=0;i<n;i++){const v=Math.max(0,I2[i]-I[i]*I[i]);a[i]=v/(v+eps);b[i]=I[i]*(1-a[i])}
 boxBlur(a,mw,mh,r);boxBlur(b,mw,mh,r);return {a,b};
}
function rng(seed){let s=(seed*2654435761)>>>0||1;return ()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296}}
// halation + bloom + light leak merged into one rgb map that is screened over the photo
function glowMap(small,mw,mh,lut,ln,d){
 const n=mw*mh,f=d.fx,G=new Float32Array(n*3),o=[0,0,0],long=Math.max(mw,mh);
 if(f.halation||f.bloom){
  const hi=new Float32Array(n),R=new Float32Array(n),Gn=new Float32Array(n),B=new Float32Array(n);
  for(let i=0;i<n;i++){sampleLut(lut,ln,small[i*3],small[i*3+1],small[i*3+2],o);const y=Math.max(luma(o[0],o[1],o[2]),.8*Math.max(o[0],o[1],o[2])),m=smooth(.62,.96,y);hi[i]=m;R[i]=o[0]*m;Gn[i]=o[1]*m;B[i]=o[2]*m}
  if(f.halation){const k=f.halation/100,s=Float32Array.from(hi);blur3(s,mw,mh,long*.009);const wide=Float32Array.from(hi);blur3(wide,mw,mh,long*.02);
   for(let i=0;i<n;i++){const v=Math.min(1,Math.max(0,s[i]*1.3+wide[i]*.7-hi[i]*1.1)*k*1.25);G[i*3]=v*.95;G[i*3+1]=v*.30;G[i*3+2]=v*.08}}
  if(f.bloom){const k=f.bloom/100*.62;for(const c of [R,Gn,B])blur3(c,mw,mh,long*.03);
   for(let i=0;i<n;i++){G[i*3]=1-(1-G[i*3])*(1-R[i]*k);G[i*3+1]=1-(1-G[i*3+1])*(1-Gn[i]*k);G[i*3+2]=1-(1-G[i*3+2])*(1-B[i]*k)}}
 }
 if(f.leak){
  const k=f.leak/100,q=rng(d.seed+11),blobs=[],side=q()<.5?0:1;for(let i=0;i<8;i++)q();
  for(let i=0;i<3;i++){const s=i?q()<.6?side:1-side:side;blobs.push({x:(s?1.04:-.04)+(q()-.5)*.08,y:q(),sx:.07+q()*.2,sy:.22+q()*.45,a:(i?.55:1),c:[[1,.42,.10],[1,.20,.08],[1,.68,.22]][i]})}
  for(let y=0;y<mh;y++)for(let x=0;x<mw;x++){const i=(y*mw+x)*3;for(const b of blobs){const dx=(x/mw-b.x)/b.sx,dy=(y/mh-b.y)/b.sy,v=Math.exp(-.5*(dx*dx+dy*dy))*b.a*k;for(let c=0;c<3;c++)G[i+c]=1-(1-G[i+c])*(1-clamp01(v*b.c[c]))}}
 }
 return G;
}

/* ---------------- grain, dust, date stamp ---------------- */
const TN=1024,TM=TN-1;let TILE=null;
function tile(){if(TILE)return TILE;const q=rng(20261225);TILE=new Float32Array(TN*TN);for(let i=0;i<TILE.length;i+=2){const a=Math.sqrt(-2*Math.log(q()+1e-9)),b=q()*2*Math.PI;TILE[i]=clamp(a*Math.cos(b),-3,3);TILE[i+1]=clamp(a*Math.sin(b),-3,3)}return TILE}
function dab(D,w,h,cx,cy,r,rgb,al){
 for(let y=Math.max(0,Math.floor(cy-r-1));y<=Math.min(h-1,cy+r+1);y++)for(let x=Math.max(0,Math.floor(cx-r-1));x<=Math.min(w-1,cx+r+1);x++){const a=clamp01(r+.5-Math.hypot(x-cx,y-cy))*al;if(a>0){const i=(y*w+x)*4;for(let c=0;c<3;c++)D[i+c]+=(rgb[c]-D[i+c])*a}}
}
function dust(D,w,h,k,seed){
 const q=rng(seed+101),U=Math.max(w,h)/1600,W=[238,234,224],K=[24,20,18];for(let i=0;i<8;i++)q();
 const specks=Math.round(k*70);for(let i=0;i<specks;i++)dab(D,w,h,q()*w,q()*h,(.5+q()*q()*2.2)*U,q()<.75?W:K,.35+q()*.5);
 const hairs=Math.round(k*7);for(let i=0;i<hairs;i++){let x=q()*w,y=q()*h,a=q()*6.283;const n=14+q()*46,b=(q()-.5)*.14,al=.3+q()*.4;for(let s=0;s<n;s++){dab(D,w,h,x,y,.62*U,W,al);x+=Math.cos(a)*1.1*U;y+=Math.sin(a)*1.1*U;a+=b+(q()-.5)*.1}}
 const scr=Math.round(k*4);for(let i=0;i<scr;i++){const x0=q()*w,y0=q()*h*.7,len=(.15+q()*.6)*h,al=.12+q()*.25,dr=(q()-.5)*.01,r=Math.max(.5,.5*U);for(let y=y0;y<Math.min(h,y0+len);y+=Math.max(1,r))dab(D,w,h,x0+(y-y0)*dr,y,r*.7,W,al)}
}
const SEG={0:'abcdef',1:'bc',2:'abged',3:'abgcd',4:'fgbc',5:'afgcd',6:'afgedc',7:'abc',8:'abcdefg',9:'abcdfg','-':'g'};
const SEGXY={a:[0,0,1,0],b:[1,0,1,1],c:[1,1,1,2],d:[0,2,1,2],e:[0,1,0,2],f:[0,0,0,1],g:[0,1,1,1]};
// seven-segment date like the back of a 90s compact: drawn from line segments, no font needed
function dateStamp(D,w,h,text){
 text=text.trim();if(!text)return;const H=Math.min(w,h)*.034,u=H/2,cw=u*.92,adv=u*1.62,segs=[];let x=0;
 for(const ch of text){if(ch===' '){x+=adv*.62;continue}
  if(ch==="'"){segs.push([x+u*.2,0,x+u*.05,u*.5]);x+=u*.6;continue}
  if(ch==='.'||ch===':'){segs.push([x+u*.1,ch===':'?u*1.5:u*2,x+u*.1,ch===':'?u*1.5:u*2]);if(ch===':')segs.push([x+u*.1,u*.5,x+u*.1,u*.5]);x+=u*.62;continue}
  for(const s of SEG[ch]||''){const [a,b,c,e]=SEGXY[s],dx=Math.sign(c-a)*u*.13,dy=Math.sign(e-b)*u*.13;segs.push([x+a*cw+dx-b*u*.07,b*u+dy,x+c*cw-dx-e*u*.07,e*u-dy])}x+=adv}
 const M=Math.min(w,h)*.06,ox=w-M-x+u*.6,oy=h-M-H,t=u*.105,gl=u*.42;
 for(let y=Math.max(0,Math.floor(oy-u*1.4));y<Math.min(h,oy+H+u*1.4);y++)for(let px=Math.max(0,Math.floor(ox-u*1.4));px<Math.min(w,ox+x+u*1.4);px++){
  let dm=1e9;for(const s of segs){const ax=s[0]+ox,ay=s[1]+oy,bx=s[2]+ox-ax,by=s[3]+oy-ay,l=bx*bx+by*by,k=l?clamp01(((px-ax)*bx+(y-ay)*by)/l):0,q=Math.hypot(px-ax-k*bx,y-ay-k*by);if(q<dm)dm=q}
  const core=clamp01((t-dm)/Math.max(1,t*.7)+.5),g=.42*Math.exp(-(dm*dm)/(gl*gl));if(core+g<.004)continue;const i=(y*w+px)*4,C=[255,118,38],G=[255,70,12];
  for(let c=0;c<3;c++){let v=255-(255-D[i+c])*(1-g*G[c]/255);D[i+c]=v+(C[c]-v)*core*.94}}
}
// lateral colour fringe of a simple lens: red grows, blue shrinks towards the corners
function fringe(D,w,h,k){
 const o=new Uint8ClampedArray(D),cx=(w-1)/2,cy=(h-1)/2,s=k*.0042;
 for(const [c,z] of [[0,1-s],[2,1+s]])for(let y=0;y<h;y++){const sy=clamp(cy+(y-cy)*z,0,h-1.001),j=sy|0,fy=sy-j;for(let x=0;x<w;x++){const sx=clamp(cx+(x-cx)*z,0,w-1.001),i=sx|0,fx=sx-i,p=(j*w+i)*4+c,q=p+w*4;o[(y*w+x)*4+c]=(D[p]*(1-fx)+D[p+4]*fx)*(1-fy)+(D[q]*(1-fx)+D[q+4]*fx)*fy}}
 return o;
}

/* ---------------- render ---------------- */
function createCache(){return {}}
/* img {width,height,data RGBA}, doc -> {width,height,data}. opts: {cache (per image), lutSize} */
function render(img,doc,opts){
 const d=sanitize(doc),w=img.width,h=img.height,cache=opts&&opts.cache||{},ln=opts&&opts.lutSize||LUT_N;let S=img.data;
 if(isNeutral(d))return {width:w,height:h,data:new Uint8ClampedArray(S)};
 const p=d.p,f=d.fx,k=ln+lutKey(d)+(CUBES.has(d.look)?CUBES.get(d.look).sig:'');
 if(cache.lutKey!==k){cache.lut=bake(d,ln);cache.lutKey=k}
 const T=cache.lut,small=w>8&&h>8;
 if(f.fringe&&small)S=fringe(S,w,h,f.fringe/100);
 const local=small&&(p.highlights||p.shadows||p.clarity),glow=small&&(f.halation||f.bloom||f.leak),[mw,mh]=mapSize(w,h,600);
 if((local||glow)&&!cache.small)cache.small=shrink(img.data,w,h,mw,mh);
 if(local&&!cache.guide)cache.guide=guided(cache.small,mw,mh);
 const ga=local?cache.guide.a:null,gb=local?cache.guide.b:null,GM=glow?glowMap(cache.small,mw,mh,T,ln,d):null;
 const n=w*h,out=new Uint8ClampedArray(n*4),hl=p.highlights/100,sh=p.shadows/100,cl=p.clarity/100*(p.clarity>0?1.15:.75),sp=p.sharp/100;
 // base table: how much a region of brightness B is lifted / lowered
 const gainT=new Float32Array(1025);for(let i=0;i<=1024;i++){const B=Math.max(.004,i/1024);let v=B+sh*(sh>0?1.75:1.1)*B*Math.pow(1-B,3)+hl*.9*B*B*B*(1.15-B);gainT[i]=clamp(v,.002,1.2)/B}
 let soft=null;
 if(sp&&small){const r=Math.max(w,h)>2800?2:1;soft=cache['soft'+r];if(!soft){soft=new Float32Array(n);for(let i=0,j=0;i<n;i++,j+=4)soft[i]=luma(img.data[j],img.data[j+1],img.data[j+2])/255;boxBlur(soft,w,h,r);if(r===1)boxBlur(soft,w,h,1);if(n<3e6)cache['soft'+r]=soft}}
 // grain lattice: cell size in output pixels, unit variance after interpolation
 const ga1=f.grain/100,long=Math.max(w,h),cell=(.75+f.grainSize/100*2.6)*long/1600,N=ga1?tile():null,amp=ga1*.125*(cell<1?Math.pow(cell,.85):1),monoG=isMono(d),st=1/Math.max(1,cell);
 const gx=ga1?new Int32Array(w):null,gf=ga1?new Float32Array(w):null,gn=ga1?new Float32Array(w):null;
 if(ga1)for(let x=0;x<w;x++){const v=x*st;gx[x]=v|0;gf[x]=v-gx[x];gn[x]=1/Math.sqrt(gf[x]*gf[x]+(1-gf[x])*(1-gf[x]))}
 const off=(d.seed*7919)%TN,vg=f.vignette/100,cx=(w-1)/2,cy=(h-1)/2;
 const mx=new Int32Array(w),mf=new Float32Array(w);for(let x=0;x<w;x++){const v=clamp((x+.5)*mw/w-.5,0,mw-1.001);mx[x]=v|0;mf[x]=v-mx[x]}
 const m=ln-1,RR=3,GG=3*ln,BB=3*ln*ln,ALL=RR+GG+BB,inv=1/255;let ds=(d.seed*48271)>>>0||1;
 for(let y=0;y<h;y++){
  const my=clamp((y+.5)*mh/h-.5,0,mh-1.001),m0=(my|0),fy=my-m0,ro=m0*mw,vy=(y-cy)/(h/2),gy=y*st,gyi=gy|0,gyf=gy-gyi,gyn=1/Math.sqrt(gyf*gyf+(1-gyf)*(1-gyf));
  const g0=((gyi+off)&TM)*TN,g1=((gyi+off+1)&TM)*TN;
  for(let x=0,i=y*w*4,q=y*w;x<w;x++,i+=4,q++){
   let r=S[i]*inv,g=S[i+1]*inv,b=S[i+2]*inv;
   const c0=ro+mx[x],fx=mf[x],w00=(1-fx)*(1-fy),w10=fx*(1-fy),w01=(1-fx)*fy,w11=fx*fy;
   if(local){
    const L=.2126*r+.7152*g+.0722*b;let B=(ga[c0]*w00+ga[c0+1]*w10+ga[c0+mw]*w01+ga[c0+mw+1]*w11)*L+gb[c0]*w00+gb[c0+1]*w10+gb[c0+mw]*w01+gb[c0+mw+1]*w11;B=B<0?0:B>1?1:B;
    const k1=gainT[B*1024|0];if(k1!==1){r*=k1;g*=k1;b*=k1;const t=r>g?(r>b?r:b):(g>b?g:b);if(t>1){const z=1/t;r*=z;g*=z;b*=z}}
    if(cl){const e=(L-B)*cl*(.35+2.6*B*(1-B));r+=e;g+=e;b+=e}
   }
   r=r<0?0:r>1?m:r*m;g=g<0?0:g>1?m:g*m;b=b<0?0:b>1?m:b*m; // tetrahedral lookup, inlined
   let I=r|0,J=g|0,K=b|0;if(I===m)I--;if(J===m)J--;if(K===m)K--;const X=r-I,Y=g-J,Z=b-K,a=(I+(J+K*ln)*ln)*3,e=a+ALL;let P,Q,w0,w1,w2,w3;
   if(X>=Y){if(Y>=Z){P=a+RR;Q=P+GG;w0=1-X;w1=X-Y;w2=Y-Z;w3=Z}else if(X>=Z){P=a+RR;Q=P+BB;w0=1-X;w1=X-Z;w2=Z-Y;w3=Y}else{P=a+BB;Q=P+RR;w0=1-Z;w1=Z-X;w2=X-Y;w3=Y}}
   else{if(Z>=Y){P=a+BB;Q=P+GG;w0=1-Z;w1=Z-Y;w2=Y-X;w3=X}else if(Z>=X){P=a+GG;Q=P+BB;w0=1-Y;w1=Y-Z;w2=Z-X;w3=X}else{P=a+GG;Q=P+RR;w0=1-Y;w1=Y-X;w2=X-Z;w3=Z}}
   r=T[a]*w0+T[P]*w1+T[Q]*w2+T[e]*w3;g=T[a+1]*w0+T[P+1]*w1+T[Q+1]*w2+T[e+1]*w3;b=T[a+2]*w0+T[P+2]*w1+T[Q+2]*w2+T[e+2]*w3;
   if(soft){const e1=((.2126*S[i]+.7152*S[i+1]+.0722*S[i+2])*inv-soft[q])*(sp>0?sp*1.8:sp*.95);r+=e1;g+=e1;b+=e1}
   if(GM){const j=c0*3,j2=j+mw*3;r=1-(1-r)*(1-(GM[j]*w00+GM[j+3]*w10+GM[j2]*w01+GM[j2+3]*w11));g=1-(1-g)*(1-(GM[j+1]*w00+GM[j+4]*w10+GM[j2+1]*w01+GM[j2+4]*w11));b=1-(1-b)*(1-(GM[j+2]*w00+GM[j+5]*w10+GM[j2+2]*w01+GM[j2+5]*w11))}
   if(vg){const vx=(x-cx)/(w/2);let v=(vx*vx+vy*vy)*.5;v=v*v*(1.7-.7*v);if(vg>0){v=1-vg*.72*v;r*=v;g*=v;b*=v}else{v*=-vg*.6;r+=(1-r)*v;g+=(1-g)*v;b+=(1-b)*v}}
   if(ga1){
    const L=.2126*r+.7152*g+.0722*b,Lc=L<0?0:L>1?1:L,s=amp*(.1+2.1*Math.sqrt(Lc)*(1-Lc)),X0=(gx[x]+off)&TM,X1=(X0+1)&TM,u=gf[x],nn=gn[x]*gyn;
    const v=((N[g0+X0]*(1-u)+N[g0+X1]*u)*(1-gyf)+(N[g1+X0]*(1-u)+N[g1+X1]*u)*gyf)*nn*s;r+=v;g+=v;b+=v;
    if(!monoG){const A=(X0+331)&TM,C=(X0+677)&TM,z=nn*s*.42;r+=(N[g0+A]*(1-gyf)+N[g1+A]*gyf)*z;b+=(N[g0+C]*(1-gyf)+N[g1+C]*gyf)*z}
   }
   ds^=ds<<13;ds^=ds>>>17;ds^=ds<<5;const dt=((ds&1023)-511.5)/1023; // ±half a level of dither: no banding in skies
   out[i]=r*255+dt;out[i+1]=g*255+dt;out[i+2]=b*255+dt;out[i+3]=S[i+3];
  }
 }
 if(f.dust&&small)dust(out,w,h,f.dust/100,d.seed);
 if(d.stamp.on&&small)dateStamp(out,w,h,d.stamp.text);
 return {width:w,height:h,data:out};
}
function isMono(d){const l=LOOKS.get(d.look);return !!(l&&l.mono&&d.amount>=100)||d.p.saturation<=-100}

/* ---------------- automatic helpers ---------------- */
// temp / tint that turn a colour (0..255 rgb) neutral: used by the eyedropper and by auto()
function neutralise(r,g,b){
 const R=Math.log(Math.max(1e-4,toLin(r/255))),G=Math.log(Math.max(1e-4,toLin(g/255))),B=Math.log(Math.max(1e-4,toLin(b/255))),t=(B-R)/(T_R-T_B),k=T_R*t+R,u=(k-G)/T_G;
 return {temp:Math.round(clamp(t*100,-100,100)),tint:Math.round(clamp(u*100,-100,100))};
}
/* Careful auto: exposure from the median, white / black point from the 0.5% tails, and part of the
   colour cast found with "shades of grey" (p=6). Returns values for doc.p. */
function auto(img){
 const D=img.data,H=new Uint32Array(256),st=Math.max(1,Math.round(Math.sqrt(img.width*img.height/60000)));let n=0,nn=0;const s=[0,0,0]; // colour cast: only from pixels that are already close to grey
 for(let y=0;y<img.height;y+=st)for(let x=0;x<img.width;x+=st){const i=(y*img.width+x)*4,r=D[i],g=D[i+1],b=D[i+2];H[Math.round(luma(r,g,b))]++;n++;const mx=Math.max(r,g,b);if(mx<250&&mx>25&&(mx-Math.min(r,g,b))/mx<.32){nn++;s[0]+=Math.pow(toLin(r/255),6);s[1]+=Math.pow(toLin(g/255),6);s[2]+=Math.pow(toLin(b/255),6)}}
 const pct=q=>{let c=0;for(let i=0;i<256;i++){c+=H[i];if(c>=q*n)return i/255}return 1};
 const med=Math.max(.03,pct(.5)),lo=pct(.005),hi=pct(.995),ev=med<.38?clamp(Math.log2(toLin(.42)/toLin(med))*.45,0,1.2):med>.68?-.25:0;
 const out={ev:Math.round(ev*20)/20,whites:Math.round(clamp((1-hi)*230,0,60)),blacks:Math.round(-clamp(lo*260,0,55))||0,highlights:hi>.97?-20:0,shadows:med<.35?20:8,vibrance:10,temp:0,tint:0};
 const c=s.map(v=>toEnc(Math.pow(v/Math.max(1,nn),1/6))*255);if(nn>n*.12&&Math.min(...c)>1){const nb=neutralise(c[0],c[1],c[2]);out.temp=Math.round(clamp(nb.temp*.5,-22,22));out.tint=Math.round(clamp(nb.tint*.5,-15,15))}
 return out;
}

/* ---------------- .cube 3D LUT files ---------------- */
function parseCube(text){
 let size=0,lo=[0,0,0],hi=[1,1,1],title='',k=0,out=null;
 for(const raw of String(text).split(/\r?\n/)){const l=raw.trim();if(!l||l[0]==='#')continue;
  if(/^TITLE/i.test(l)){title=(l.match(/"([^"]*)"/)||[,l.slice(5).trim()])[1];continue}
  if(/^LUT_1D_SIZE/i.test(l))throw new Error('Tệp là LUT 1D · chỉ hỗ trợ LUT 3D (.cube)');
  if(/^LUT_3D_SIZE/i.test(l)){size=parseInt(l.split(/\s+/)[1],10);if(!(size>=2&&size<=65))throw new Error('Cỡ LUT không hỗ trợ: '+l);out=new Float32Array(size*size*size*3);continue}
  if(/^DOMAIN_MIN/i.test(l)){lo=l.split(/\s+/).slice(1,4).map(Number);continue}if(/^DOMAIN_MAX/i.test(l)){hi=l.split(/\s+/).slice(1,4).map(Number);continue}
  if(!/^[-+.\d]/.test(l))continue;if(!out)throw new Error('Thiếu dòng LUT_3D_SIZE');
  const v=l.split(/\s+/).map(Number);if(v.length<3||v.some(q=>!isFinite(q)))throw new Error('Dòng LUT lỗi: '+l.slice(0,40));if(k<out.length){out[k]=clamp01(v[0]);out[k+1]=clamp01(v[1]);out[k+2]=clamp01(v[2])}k+=3}
 if(!out||k!==out.length)throw new Error('Tệp .cube không đủ dữ liệu');
 if(lo.some(v=>Math.abs(v)>1e-6)||hi.some(v=>Math.abs(v-1)>1e-6))throw new Error('LUT dùng miền giá trị khác 0..1, chưa hỗ trợ');
 return {title:title.slice(0,80),size,data:out};
}
// colour part of a document as a .cube file (local tone, grain and other effects cannot live in a LUT)
function toCube(doc,title){const d=sanitize(doc),n=LUT_N,T=bake(d,n),L=['# T17 Sketch Studio','TITLE "'+String(title||'T17').replace(/["\r\n]/g,'')+'"','LUT_3D_SIZE '+n];for(let i=0;i<T.length;i+=3)L.push(T[i].toFixed(6)+' '+T[i+1].toFixed(6)+' '+T[i+2].toFixed(6));return L.join('\n')+'\n'}

/* ---------------- keep EXIF when a JPEG photo is exported as JPEG ---------------- */
// Returns the source APP1 Exif segment, ready for the new file: orientation 1 (pixels are already upright),
// colour space sRGB, old embedded thumbnail dropped. null when there is none or it is malformed.
function exifSegment(src){
 try{
  if(src[0]!==0xFF||src[1]!==0xD8)return null;let p=2;
  while(p+4<src.length&&src[p]===0xFF){const mk=src[p+1],len=src[p+2]<<8|src[p+3];if(mk===0xDA||len<2)return null;
   if(mk===0xE1&&src[p+4]===69&&src[p+5]===120&&src[p+6]===105&&src[p+7]===102){
    const seg=src.slice(p,p+2+len),v=new DataView(seg.buffer,seg.byteOffset+10),le=v.getUint16(0)===0x4949;
    const walk=(at,fn)=>{const c=v.getUint16(at,le);for(let i=0;i<c;i++)fn(at+2+i*12,v.getUint16(at+2+i*12,le));return at+2+c*12};let sub=0;
    const next=walk(v.getUint32(4,le),(e,tag)=>{if(tag===0x112)v.setUint16(e+8,1,le);if(tag===0x8769)sub=v.getUint32(e+8,le)});v.setUint32(next,0,le);
    if(sub)walk(sub,(e,tag)=>{if(tag===0xA001)v.setUint16(e+8,1,le)});return seg}
   p+=2+len}
 }catch(e){}return null;
}
function withExif(jpeg,src){
 const seg=exifSegment(src);if(!seg||jpeg[0]!==0xFF||jpeg[1]!==0xD8)return jpeg;
 let p=2;if(jpeg[2]===0xFF&&jpeg[3]===0xE0)p=4+(jpeg[4]<<8|jpeg[5]);
 const out=new Uint8Array(jpeg.length+seg.length);out.set(jpeg.subarray(0,p));out.set(seg,p);out.set(jpeg.subarray(p),p+seg.length);return out;
}

return {VERSION,LUT_N,PARAMS,FX,FX_DEF,BANDS,WHEELS,CURVES,newDoc,sanitize,isNeutral,curveTable,bake,sampleLut,compileColour,render,createCache,auto,neutralise,parseCube,toCube,exifSegment,withExif,addLooks,addCube,hasLook,
 looks:LOOKS,cubes:CUBES,hueRGB,STAMP_OK};
});
