/* T17 Doc Compose — core (no DOM). Gather pieces (text, stamps, signatures, picture details) cut from
   several photos onto one page as layers, Photoshop style: blend modes, Hue/Saturation, RGB, brightness /
   contrast, ink colour, and "colour to transparent" (default: remove white paper).
   Pixel functions take ImageData-like objects {width,height,data:Uint8ClampedArray RGBA} and return new ones.
   The app draws layers with the canvas' native blend modes (same formulas as the W3C Compositing spec,
   which Photoshop's modes follow); blendPixel/blendImages below are the reference implementation used in
   tests and for a canvas-less render. Works in the browser (window.T17Compose) and in Node (tests). */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.T17Compose=api})(typeof self!=='undefined'?self:this,function(){
'use strict';
const VERSION='1.0.0';
const clamp=(v,a,b)=>v<a?a:v>b?b:v,c255=v=>v<0?0:v>255?255:v;

/* ---------------- blend modes ---------------- */
// [id, Vietnamese label, canvas globalCompositeOperation, group]
const BLENDS=[
 ['normal','Normal (thường)','source-over','Cơ bản'],
 ['multiply','Multiply (nhân, giữ mực tối)','multiply','Làm tối'],['darken','Darken (lấy màu tối hơn)','darken','Làm tối'],['color-burn','Color Burn','color-burn','Làm tối'],
 ['screen','Screen (làm sáng)','screen','Làm sáng'],['lighten','Lighten (lấy màu sáng hơn)','lighten','Làm sáng'],['color-dodge','Color Dodge','color-dodge','Làm sáng'],
 ['overlay','Overlay (phủ)','overlay','Tương phản'],['soft-light','Soft Light (ánh sáng dịu)','soft-light','Tương phản'],['hard-light','Hard Light (ánh sáng gắt)','hard-light','Tương phản'],
 ['difference','Difference (hiệu)','difference','So sánh'],['exclusion','Exclusion (loại trừ)','exclusion','So sánh'],
 ['hue','Hue (sắc độ)','hue','Màu'],['saturation','Saturation (độ bão hòa)','saturation','Màu'],['color','Color (màu)','color','Màu'],['luminosity','Luminosity (độ sáng)','luminosity','Màu']];
const BLEND_IDS=BLENDS.map(b=>b[0]);
const blendOp=id=>{const b=BLENDS.find(x=>x[0]===id);return b?b[2]:'source-over'};
// separable modes: b = backdrop, s = source, 0..1
const SEP={
 normal:(b,s)=>s,multiply:(b,s)=>b*s,screen:(b,s)=>b+s-b*s,
 overlay:(b,s)=>SEP['hard-light'](s,b),darken:(b,s)=>Math.min(b,s),lighten:(b,s)=>Math.max(b,s),
 'color-dodge':(b,s)=>b===0?0:s>=1?1:Math.min(1,b/(1-s)),'color-burn':(b,s)=>b>=1?1:s<=0?0:1-Math.min(1,(1-b)/s),
 'hard-light':(b,s)=>s<=.5?b*2*s:SEP.screen(b,2*s-1),
 'soft-light':(b,s)=>{if(s<=.5)return b-(1-2*s)*b*(1-b);const d=b<=.25?((16*b-12)*b+4)*b:Math.sqrt(b);return b+(2*s-1)*(d-b)},
 difference:(b,s)=>Math.abs(b-s),exclusion:(b,s)=>b+s-2*b*s};
// non-separable (W3C): Lum/Sat helpers
const lum=c=>.3*c[0]+.59*c[1]+.11*c[2];
function clipColor(c){const l=lum(c),n=Math.min(c[0],c[1],c[2]),x=Math.max(c[0],c[1],c[2]);let o=c.slice();
 if(n<0)o=o.map(v=>l+(v-l)*l/(l-n||1e-9));if(x>1)o=o.map(v=>l+(v-l)*(1-l)/(x-l||1e-9));return o}
const setLum=(c,l)=>{const d=l-lum(c);return clipColor([c[0]+d,c[1]+d,c[2]+d])};
const sat=c=>Math.max(c[0],c[1],c[2])-Math.min(c[0],c[1],c[2]);
function setSat(c,s){const o=[0,0,0],idx=[0,1,2].sort((a,b)=>c[a]-c[b]),mn=idx[0],md=idx[1],mx=idx[2];
 if(c[mx]>c[mn]){o[md]=(c[md]-c[mn])*s/(c[mx]-c[mn]);o[mx]=s}return o}
const NONSEP={hue:(b,s)=>setLum(setSat(s,sat(b)),lum(b)),saturation:(b,s)=>setLum(setSat(b,sat(s)),lum(b)),color:(b,s)=>setLum(s,lum(b)),luminosity:(b,s)=>setLum(b,lum(s))};
/* one pixel, straight (non-premultiplied) RGBA 0..255: backdrop b over-composited with source s in mode,
   s alpha already multiplied by layer opacity. Returns [r,g,b,a]. */
function blendPixel(mode,b,s){
 const ab=b[3]/255,as=s[3]/255,ao=as+ab*(1-as);if(ao<=0)return [0,0,0,0];
 const cb=[b[0]/255,b[1]/255,b[2]/255],cs=[s[0]/255,s[1]/255,s[2]/255];
 let mix;if(NONSEP[mode])mix=NONSEP[mode](cb,cs);else{const f=SEP[mode]||SEP.normal;mix=[f(cb[0],cs[0]),f(cb[1],cs[1]),f(cb[2],cs[2])]}
 const out=[0,0,0,Math.round(ao*255)];
 for(let k=0;k<3;k++){const cm=(1-ab)*cs[k]+ab*mix[k];out[k]=Math.round(c255((as*cm+ab*cb[k]*(1-as))/ao*255))}
 return out;
}
/* same-size images: base <- top in mode at opacity (reference compositor for tests / no canvas) */
function blendImages(base,top,mode,opacity){
 const w=base.width,h=base.height,o=new Uint8ClampedArray(base.data),t=top.data,op=opacity==null?1:opacity;
 for(let i=0;i<w*h*4;i+=4){const a=t[i+3]*op;if(a<=0)continue;const r=blendPixel(mode,[o[i],o[i+1],o[i+2],o[i+3]],[t[i],t[i+1],t[i+2],a]);o[i]=r[0];o[i+1]=r[1];o[i+2]=r[2];o[i+3]=r[3]}
 return {width:w,height:h,data:o};
}

/* ---------------- colours ---------------- */
function hexToRgb(h){h=String(h||'').trim().replace(/^#/,'');if(h.length===3)h=h.split('').map(c=>c+c).join('');if(!/^[0-9a-f]{6}$/i.test(h))return [255,255,255];return [parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)]}
const rgbToHex=c=>'#'+c.slice(0,3).map(v=>Math.round(c255(v)).toString(16).padStart(2,'0')).join('');
function rgbToHsl(r,g,b){r/=255;g/=255;b/=255;const mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2;let h=0,s=0;
 if(mx!==mn){const d=mx-mn;s=l>.5?d/(2-mx-mn):d/(mx+mn);h=mx===r?(g-b)/d+(g<b?6:0):mx===g?(b-r)/d+2:(r-g)/d+4;h/=6}return [h,s,l]}
function hue2(p,q,t){if(t<0)t+=1;if(t>1)t-=1;return t<1/6?p+(q-p)*6*t:t<.5?q:t<2/3?p+(q-p)*(2/3-t)*6:p}
function hslToRgb(h,s,l){if(s<=0){const v=l*255;return [v,v,v]}const q=l<.5?l*(1+s):l+s-l*s,p=2*l-q;return [hue2(p,q,h+1/3)*255,hue2(p,q,h)*255,hue2(p,q,h-1/3)*255]}

/* ---------------- adjustments (per layer) ---------------- */
const ADJ_DEFAULT={hue:0,sat:0,light:0,r:0,g:0,b:0,bright:0,contrast:0,invert:false,tint:false,tintColor:'#1f3fbf',tintAmount:1};
const KEY_DEFAULT={on:true,color:'#ffffff',tol:18,soft:30};
const isIdentityAdj=a=>!a||(!a.hue&&!a.sat&&!a.light&&!a.r&&!a.g&&!a.b&&!a.bright&&!a.contrast&&!a.invert&&!a.tint);
/* adj: hue -180..180 (deg), sat -100..100, light -100..100 (Photoshop Hue/Saturation),
   r/g/b -100..100 (channel shift), bright -100..100, contrast -100..100, invert,
   tint + tintColor + tintAmount 0..1: re-ink — dark strokes take tintColor, paper stays light. */
function adjust(img,adj){
 const a=Object.assign({},ADJ_DEFAULT,adj||{}),w=img.width,h=img.height,s=img.data,o=new Uint8ClampedArray(s.length);
 if(isIdentityAdj(a)){o.set(s);return {width:w,height:h,data:o}}
 const hs=!!(a.hue||a.sat||a.light),dh=a.hue/360,sf=a.sat/100,lf=a.light/100,cf=a.contrast>=0?1+a.contrast/100*3:1+a.contrast/100,
  br=a.bright*1.28,dr=a.r*2.55,dg=a.g*2.55,db=a.b*2.55,tc=hexToRgb(a.tintColor),ta=clamp(+a.tintAmount,0,1);
 for(let i=0;i<s.length;i+=4){
  let r=s[i],g=s[i+1],b=s[i+2];
  if(a.invert){r=255-r;g=255-g;b=255-b}
  if(a.tint&&ta>0){const y=(.299*r+.587*g+.114*b)/255,k=1-y; // ink amount
   const tr=255-(255-tc[0])*k,tg=255-(255-tc[1])*k,tb=255-(255-tc[2])*k;r+=(tr-r)*ta;g+=(tg-g)*ta;b+=(tb-b)*ta}
  if(hs){let [H,S,L]=rgbToHsl(r,g,b);H=(H+dh)%1;if(H<0)H+=1;
   S=sf<0?S*(1+sf):S+(1-S)*sf*(S>0?1:0);L=lf<0?L*(1+lf):L+(1-L)*lf;[r,g,b]=hslToRgb(H,clamp(S,0,1),clamp(L,0,1))}
  r+=dr;g+=dg;b+=db;
  if(br||a.contrast){r=(r-128)*cf+128+br;g=(g-128)*cf+128+br;b=(b-128)*cf+128+br}
  o[i]=r;o[i+1]=g;o[i+2]=b;o[i+3]=s[i+3];
 }
 return {width:w,height:h,data:o};
}

/* ---------------- colour to transparent ----------------
   Like "Color to Alpha": every pixel is read as the key colour (paper) mixed with ink; alpha = how far it is
   from the key, per channel, relative to how far it could go. tol (0..100): below this distance the pixel
   becomes fully transparent (paper grain, light shadows); soft (0..100): ramp width above tol, then opaque.
   For a near-gray key, pixels beyond it (lighter than light paper, darker than a dark background) count as
   background. The ink colour is "un-mixed" from the paper, so anti-aliased edges of text carry no white halo and blend
   well in Multiply/Overlay. */
function keyOut(img,key){
 const k=Object.assign({},KEY_DEFAULT,key||{}),w=img.width,h=img.height,s=img.data,o=new Uint8ClampedArray(s.length);
 if(!k.on){o.set(s);return {width:w,height:h,data:o}}
 const kc=hexToRgb(k.color),t=clamp(k.tol,0,100)/100,top=Math.min(1,t+Math.max(.004,clamp(k.soft,0,100)/100));
 // paper-like key (near gray): what is lighter than light paper (or darker than a dark background) is background too,
 // so uneven light on a photographed page does not turn into opaque white patches
 const kl=(.299*kc[0]+.587*kc[1]+.114*kc[2])/255,neutral=Math.max(kc[0],kc[1],kc[2])-Math.min(kc[0],kc[1],kc[2])<64,lightKey=neutral&&kl>=.5,darkKey=neutral&&kl<.5;
 for(let i=0;i<s.length;i+=4){
  let ar=0;for(let c=0;c<3;c++){const v=s[i+c],kv=kc[c];if(lightKey&&v>=kv||darkKey&&v<=kv)continue;const d=v>kv?(v-kv)/(255-kv||1):(kv-v)/(kv||1);if(d>ar)ar=d}
  const a=ar<=t?0:ar>=top?1:(ar-t)/(top-t);
  if(a<=0){o[i]=kc[0];o[i+1]=kc[1];o[i+2]=kc[2];o[i+3]=0;continue}
  for(let c=0;c<3;c++){const v=s[i+c],kv=kc[c];o[i+c]=c255(kv+(v-kv)/Math.max(a,ar||a))}
  o[i+3]=Math.round(a*s[i+3]);
 }
 return {width:w,height:h,data:o};
}
/* median colour of the border pixels: the paper colour of a cut (for "auto" key colour) */
function borderColor(img){
 const w=img.width,h=img.height,s=img.data,ch=[[],[],[]];const add=(x,y)=>{const i=(y*w+x)*4;if(s[i+3]<128)return;ch[0].push(s[i]);ch[1].push(s[i+1]);ch[2].push(s[i+2])};
 const step=Math.max(1,Math.round((w+h)/400));
 for(let x=0;x<w;x+=step){add(x,0);add(x,h-1)}for(let y=0;y<h;y+=step){add(0,y);add(w-1,y)}
 if(!ch[0].length)return '#ffffff';
 return rgbToHex(ch.map(a=>{a.sort((p,q)=>p-q);return a[a.length>>1]}));
}
/* adjustments then key (key works on the photo's own colours, so it is applied first) */
function processLayer(img,layer){const k=keyOut(img,layer&&layer.key);return adjust(k,layer&&layer.adj)}

/* ---------------- geometry ---------------- */
// layer: centre (x,y) in page px, scale, rot (deg), flipX/flipY; source size sw x sh
function matrix(L,sw,sh){const r=(L.rot||0)*Math.PI/180,c=Math.cos(r),s=Math.sin(r),sx=(L.scale||1)*(L.flipX?-1:1),sy=(L.scale||1)*(L.flipY?-1:1);
 return {a:c*sx,b:s*sx,c:-s*sy,d:c*sy,e:L.x,f:L.y,ox:-sw/2,oy:-sh/2}}
// source px (u,v) -> page px
function toPage(L,sw,sh,u,v){const m=matrix(L,sw,sh),x=u+m.ox,y=v+m.oy;return [m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f]}
// page px -> source px
function toSource(L,sw,sh,px,py){const m=matrix(L,sw,sh),det=m.a*m.d-m.b*m.c||1e-9,x=px-m.e,y=py-m.f;return [(m.d*x-m.c*y)/det-m.ox,(-m.b*x+m.a*y)/det-m.oy]}
const corners=(L,sw,sh)=>[[0,0],[sw,0],[sw,sh],[0,sh]].map(p=>toPage(L,sw,sh,p[0],p[1]));
function bounds(pts){let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;for(const p of pts){if(p[0]<x0)x0=p[0];if(p[1]<y0)y0=p[1];if(p[0]>x1)x1=p[0];if(p[1]>y1)y1=p[1]}return {x:x0,y:y0,w:x1-x0,h:y1-y0}}
/* topmost visible, unlocked layer under (px,py): first a layer with an opaque pixel there (alphaAt(layer,u,v) -> 0..255,
   optional), else the topmost whose rectangle contains the point (clicking between letters still grabs the piece) */
function hitTest(doc,sizes,px,py,alphaAt,opts){
 const all=opts&&opts.includeLocked,inside=[];
 for(let i=doc.layers.length-1;i>=0;i--){const L=doc.layers[i];if(!L.visible||(L.locked&&!all))continue;const z=sizes(L);if(!z)continue;
  const [u,v]=toSource(L,z.w,z.h,px,py);if(u<0||v<0||u>=z.w||v>=z.h)continue;
  if(!alphaAt||alphaAt(L,u,v)>=24)return L;inside.push(L)}
 return inside[0]||null;
}
function polyBounds(poly){return bounds(poly.map(p=>[p[0],p[1]]))}
function pointInPoly(x,y,poly){let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1]||1e-9)+a[0])inside=!inside}return inside}
/* crop a rectangle or polygon (source px) out of an image -> ImageData-like (outside polygon transparent) */
function cut(img,sel){
 const W=img.width,H=img.height;let r=sel.poly?polyBounds(sel.poly):sel.rect;
 const x0=clamp(Math.floor(r.x),0,W),y0=clamp(Math.floor(r.y),0,H),x1=clamp(Math.ceil(r.x+r.w),0,W),y1=clamp(Math.ceil(r.y+r.h),0,H),w=x1-x0,h=y1-y0;
 if(w<2||h<2)return null;const o=new Uint8ClampedArray(w*h*4),s=img.data;
 for(let y=0;y<h;y++){const sy=y0+y;for(let x=0;x<w;x++){const sx=x0+x,si=(sy*W+sx)*4,di=(y*w+x)*4;
  if(sel.poly&&!pointInPoly(sx+.5,sy+.5,sel.poly))continue;o[di]=s[si];o[di+1]=s[si+1];o[di+2]=s[si+2];o[di+3]=s[si+3]}}
 return {width:w,height:h,data:o,x:x0,y:y0};
}

