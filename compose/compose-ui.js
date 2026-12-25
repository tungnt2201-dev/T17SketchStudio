/* T17 Doc Compose — UI mode (F5, "Ghép văn bản"). Cut pieces (text lines, stamps, signatures, picture
   details) out of the opened photos and place them on one page as layers: move / scale / rotate, Photoshop
   blend modes, Hue/Saturation, RGB, brightness/contrast, re-ink colour, colour to transparent (white by
   default). Self-contained: builds its stage into host.stage and its panel into host.panel.
   Pieces are kept as their own small pictures ("sources"); layers only refer to them, so undo snapshots are
   tiny JSON and the page is re-drawn from the pieces at preview size or at full size for export. */
(function(){
'use strict';
const C=window.T17Compose;
const SRC_MAX=6000,PREVIEW_MAX=1800,LS='t17.compose.';
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const ls=(k,d)=>{try{const v=localStorage.getItem(LS+k);return v==null?d:JSON.parse(v)}catch(e){return d}},lss=(k,v)=>{try{localStorage.setItem(LS+k,JSON.stringify(v))}catch(e){}};
const P={
 move:'<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
 rect:'<rect x="4" y="5" width="16" height="14" rx="1" stroke-dasharray="3 2.4"/>',
 lasso:'<path d="M7.5 17.5C4 15.5 3 12 5 8.8 7.4 5 14 4 18 6.6c3.4 2.2 2.4 6.6-1.8 8.2-2.7 1-6 1-8.4.4"/><path d="M7.5 17.5c-1 1.3-.6 3 1.2 3.2"/>',
 drop:'<path d="M14.5 4.5l5 5-9 9H6v-4.5z"/><path d="M12.5 6.5l5 5"/><path d="M3 21l3-3"/>',
 hand:'<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5a1.5 1.5 0 0 1 3 0V11m0-5a1.5 1.5 0 0 1 3 0v6m0-3a1.5 1.5 0 0 1 3 0V15a7 7 0 0 1-7 7h-1.5a6 6 0 0 1-4.8-2.4L3.6 15a1.5 1.5 0 0 1 2.3-1.9L8 15"/>',
 fit:'<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>',
 eye:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
 eyeoff:'<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6"/>',
 lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
 unlock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
 up:'<path d="M12 19V5M6 11l6-6 6 6"/>',down:'<path d="M12 5v14M6 13l6 6 6-6"/>',
 dup:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',
 trash:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
 undo:'<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/>',redo:'<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 000 11H13"/>'
};
const ico=n=>'<svg class="cp-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+P[n]+'</svg>';
const TOOLS=[['move','Di chuyển, phóng to / thu nhỏ, xoay layer (V)'],['rect','Gắp vùng chữ nhật từ ảnh nguồn (M)'],['lasso','Gắp vùng tự do bằng lasso (L)'],['drop','Ống hút: chọn màu cần xóa thành trong suốt (I)'],['hand','Kéo để xem (H, hoặc giữ Space)']];

/* ---------------- state ---------------- */
let H=null,stage=null,panel=null,cv=null,cx=null,hint=null,bar=null,doc=C.newDoc(ls('page','a4'),ls('landscape',false)),hist=null;
const SRC=new Map(); // id -> {id,w,h,canvas,name}
const PROC=new Map(); // layer id -> {sig,canvas,scale}  (processed preview)
const U={active:false,entry:null,view:'page',tool:'move',srcMode:'original',autoKey:ls('autoKey',true),autoPaper:ls('autoPaper',true),cutBlend:ls('cutBlend','multiply'),keyColor:'#ffffff',
 zoom:{page:'fit',source:'fit'},scale:1,panX:0,panY:0,sel:null,space:false,drag:null,raf:0,dpr:1,pageCache:null,srcCache:new Map(),seq:0};
const msg=t=>H.setStatus(t);
const layerById=id=>doc.layers.find(L=>L.id===id)||null;
const selLayer=()=>layerById(doc.sel);
const sizes=L=>{const s=SRC.get(L.src);return s?{w:s.w,h:s.h}:null};
function newId(){return 's'+Date.now().toString(36)+(++U.seq).toString(36)+Math.random().toString(36).slice(2,5)}
function canvasOf(w,h){const c=document.createElement('canvas');c.width=Math.max(1,w);c.height=Math.max(1,h);return c}
function ctx2(c){return c.getContext('2d',{willReadFrequently:true})}
function imgData(c){return ctx2(c).getImageData(0,0,c.width,c.height)}
function fromData(d){const c=canvasOf(d.width,d.height);c.getContext('2d').putImageData(d instanceof ImageData?d:new ImageData(d.data,d.width,d.height),0,0);return c}
function addSource(canvas,name,id){id=id||newId();const s={id,w:canvas.width,h:canvas.height,canvas,name:name||''};SRC.set(id,s);return s}

/* ---------------- history ---------------- */
function snap(){return JSON.stringify(doc)}
function initHistory(){hist=window.T17History.create({limit:200,capture:snap,apply:s=>{doc=C.sanitize(JSON.parse(s));U.pageCache=null;buildPanel();draw()},
 onChange:()=>{updateUndo();if(H.onHistory)H.onHistory()}})}
function commit(label,merge){if(hist)hist.commit(label,merge?{merge}:null)}
function undo(){const l=hist&&hist.undo();if(l)msg('Đã hoàn tác: '+l)}
function redo(){const l=hist&&hist.redo();if(l)msg('Đã làm lại: '+l)}
function updateUndo(){if(!panel)return;const u=!hist||!hist.canUndo,r=!hist||!hist.canRedo;panel.querySelectorAll('[data-cp=undo]').forEach(b=>b.disabled=u);panel.querySelectorAll('[data-cp=redo]').forEach(b=>b.disabled=r)}
function changed(){U.pageCache=null;draw();if(H.onHistory)H.onHistory()}

/* ---------------- processed layers ---------------- */
function sigOf(L){return L.src+'|'+JSON.stringify(L.key)+'|'+JSON.stringify(L.adj)}
function processed(L,full){
 const s=SRC.get(L.src);if(!s)return null;
 const sc=full?1:Math.min(1,PREVIEW_MAX/Math.max(s.w,s.h)),sig=sigOf(L)+'@'+sc;
 if(!full){const p=PROC.get(L.id);if(p&&p.sig===sig)return p.canvas}
 let base=s.canvas;if(sc<1){base=canvasOf(Math.round(s.w*sc),Math.round(s.h*sc));const x=base.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(s.canvas,0,0,base.width,base.height)}
 const out=(!L.key.on&&C.isIdentityAdj(L.adj))?base:fromData(C.processLayer(imgData(base),L));
 if(!full)PROC.set(L.id,{sig,canvas:out});return out;
}

/* ---------------- page rendering ---------------- */
// draws the page at scale k (1 = full size) into a canvas; transparent page stays transparent
function renderPage(k,full){
 const w=Math.max(1,Math.round(doc.w*k)),h=Math.max(1,Math.round(doc.h*k)),c=canvasOf(w,h),x=c.getContext('2d');x.imageSmoothingQuality='high';
 const bg=doc.bg;if(bg.kind==='paper'){x.fillStyle=bg.color;x.fillRect(0,0,w,h)}
 else if(bg.kind==='image'){const s=bg.src&&SRC.get(bg.src);if(s){const r=C.bgRect(doc,s.w,s.h);x.drawImage(s.canvas,r.x*k,r.y*k,r.w*k,r.h*k)}else{x.fillStyle='#ffffff';x.fillRect(0,0,w,h)}}
 for(const L of doc.layers){if(!L.visible||L.opacity<=0)continue;const s=SRC.get(L.src);if(!s)continue;const p=processed(L,full);if(!p)continue;
  const m=C.matrix(L,s.w,s.h);x.save();x.globalAlpha=L.opacity;x.globalCompositeOperation=C.blendOp(L.blend);
  x.setTransform(m.a*k,m.b*k,m.c*k,m.d*k,m.e*k,m.f*k);x.drawImage(p,m.ox,m.oy,s.w,s.h);x.restore()}
 return c;
}
let checker=null;function checkerPattern(x){if(!checker){checker=canvasOf(16,16);const g=checker.getContext('2d');g.fillStyle='#ffffff';g.fillRect(0,0,16,16);g.fillStyle='#d9dde3';g.fillRect(0,0,8,8);g.fillRect(8,8,8,8)}return x.createPattern(checker,'repeat')}

/* ---------------- source image (the photo to cut from) ---------------- */
async function sourceCanvas(en){
 if(!en)return null;const key=en.id+'|'+U.srcMode;
 if(U.srcMode==='scan'&&H.scanClean){const sig=H.scanSig?H.scanSig(en):'';const c=U.srcCache.get(key);if(c&&c.sig===sig)return c.canvas;
  H.busy&&H.busy(true,'Đang làm sạch ảnh bằng Smart Scan…');try{const cc=await H.scanClean(en);U.srcCache.set(key,{sig,canvas:cc});return cc}catch(e){msg('Không làm sạch được: '+e.message);U.srcMode='original'}finally{H.busy&&H.busy(false)}}
 const k=en.id+'|original',c0=U.srcCache.get(k);if(c0)return c0.canvas;
 const im=en.img,s=Math.min(1,SRC_MAX/Math.max(im.naturalWidth,im.naturalHeight)),c=canvasOf(Math.round(im.naturalWidth*s),Math.round(im.naturalHeight*s));
 const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(im,0,0,c.width,c.height);U.srcCache.set(k,{canvas:c});
 while(U.srcCache.size>6)U.srcCache.delete(U.srcCache.keys().next().value);return c;
}
let curSrc=null; // canvas of the source view
async function loadSourceView(){const en=U.entry;curSrc=en?await sourceCanvas(en):null;if(U.view==='source'){if(U.zoom.source==='fit')fit();draw()}}

/* ---------------- view transform ---------------- */
function viewSize(){return U.view==='source'?(curSrc?{w:curSrc.width,h:curSrc.height}:{w:1,h:1}):{w:doc.w,h:doc.h}}
function fit(){const r=stage.getBoundingClientRect(),z=viewSize(),pad=40;const s=Math.min((r.width-pad*2-50)/z.w,(r.height-pad*2-40)/z.h);U.scale=s>0?s:.1;U.panX=(r.width-z.w*U.scale)/2+18;U.panY=(r.height-z.h*U.scale)/2+12;U.zoom[U.view]='fit'}
function zoomAt(s,px,py){const r=stage.getBoundingClientRect();if(px==null){px=r.width/2;py=r.height/2}s=clamp(s,.02,16);const k=s/U.scale;U.panX=px-(px-U.panX)*k;U.panY=py-(py-U.panY)*k;U.scale=s;U.zoom[U.view]='manual';U.pageCache=null;draw()}
const toWorld=(sx,sy)=>[(sx-U.panX)/U.scale,(sy-U.panY)/U.scale];
const toScreen=(wx,wy)=>[wx*U.scale+U.panX,wy*U.scale+U.panY];
function resize(){const r=stage.getBoundingClientRect(),d=window.devicePixelRatio||1;U.dpr=d;const w=Math.max(1,Math.round(r.width*d)),h=Math.max(1,Math.round(r.height*d));if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h;cv.style.width=r.width+'px';cv.style.height=r.height+'px'}}

/* ---------------- drawing ---------------- */
function draw(){if(U.raf)return;U.raf=requestAnimationFrame(()=>{U.raf=0;drawNow()})}
function drawNow(){
 if(!cv||!U.active)return;resize();const d=U.dpr,x=cx;x.setTransform(1,0,0,1,0,0);x.clearRect(0,0,cv.width,cv.height);
 if(U.view==='source')drawSource(x,d);else drawPage(x,d);
 refreshBar();if(H.setZoom)H.setZoom(U.scale);
}
function drawPage(x,d){
 const k=Math.min(1,U.scale*d*1.05);let pc=U.pageCache;
 if(!pc||Math.abs(pc.k-k)>1e-6)pc=U.pageCache={k,canvas:renderPage(k,false)};
 x.setTransform(d,0,0,d,0,0);const [sx,sy]=toScreen(0,0),w=doc.w*U.scale,h=doc.h*U.scale;
 x.save();x.shadowColor='#000c';x.shadowBlur=30;x.shadowOffsetY=10;x.fillStyle='#fff';x.fillRect(sx,sy,w,h);x.restore();
 if(doc.bg.kind==='transparent'){x.fillStyle=checkerPattern(x);x.fillRect(sx,sy,w,h)}
 x.imageSmoothingQuality='high';x.drawImage(pc.canvas,sx,sy,w,h);
 const L=selLayer();if(L&&L.visible)drawHandles(x,L);
 if(U.drag&&U.drag.kind==='marquee'){}
}
function handlePts(L){const s=SRC.get(L.src);if(!s)return null;const c=C.corners(L,s.w,s.h).map(p=>toScreen(p[0],p[1]));
 const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2],top=mid(c[0],c[1]),ctr=mid(c[0],c[2]),dx=top[0]-ctr[0],dy=top[1]-ctr[1],n=Math.hypot(dx,dy)||1;
 return {c,rot:[top[0]+dx/n*28,top[1]+dy/n*28],top,ctr}}
