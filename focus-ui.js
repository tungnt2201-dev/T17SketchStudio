/* T17 Sketch Focus — UI: mask drawing/editing on the preview, controls, live preview, export.
   Everything stays on the device. Depends on focus-mask.js and focus-render.js. */
(function(){
'use strict';
const Mask=window.T17FocusMask,FR=window.T17FocusRender;
const PREVIEW_MAX=900,EXPORT_MAX=3000;
const $=id=>document.getElementById(id);

function init(host){
 let entry=null,preview=null,mask=Mask.createMask(),s=FR.settings(),tool='rect',selected=-1,drag=null,showOriginal=false,token=0,latest=null;
 const wrap=document.createElement('div');wrap.className='focus-wrap';
 const view=document.createElement('canvas');view.className='focus-view';
 const over=document.createElement('canvas');over.className='focus-overlay';over.tabIndex=0;
 wrap.append(view,over);

 // ----- controls -----
 const inputs=[...document.querySelectorAll('[data-focus]')];
 function readInput(el){const k=el.dataset.focus;if(el.type==='checkbox')s[k]=el.checked;else if(el.type==='range')s[k]=+el.value/100;else s[k]=el.value;const out=document.querySelector('[data-out="'+k+'"]');if(out)out.textContent=el.value}
 function writeInputs(){for(const el of inputs){const k=el.dataset.focus;if(!(k in s))continue;if(el.type==='checkbox')el.checked=!!s[k];else if(el.type==='range')el.value=Math.round(s[k]*100);else el.value=s[k];const out=document.querySelector('[data-out="'+k+'"]');if(out)out.textContent=el.value}syncOuterState()}
 function syncOuterState(){document.querySelectorAll('[data-outer]').forEach(el=>el.disabled=!!s.keepOriginal)}
 inputs.forEach(el=>{el.addEventListener('input',()=>{readInput(el);syncOuterState();schedule()})});
 syncOuterState();
 document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));
 $('focusNew').onclick=()=>{mask=Mask.createMask();selected=-1;if(tool==='edit')tool='rect';setTool(tool);host.setStatus('Mask mới: kéo trên ảnh để khoanh vùng focus');schedule()};
 $('focusEdit').onclick=()=>setTool('edit');
 $('focusClear').onclick=()=>{mask=Mask.createMask();selected=-1;drawOverlay();schedule();host.setStatus('Đã xóa mask')};
 $('focusInvert').onclick=()=>{mask.inverted=!mask.inverted;$('focusInvert').classList.toggle('active',mask.inverted);drawOverlay();schedule()};
 $('focusOverlay').onchange=drawOverlay;

 function setTool(t){tool=t;document.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===t));$('focusEdit').classList.toggle('active',t==='edit');over.style.cursor=t==='edit'?'default':'crosshair';drag=null;drawOverlay()}

 // ----- image -----
 function toBuffer(img,max){const c=document.createElement('canvas'),sc=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));c.width=Math.max(1,Math.round(img.naturalWidth*sc));c.height=Math.max(1,Math.round(img.naturalHeight*sc));const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(img,0,0,c.width,c.height);const d=x.getImageData(0,0,c.width,c.height);return {width:c.width,height:c.height,data:d.data}}
 function toCanvas(buf,c){c=c||document.createElement('canvas');c.width=buf.width;c.height=buf.height;c.getContext('2d').putImageData(new ImageData(buf.data,buf.width,buf.height),0,0);return c}

 function setImage(e){
  if(!e){entry=null;preview=null;return}
  if(!entry||entry.img!==e.img){entry=e;preview=toBuffer(e.img,PREVIEW_MAX);view.width=over.width=preview.width;view.height=over.height=preview.height}
  if(wrap.parentNode!==host.stage){host.stage.replaceChildren(wrap)}
  schedule();
 }

 // ----- rendering -----
 function schedule(){if(!preview)return;const t=++token;host.setStatus('Đang dựng Sketch Focus...');setTimeout(()=>{if(t!==token)return;renderNow()},16)}
 function renderNow(){
  if(!preview)return;const t0=performance.now();
  if(showOriginal)toCanvas(preview,view);
  else{latest=FR.render(preview,mask,s);toCanvas(latest.image,view)}
  drawOverlay();
  const ms=Math.round(performance.now()-t0),label=(FR.STYLES.find(x=>x[0]===s.style)||['',s.style])[1];
  host.setStatus(entry.name+' · xem trước '+preview.width+' × '+preview.height+' · '+(showOriginal?'Ảnh gốc':label)+(Mask.isEmpty(mask)?' · Chưa có vùng focus: kéo trên ảnh để khoanh':'')+' · '+ms+' ms · Offline');
 }

 // ----- overlay -----
 function pathShape(ctx,sh,w,h){
  if(sh.type==='rect')ctx.rect(sh.x0*w,sh.y0*h,(sh.x1-sh.x0)*w,(sh.y1-sh.y0)*h);
  else if(sh.type==='ellipse'){ctx.moveTo((sh.cx+sh.rx)*w,sh.cy*h);ctx.ellipse(sh.cx*w,sh.cy*h,Math.max(.01,sh.rx*w),Math.max(.01,sh.ry*h),0,0,Math.PI*2)}
 }
 function drawOverlay(){
  const ctx=over.getContext('2d'),w=over.width,h=over.height,lw=Math.max(1.5,w/450);ctx.clearRect(0,0,w,h);
  if(!preview)return;
  const shapes=mask.shapes.slice();if(drag&&drag.preview)shapes.push(drag.preview);
  if($('focusOverlay').checked&&shapes.length){
   ctx.save();ctx.beginPath();
   if(mask.inverted)ctx.rect(0,0,w,h);
   shapes.forEach(sh=>pathShape(ctx,sh,w,h));
   ctx.fillStyle='rgba(64,140,255,.22)';ctx.fill(mask.inverted?'evenodd':'nonzero');ctx.restore();
  }
  ctx.save();ctx.lineWidth=lw;ctx.setLineDash([6*lw,4*lw]);ctx.strokeStyle='rgba(255,255,255,.9)';
  shapes.forEach((sh,i)=>{ctx.beginPath();pathShape(ctx,sh,w,h);ctx.strokeStyle=i===selected&&tool==='edit'?'#ffd34d':'rgba(255,255,255,.9)';ctx.stroke()});
  ctx.restore();
  if(tool==='edit'&&selected>=0&&mask.shapes[selected]){ctx.fillStyle='#ffd34d';ctx.strokeStyle='#222';ctx.lineWidth=lw*.7;
   for(const [x,y] of Mask.handles(mask.shapes[selected])){ctx.beginPath();ctx.rect(x*w-4*lw,y*h-4*lw,8*lw,8*lw);ctx.fill();ctx.stroke()}}
 }

 // ----- pointer interaction -----
 function pos(e){const r=over.getBoundingClientRect();return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]}
 function tol(){const r=over.getBoundingClientRect();return [10/Math.max(1,r.width),10/Math.max(1,r.height)]}
 over.addEventListener('pointerdown',e=>{
  if(!preview||e.button!==0)return;over.setPointerCapture(e.pointerId);over.focus();const [x,y]=pos(e);
  if(tool==='edit'){const [tx,ty]=tol(),hit=Mask.hitTest(mask,x,y,tx,ty,selected);selected=hit?hit.shape:-1;drag=hit?{mode:hit.handle>=0?'handle':'move',handle:hit.handle,x,y}:null;drawOverlay();return}
  drag={mode:'create',x0:x,y0:y,preview:null};
 });
 over.addEventListener('pointermove',e=>{
  if(!drag)return;const [x,y]=pos(e);
  if(drag.mode==='create'){drag.preview=tool==='ellipse'?(e.shiftKey?circle(drag.x0,drag.y0,x,y):Mask.ellipseFromBox(drag.x0,drag.y0,x,y)):Mask.rect(drag.x0,drag.y0,x,y)}
  else if(drag.mode==='move'){Mask.translate(mask.shapes[selected],x-drag.x,y-drag.y);drag.x=x;drag.y=y}
  else if(drag.mode==='handle'){drag.handle=Mask.moveHandle(mask.shapes[selected],drag.handle,x,y)}
  drawOverlay();
 });
 function finish(){
  if(!drag)return;
  if(drag.mode==='create'&&drag.preview){if(Mask.isUsable(drag.preview,.004)){mask.shapes.push(drag.preview);selected=mask.shapes.length-1}}
  drag=null;drawOverlay();schedule();
 }
 over.addEventListener('pointerup',finish);over.addEventListener('pointercancel',finish);
 over.addEventListener('keydown',e=>{if((e.key==='Delete'||e.key==='Backspace')&&tool==='edit'&&selected>=0){mask.shapes.splice(selected,1);selected=-1;drawOverlay();schedule();e.preventDefault()}});
 // circle with Shift: radius measured in pixels so it is round on non-square images
 function circle(x0,y0,x,y){const w=over.width,h=over.height,r=Math.max(Math.abs(x-x0)*w,Math.abs(y-y0)*h)/2;const cx=x0+Math.sign(x-x0||1)*r/w,cy=y0+Math.sign(y-y0||1)*r/h;return Mask.ellipse(cx,cy,r/w,r/h)}

 // ----- export (re-rendered at full resolution, capped for memory) -----
 function exportImage(format){
  if(!entry){host.setStatus('Hãy mở ảnh trước');return}
  host.setStatus('Đang dựng ảnh độ phân giải đầy đủ...');
  setTimeout(()=>{
   const full=toBuffer(entry.img,EXPORT_MAX),res=showOriginal?{image:full}:FR.render(full,mask,s),c=toCanvas(res.image);
   const a=document.createElement('a');a.href=c.toDataURL('image/'+format,format==='jpeg'?.93:.92);a.download=FR.fileName(entry.name,showOriginal?'original':s.style,format);
   document.body.append(a);a.click();a.remove();host.setStatus('Đã xuất '+a.download+' · '+full.width+' × '+full.height);
  },20);
 }

 setTool('rect');writeInputs();
 return {
  setImage,exportImage,
  toggleOriginal(){showOriginal=!showOriginal;schedule();return showOriginal},
  getState(){return {mask:Mask.cloneMask(mask),settings:Object.assign({},s),tool}},
  setSettings(next){s=FR.settings(next);writeInputs();schedule()}
 };
}

window.T17FocusUI={init};
})();
