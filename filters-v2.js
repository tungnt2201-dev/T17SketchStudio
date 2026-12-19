/* T17 Sketch Studio — classical offline algorithms, original implementation.
   References (concepts, not copied code):
   https://github.com/pv2004/Image-to-Pencil-Sketch (dodge blend)
   https://github.com/bucks-hub/image-cartoonifier-opencv (edge-preserving colors)
   https://github.com/mattbloom1/posterizer (posterize/halftone)
   No external dependencies, no AI. */
(function(){
'use strict';
function clamp(x){return x<0?0:x>255?255:x}
function smooth(a,w,h,r){r=Math.max(1,Math.round(r));let t=new Float32Array(a.length),o=new Float32Array(a.length),size=2*r+1;for(let y=0;y<h;y++){let s=0;for(let k=-r;k<=r;k++)s+=a[y*w+Math.max(0,Math.min(w-1,k))];for(let x=0;x<w;x++){t[y*w+x]=s/size;s+=a[y*w+Math.min(w-1,x+r+1)]-a[y*w+Math.max(0,x-r)]}}for(let x=0;x<w;x++){let s=0;for(let k=-r;k<=r;k++)s+=t[Math.max(0,Math.min(h-1,k))*w+x];for(let y=0;y<h;y++){o[y*w+x]=s/size;s+=t[Math.min(h-1,y+r+1)*w+x]-t[Math.max(0,y-r)*w+x]}}return o}
function make(src,kind,cfg){
const w=src.width,h=src.height,N=w*h,ctx=src.getContext('2d',{willReadFrequently:true}),pixels=ctx.getImageData(0,0,w,h).data;
const lum=new Float32Array(N),cr=new Float32Array(N),cg=new Float32Array(N),cb=new Float32Array(N);
for(let i=0,k=0;i<N;i++,k+=4){cr[i]=pixels[k];cg[i]=pixels[k+1];cb[i]=pixels[k+2];lum[i]=pixels[k]*.299+pixels[k+1]*.587+pixels[k+2]*.114}
const soft=smooth(lum,w,h,Math.round(1+3*(1-cfg.detail))),broad=smooth(lum,w,h,Math.round(7+12*(1-cfg.detail)));
const edge=new Float32Array(N),direction=new Float32Array(N);
for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){let i=y*w+x,a=soft[i-w-1],b=soft[i-w],c=soft[i-w+1],d=soft[i-1],e=soft[i+1],f=soft[i+w-1],g=soft[i+w],z=soft[i+w+1],dx=-a-2*d-f+c+2*e+z,dy=-a-2*b-c+f+2*g+z;edge[i]=Math.hypot(dx,dy)*.25;direction[i]=Math.atan2(dy,dx)}
const pap=cfg.paper==='white'?[255,255,255]:[250,245,233],ink=cfg.ink==='black'?[20,20,22]:cfg.ink==='sepia'?[81,56,37]:[23,37,62];
let out=document.createElement('canvas');out.width=w;out.height=h;let c=out.getContext('2d'),data=c.createImageData(w,h),p=data.data;
const sharp=0.65+cfg.contrast*1.6,st=.45+cfg.strength*.85,detail=cfg.detail;
const light=(v)=>clamp(128+(v-128)*sharp);
function hatch(x,y,step,slope,thick){let pos=(x+y*slope)%step;return pos<thick||pos>step-thick}
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 const i=y*w+x,k=i*4,L=light(lum[i]),B=clamp(255-L),E=clamp((edge[i]-4-detail*4)*sharp*1.85),tone=B/255,local=Math.max(0,(broad[i]-soft[i]))/255;
 let amount=0, rgb=null;
 if(kind==='pencil'){
  // Graphite shading + dodge-like tonal preservation. Prevent near-white washout.
  const dodge=255*lum[i]/Math.max(14,255-(255-broad[i])*.72);
  const pencilTone=clamp(255-dodge)/255;
  amount=Math.min(.96,Math.pow(tone,.85)*.48 + pencilTone*.32 + E/255*.54 +local*.34)*st;
 }else if(kind==='line'){
  // Preserve readable contours, especially facial and clothing shapes.
  amount=Math.min(.98,(E/105+Math.max(0,B-65)/255*.25))*st;
 }else if(kind==='hatch'){
  // Shading only inside dark image regions; no uniform wallpaper grid.
  const h1=hatch(x,y,11,-1,1.15),h2=hatch(x,y,11,1,1.15),h3=hatch(x,y,8,0.28,.9);
  let lines=(tone>.19&&h1?.19:0)+(tone>.38&&h2?.28:0)+(tone>.64&&h3?.18:0);
  amount=Math.min(.98,lines+Math.pow(tone,1.6)*.26+E/255*.72)*st;
 }else if(kind==='ink'){
  const h1=hatch(x,y,13,-.6,1),h2=hatch(x,y,11,1.15,.8);
  amount=Math.min(.98,(tone*.23+(tone>.30&&h1?.22:0)+(tone>.60&&h2?.24:0)+E/255*.7))*st;
 }else if(kind==='charcoal'){
  const noise=(Math.sin(x*12.9898+y*78.233)*43758.5453)%1;
  amount=Math.min(.98,(Math.pow(tone,.76)*.75+E/255*.25+Math.abs(noise)*tone*.16))*st;
 }else if(kind==='wash'){
  // Ink wash: preserve luminance mass, with defined edges.
  amount=Math.min(.98,(Math.pow(tone,.92)*.72+E/255*.4))*st;
 }else if(kind==='halftone'){
  const cell=Math.round(5+(1-detail)*8),xx=(x%cell)-cell/2,yy=(y%cell)-cell/2,rad=Math.sqrt(Math.max(0,Math.pow(tone,.78)))*cell*.68;
  amount=(xx*xx+yy*yy<rad*rad?1:0)*(.40+.58*cfg.strength);
 }else if(kind==='poster'||kind==='cartoon'||kind==='colorpencil'){
  let r=cr[i],g=cg[i],b=cb[i];
  if(kind==='poster'){const levels=3+Math.round(detail*5);r=Math.round(r/255*(levels-1))*255/(levels-1);g=Math.round(g/255*(levels-1))*255/(levels-1);b=Math.round(b/255*(levels-1))*255/(levels-1)}
  if(kind==='cartoon'){const levels=4+Math.round(detail*3),m=(kind==='cartoon'?.7:1);const q=v=>Math.round((v*.55+broad[i]*.45)/255*(levels-1))*255/(levels-1);r=q(r);g=q(g);b=q(b)}
  if(kind==='colorpencil'){r=r*.8+pap[0]*.2;g=g*.8+pap[1]*.2;b=b*.8+pap[2]*.2}
  let outline=kind==='poster'?E/255*.12:kind==='cartoon'?E/255*.85:E/255*.5;
  amount=Math.min(.94,outline*st);rgb=[r,g,b];
 }else{amount=Math.min(.97,tone*.60+E/255*.3)*st}
 amount=Math.max(0,Math.min(.99,amount));
 for(let channel=0;channel<3;channel++){const base=rgb?rgb[channel]:pap[channel];p[k+channel]=clamp(base*(1-amount)+ink[channel]*amount)}
 p[k+3]=255;
}
c.putImageData(data,0,0);return out
}
window.T17Filters={render:make,styles:[
 ['pencil','Pencil Graphite'],['line','Clean Line Art'],['hatch','Crosshatch Shading'],['ink','Pen & Ink'],
 ['charcoal','Charcoal Drawing'],['wash','Ink Wash'],['colorpencil','Color Pencil'],['cartoon','Cartoon Color'],['poster','Posterize'],['halftone','Halftone Print']
]};
})();