function drawHandles(x,L){const h=handlePts(L);if(!h)return;x.save();x.strokeStyle=L.locked?'#9aa6b8':'#4c8dff';x.lineWidth=1.5;x.setLineDash(L.locked?[5,4]:[]);x.beginPath();h.c.forEach((p,i)=>i?x.lineTo(p[0],p[1]):x.moveTo(p[0],p[1]));x.closePath();x.stroke();x.setLineDash([]);
 if(!L.locked){x.beginPath();x.moveTo(h.top[0],h.top[1]);x.lineTo(h.rot[0],h.rot[1]);x.stroke();
  x.fillStyle='#fff';for(const p of h.c){x.fillRect(p[0]-5,p[1]-5,10,10);x.strokeRect(p[0]-5,p[1]-5,10,10)}
  x.beginPath();x.arc(h.rot[0],h.rot[1],6,0,Math.PI*2);x.fill();x.stroke()}
 x.restore()}
function drawSource(x,d){
 x.setTransform(d,0,0,d,0,0);
 if(!curSrc){return}
 const [sx,sy]=toScreen(0,0),w=curSrc.width*U.scale,h=curSrc.height*U.scale;x.save();x.shadowColor='#000c';x.shadowBlur=30;x.fillStyle='#fff';x.fillRect(sx,sy,w,h);x.restore();
 x.imageSmoothingQuality='high';x.drawImage(curSrc,sx,sy,w,h);
 const sel=U.drag&&(U.drag.kind==='rect'||U.drag.kind==='lasso')?U.drag.sel:U.sel;if(!sel)return;
 x.save();x.beginPath();
 if(sel.rect){const [a,b]=toScreen(sel.rect.x,sel.rect.y);x.rect(a,b,sel.rect.w*U.scale,sel.rect.h*U.scale)}
 else if(sel.poly&&sel.poly.length){sel.poly.forEach((p,i)=>{const q=toScreen(p[0],p[1]);i?x.lineTo(q[0],q[1]):x.moveTo(q[0],q[1])});if(!(U.drag&&U.drag.kind==='lasso'))x.closePath()}
 // dim outside the selection
 if(!(U.drag&&U.drag.kind==='lasso')){x.save();x.fillStyle='#0008';x.beginPath();x.rect(sx,sy,w,h);if(sel.rect){const [a,b]=toScreen(sel.rect.x,sel.rect.y);x.rect(a+sel.rect.w*U.scale,b,-sel.rect.w*U.scale,sel.rect.h*U.scale)}else{const p=sel.poly.slice().reverse();p.forEach((q,i)=>{const s=toScreen(q[0],q[1]);i?x.lineTo(s[0],s[1]):x.moveTo(s[0],s[1])});x.closePath()}x.fill('evenodd');x.restore()}
 x.lineWidth=1.5;x.strokeStyle='#000';x.stroke();x.setLineDash([6,4]);x.strokeStyle='#ffd34d';x.stroke();x.restore();
}

/* ---------------- floating action bar (source view) ---------------- */
function refreshBar(){if(!bar)return;const show=U.view==='source'&&!!U.sel&&!U.drag;bar.hidden=!show;if(show){const r=selRectScreen();if(r){const sr=stage.getBoundingClientRect();bar.style.left=clamp(r.x,8,sr.width-bar.offsetWidth-8)+'px';bar.style.top=clamp(r.y+r.h+10,8,sr.height-bar.offsetHeight-8)+'px'}}}
function selRectScreen(){const s=U.sel;if(!s)return null;const b=s.rect||C.bounds(s.poly);const [a,c]=toScreen(b.x,b.y);return {x:a,y:c,w:b.w*U.scale,h:b.h*U.scale}}