/* ---------------- document ---------------- */
// page sizes at 300 dpi (A4 2480 x 3508)
const PAGES=[['a4','A4 (21 × 29,7 cm)',2480,3508],['a5','A5 (14,8 × 21 cm)',1748,2480],['letter','Letter (8,5 × 11 in)',2550,3300],['a3','A3 (29,7 × 42 cm)',3508,4961],['square','Vuông 2000 × 2000',2000,2000],['hd','Màn hình 1920 × 1080',1080,1920]];
function newDoc(page,landscape){const p=PAGES.find(x=>x[0]===page)||PAGES[0];let w=p[2],h=p[3];if(landscape){const t=w;w=h;h=t}
 return {v:1,page:p[0],landscape:!!landscape,w,h,bg:{kind:'paper',color:'#ffffff',src:null,fit:'cover'},layers:[],sel:null,seq:0}}
function newLayer(doc,src,opt){opt=opt||{};doc.seq=(doc.seq|0)+1;
 const L={id:'L'+doc.seq+'_'+Math.random().toString(36).slice(2,6),name:opt.name||('Layer '+doc.seq),src:src.id,x:opt.x!=null?opt.x:doc.w/2,y:opt.y!=null?opt.y:doc.h/2,scale:opt.scale||1,rot:0,flipX:false,flipY:false,
  visible:true,locked:false,opacity:1,blend:opt.blend||'normal',adj:Object.assign({},ADJ_DEFAULT),key:Object.assign({},KEY_DEFAULT,opt.key||{})};
 return L}
