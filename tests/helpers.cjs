// Shared test helpers: load the filter engine into a sandbox, build synthetic scenes, measure output.
'use strict';
const fs=require('node:fs');const vm=require('node:vm');const path=require('node:path');
const ROOT=path.join(__dirname,'..');
/* Art Atelier engines register their styles before filters-v2.js builds the style list (same order as index.html / workers). */
const ATELIER=['vision/raster-mask.js','atelier/policy.js','atelier/region-map.js','atelier/brush.js','atelier/artists.js','atelier/artists-east.js','atelier/fusion.js'];
const FILES=['core','tone-engine','edge-engine','stroke-engine','texture-engine','composite-engine','scene',
  'medium-graphite','medium-ink','medium-wash','medium-loose','medium-creative'].map(f=>path.join(ROOT,'filters',f+'.js'))
  .concat(ATELIER.map(f=>path.join(ROOT,f)),[path.join(ROOT,'filters-v2.js')]);

/* Minimal canvas stand-in for the v0.2 canvas API. */
class FakeCanvas{
  constructor(){this.width=0;this.height=0;this.raw=null}
  getContext(){const self=this;return {
    getImageData(x,y,w,h){return {width:w,height:h,data:self.raw||new Uint8ClampedArray(w*h*4)}},
    createImageData(w,h){return {width:w,height:h,data:new Uint8ClampedArray(w*h*4)}},
    putImageData(obj){self.raw=obj.data}}}
}
function load(){
  const ctx={console,window:{},document:{createElement(tag){if(tag!=='canvas')throw new Error('unexpected element '+tag);return new FakeCanvas()}}};
  vm.createContext(ctx);
  for(const f of FILES)vm.runInContext(fs.readFileSync(f,'utf8'),ctx,{filename:f});
  return {F:ctx.window.T17Filters||ctx.T17Filters,E:ctx.T17Engine,ctx};
}

/* ---------- synthetic scenes (deterministic, with known regions) ---------- */
function makeImage(w,h,fn){
  const data=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const [r,g,b]=fn(x,y),k=(y*w+x)*4;data[k]=r;data[k+1]=g;data[k+2]=b;data[k+3]=255}
  return {width:w,height:h,data};
}
const noise=(x,y)=>((Math.sin(x*12.9898+y*78.233)*43758.5453)%1+1)%1;
/* Portrait-like: light background, skin-tone face with dark eyes/mouth, dark hair, dark shirt. */
function portrait(w=240,h=200){
  const cx=w*.5,cy=h*.42,rx=w*.17,ry=h*.24;
  const regions={
    face:(x,y)=>((x-cx)/rx)**2+((y-cy)/ry)**2<.7,
    shirt:(x,y)=>y>h*.78&&Math.abs(x-cx)<w*.3,
    background:(x,y)=>x<w*.12&&y<h*.3,
  };
  const img=makeImage(w,h,(x,y)=>{
    let v=[226-y*.12,224-y*.12,218-y*.1];
    if(y>h*.72&&Math.abs(x-cx)<w*.34+((y-h*.72)*.8))v=[42,44,58];
    const f=((x-cx)/rx)**2+((y-cy)/ry)**2;
    if(f<1)v=[214-26*f,170-24*f,146-22*f];
    if(f<1.25&&y<cy-ry*.35)v=[58,40,32];
    if(Math.hypot(x-(cx-rx*.4),y-cy+ry*.05)<w*.018||Math.hypot(x-(cx+rx*.4),y-cy+ry*.05)<w*.018)v=[30,26,26];
    if(Math.abs(y-(cy+ry*.5))<h*.008&&Math.abs(x-cx)<rx*.35)v=[120,54,52];
    const n=(noise(x,y)-.5)*10;return [v[0]+n,v[1]+n,v[2]+n];
  });
  return {img,regions};
}
/* Architecture-like: sky gradient, a building with a strong outline, windows, a shadow side. */
function architecture(w=240,h=200){
  const bx0=w*.22,bx1=w*.72,by0=h*.28;
  const regions={
    sky:(x,y)=>y<h*.2,
    wall:(x,y)=>x>bx0+w*.06&&x<bx0+w*.16&&y>by0+h*.08&&y<h*.86,
    contour:(x,y)=>(Math.abs(x-bx0)<1.5&&y>by0+4&&y<h*.9)||(Math.abs(y-by0)<1.5&&x>bx0+4&&x<bx1-4),
  };
  const img=makeImage(w,h,(x,y)=>{
    let v=[246-y*.15,248-y*.12,252-y*.05];
    if(x>=bx0&&x<bx1&&y>=by0)v=[200,192,180];
    if(x>=bx1&&x<bx1+w*.12&&y>=by0+(x-bx1)*.4)v=[96,92,98];
    if(x>=bx0&&x<bx1&&y>=by0){const wx=(x-bx0)%(w*.1),wy=(y-by0)%(h*.12);if(x>bx0+w*.2&&wx>w*.03&&wx<w*.07&&wy>h*.04&&wy<h*.09)v=[40,48,62]}
    if(y>h*.9)v=[120,116,110];
    return v;
  });
  return {img,regions};
}
/* Low-key (night) scene: mostly dark with a lit subject. */
function lowKey(w=200,h=160){
  return {img:makeImage(w,h,(x,y)=>{let v=24+y*.08;if(Math.hypot(x-w*.5,y-h*.55)<w*.14)v=190;if(x>w*.7&&x<w*.8&&y>h*.2)v=70;return [v,v+4,v+12]}),regions:{}};
}