/* ---------------- cutting ---------------- */
async function addSelection(){
 const en=U.entry,sel=U.sel;if(!en||!sel||!curSrc){msg('Hãy khoanh một vùng trên ảnh nguồn trước');return}
 const piece=C.cut(imgData(curSrc),sel);if(!piece){msg('Vùng chọn quá nhỏ');return}
 const canvas=fromData({width:piece.width,height:piece.height,data:piece.data}),name=(en.name||'ảnh').replace(/\.[^.]+$/,''),s=addSource(canvas,name);
 const paper=U.autoPaper?C.borderColor(piece):U.keyColor,light=(()=>{const c=C.hexToRgb(paper);return .299*c[0]+.587*c[1]+.114*c[2]>150})();
 const keyColor=U.autoPaper&&light?paper:U.keyColor;
 // same place and size relative to the page as on the source photo (documents keep their layout)
 const sw=curSrc.width,sh=curSrc.height,k=Math.min(doc.w/sw,doc.h/sh),cxp=(piece.x+piece.width/2),cyp=(piece.y+piece.height/2);
 let scale=k;if(piece.width*scale>doc.w*.96)scale=doc.w*.96/piece.width;
 const pos={x:clamp(cxp/sw*doc.w,0,doc.w),y:clamp(cyp/sh*doc.h,0,doc.h)};
 commit('Gắp vùng từ '+name);
 const L=C.newLayer(doc,s,{name:(sel.poly?'Lasso':'Vùng')+' · '+name,x:pos.x,y:pos.y,scale,blend:U.cutBlend,key:{on:!!U.autoKey,color:keyColor}});
 doc.layers.push(L);doc.sel=L.id;U.sel=null;
 msg('Đã thêm "'+L.name+'" vào trang'+(L.key.on?' · đã xóa nền '+(keyColor==='#ffffff'?'trắng':keyColor)+' thành trong suốt':'')+' · Enter thêm vùng khác, G về trang ghép');
 buildPanel();changed();
}
function setBackgroundFrom(en){
 if(!en){msg('Chọn một ảnh trong dải ảnh bên dưới');return}
 (async()=>{const c=await sourceCanvas(en);if(!c)return;const copy=canvasOf(c.width,c.height);copy.getContext('2d').drawImage(c,0,0);const s=addSource(copy,'Nền · '+en.name);
  commit('Ảnh nền: '+en.name);doc.bg={kind:'image',color:doc.bg.color,src:s.id,fit:doc.bg.fit||'cover'};buildPanel();changed();msg('Đã đặt "'+en.name+'" làm nền · chọn "Vừa trang theo ảnh nền" nếu muốn trang có cỡ đúng như ảnh')})();
}

/* ---------------- pointer ---------------- */
function point(e){const r=stage.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
function alphaAt(L,u,v){const p=PROC.get(L.id);if(!p)return 255;const s=SRC.get(L.src),k=p.canvas.width/s.w;try{return ctx2(p.canvas).getImageData(Math.floor(u*k),Math.floor(v*k),1,1).data[3]}catch(e){return 255}}
function hitHandle(L,sx,sy){const h=handlePts(L);if(!h||L.locked)return null;if(Math.hypot(sx-h.rot[0],sy-h.rot[1])<10)return {kind:'rotate',ctr:h.ctr};
 for(let i=0;i<4;i++)if(Math.abs(sx-h.c[i][0])<9&&Math.abs(sy-h.c[i][1])<9)return {kind:'scale',corner:i,ctr:h.ctr};return null}
function tool(){return U.space?'hand':U.tool}
function onDown(e){
 if(e.button===2)return;if(e.button===1){e.preventDefault()}
 try{cv.setPointerCapture(e.pointerId)}catch(err){}const [sx,sy]=point(e),[wx,wy]=toWorld(sx,sy),t=e.button===1?'hand':tool();
 if(t==='hand'){U.drag={kind:'pan',sx,sy,px:U.panX,py:U.panY};stage.classList.add('cp-dragging');return}
 if(U.view==='source'){
  if(!curSrc)return;
  if(t==='drop'){pickColorSource(wx,wy);return}
  if(t==='rect'||t==='move'){U.sel=null;U.drag={kind:'rect',x0:wx,y0:wy,sel:{rect:{x:wx,y:wy,w:0,h:0}}};draw();return}
  if(t==='lasso'){U.sel=null;U.drag={kind:'lasso',sel:{poly:[[wx,wy]]}};draw();return}
  return;
 }
 // page view
 if(t==='drop'){pickColorPage(wx,wy);return}
 if(t==='rect'||t==='lasso'){setView('source');return}
 const cur=selLayer();const hh=cur&&hitHandle(cur,sx,sy);
 if(hh){commit(hh.kind==='rotate'?'Xoay layer':'Đổi cỡ layer');const s=SRC.get(cur.src);U.drag=Object.assign(hh,{L:cur,sx,sy,scale0:cur.scale,rot0:cur.rot,d0:Math.hypot(sx-hh.ctr[0],sy-hh.ctr[1])||1,a0:Math.atan2(sy-hh.ctr[1],sx-hh.ctr[0]),w:s.w,h:s.h});return}
 const L=C.hitTest(doc,sizes,wx,wy,alphaAt);
 if(L){if(doc.sel!==L.id){doc.sel=L.id;buildPanel()}commit('Di chuyển layer');U.drag={kind:'move',L,wx,wy,x0:L.x,y0:L.y,moved:false};draw();return}
 if(doc.sel){doc.sel=null;buildPanel();draw()}
 U.drag={kind:'pan',sx,sy,px:U.panX,py:U.panY};stage.classList.add('cp-dragging');
}
function onMove(e){
 const [sx,sy]=point(e),[wx,wy]=toWorld(sx,sy);if(!U.drag){hover(sx,sy,wx,wy);return}const d=U.drag;
 if(d.kind==='pan'){U.panX=d.px+sx-d.sx;U.panY=d.py+sy-d.sy;U.zoom[U.view]='manual';draw();return}
 if(d.kind==='rect'){const x0=clamp(Math.min(d.x0,wx),0,curSrc.width),y0=clamp(Math.min(d.y0,wy),0,curSrc.height),x1=clamp(Math.max(d.x0,wx),0,curSrc.width),y1=clamp(Math.max(d.y0,wy),0,curSrc.height);d.sel={rect:{x:x0,y:y0,w:x1-x0,h:y1-y0}};draw();return}
 if(d.kind==='lasso'){const p=d.sel.poly,l=p[p.length-1];if(Math.hypot(wx-l[0],wy-l[1])*U.scale>3)p.push([clamp(wx,0,curSrc.width),clamp(wy,0,curSrc.height)]);draw();return}
 if(d.kind==='move'){let nx=d.x0+wx-d.wx,ny=d.y0+wy-d.wy;if(e.shiftKey){if(Math.abs(wx-d.wx)>Math.abs(wy-d.wy))ny=d.y0;else nx=d.x0}d.L.x=nx;d.L.y=ny;d.moved=true;U.pageCache=null;draw();return}
 if(d.kind==='scale'){const r=Math.hypot(sx-d.ctr[0],sy-d.ctr[1])/d.d0;d.L.scale=clamp(d.scale0*r,.01,50);U.pageCache=null;draw();showInfo();return}
 if(d.kind==='rotate'){let a=d.rot0+(Math.atan2(sy-d.ctr[1],sx-d.ctr[0])-d.a0)*180/Math.PI;if(e.shiftKey)a=Math.round(a/15)*15;d.L.rot=((a+540)%360)-180;U.pageCache=null;draw();showInfo();return}
}
function onUp(){
 const d=U.drag;U.drag=null;stage.classList.remove('cp-dragging');if(!d)return;
 if(d.kind==='rect'){const r=d.sel.rect;U.sel=r.w*U.scale>4&&r.h*U.scale>4?d.sel:null;if(U.sel)msg('Enter hoặc bấm "Thêm vào trang" để gắp vùng này · kéo lại để chọn vùng khác · Esc hủy');draw();return}
 if(d.kind==='lasso'){U.sel=d.sel.poly.length>=3&&C.bounds(d.sel.poly).w*U.scale>4?d.sel:null;if(U.sel)msg('Enter để gắp vùng lasso này · Esc hủy');draw();return}
 if(d.kind==='move'||d.kind==='scale'||d.kind==='rotate'){buildPanel();changed()}
}
function hover(sx,sy){if(U.view!=='page'||tool()!=='move'){stage.style.cursor='';return}const L=selLayer(),h=L&&hitHandle(L,sx,sy);stage.style.cursor=h?(h.kind==='rotate'?'grab':'nwse-resize'):''}
function showInfo(){const L=selLayer();if(L)msg(L.name+' · '+Math.round(L.scale*100)+'% · xoay '+Math.round(L.rot)+'°')}
function pickColorSource(wx,wy){if(!curSrc)return;const x=clamp(Math.floor(wx),0,curSrc.width-1),y=clamp(Math.floor(wy),0,curSrc.height-1),p=ctx2(curSrc).getImageData(x,y,1,1).data,hex=C.rgbToHex([p[0],p[1],p[2]]);
 U.keyColor=hex;U.autoPaper=false;lss('autoPaper',false);const L=selLayer();if(L&&L.src&&U.pickFor==='layer'){commit('Màu cần xóa');L.key.color=hex;L.key.on=true;changed()}
 buildPanel();msg('Màu cần xóa cho các vùng gắp tiếp theo: '+hex+' (đã tắt tự dò màu giấy)')}
function pickColorPage(wx,wy){const L=selLayer()||C.hitTest(doc,sizes,wx,wy,null,{includeLocked:true});if(!L){msg('Bấm vào một layer để lấy màu cần xóa của nó');return}const s=SRC.get(L.src);const [u,v]=C.toSource(L,s.w,s.h,wx,wy);
 if(u<0||v<0||u>=s.w||v>=s.h){msg('Bấm vào bên trong layer "'+L.name+'"');return}const p=ctx2(s.canvas).getImageData(Math.floor(u),Math.floor(v),1,1).data,hex=C.rgbToHex([p[0],p[1],p[2]]);
 commit('Màu cần xóa: '+hex);L.key.color=hex;L.key.on=true;doc.sel=L.id;buildPanel();changed();msg('Xóa màu '+hex+' của "'+L.name+'" thành trong suốt · chỉnh Dung sai nếu còn sót')}

/* ---------------- views & tools ---------------- */
function setView(v){if(v==='source'&&!U.entry){msg('Mở ảnh và chọn ảnh nguồn trong dải ảnh bên dưới để gắp vùng');return}
 U.view=v;if(v==='page'&&(U.tool==='rect'||U.tool==='lasso'))U.tool='move';if(v==='source'&&U.tool==='move')U.tool='rect';
 refreshTools();if(v==='source'){loadSourceView().then(()=>{if(U.zoom.source==='fit')fit();draw()})}else{if(U.zoom.page==='fit')fit();draw()}
 setHint(v==='source'?'Kéo khung (M) hoặc vẽ lasso (L) quanh chữ, con dấu, chi tiết hình · Enter: thêm vào trang · G: về trang ghép':'Kéo layer để di chuyển · kéo góc để đổi cỡ · chấm tròn để xoay (Shift: bước 15°) · G: gắp thêm từ ảnh')}
function setTool(t){U.tool=t;if((t==='rect'||t==='lasso')&&U.view!=='source'){setView('source');return}refreshTools()}
function refreshTools(){if(!stage)return;stage.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('on',b.dataset.tool===U.tool));stage.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('on',b.dataset.view===U.view));
 const sv=stage.querySelector('[data-view=source]');if(sv)sv.textContent=U.entry?'Gắp từ ảnh: '+U.entry.name:'Gắp từ ảnh (chưa có ảnh)';
 stage.classList.toggle('cp-cross',U.tool==='rect'||U.tool==='lasso'||U.tool==='drop');stage.classList.toggle('cp-hand',tool()==='hand')}