const num=(v,d,a,b)=>{v=+v;return Number.isFinite(v)?clamp(v,a,b):d};
/* make a loaded document safe (project files, history) */
function sanitize(d){
 if(!d||typeof d!=='object')return newDoc('a4');
 const o=newDoc(PAGES.some(p=>p[0]===d.page)?d.page:'a4',!!d.landscape);
 o.w=Math.round(num(d.w,o.w,16,12000));o.h=Math.round(num(d.h,o.h,16,12000));o.seq=d.seq|0;if(d.custom)o.custom=true;
 const bg=d.bg||{};o.bg={kind:['paper','transparent','image'].includes(bg.kind)?bg.kind:'paper',color:/^#[0-9a-f]{6}$/i.test(bg.color)?bg.color:'#ffffff',src:typeof bg.src==='string'?bg.src:null,fit:['cover','contain','stretch'].includes(bg.fit)?bg.fit:'cover'};
 o.layers=(Array.isArray(d.layers)?d.layers:[]).filter(L=>L&&typeof L.src==='string').slice(0,500).map((L,i)=>({
  id:typeof L.id==='string'?L.id:'L'+(i+1),name:String(L.name||('Layer '+(i+1))).slice(0,80),src:L.src,x:num(L.x,o.w/2,-1e5,1e5),y:num(L.y,o.h/2,-1e5,1e5),scale:num(L.scale,1,.01,50),rot:num(L.rot,0,-360,360),
  flipX:!!L.flipX,flipY:!!L.flipY,visible:L.visible!==false,locked:!!L.locked,opacity:num(L.opacity,1,0,1),blend:BLEND_IDS.includes(L.blend)?L.blend:'normal',
  adj:Object.assign({},ADJ_DEFAULT,pick(L.adj,ADJ_DEFAULT)),key:Object.assign({},KEY_DEFAULT,pick(L.key,KEY_DEFAULT))}));
 o.sel=o.layers.some(L=>L.id===d.sel)?d.sel:null;return o;
}
function pick(src,def){const o={};if(!src||typeof src!=='object')return o;for(const k in def){if(!(k in src))continue;const t=typeof def[k],v=src[k];
 if(t==='number'&&Number.isFinite(+v))o[k]=+v;else if(t==='boolean')o[k]=!!v;else if(t==='string'&&typeof v==='string')o[k]=/color/i.test(k)?(/^#[0-9a-f]{6}$/i.test(v)?v:def[k]):v.slice(0,40)}return o}
/* every source id that the document (and optional history snapshots) still uses */
function usedSources(doc,snapshots){const s=new Set();for(const L of doc.layers)s.add(L.src);if(doc.bg&&doc.bg.src)s.add(doc.bg.src);
 for(const t of snapshots||[]){const re=/"src":"([^"]+)"/g;let m;while((m=re.exec(t)))s.add(m[1])}return s}
/* where the background image goes on the page: {x,y,w,h} in page px */
function bgRect(doc,sw,sh){const W=doc.w,H=doc.h,f=doc.bg&&doc.bg.fit||'cover';if(f==='stretch')return {x:0,y:0,w:W,h:H};
 const s=f==='contain'?Math.min(W/sw,H/sh):Math.max(W/sw,H/sh);return {x:(W-sw*s)/2,y:(H-sh*s)/2,w:sw*s,h:sh*s}}

return {VERSION,BLENDS,BLEND_IDS,blendOp,blendPixel,blendImages,hexToRgb,rgbToHex,rgbToHsl,hslToRgb,ADJ_DEFAULT,KEY_DEFAULT,isIdentityAdj,adjust,keyOut,borderColor,processLayer,
 matrix,toPage,toSource,corners,bounds,hitTest,pointInPoly,cut,PAGES,newDoc,newLayer,sanitize,usedSources,bgRect};
});