/* ---------- metrics ---------- */
function lum(img){const N=img.width*img.height,L=new Float32Array(N);for(let i=0,k=0;i<N;i++,k+=4)L[i]=(.2126*img.data[k]+.7152*img.data[k+1]+.0722*img.data[k+2]);return L}
function stats(img,paperLum){
  const L=lum(img),N=L.length,w=img.width,h=img.height,sorted=Float32Array.from(L).sort();
  let s=0,s2=0,dark=0,ink=0,edges=0;const hist=new Array(16).fill(0),pl=paperLum==null?sorted[Math.floor(N*.98)]:paperLum;
  for(let i=0;i<N;i++){const v=L[i];s+=v;s2+=v*v;if(v<90)dark++;if(v<pl-25)ink++;hist[Math.min(15,v>>4)]++}
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x,gx=L[i+1]-L[i-1],gy=L[i+w]-L[i-w];if(Math.hypot(gx,gy)>40)edges++}
  const mean=s/N;
  return {mean,std:Math.sqrt(Math.max(0,s2/N-mean*mean)),p05:sorted[Math.floor(N*.05)],p50:sorted[Math.floor(N*.5)],p95:sorted[Math.floor(N*.95)],
    darkRatio:dark/N,inkRatio:ink/N,edgeDensity:edges/N,hist:hist.map(v=>+(v/N).toFixed(3))};
}
/* Mean darkness (0 = paper white, 1 = black) and ink coverage inside a region predicate. */
function region(img,pred,paperLum){
  const L=lum(img),w=img.width;let n=0,dk=0,ink=0;const pl=paperLum||240;
  for(let i=0;i<L.length;i++){const x=i%w,y=(i-x)/w;if(!pred(x,y))continue;n++;dk+=1-L[i]/255;if(L[i]<pl-30)ink++}
  return {n,darkness:dk/(n||1),ink:ink/(n||1)};
}
function meanAbsDiff(a,b){let s=0;for(let i=0;i<a.data.length;i+=4)s+=Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])+Math.abs(a.data[i+2]-b.data[i+2]);return s/(a.data.length/4*3)}
/* Box-downsample by an integer factor (for resolution-independence checks). */
function downsample(img,k){
  const w=Math.floor(img.width/k),h=Math.floor(img.height/k),data=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)for(let c=0;c<4;c++){let s=0;for(let j=0;j<k;j++)for(let i=0;i<k;i++)s+=img.data[((y*k+j)*img.width+x*k+i)*4+c];data[(y*w+x)*4+c]=s/(k*k)}
  return {width:w,height:h,data};
}
function upsample(img,k){return makeImage(img.width*k,img.height*k,(x,y)=>{const i=((y/k|0)*img.width+(x/k|0))*4;return [img.data[i],img.data[i+1],img.data[i+2]]})}
module.exports={load,FakeCanvas,makeImage,portrait,architecture,lowKey,stats,region,meanAbsDiff,downsample,upsample,lum};