function setHint(t){if(hint)hint.textContent=t}

/* ---------------- layer operations ---------------- */
function selectLayer(id){doc.sel=id;buildPanel();draw()}
function layerOp(op,id){const L=id?layerById(id):selLayer();if(!L&&op!=='none')return;const i=doc.layers.indexOf(L);
 switch(op){
  case 'delete':commit('Xóa layer '+L.name);doc.layers.splice(i,1);doc.sel=doc.layers.length?doc.layers[Math.min(i,doc.layers.length-1)].id:null;break;
  case 'dup':{commit('Nhân đôi '+L.name);const c=JSON.parse(JSON.stringify(L));doc.seq++;c.id='L'+doc.seq+'_'+Math.random().toString(36).slice(2,6);c.name=L.name+' (bản sao)';c.x+=30;c.y+=30;doc.layers.splice(i+1,0,c);doc.sel=c.id;break}
  case 'up':if(i>=doc.layers.length-1)return;commit('Đưa layer lên');doc.layers.splice(i,1);doc.layers.splice(i+1,0,L);break;
  case 'down':if(i<=0)return;commit('Đưa layer xuống');doc.layers.splice(i,1);doc.layers.splice(i-1,0,L);break;
  case 'top':if(i>=doc.layers.length-1)return;commit('Đưa layer lên trên cùng');doc.layers.splice(i,1);doc.layers.push(L);break;
  case 'bottom':if(i<=0)return;commit('Đưa layer xuống dưới cùng');doc.layers.splice(i,1);doc.layers.unshift(L);break;
  case 'visible':commit(L.visible?'Ẩn layer':'Hiện layer');L.visible=!L.visible;break;
  case 'lock':commit(L.locked?'Mở khóa layer':'Khóa layer');L.locked=!L.locked;break;
  case 'flipX':commit('Lật ngang');L.flipX=!L.flipX;break;case 'flipY':commit('Lật dọc');L.flipY=!L.flipY;break;
  case 'rot0':commit('Bỏ xoay');L.rot=0;break;
  case 'fitWidth':{const s=SRC.get(L.src);commit('Vừa chiều ngang trang');L.scale=doc.w*.9/s.w;L.x=doc.w/2;break}
  case 'natural':commit('Cỡ gốc (100%)');L.scale=1;break;
  case 'center':commit('Căn giữa trang');L.x=doc.w/2;L.y=doc.h/2;break;
  case 'resetColor':commit('Đặt lại màu');L.adj=Object.assign({},C.ADJ_DEFAULT);break;
  case 'autoKey':{const s=SRC.get(L.src);commit('Tự dò màu giấy');L.key.color=C.borderColor(imgData(s.canvas));L.key.on=true;msg('Màu giấy dò được: '+L.key.color);break}
  default:return;
 }
 buildPanel();changed();
}
function nudge(dx,dy){const L=selLayer();if(!L||L.locked)return false;commit('Dịch layer','nudge');L.x+=dx;L.y+=dy;changed();buildPanel();return true}

