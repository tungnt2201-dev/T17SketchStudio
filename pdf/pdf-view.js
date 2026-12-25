/* T17 PDF Studio — reading side: PDF.js (offline, own worker) for pictures and text of the pages, plus the canvas
   drawing of annotations (same frames and baselines as the writer in pdf-core.js). */
(function(){
'use strict';
const C=window.T17Pdf,BASE='pdf/vendor/',CSS={arial:'T17Arial',times:'T17Times'};
let lib=null,worker=null;
const abs=p=>new URL(p,document.baseURI).href;
async function ready(){if(lib)return lib;return lib=(async()=>{const m=await import(abs(BASE+'pdf.min.mjs'));const port=new Worker(abs(BASE+'pdf.worker.min.mjs'),{type:'module'});worker=new m.PDFWorker({port});
 await Promise.all(['T17Arial','T17Times'].flatMap(f=>['400','700'].map(w=>document.fonts.load(w+' 20px '+f,'Ưở')))).catch(()=>{});return m})().catch(e=>{lib=null;throw e})}
// -> {doc, infos:[{view,rotate}], locked} ; throws {code:'password', wrong} when a password is needed
async function open(bytes,password){const m=await ready();
 const task=m.getDocument({data:bytes.slice(),password,worker,isEvalSupported:false,enableXfa:false,verbosity:0,cMapUrl:abs(BASE+'cmaps/'),cMapPacked:true,standardFontDataUrl:abs(BASE+'standard_fonts/')});
 let doc;try{doc=await task.promise}catch(e){if(e&&e.name==='PasswordException')throw Object.assign(new Error('Tệp có mật khẩu'),{code:'password',wrong:e.code===2});throw new Error(e&&e.name==='InvalidPDFException'?'Không phải tệp PDF hợp lệ hoặc tệp đã hỏng':e.message)}
 const infos=[];for(let i=1;i<=doc.numPages;i++){const p=await doc.getPage(i);infos.push({view:p.view.slice(),rotate:p.rotate})}
 let locked=false;try{const pm=await doc.getPermissions();locked=!!pm&&!pm.includes(m.PermissionFlag.MODIFY_CONTENTS)}catch(e){}
 return {doc,infos,locked,close:()=>task.destroy()}}
// The page as a canvas: g = T17Pdf.geom (crop and rotation included), scale = pixels per point.
async function render(doc,i,g,scale){const c=document.createElement('canvas');c.width=Math.max(1,Math.round(g.W*scale));c.height=Math.max(1,Math.round(g.H*scale));const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);if(!doc)return c;
 const p=await doc.getPage(i+1),unit=p.userUnit||1,s=scale/unit,v=p.getViewport({scale:s,rotation:g.rot}),a=v.convertToViewportPoint(g.box[0],g.box[1]),b=v.convertToViewportPoint(g.box[2],g.box[3]);
 const viewport=p.getViewport({scale:s,rotation:g.rot,offsetX:-Math.min(a[0],b[0]),offsetY:-Math.min(a[1],b[1])});await p.render({canvasContext:x,viewport}).promise;return c}
async function viewportOf(doc,i,g,scale){const p=await doc.getPage(i+1),s=scale/(p.userUnit||1),v=p.getViewport({scale:s,rotation:g.rot}),a=v.convertToViewportPoint(g.box[0],g.box[1]),b=v.convertToViewportPoint(g.box[2],g.box[3]);return p.getViewport({scale:s,rotation:g.rot,offsetX:-Math.min(a[0],b[0]),offsetY:-Math.min(a[1],b[1])})}
// Text of a page: {str, runs:[{from,to,frame}]} — frame is an annotation-like box in user space.
async function text(doc,i){const p=await doc.getPage(i+1),t=await p.getTextContent();let str='';const runs=[];
 for(const it of t.items){if(it.str==null)continue;const s=it.str.normalize('NFC'),tr=it.transform,h=Math.hypot(tr[2],tr[3])||it.height||1,ang=Math.atan2(tr[1],tr[0]);if(s){const up=[-Math.sin(ang),Math.cos(ang)];runs.push({from:str.length,to:str.length+s.length,frame:{x:tr[4]+up[0]*h*.85,y:tr[5]+up[1]*h*.85,w:it.width,h:h*1.1,rot:ang*180/Math.PI,ang:0}});str+=s}if(it.hasEOL)str+='\n'}
 return {str,runs}}
async function textLayer(doc,i,g,scale,box){const m=await ready(),p=await doc.getPage(i+1);box.replaceChildren();box.style.setProperty('--scale-factor',scale/(p.userUnit||1));const layer=new m.TextLayer({textContentSource:await p.getTextContent(),container:box,viewport:await viewportOf(doc,i,g,scale)});await layer.render();return layer}

/* ---------------- annotations on a canvas ---------------- */
const mctx=document.createElement('canvas').getContext('2d');
const cssFont=(a,px)=>(a.bold?'700 ':'400 ')+px+'px '+(CSS[a.font]||CSS.arial);
function measure(t,o){mctx.font=cssFont(o,100);return mctx.measureText(String(t).normalize('NFC')).width*o.size/100}
function textSize(a){const l=String(a.text).split('\n');return {w:Math.max(1,...l.map(t=>measure(t,a))),h:l.length*C.LINE*a.size}}
// ctx is in page pixels (origin top-left of the shown page), scale = pixels per point; image(id) -> drawable
function drawAnn(x,g,scale,a,image){const p=C.toDisp(g,a.x,a.y),f=C.frame(a),o=C.toDisp(g,0,0),r=C.toDisp(g,f.rx,f.ry),d=C.toDisp(g,f.dx,f.dy);
 x.save();x.transform((r[0]-o[0])*scale,(r[1]-o[1])*scale,(d[0]-o[0])*scale,(d[1]-o[1])*scale,p[0]*scale,p[1]*scale);x.globalAlpha=a.op==null?1:a.op;
 if(a.t==='text'){x.fillStyle=a.color;x.textBaseline='alphabetic';x.font=cssFont(a,a.size);String(a.text).normalize('NFC').split('\n').forEach((t,i)=>{const w=a.align?measure(t,a):0;x.fillText(t,a.align==='c'?(a.w-w)/2:a.align==='r'?a.w-w:0,(C.ASC+i*C.LINE)*a.size)})}
 else if(a.t==='img'){const im=image&&image(a.img);if(im)x.drawImage(im,0,0,a.w,a.h)}
 else if(a.t==='hl'){x.globalCompositeOperation='multiply';x.fillStyle=a.color;x.fillRect(0,0,a.w,a.h)}
 else if(a.t==='white'){x.globalAlpha=1;x.fillStyle=a.color||'#fff';x.fillRect(0,0,a.w,a.h)}
 else if(a.t==='redact'){x.globalAlpha=1;x.fillStyle='#000';x.fillRect(0,0,a.w,a.h)}
 else if(a.t==='box'){x.strokeStyle=a.color;x.lineWidth=a.lw||1.5;x.strokeRect(0,0,a.w,a.h)}
 else if(a.t==='pen'){x.strokeStyle=a.color;x.lineWidth=a.lw||1.5;x.lineCap=x.lineJoin='round';x.stroke(new Path2D(C.penPath(a)))}
 x.restore()}
window.T17PdfView={ready,open,render,text,textLayer,measure,textSize,drawAnn,cssFont};
})();