/* ---------------- panel ---------------- */
const SLIDE={hue:['Sắc độ (Hue)',-180,180,1,'°'],sat:['Độ bão hòa (Saturation)',-100,100,1,''],light:['Độ sáng màu (Lightness)',-100,100,1,''],r:['Đỏ (R)',-100,100,1,''],g:['Xanh lá (G)',-100,100,1,''],b:['Xanh dương (B)',-100,100,1,''],bright:['Độ sáng (Brightness)',-100,100,1,''],contrast:['Tương phản (Contrast)',-100,100,1,'']};
const KSLIDE={tol:['Dung sai (xóa cả màu gần giống)',0,100,1,''],soft:['Độ mềm mép (giữ nét chữ mượt)',0,100,1,'']};
const INKS=[['#1f3fbf','Mực xanh'],['#111111','Mực đen'],['#c01818','Đỏ (con dấu)'],['#5a2d82','Tím'],['#0d6b3a','Xanh lá']];
function sec(id,title,body,closed){const c=ls('closed',{});return '<section class="cp-sec'+((c[id]!=null?c[id]:closed)?' closed':'')+'" data-sec="'+id+'"><h3>'+title+'</h3>'+body+'</section>'}
function slider(group,k,def,val){const [label,mn,mx,st,u]=def;return '<label class="cp-f"><span class="cp-r">'+label+'<output>'+Math.round(val)+u+'</output></span><input type="range" min="'+mn+'" max="'+mx+'" step="'+st+'" value="'+val+'" data-g="'+group+'" data-k="'+k+'"></label>'}
function blendSelect(v,attr){let h='<select class="cp-in" '+attr+'>',g='';for(const b of C.BLENDS){if(b[3]!==g){if(g)h+='</optgroup>';g=b[3];h+='<optgroup label="'+g+'">'}h+='<option value="'+b[0]+'"'+(b[0]===v?' selected':'')+'>'+b[1]+'</option>'}return h+'</optgroup></select>'}
function buildPanel(){
 if(!panel)return;const L=selLayer(),imgs=H.images?H.images():[];
 const pageBody='<div class="cp-g2"><select class="cp-in" data-cp="page">'+C.PAGES.map(p=>'<option value="'+p[0]+'"'+(p[0]===doc.page&&!doc.custom?' selected':'')+'>'+p[1]+'</option>').join('')+(doc.custom?'<option value="custom" selected>Theo ảnh nền '+doc.w+' × '+doc.h+'</option>':'')+'</select>'+
  '<select class="cp-in" data-cp="orient"><option value="0"'+(!doc.landscape?' selected':'')+'>Dọc</option><option value="1"'+(doc.landscape?' selected':'')+'>Ngang</option></select></div>'+
  '<div class="cp-seg">'+[['paper','Giấy màu'],['transparent','Trong suốt'],['image','Ảnh nền']].map(b=>'<button type="button" data-cp="bg" data-v="'+b[0]+'" class="'+(doc.bg.kind===b[0]?'on':'')+'">'+b[1]+'</button>').join('')+'</div>'+
  (doc.bg.kind==='paper'?'<label class="cp-f cp-inline"><span>Màu giấy</span><input type="color" data-cp="paper" value="'+doc.bg.color+'"></label>':'')+
  (doc.bg.kind==='image'?'<div class="cp-g2"><button type="button" class="cp-b" data-cp="bgFrom"'+(U.entry?'':' disabled')+'>Dùng ảnh đang chọn</button><select class="cp-in" data-cp="bgFit"><option value="cover"'+(doc.bg.fit==='cover'?' selected':'')+'>Phủ kín trang</option><option value="contain"'+(doc.bg.fit==='contain'?' selected':'')+'>Vừa trong trang</option><option value="stretch"'+(doc.bg.fit==='stretch'?' selected':'')+'>Kéo giãn</option></select></div>'+
   (doc.bg.src&&SRC.get(doc.bg.src)?'<button type="button" class="cp-b cp-wide" data-cp="pageFromBg">Vừa trang theo ảnh nền ('+SRC.get(doc.bg.src).w+' × '+SRC.get(doc.bg.src).h+')</button>':'<p class="cp-desc">Chọn một ảnh trong dải ảnh rồi bấm "Dùng ảnh đang chọn".</p>'):'')+
  '<p class="cp-desc">Trang '+doc.w+' × '+doc.h+' px (300 dpi với khổ giấy).</p>';
 const pickBody='<div class="cp-g2"><button type="button" class="cp-b pri" data-cp="toSource"'+(U.entry?'':' disabled')+'>'+(U.view==='source'?'Đang gắp từ ảnh':'Gắp từ ảnh (G)')+'</button><button type="button" class="cp-b" data-cp="toPage"'+(U.view==='page'?' disabled':'')+'>Về trang ghép</button></div>'+
  '<p class="cp-desc">'+(imgs.length?'Ảnh nguồn: <b>'+esc(U.entry?U.entry.name:'chưa chọn')+'</b>. Bấm ảnh khác trong dải ảnh bên dưới để đổi nguồn.':'Mở ảnh (Ctrl+O) để có ảnh nguồn.')+'</p>'+
  '<div class="cp-seg">'+[['original','Ảnh gốc'],['scan','Bản scan sạch (Smart Scan)']].map(b=>'<button type="button" data-cp="srcMode" data-v="'+b[0]+'" class="'+(U.srcMode===b[0]?'on':'')+'"'+(b[0]==='scan'&&!H.scanClean?' disabled':'')+'>'+b[1]+'</button>').join('')+'</div>'+
  '<label class="cp-chk"><input type="checkbox" data-cp="autoKey"'+(U.autoKey?' checked':'')+'>Khi gắp: xóa nền thành trong suốt</label>'+
  '<label class="cp-chk"><input type="checkbox" data-cp="autoPaper"'+(U.autoPaper?' checked':'')+(U.autoKey?'':' disabled')+'>Tự dò màu giấy (gần trắng); tắt = xóa đúng màu <span class="cp-sw" style="background:'+U.keyColor+'"></span></label>'+
  '<label class="cp-f"><span class="cp-r">Chế độ hòa trộn khi gắp</span>'+blendSelect(U.cutBlend,'data-cp="cutBlend"')+'</label>';
 let layersBody='<div class="cp-layers">';
 for(let i=doc.layers.length-1;i>=0;i--){const x=doc.layers[i];layersBody+='<div class="cp-layer'+(x.id===doc.sel?' on':'')+(x.visible?'':' off')+'" data-layer="'+x.id+'"><button type="button" class="cp-ib" data-cp="vis" title="Ẩn / hiện">'+ico(x.visible?'eye':'eyeoff')+'</button><canvas width="40" height="30" data-thumb="'+x.id+'"></canvas><span class="cp-ln" title="Nhấp đúp để đổi tên">'+esc(x.name)+'<small>'+esc(C.BLENDS.find(b=>b[0]===x.blend)[1].split(' (')[0])+(x.opacity<1?' · '+Math.round(x.opacity*100)+'%':'')+'</small></span><button type="button" class="cp-ib" data-cp="lockL" title="Khóa / mở khóa">'+ico(x.locked?'lock':'unlock')+'</button></div>'}
 if(!doc.layers.length)layersBody+='<p class="cp-desc">Chưa có layer. Bấm "Gắp từ ảnh", khoanh chữ / con dấu / chi tiết rồi Enter.</p>';
 layersBody+='</div>'+(doc.bg.kind==='image'?'<div class="cp-layer cp-bgrow"><span class="cp-ln">Nền: ảnh</span></div>':'')+
  '<div class="cp-tb"><button type="button" class="cp-ib" data-cp="op" data-v="up" title="Đưa lên (Ctrl+])"'+(L?'':' disabled')+'>'+ico('up')+'</button><button type="button" class="cp-ib" data-cp="op" data-v="down" title="Đưa xuống (Ctrl+[)"'+(L?'':' disabled')+'>'+ico('down')+'</button><button type="button" class="cp-ib" data-cp="op" data-v="dup" title="Nhân đôi (Ctrl+J)"'+(L?'':' disabled')+'>'+ico('dup')+'</button><button type="button" class="cp-ib" data-cp="op" data-v="delete" title="Xóa layer (Delete)"'+(L?'':' disabled')+'>'+ico('trash')+'</button><span class="cp-sp"></span><button type="button" class="cp-ib" data-cp="undo" title="Hoàn tác (Ctrl+Z)">'+ico('undo')+'</button><button type="button" class="cp-ib" data-cp="redo" title="Làm lại (Ctrl+Y)">'+ico('redo')+'</button></div>';
 let html=sec('page','Trang & nền',pageBody,false)+sec('pick','Gắp vùng từ ảnh',pickBody,false)+sec('layers','Layer ('+doc.layers.length+')',layersBody,false);
 if(L){
  const prop='<label class="cp-f"><span class="cp-r">Chế độ hòa trộn</span>'+blendSelect(L.blend,'data-cp="blend"')+'</label>'+slider('L','opacity',['Độ mờ (Opacity)',0,100,1,'%'],L.opacity*100)+
   slider('L','scale',['Cỡ',1,400,1,'%'],L.scale*100)+slider('L','rot',['Xoay',-180,180,1,'°'],L.rot)+
   '<div class="cp-g3"><button type="button" class="cp-b" data-cp="op" data-v="flipX">Lật ngang</button><button type="button" class="cp-b" data-cp="op" data-v="flipY">Lật dọc</button><button type="button" class="cp-b" data-cp="op" data-v="center">Căn giữa</button><button type="button" class="cp-b" data-cp="op" data-v="fitWidth">Vừa ngang</button><button type="button" class="cp-b" data-cp="op" data-v="natural">Cỡ gốc</button><button type="button" class="cp-b" data-cp="op" data-v="rot0">Bỏ xoay</button></div>';
  const key='<label class="cp-chk"><input type="checkbox" data-cp="keyOn"'+(L.key.on?' checked':'')+'>Xóa màu này thành trong suốt</label>'+
   '<div class="cp-g3 cp-keyrow"><input type="color" data-cp="keyColor" value="'+L.key.color+'" title="Màu cần xóa"><button type="button" class="cp-b'+(U.tool==='drop'?' on':'')+'" data-cp="dropper" title="Ống hút (I): bấm vào màu nền trên layer">Ống hút</button><button type="button" class="cp-b" data-cp="op" data-v="autoKey" title="Lấy màu ở mép vùng cắt">Tự dò</button></div>'+
   '<div class="cp-g3"><button type="button" class="cp-b" data-cp="keyPreset" data-v="#ffffff">Trắng</button><button type="button" class="cp-b" data-cp="keyPreset" data-v="#000000">Đen</button><button type="button" class="cp-b" data-cp="keyPreset" data-v="#f5ecd6">Giấy ngà</button></div>'+
   slider('K','tol',KSLIDE.tol,L.key.tol)+slider('K','soft',KSLIDE.soft,L.key.soft);
  const col=Object.keys(SLIDE).map(k=>slider('A',k,SLIDE[k],L.adj[k])).join('')+
   '<label class="cp-chk"><input type="checkbox" data-cp="invert"'+(L.adj.invert?' checked':'')+'>Đảo màu (âm bản)</label>'+
   '<label class="cp-chk"><input type="checkbox" data-cp="tint"'+(L.adj.tint?' checked':'')+'>Tô lại màu mực</label>'+
   '<div class="cp-inks">'+INKS.map(c=>'<button type="button" class="cp-ink'+(L.adj.tint&&L.adj.tintColor===c[0]?' on':'')+'" data-cp="ink" data-v="'+c[0]+'" title="'+c[1]+'" style="background:'+c[0]+'"></button>').join('')+'<input type="color" data-cp="tintColor" value="'+L.adj.tintColor+'" title="Màu mực tùy chọn"></div>'+
   (L.adj.tint?slider('A','tintAmount',['Mức tô màu',0,100,1,'%'],L.adj.tintAmount*100):'')+
   '<button type="button" class="cp-b cp-wide" data-cp="op" data-v="resetColor">Đặt lại màu</button>';
  html+=sec('prop','Layer: '+esc(L.name),prop,false)+sec('key','Xóa màu thành trong suốt',key,false)+sec('color','Màu sắc · Hue / Saturation / RGB',col,false);
 }
 html+=sec('export','Xuất',
  '<div class="cp-g2"><button type="button" class="cp-b pri" data-cp="export" data-v="png">Xuất PNG</button><button type="button" class="cp-b" data-cp="export" data-v="jpeg">Xuất JPG</button><button type="button" class="cp-b" data-cp="export" data-v="pdf">Xuất PDF</button><button type="button" class="cp-b" data-cp="toStudio"'+(doc.layers.length?'':' disabled')+' title="Thêm trang ghép thành một ảnh mới trong dải ảnh">Thêm vào dải ảnh</button></div>'+
  '<p class="cp-desc">PNG giữ phần trong suốt (khi nền trong suốt). Kích thước xuất '+doc.w+' × '+doc.h+' px. Ctrl+S lưu cả trang ghép trong dự án .t17proj để sửa tiếp.</p>',false);
 panel.innerHTML=html;drawThumbs();updateUndo();
}
function drawThumbs(){panel.querySelectorAll('canvas[data-thumb]').forEach(c=>{const L=layerById(c.dataset.thumb);if(!L)return;const p=processed(L,false);if(!p)return;const x=c.getContext('2d');x.clearRect(0,0,40,30);
 x.fillStyle=checkerPattern(x);x.fillRect(0,0,40,30);const s=Math.min(40/p.width,30/p.height);x.drawImage(p,(40-p.width*s)/2,(30-p.height*s)/2,p.width*s,p.height*s)})}
let thumbT=null;function thumbsSoon(){clearTimeout(thumbT);thumbT=setTimeout(drawThumbs,200)}
function bindPanel(){
 panel.addEventListener('click',e=>{
  const h3=e.target.closest('.cp-sec>h3');if(h3){const s=h3.parentElement;s.classList.toggle('closed');const c=ls('closed',{});c[s.dataset.sec]=s.classList.contains('closed');lss('closed',c);return}
  const row=e.target.closest('.cp-layer[data-layer]'),b=e.target.closest('[data-cp]');
  if(row&&(!b||b.tagName==='CANVAS')){selectLayer(row.dataset.layer);return}
  if(!b||b.disabled)return;const a=b.dataset.cp,v=b.dataset.v,L=selLayer();
  if(a==='vis'||a==='lockL'){layerOp(a==='vis'?'visible':'lock',row.dataset.layer);return}
  switch(a){
   case 'bg':if(doc.bg.kind===v)return;commit('Nền: '+b.textContent);doc.bg.kind=v;if(v==='image'&&!doc.bg.src&&U.entry){setBackgroundFrom(U.entry);return}buildPanel();changed();return;
   case 'bgFrom':return setBackgroundFrom(U.entry);
   case 'pageFromBg':{const s=SRC.get(doc.bg.src);if(!s)return;commit('Cỡ trang theo ảnh nền');const kx=s.w/doc.w,ky=s.h/doc.h;for(const x of doc.layers){x.x*=kx;x.y*=ky;x.scale*=Math.min(kx,ky)}doc.w=s.w;doc.h=s.h;doc.custom=true;doc.bg.fit='stretch';fit();buildPanel();changed();return}
   case 'toSource':return setView('source');case 'toPage':setView('page');buildPanel();return;
   case 'srcMode':U.srcMode=v;buildPanel();if(U.view==='source')loadSourceView();else setView('source');return;
   case 'op':return layerOp(v);case 'undo':return undo();case 'redo':return redo();
   case 'dropper':U.pickFor='layer';setTool(U.tool==='drop'?'move':'drop');buildPanel();msg(U.tool==='drop'?'Ống hút: bấm vào màu nền (giấy) trên trang để xóa màu đó':'');return;
   case 'keyPreset':if(!L)return;commit('Màu cần xóa: '+b.textContent);L.key.color=v;L.key.on=true;buildPanel();changed();return;
   case 'ink':if(!L)return;commit('Màu mực: '+b.title);L.adj.tint=true;L.adj.tintColor=v;buildPanel();changed();return;
   case 'export':return exportAs(v);case 'toStudio':return toFilm();
  }
 });
 panel.addEventListener('dblclick',e=>{const n=e.target.closest('.cp-layer[data-layer] .cp-ln');if(!n)return;const L=layerById(n.parentElement.dataset.layer);if(!L)return;
  const inp=document.createElement('input');inp.className='cp-in cp-rename';inp.value=L.name;n.replaceWith(inp);inp.focus();inp.select();
  const done=ok=>{if(ok&&inp.value.trim()&&inp.value.trim()!==L.name){commit('Đổi tên layer');L.name=inp.value.trim().slice(0,80);if(H.onHistory)H.onHistory()}buildPanel()};
  inp.addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();ev.stopPropagation();done(true)}else if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();done(false)}});inp.addEventListener('blur',()=>done(true))});
 panel.addEventListener('input',e=>{const t=e.target,L=selLayer();
  if(t.type==='range'){const g=t.dataset.g,k=t.dataset.k,v=+t.value;if(!L)return;const o=t.parentElement.querySelector('output');
   commit((g==='K'?KSLIDE[k][0]:g==='A'?(SLIDE[k]?SLIDE[k][0]:'Mức tô màu'):k==='opacity'?'Độ mờ':k==='scale'?'Cỡ':'Xoay').split(' (')[0],'slide:'+L.id+':'+g+k);
   if(g==='K')L.key[k]=v;else if(g==='A')L.adj[k]=k==='tintAmount'?v/100:v;else if(k==='opacity')L.opacity=v/100;else if(k==='scale')L.scale=v/100;else if(k==='rot')L.rot=v;
   if(o)o.textContent=Math.round(v)+(k==='opacity'||k==='scale'||k==='tintAmount'?'%':k==='rot'||k==='hue'?'°':'');U.pageCache=null;draw();thumbsSoon();return}
  if(t.type==='color'){const a=t.dataset.cp;
   if(a==='paper'){commit('Màu giấy','paper');doc.bg.color=t.value;changed();return}
   if(!L)return;if(a==='keyColor'){commit('Màu cần xóa','keycolor:'+L.id);L.key.color=t.value;L.key.on=true}else if(a==='tintColor'){commit('Màu mực','tint:'+L.id);L.adj.tint=true;L.adj.tintColor=t.value}U.pageCache=null;draw();thumbsSoon()}});
 panel.addEventListener('change',e=>{const t=e.target,a=t.dataset.cp,L=selLayer();if(!a)return;
  if(t.type==='range'||t.type==='color'){if(H.onHistory)H.onHistory();if(t.type==='color'&&a!=='paper')buildPanel();return}
  switch(a){
   case 'page':{if(t.value==='custom')return;commit('Khổ trang');const old={w:doc.w,h:doc.h},nd=C.newDoc(t.value,doc.landscape);doc.page=t.value;doc.custom=false;doc.w=nd.w;doc.h=nd.h;rescale(old);lss('page',t.value);fit();buildPanel();changed();return}
   case 'orient':{commit('Hướng trang');const old={w:doc.w,h:doc.h};doc.landscape=t.value==='1';const nd=C.newDoc(doc.page,doc.landscape);if(!doc.custom){doc.w=nd.w;doc.h=nd.h}else{doc.w=old.h;doc.h=old.w}rescale(old);lss('landscape',doc.landscape);fit();buildPanel();changed();return}
   case 'bgFit':commit('Cách đặt ảnh nền');doc.bg.fit=t.value;changed();return;
   case 'autoKey':U.autoKey=t.checked;lss('autoKey',U.autoKey);buildPanel();return;
   case 'autoPaper':U.autoPaper=t.checked;lss('autoPaper',U.autoPaper);return;
   case 'cutBlend':U.cutBlend=t.value;lss('cutBlend',t.value);return;
   case 'blend':if(!L)return;commit('Hòa trộn: '+t.value);L.blend=t.value;buildPanel();changed();return;
   case 'keyOn':if(!L)return;commit(t.checked?'Bật xóa màu':'Tắt xóa màu');L.key.on=t.checked;buildPanel();changed();return;
   case 'invert':if(!L)return;commit('Đảo màu');L.adj.invert=t.checked;buildPanel();changed();return;
   case 'tint':if(!L)return;commit(t.checked?'Tô lại màu mực':'Bỏ tô màu mực');L.adj.tint=t.checked;buildPanel();changed();return;
  }});
}
// keep layers at the same place relative to the page when the page size changes
function rescale(old){const kx=doc.w/old.w,ky=doc.h/old.h,k=Math.min(kx,ky);for(const L of doc.layers){L.x*=kx;L.y*=ky;L.scale*=k}}

/* ---------------- export ---------------- */
function toBlob(c,type,q){return new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('Không tạo được ảnh')),type,q))}
function saveBlob(b,name){const a=document.createElement('a'),u=URL.createObjectURL(b);a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000)}
function fullPage(opaque){const c=renderPage(1,true);if(!opaque)return c;const o=canvasOf(c.width,c.height),x=o.getContext('2d');x.fillStyle='#ffffff';x.fillRect(0,0,o.width,o.height);x.drawImage(c,0,0);return o}
function docName(){const L=doc.layers[0];return 'ghep-van-ban'+(L?'_'+(SRC.get(L.src)||{}).name:'')}
async function exportAs(fmt){
 if(!doc.layers.length&&doc.bg.kind!=='image'){msg('Trang còn trống · gắp vài vùng từ ảnh trước');return}
 H.busy&&H.busy(true,'Đang xuất trang ghép…');
 try{const name=docName().replace(/[\\/:*?"<>|]+/g,'_');
  if(fmt==='pdf'){const c=fullPage(true),bytes=new Uint8Array(await (await toBlob(c,'image/jpeg',.92)).arrayBuffer());
   const pdf=window.T17ScanPdf.build([{image:{kind:'jpeg',bytes,width:c.width,height:c.height,colour:'rgb'},lines:[],size:doc.custom?'fit':doc.page==='letter'?'letter':doc.page==='a4'?'a4':'fit',dpi:300}],{title:name});
   saveBlob(new Blob([pdf],{type:'application/pdf'}),name+'.pdf');msg('Đã xuất PDF '+c.width+' × '+c.height+' px ('+(pdf.length/1048576).toFixed(2)+' MB)');return}
  const type=fmt==='jpeg'?'image/jpeg':fmt==='webp'?'image/webp':'image/png',c=fullPage(type==='image/jpeg'),b=await toBlob(c,type,.93);
  saveBlob(b,name+(fmt==='jpeg'?'.jpg':'.'+(fmt==='webp'?'webp':'png')));msg('Đã xuất '+c.width+' × '+c.height+' px ('+(b.size/1048576).toFixed(2)+' MB)');
 }catch(e){msg('Lỗi khi xuất: '+e.message)}finally{H.busy&&H.busy(false)}}
async function toFilm(){if(!H.addFiles)return;const c=fullPage(false),b=await toBlob(c,'image/png');H.addFiles([new File([b],docName()+'.png',{type:'image/png'})]);msg('Đã thêm trang ghép vào dải ảnh: dùng được trong Studio, Sketch Focus, Smart Scan hoặc làm ảnh nguồn')}

/* ---------------- project files ---------------- */
async function serialize(){
 const used=C.usedSources(doc,hist?[...hist.serialize().past,...hist.serialize().future].map(e=>e.snap):[]),srcs=[];
 for(const id of used){const s=SRC.get(id);if(!s)continue;const b=await toBlob(s.canvas,'image/png');srcs.push({id,name:s.name,w:s.w,h:s.h,png:new Uint8Array(await b.arrayBuffer())})}
 return {v:1,doc:JSON.parse(JSON.stringify(doc)),history:hist?hist.serialize():null,srcs};
}
function b64(u8){let s='';for(let i=0;i<u8.length;i+=32768)s+=String.fromCharCode.apply(null,u8.subarray(i,i+32768));return btoa(s)}
function unb64(t){const s=atob(t),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return u}
// JSON form for project.json (pieces as base64 PNG)
async function serializeJSON(){const d=await serialize();if(!d.doc.layers.length&&d.doc.bg.kind!=='image'&&!(d.history&&d.history.past.length))return null;d.srcs=d.srcs.map(s=>({id:s.id,name:s.name,w:s.w,h:s.h,png:b64(s.png)}));return d}
async function load(d){
 SRC.clear();PROC.clear();U.pageCache=null;
 if(!d||d.v!==1){doc=C.newDoc(ls('page','a4'),ls('landscape',false));if(hist)hist.clear();buildPanel();draw();return false}
 for(const s of d.srcs||[]){try{const bytes=typeof s.png==='string'?unb64(s.png):s.png,bmp=await createImageBitmap(new Blob([bytes],{type:'image/png'})),c=canvasOf(bmp.width,bmp.height);c.getContext('2d').drawImage(bmp,0,0);addSource(c,s.name,s.id)}catch(e){}}
 doc=C.sanitize(d.doc);if(hist){if(d.history)hist.load(d.history);else hist.clear()}
 U.zoom.page='fit';if(U.active){fit();buildPanel();draw()}else buildPanel();return true;
}
function reset(){SRC.clear();PROC.clear();doc=C.newDoc(ls('page','a4'),ls('landscape',false));U.pageCache=null;U.sel=null;if(hist)hist.clear();buildPanel();draw()}

/* ---------------- keys & menus ---------------- */
function registerKeys(K){if(!K)return;const G='Ghép văn bản',sc='compose',on=()=>U.active,hasL=()=>U.active&&U.view==='page'&&!!selLayer();
 const T=(id,label,key)=>({id:'compose.tool.'+id,label:'Công cụ: '+label,group:G,scope:sc,keys:[key],enabled:on,run:()=>setTool(id)});
 const arrow=(dx,dy,key,label)=>({id:'compose.nudge.'+key,label,group:G,scope:sc,keys:[key,'Shift+'+key],repeat:true,enabled:on,run:e=>{const n=e&&e.shiftKey?10:1;
  if(U.view==='page'&&selLayer()){nudge(dx*n*Math.max(1,doc.w/1000),dy*n*Math.max(1,doc.w/1000));return}if(dx&&H.step)H.step(dx)}});
 K.registerAll([
  T('move','Di chuyển / đổi cỡ / xoay layer','V'),T('rect','Gắp vùng chữ nhật','M'),T('lasso','Gắp vùng lasso','L'),T('drop','Ống hút màu cần xóa','I'),T('hand','Kéo để xem','H'),
  {id:'compose.toggleView',label:'Chuyển giữa trang ghép và ảnh nguồn',group:G,scope:sc,keys:['G'],enabled:on,run:()=>setView(U.view==='page'?'source':'page')},
  {id:'compose.add',label:'Thêm vùng đang chọn vào trang',group:G,scope:sc,keys:['Enter'],enabled:()=>on()&&U.view==='source'&&!!U.sel,run:addSelection},
  {id:'compose.escape',label:'Bỏ vùng chọn / về trang ghép',group:G,scope:sc,keys:['Escape'],override:true,enabled:()=>on()&&(!!U.sel||!!U.drag||U.view==='source'||!!doc.sel||U.tool!=='move'),run:()=>{
   if(U.drag){U.drag=null;draw()}else if(U.sel){U.sel=null;draw()}else if(U.tool==='drop'||U.tool==='hand'){setTool('move')}else if(U.view==='source')setView('page');else{doc.sel=null;buildPanel();draw()}}},
  {id:'compose.delete',label:'Xóa layer',group:G,scope:sc,keys:['Delete','Backspace'],enabled:hasL,run:()=>layerOp('delete')},
  {id:'compose.duplicate',label:'Nhân đôi layer',group:G,scope:sc,keys:['Ctrl+J'],enabled:hasL,run:()=>layerOp('dup')},
  {id:'compose.up',label:'Đưa layer lên',group:G,scope:sc,keys:['Ctrl+]'],repeat:true,enabled:hasL,run:()=>layerOp('up')},
  {id:'compose.down',label:'Đưa layer xuống',group:G,scope:sc,keys:['Ctrl+['],repeat:true,enabled:hasL,run:()=>layerOp('down')},
  {id:'compose.top',label:'Đưa layer lên trên cùng',group:G,scope:sc,keys:['Ctrl+Alt+]'],enabled:hasL,run:()=>layerOp('top')},
  {id:'compose.bottom',label:'Đưa layer xuống dưới cùng',group:G,scope:sc,keys:['Ctrl+Alt+['],enabled:hasL,run:()=>layerOp('bottom')},
  {id:'compose.hide',label:'Ẩn / hiện layer',group:G,scope:sc,keys:['Ctrl+,'],enabled:hasL,run:()=>layerOp('visible')},
  {id:'compose.lock',label:'Khóa / mở khóa layer',group:G,scope:sc,keys:['Ctrl+L'],enabled:hasL,run:()=>layerOp('lock')},
  {id:'compose.prevLayer',label:'Chọn layer phía trên',group:G,scope:sc,keys:['Alt+]'],enabled:()=>on()&&doc.layers.length>0,run:()=>stepLayer(1)},
  {id:'compose.nextLayer',label:'Chọn layer phía dưới',group:G,scope:sc,keys:['Alt+['],enabled:()=>on()&&doc.layers.length>0,run:()=>stepLayer(-1)},
  arrow(-1,0,'ArrowLeft','Dịch layer sang trái (ở ảnh nguồn: ảnh trước)'),arrow(1,0,'ArrowRight','Dịch layer sang phải (ở ảnh nguồn: ảnh sau)'),arrow(0,-1,'ArrowUp','Dịch layer lên'),arrow(0,1,'ArrowDown','Dịch layer xuống'),
  {id:'compose.undo',label:'Hoàn tác (Ghép văn bản)',group:G,scope:sc,keys:['Ctrl+Z'],repeat:true,enabled:on,run:undo},
  {id:'compose.redo',label:'Làm lại (Ghép văn bản)',group:G,scope:sc,keys:['Ctrl+Y','Ctrl+Shift+Z'],repeat:true,enabled:on,run:redo},
  {id:'compose.fit',label:'Vừa khung',group:G,scope:sc,keys:['0','Ctrl+0'],enabled:on,run:()=>{fit();U.pageCache=null;draw()}},
  {id:'compose.actual',label:'Kích thước thật (100%)',group:G,scope:sc,keys:['1','Ctrl+1'],enabled:on,run:()=>zoomAt(1)},
  {id:'compose.zoomIn',label:'Phóng to',group:G,scope:sc,keys:['+','=','Ctrl+=','Ctrl++'],repeat:true,enabled:on,run:()=>zoomAt(U.scale*1.25)},
  {id:'compose.zoomOut',label:'Thu nhỏ',group:G,scope:sc,keys:['-','_','Ctrl+-'],repeat:true,enabled:on,run:()=>zoomAt(U.scale/1.25)},
  {id:'compose.pan',label:'Giữ để kéo xem tạm thời',group:G,scope:sc,keys:['Space'],fixed:true,enabled:on,run:()=>{if(!U.space){U.space=true;refreshTools()}}}
 ]);
 K.contextMenu('#composeStage',e=>{if(!U.active)return null;const c=id=>({cmd:'compose.tool.'+id,checked:U.tool===id});
  if(U.view==='source')return [{cmd:'compose.add',disabled:!U.sel},c('rect'),c('lasso'),c('drop'),'-',{label:'Dùng ảnh này làm nền trang',run:()=>{setView('page');setBackgroundFrom(U.entry)}},{label:U.srcMode==='scan'?'Gắp từ ảnh gốc':'Gắp từ bản scan sạch (Smart Scan)',disabled:!H.scanClean,run:()=>{U.srcMode=U.srcMode==='scan'?'original':'scan';buildPanel();loadSourceView()}},'-',{cmd:'compose.toggleView',label:'Về trang ghép'},{cmd:'compose.fit'},{cmd:'compose.actual'}];
  const [sx,sy]=point(e),[wx,wy]=toWorld(sx,sy),L=C.hitTest(doc,sizes,wx,wy,alphaAt,{includeLocked:true});if(L&&L.id!==doc.sel){doc.sel=L.id;buildPanel();draw()}
  const S=selLayer(),bl=id=>({label:C.BLENDS.find(b=>b[0]===id)[1],checked:S&&S.blend===id,disabled:!S,run:()=>{commit('Hòa trộn');S.blend=id;buildPanel();changed()}});
  return [{cmd:'compose.toggleView',label:'Gắp thêm từ ảnh'},c('move'),c('drop'),'-',bl('normal'),bl('multiply'),bl('overlay'),bl('screen'),bl('darken'),'-',
   {cmd:'compose.duplicate'},{cmd:'compose.delete'},{cmd:'compose.hide'},{cmd:'compose.lock'},{cmd:'compose.up'},{cmd:'compose.down'},'-',
   {label:'Tự dò màu giấy và xóa',disabled:!S,run:()=>layerOp('autoKey')},{label:'Đặt lại màu',disabled:!S,run:()=>layerOp('resetColor')},'-',{cmd:'compose.undo'},{cmd:'compose.redo'},{cmd:'compose.fit'},{cmd:'file.export'}]});
 K.contextMenu('#composePanel .cp-layer[data-layer]',(e,el)=>{selectLayer(el.dataset.layer);return [{cmd:'compose.duplicate'},{cmd:'compose.delete'},{cmd:'compose.hide'},{cmd:'compose.lock'},'-',{cmd:'compose.top'},{cmd:'compose.up'},{cmd:'compose.down'},{cmd:'compose.bottom'}]});
}
function stepLayer(d){const i=doc.layers.findIndex(L=>L.id===doc.sel),n=doc.layers.length;const j=i<0?(d>0?0:n-1):clamp(i+d,0,n-1);selectLayer(doc.layers[j].id)}
function onKeyUp(e){if(e.key===' '){U.space=false;refreshTools()}}

/* ---------------- stage ---------------- */
function stageHTML(){return '<canvas class="cp-cv"></canvas><div class="cp-tools">'+TOOLS.map(t=>'<button type="button" data-tool="'+t[0]+'" title="'+t[1]+'">'+ico(t[0])+'</button>').join('')+'<hr><button type="button" data-cpz="fit" title="Vừa khung (0)">'+ico('fit')+'</button></div>'+
 '<div class="cp-views"><button type="button" data-view="page">Trang ghép</button><button type="button" data-view="source">Gắp từ ảnh</button></div>'+
 '<div class="cp-bar" hidden><button type="button" class="cp-b pri" data-cpa="add">Thêm vào trang (Enter)</button><button type="button" class="cp-b" data-cpa="cancel">Hủy (Esc)</button></div><div class="cp-hint"></div>'}
function bindStage(){
 cv=stage.querySelector('.cp-cv');cx=cv.getContext('2d');hint=stage.querySelector('.cp-hint');bar=stage.querySelector('.cp-bar');
 cv.addEventListener('pointerdown',onDown);cv.addEventListener('pointermove',onMove);cv.addEventListener('pointerup',onUp);cv.addEventListener('pointercancel',onUp);
 cv.addEventListener('dblclick',()=>{if(U.view==='source'&&U.sel)addSelection()});
 stage.addEventListener('wheel',e=>{if(!U.active)return;e.preventDefault();const [sx,sy]=point(e);if(e.ctrlKey||e.metaKey||!e.shiftKey&&Math.abs(e.deltaY)>=Math.abs(e.deltaX)&&!e.altKey){zoomAt(U.scale*Math.pow(1.0015,-e.deltaY),sx,sy)}else{U.panX-=e.deltaX||e.deltaY;U.zoom[U.view]='manual';draw()}},{passive:false});
 stage.addEventListener('click',e=>{const t=e.target.closest('[data-tool]');if(t){U.pickFor='layer';setTool(t.dataset.tool);return}const v=e.target.closest('[data-view]');if(v){setView(v.dataset.view);buildPanel();return}
  if(e.target.closest('[data-cpz=fit]')){fit();U.pageCache=null;draw();return}const a=e.target.closest('[data-cpa]');if(a){if(a.dataset.cpa==='add')addSelection();else{U.sel=null;draw()}}});
 new ResizeObserver(()=>{if(!U.active)return;if(U.zoom[U.view]==='fit')fit();U.pageCache=null;drawNow()}).observe(stage);
}

function init(host){H=host;stage=host.stage;panel=host.panel;stage.innerHTML=stageHTML();panel.classList.add('cp-panel');bindStage();bindPanel();initHistory();buildPanel();registerKeys(window.T17Keys);refreshTools();
 return {setActive(on){U.active=!!on;if(on){U.zoom[U.view]='fit';U.pageCache=null;buildPanel();refreshTools();requestAnimationFrame(()=>{fit();drawNow()});setHint(U.view==='page'?'Bấm "Gắp từ ảnh" (G), khoanh chữ / con dấu / chi tiết rồi Enter để đặt lên trang':'')}},
  setImage(en){if(U.entry===en)return;U.entry=en||null;U.sel=null;refreshTools();buildPanel();if(U.view==='source'){if(!en)setView('page');else{U.zoom.source='fit';loadSourceView()}}},
  forget(en){for(const k of [...U.srcCache.keys()])if(en&&k.startsWith(en.id+'|'))U.srcCache.delete(k);if(U.entry===en){U.entry=null;if(U.view==='source')setView('page')}},
  undo,redo,get history(){return hist},onKeyUp,exportImage:exportAs,serialize:serializeJSON,load,reset,
  get hasContent(){return doc.layers.length>0||doc.bg.kind==='image'},
  // tests / smoke
  state:()=>({doc:JSON.parse(snap()),view:U.view,tool:U.tool,sel:U.sel,sources:[...SRC.values()].map(s=>({id:s.id,w:s.w,h:s.h,name:s.name})),scale:U.scale,panX:U.panX,panY:U.panY}),
  setSelection(sel){U.sel=sel;draw()},addSelection,setView,setTool,layerOp,selectLayer,setBackgroundFrom,
  update(fn,label){commit(label||'Thay đổi');fn(doc);doc=C.sanitize(JSON.parse(snap()));buildPanel();changed()},
  renderFull:()=>fullPage(false),toScreen,toWorld};
}
window.T17ComposeUI={init};
})();
