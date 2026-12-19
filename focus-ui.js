/* T17 Sketch Focus — UI: editor toolbar, mask drawing/editing on the preview,
   side panel, live preview, history and export. Everything stays on the device.
   Self-contained: builds its own panel into host.panel and its own stage view,
   so the host page only needs a container, a stage and a status callback.
   Depends on focus-mask.js and focus-render.js; styles in focus-ui.css. */
(function(){
'use strict';
const Mask=window.T17FocusMask,FR=window.T17FocusRender;
const EXPORT_MAX=3000,HISTORY=60;

// ---------- icons (inline SVG, 24px grid, stroke = currentColor) ----------
const P={
 edit:'<path d="M5 3l12 8-5.2 1.2L9 18z"/><path d="M12 12.5l4.5 6"/>',
 rect:'<rect x="4" y="6" width="16" height="12" rx="1"/>',
 ellipse:'<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>',
 polygon:'<path d="M12 3.5l8 6-3 9.5H7l-3-9.5z"/><circle cx="12" cy="3.5" r="1.3" fill="currentColor"/><circle cx="20" cy="9.5" r="1.3" fill="currentColor"/><circle cx="4" cy="9.5" r="1.3" fill="currentColor"/>',
 lasso:'<path d="M7.5 17.5C4 15.5 3 12 5 8.8 7.4 5 14 4 18 6.6c3.4 2.2 2.4 6.6-1.8 8.2-2.7 1-6 1-8.4.4"/><path d="M7.5 17.5c-1 1.3-.6 3 1.2 3.2"/>',
 close:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
 undoPoint:'<path d="M4 18l5-11 6 6"/><circle cx="15" cy="13" r="1.4" fill="currentColor"/><path d="M17 5l3 3M20 5l-3 3"/>',
 cancel:'<path d="M6 6l12 12M18 6L6 18"/>',
 deselect:'<rect x="4" y="4" width="16" height="16" rx="1" stroke-dasharray="3 2.4"/><path d="M3 21L21 3"/>',
 trash:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
 clear:'<path d="M15.5 4.5l4 4L10 18H6l-2-2z"/><path d="M9.5 9.5l5 5M12 20h8"/>',
 invert:'<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 010 17z" fill="currentColor"/>',
 overlay:'<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
 undo:'<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/>',
 redo:'<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 000 11H13"/>',
 newMask:'<rect x="3.5" y="5.5" width="12" height="12" rx="1" stroke-dasharray="3 2.4"/><path d="M19 3v6M16 6h6"/>',
 reseed:'<path d="M20 11a8 8 0 10-2.3 5.7"/><path d="M20 4v7h-7"/>',
 compare:'<path d="M12 3v18"/><rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M3.5 19L12 10"/>'
};
const icon=n=>'<svg class="fx-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+P[n]+'</svg>';

const TOOLS=[
 ['edit','Chọn / sửa vùng (Edit Mask)','V'],
 ['rect','Chữ nhật (giữ Shift: vuông)','M'],
 ['ellipse','Tròn / Elip (giữ Shift: tròn đều)','E'],
 ['polygon','Đa giác: nhấn từng điểm','P'],
 ['lasso','Lasso tự do: giữ chuột và vẽ','L']
];

function el(tag,attrs,html){const e=document.createElement(tag);if(attrs)for(const [k,v] of Object.entries(attrs))if(k==='class')e.className=v;else e.setAttribute(k,v);if(html!=null)e.innerHTML=html;return e}
function btn(id,ico,label,title,cls){return '<button type="button" class="fx-btn'+(cls?' '+cls:'')+'" id="'+id+'" title="'+title+'">'+icon(ico)+(label?'<span>'+label+'</span>':'')+'</button>'}
function slider(key,label,min,max,extra){return '<div class="fx-field"'+(extra||'')+'><div class="fx-row"><label for="fx_'+key+'">'+label+'</label><output data-out="'+key+'"></output></div><input id="fx_'+key+'" type="range" min="'+(min==null?0:min)+'" max="'+(max==null?100:max)+'" data-focus="'+key+'"></div>'}
function toggle(key,label,id){return '<label class="fx-switch"><input type="checkbox"'+(key?' data-focus="'+key+'"':'')+(id?' id="'+id+'"':'')+'><i></i><span>'+label+'</span></label>'}

function panelHTML(){
 const styles=FR.STYLES.map(([id,l])=>'<option value="'+id+'">'+l+'</option>').join('');
 const presets=Object.entries(FR.PRESETS).map(([id,p])=>{const [code,...rest]=p.label.split(' · ');return '<button type="button" class="fx-preset" data-preset="'+id+'" title="'+p.label+' (nhấp đúp để áp dụng ngay)"><i style="background:linear-gradient(135deg,'+p.values.paper+' 0 55%,'+p.values.ink+' 55% 75%,'+p.values.paper+' 75%)"></i><b>'+code+'</b><span>'+rest.join(' · ')+'</span></button>'}).join('');
 return `
<section class="fx-sec"><h3>Preset</h3><div class="fx-presets">${presets}</div>
 ${btn('focusApplyPreset','close','Apply Preset','Áp dụng preset đang chọn','primary wide')}</section>
<section class="fx-sec"><h3>Vùng focus</h3>
 <div class="fx-grid2">${btn('focusNew','newMask','New Mask','Bắt đầu mask mới (N)')}${btn('focusEdit','edit','Edit Mask','Chọn và chỉnh sửa hình (V)')}${btn('focusClear','clear','Clear Mask','Xóa toàn bộ mask')}${btn('focusInvert','invert','Invert Mask','Đảo vùng trong / ngoài (Ctrl+Shift+I)')}</div>
 <div class="fx-maskinfo" id="focusMaskInfo"></div>
 ${toggle(null,'Hiện overlay vùng chọn','focusOverlay')}
 ${slider('feather','Feather mép')}
</section>
<section class="fx-sec"><h3>Vùng trong</h3>
 <div class="fx-field"><label for="focusStyle">Style</label><select id="focusStyle" data-focus="style">${styles}</select></div>
 ${slider('strength','Cường độ')}${slider('detail','Chi tiết')}${slider('contrast','Tương phản')}
 ${slider('wash','Màu nước / mực loang')}${slider('colorKeep','Giữ màu gốc')}
 ${slider('texture','Texture giấy')}${slider('splatter','Splatter / chấm màu')}
 ${btn('focusReseed','reseed','Đổi vị trí splatter','Rải lại các chấm màu','wide ghost')}
 <div class="fx-colors"><label>Mực<input type="color" data-focus="ink"></label><label>Giấy<input type="color" data-focus="paper"></label></div>
</section>
<section class="fx-sec"><h3>Vùng ngoài</h3>
 ${toggle('keepOriginal','Giữ nguyên ảnh gốc')}
 ${slider('blur','Làm mờ',0,100,' data-outer')}${slider('fade','Làm nhạt (fade)',0,100,' data-outer')}
 ${slider('desaturate','Giảm bão hòa',0,100,' data-outer')}${slider('brightness','Độ sáng',-50,100,' data-outer')}
</section>
<section class="fx-sec"><h3>Xem trước</h3>
 <div class="fx-seg" id="focusQuality" role="radiogroup"><button type="button" data-q="600">Nhanh</button><button type="button" data-q="900" class="on">Cân bằng</button><button type="button" data-q="1400">Nét</button></div>
 <p class="fx-hint">Thuật toán stylization cổ điển chạy offline trên máy, không phải AI. Xuất ảnh luôn dựng lại ở độ phân giải gốc (tối đa ${EXPORT_MAX}px).</p>
</section>`;
}

function toolbarHTML(){
 const t=(id,title,ico)=>'<button type="button" class="fx-tool" id="'+id+'" title="'+title+'">'+icon(ico)+'</button>';
 return '<div class="fx-tools" role="toolbar" aria-label="Công cụ vùng chọn">'+
  TOOLS.map(([id,title,k])=>'<button type="button" class="fx-tool" data-tool="'+id+'" title="'+title+' ('+k+')">'+icon(id)+'</button>').join('')+
  '<span class="fx-sep"></span>'+t('fxUndo','Hoàn tác (Ctrl+Z)','undo')+t('fxRedo','Làm lại (Ctrl+Shift+Z)','redo')+
  '<span class="fx-sep"></span>'+t('fxOverlay','Bật / tắt overlay (O)','overlay')+t('fxInvert','Invert Mask (Ctrl+Shift+I)','invert')+t('fxCompare','Giữ để xem ảnh gốc (giữ phím \\)','compare')+
  '</div><div class="fx-context" id="fxContext"></div>';
}

function init(host){
 let entry=null,preview=null,mask=Mask.createMask(),s=FR.settings(),tool='rect',selected=-1,drag=null,poly=null,hover=null,showOriginal=false,peek=false,token=0,lastMs=0,liveQueued=false,active=false,previewMax=900,presetPick='classic';
 const renderer=FR.createRenderer(),undoStack=[],redoStack=[];

 // ----- DOM -----
 const panel=host.panel;panel.classList.add('fx-panel');panel.innerHTML=panelHTML();
 const root=el('div',{class:'fx-stage'}),bar=el('div',{class:'fx-bar'},toolbarHTML());
 const wrap=el('div',{class:'fx-wrap'}),view=el('canvas',{class:'fx-view'}),over=el('canvas',{class:'fx-overlay',tabindex:'0'}),box=el('div',{class:'fx-canvasbox'});
 wrap.append(view,over);box.append(wrap);root.append(bar,box);
 const q=sel=>root.querySelector(sel)||panel.querySelector(sel);
 const overlayOn=()=>q('#focusOverlay').checked;
 q('#focusOverlay').checked=true;

 // ----- settings binding -----
 const inputs=[...panel.querySelectorAll('[data-focus]')];
 const outOf=k=>panel.querySelector('[data-out="'+k+'"]');
 function readInput(e){const k=e.dataset.focus;if(e.type==='checkbox')s[k]=e.checked;else if(e.type==='range')s[k]=+e.value/100;else s[k]=e.value;const o=outOf(k);if(o)o.textContent=e.value+'%'}
 function writeInputs(){for(const e of inputs){const k=e.dataset.focus;if(!(k in s))continue;if(e.type==='checkbox')e.checked=!!s[k];else if(e.type==='range')e.value=Math.round(s[k]*100);else e.value=s[k];const o=outOf(k);if(o)o.textContent=e.value+'%'}syncOuter();markPreset()}
 function syncOuter(){panel.querySelectorAll('[data-outer]').forEach(f=>{f.classList.toggle('off',!!s.keepOriginal);f.querySelector('input').disabled=!!s.keepOriginal})}
 inputs.forEach(e=>e.addEventListener('input',()=>{readInput(e);syncOuter();schedule()}));
 function markPreset(){panel.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('on',b.dataset.preset===presetPick))}
 panel.querySelectorAll('[data-preset]').forEach(b=>{b.onclick=()=>{presetPick=b.dataset.preset;markPreset()};b.ondblclick=()=>{presetPick=b.dataset.preset;applyPreset()}});
 function applyPreset(){s=FR.applyPreset(presetPick,s);writeInputs();schedule();host.setStatus('Đã áp dụng preset '+FR.PRESETS[presetPick].label)}
 q('#focusApplyPreset').onclick=applyPreset;
 q('#focusReseed').onclick=()=>{s.seed=1+Math.floor(Math.random()*1e6);schedule()};
 const qbtns=[...panel.querySelectorAll('#focusQuality [data-q]')];
 qbtns.forEach(b=>b.onclick=()=>{previewMax=+b.dataset.q;qbtns.forEach(x=>x.classList.toggle('on',x===b));if(entry){const e=entry;entry=null;setImage(e)}});

 // ----- mask history -----
 function commit(){undoStack.push(JSON.stringify({mask,selected}));if(undoStack.length>HISTORY)undoStack.shift();redoStack.length=0}
 function restore(from,to){if(!from.length)return;to.push(JSON.stringify({mask,selected}));const st=JSON.parse(from.pop());mask=st.mask;selected=Math.min(st.selected,mask.shapes.length-1);poly=null;drag=null;refresh();schedule()}
 const undo=()=>{if(poly){undoPoint();return}restore(undoStack,redoStack)},redo=()=>restore(redoStack,undoStack);

 // ----- actions -----
 function newMask(){if(!Mask.isEmpty(mask)||mask.inverted)commit();mask=Mask.createMask();selected=-1;poly=null;if(tool==='edit')tool='rect';setTool(tool);schedule();host.setStatus('Mask mới: chọn công cụ và khoanh vùng trên ảnh')}
 function clearMask(){if(Mask.isEmpty(mask)&&!mask.inverted&&!poly)return;commit();mask=Mask.createMask();selected=-1;poly=null;refresh();schedule();host.setStatus('Đã xóa mask')}
 function invert(){commit();mask.inverted=!mask.inverted;refresh();schedule()}
 function deselect(){selected=-1;refresh()}
 function deleteSelected(){if(selected<0)return;commit();mask.shapes.splice(selected,1);selected=-1;refresh();schedule()}
 function undoPoint(){if(!poly)return;poly.pop();if(!poly.length)poly=null;refresh()}
 function cancelDraw(){poly=null;hover=null;if(drag&&(drag.mode==='create'||drag.mode==='lasso'))drag=null;refresh();schedule()}
 function toggleOverlay(){q('#focusOverlay').checked=!overlayOn();refresh()}
 q('#focusNew').onclick=newMask;q('#focusEdit').onclick=()=>setTool('edit');q('#focusClear').onclick=clearMask;q('#focusInvert').onclick=invert;
 q('#fxInvert').onclick=invert;q('#fxOverlay').onclick=toggleOverlay;q('#focusOverlay').onchange=refresh;q('#fxUndo').onclick=undo;q('#fxRedo').onclick=redo;
 const cmp=q('#fxCompare'),unpeek=()=>{if(peek){peek=false;renderNow()}};cmp.onpointerdown=()=>{peek=true;renderNow()};cmp.onpointerup=unpeek;cmp.onpointerleave=unpeek;
 root.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));

 function setTool(t){if(poly&&t!=='polygon')poly=null;tool=t;drag=null;over.style.cursor=t==='edit'?'default':'crosshair';refresh()}

 // Contextual action bar: what can be done right now, as buttons.
 function context(){
  const c=q('#fxContext'),a=[];let hint='';
  if(poly){hint='Đa giác · '+poly.length+' điểm';a.push(btn('fxClose','close','Khép hình','Khép kín đa giác (Enter)','primary'),btn('fxUndoPoint','undoPoint','Bỏ điểm cuối','Xóa điểm vừa đặt (Backspace)'),btn('fxCancel','cancel','Hủy hình','Hủy đa giác đang vẽ (Esc)'))}
  else if(selected>=0&&mask.shapes[selected]){const sh=mask.shapes[selected];hint='Đang chọn: '+({rect:'chữ nhật',ellipse:'elip',polygon:'đa giác',lasso:'lasso'}[sh.type])+(tool==='edit'?' · kéo ô vàng để đổi kích thước, kéo bên trong để di chuyển':'');
   a.push(btn('fxDeselect','deselect','Bỏ chọn','Bỏ chọn hình (Esc)'),btn('fxDelete','trash','Xóa hình','Xóa hình đang chọn (Delete)','danger'))}
  else hint=!preview?'':Mask.isEmpty(mask)?({rect:'Kéo trên ảnh để vẽ chữ nhật · giữ Shift để vẽ vuông',ellipse:'Kéo để vẽ elip · giữ Shift để vẽ tròn đều',polygon:'Nhấn từng điểm · nhấn lại điểm đầu hoặc Enter để khép hình',lasso:'Giữ chuột và vẽ tự do quanh vùng focus',edit:'Chưa có vùng nào · chọn công cụ vẽ trên thanh công cụ'}[tool]):(tool==='edit'?'Nhấn vào một hình để chọn':'Vẽ thêm hình để mở rộng vùng focus');
  if(!poly&&!Mask.isEmpty(mask))a.push(btn('fxClearAll','clear','Xóa hết','Clear Mask','ghost'));
  c.innerHTML='<span class="fx-hint-text">'+hint+'</span>'+a.join('');
  const close=c.querySelector('#fxClose');if(close)close.disabled=poly.length<3;
  const on=(id,f)=>{const b=c.querySelector('#'+id);if(b)b.onclick=f};
  on('fxClose',()=>{if(poly&&poly.length>=3)closePolygon()});on('fxUndoPoint',undoPoint);on('fxCancel',cancelDraw);on('fxDeselect',deselect);on('fxDelete',deleteSelected);on('fxClearAll',clearMask);
 }
 function refresh(){
  root.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('on',b.dataset.tool===tool));
  q('#focusEdit').classList.toggle('on',tool==='edit');
  q('#focusInvert').classList.toggle('on',mask.inverted);q('#fxInvert').classList.toggle('on',mask.inverted);q('#fxOverlay').classList.toggle('on',overlayOn());
  q('#fxUndo').disabled=!undoStack.length&&!poly;q('#fxRedo').disabled=!redoStack.length;
  const n=mask.shapes.length;q('#focusMaskInfo').textContent=n?n+' hình trong mask'+(mask.inverted?' · đã đảo':''):'Chưa có vùng focus';
  context();drawOverlay();
 }

 // ----- image -----
 function toBuffer(img,max){const c=document.createElement('canvas'),sc=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));c.width=Math.max(1,Math.round(img.naturalWidth*sc));c.height=Math.max(1,Math.round(img.naturalHeight*sc));const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(img,0,0,c.width,c.height);const d=x.getImageData(0,0,c.width,c.height);return {width:c.width,height:c.height,data:d.data}}
 function toCanvas(buf,c){c=c||document.createElement('canvas');c.width=buf.width;c.height=buf.height;c.getContext('2d').putImageData(new ImageData(buf.data,buf.width,buf.height),0,0);return c}
 function setImage(e){
  if(!e){entry=null;preview=null;return}
  if(!entry||entry.img!==e.img){entry=e;preview=toBuffer(e.img,previewMax);view.width=over.width=preview.width;view.height=over.height=preview.height}
  if(root.parentNode!==host.stage)host.stage.replaceChildren(root);
  refresh();schedule();
 }

 // ----- rendering -----
 // Optional host hook (Semantic Vision): region-aware protection on the finished image. renderWith(over)
 // renders the same picture with other settings (e.g. a calmer variant for faces).
 function post(img,src,r){if(!host.postProcess||!entry)return img;try{return host.postProcess(entry,img,{original:src,settings:s,renderWith:over=>r.render(src,mask,Object.assign({},s,over)).image})||img}catch(e){host.setStatus('Semantic: '+e.message);return img}}
 function schedule(){if(!preview)return;const t=++token;host.setStatus('Đang dựng Sketch Focus...');setTimeout(()=>{if(t===token)renderNow()},16)}
 function renderNow(){
  if(!preview)return;const t0=performance.now();
  if(showOriginal||peek)toCanvas(preview,view);else toCanvas(post(renderer.render(preview,mask,s).image,preview,renderer),view);
  drawOverlay();
  const ms=Math.round(performance.now()-t0),label=(FR.STYLES.find(x=>x[0]===s.style)||['',s.style])[1];lastMs=ms;
  host.setStatus(entry.name+' · xem trước '+preview.width+' × '+preview.height+' · '+(showOriginal||peek?'Ảnh gốc':label)+' · '+ms+' ms · Offline');
 }
 function live(){
  if(liveQueued||showOriginal||!preview)return;liveQueued=true;
  requestAnimationFrame(()=>{liveQueued=false;if(!drag)return;const t0=performance.now();
   const m=Mask.cloneMask(mask);if(drag.preview)m.shapes.push(drag.preview);
   toCanvas(renderer.render(preview,m,s).image,view);drawOverlay();lastMs=performance.now()-t0});
 }

 // ----- overlay -----
 function pathShape(ctx,sh,w,h){
  if(sh.type==='rect')ctx.rect(sh.x0*w,sh.y0*h,(sh.x1-sh.x0)*w,(sh.y1-sh.y0)*h);
  else if(sh.type==='ellipse'){ctx.moveTo((sh.cx+sh.rx)*w,sh.cy*h);ctx.ellipse(sh.cx*w,sh.cy*h,Math.max(.01,sh.rx*w),Math.max(.01,sh.ry*h),0,0,Math.PI*2)}
  else if(sh.points&&sh.points.length){ctx.moveTo(sh.points[0][0]*w,sh.points[0][1]*h);for(const [x,y] of sh.points.slice(1))ctx.lineTo(x*w,y*h);ctx.closePath()}
 }
 let ants=0,antsTimer=null;
 function drawOverlay(){
  const ctx=over.getContext('2d'),w=over.width,h=over.height,lw=Math.max(1.2,w/600);ctx.clearRect(0,0,w,h);
  const shapes=mask.shapes.slice();if(drag&&drag.preview)shapes.push(drag.preview);
  const need=active&&!!preview&&!peek&&shapes.length>0&&(overlayOn()||selected>=0);
  if(need&&!antsTimer)antsTimer=setInterval(()=>{ants=(ants+1)%1000;if(!drag)drawOverlay()},90);
  if(!need&&antsTimer){clearInterval(antsTimer);antsTimer=null}
  if(!preview||peek)return;
  if(overlayOn()&&shapes.length){ctx.save();ctx.beginPath();if(mask.inverted)ctx.rect(0,0,w,h);shapes.forEach(sh=>pathShape(ctx,sh,w,h));ctx.fillStyle='rgba(70,140,255,.2)';ctx.fill(mask.inverted?'evenodd':'nonzero');ctx.restore()}
  if(overlayOn()||tool==='edit'||drag||selected>=0){
   // marching ants: dark under-stroke + light dashes, readable on any photo
   shapes.forEach((sh,i)=>{const sel=i===selected;ctx.save();ctx.lineWidth=lw*(sel?1.6:1);ctx.beginPath();pathShape(ctx,sh,w,h);ctx.strokeStyle='rgba(0,0,0,.7)';ctx.stroke();ctx.setLineDash([5*lw,4*lw]);ctx.lineDashOffset=-ants;ctx.strokeStyle=sel?'#ffd34d':'#fff';ctx.stroke();ctx.restore()});
  }
  if(selected>=0&&mask.shapes[selected]&&tool==='edit'){ctx.save();ctx.fillStyle='#ffd34d';ctx.strokeStyle='#111';ctx.lineWidth=lw;
   for(const [x,y] of Mask.handles(mask.shapes[selected])){ctx.beginPath();ctx.rect(x*w-4.5*lw,y*h-4.5*lw,9*lw,9*lw);ctx.fill();ctx.stroke()}ctx.restore()}
  if(poly&&poly.length){
   ctx.save();ctx.lineWidth=lw*1.4;ctx.strokeStyle='#ffd34d';ctx.beginPath();ctx.moveTo(poly[0][0]*w,poly[0][1]*h);for(const [x,y] of poly.slice(1))ctx.lineTo(x*w,y*h);ctx.stroke();
   if(hover){ctx.setLineDash([4*lw,4*lw]);ctx.beginPath();ctx.moveTo(poly[poly.length-1][0]*w,poly[poly.length-1][1]*h);ctx.lineTo(hover[0]*w,hover[1]*h);ctx.stroke()}
   ctx.setLineDash([]);ctx.fillStyle='#fff';ctx.strokeStyle='#111';ctx.lineWidth=lw;for(const [x,y] of poly){ctx.beginPath();ctx.arc(x*w,y*h,3.2*lw,0,Math.PI*2);ctx.fill();ctx.stroke()}
   const nearStart=hover&&poly.length>=3&&near(hover,poly[0]);ctx.fillStyle=nearStart?'#47d17a':'#ffd34d';ctx.beginPath();ctx.arc(poly[0][0]*w,poly[0][1]*h,(nearStart?6.5:5)*lw,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.restore()}
 }

 // ----- pointer interaction -----
 function pos(e){const r=over.getBoundingClientRect();return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]}
 function tol(){const r=over.getBoundingClientRect();return [10/Math.max(1,r.width),10/Math.max(1,r.height)]}
 function near(a,b){const [tx,ty]=tol();return Math.abs(a[0]-b[0])<=tx&&Math.abs(a[1]-b[1])<=ty}
 over.addEventListener('pointerdown',e=>{
  if(!preview||e.button!==0)return;over.setPointerCapture(e.pointerId);over.focus({preventScroll:true});const [x,y]=pos(e);
  if(tool==='edit'){const [tx,ty]=tol(),hit=Mask.hitTest(mask,x,y,tx,ty,selected);selected=hit?hit.shape:-1;if(hit){commit();drag={mode:hit.handle>=0?'handle':'move',handle:hit.handle,x,y,moved:false}}else drag=null;refresh();return}
  if(tool==='polygon'){if(!poly)poly=[];if(poly.length>=3&&near([x,y],poly[0]))closePolygon();else{poly.push([x,y]);refresh()}return}
  if(tool==='lasso'){drag={mode:'lasso',points:[[x,y]],preview:null};return}
  drag={mode:'create',x0:x,y0:y,preview:null};
 });
 function closePolygon(){
  if(poly){const pts=Mask.simplify(poly,.002);if(pts.length>=3){commit();mask.shapes.push(Mask.polygon(pts));selected=mask.shapes.length-1}}
  poly=null;hover=null;refresh();schedule();
 }
 over.addEventListener('dblclick',e=>{if(tool==='polygon'&&poly){e.preventDefault();if(poly.length>=3)closePolygon()}});
 over.addEventListener('pointermove',e=>{
  if(poly&&!drag){hover=pos(e);drawOverlay();return}
  if(!drag)return;const [x,y]=pos(e);drag.moved=true;
  if(drag.mode==='create'){drag.preview=tool==='ellipse'?(e.shiftKey?circle(drag.x0,drag.y0,x,y):Mask.ellipseFromBox(drag.x0,drag.y0,x,y)):(e.shiftKey?square(drag.x0,drag.y0,x,y):Mask.rect(drag.x0,drag.y0,x,y))}
  else if(drag.mode==='move'){Mask.translate(mask.shapes[selected],x-drag.x,y-drag.y);drag.x=x;drag.y=y}
  else if(drag.mode==='handle'){drag.handle=Mask.moveHandle(mask.shapes[selected],drag.handle,x,y)}
  else if(drag.mode==='lasso'){drag.points.push([x,y]);drag.preview=drag.points.length>=3?{type:'lasso',points:drag.points}:null}
  drawOverlay();if(lastMs<90)live();
 });
 function finish(){
  if(!drag)return;
  if(drag.mode==='lasso')drag.preview=drag.points.length>=3?Mask.lasso(drag.points):null;
  if((drag.mode==='create'||drag.mode==='lasso')&&drag.preview&&Mask.isUsable(drag.preview,.004)){commit();mask.shapes.push(drag.preview);selected=mask.shapes.length-1}
  if((drag.mode==='move'||drag.mode==='handle')&&!drag.moved)undoStack.pop(); // only a click, not an edit
  drag=null;refresh();schedule();
 }
 over.addEventListener('pointerup',finish);over.addEventListener('pointercancel',finish);
 function circle(x0,y0,x,y){const w=over.width,h=over.height,r=Math.max(Math.abs(x-x0)*w,Math.abs(y-y0)*h)/2;const cx=x0+Math.sign(x-x0||1)*r/w,cy=y0+Math.sign(y-y0||1)*r/h;return Mask.ellipse(cx,cy,r/w,r/h)}
 function square(x0,y0,x,y){const w=over.width,h=over.height,d=Math.max(Math.abs(x-x0)*w,Math.abs(y-y0)*h);return Mask.rect(x0,y0,x0+Math.sign(x-x0||1)*d/w,y0+Math.sign(y-y0||1)*d/h)}

 // ----- keyboard: registered in the app-wide shortcut registry (shortcuts.js), scope "focus" -----
 const K=window.T17Keys,has=()=>active&&!!preview,G='Sketch Focus';
 if(K){
  const T=(id,label,key)=>({id:'focus.tool.'+id,label:'Công cụ: '+label,group:G,scope:'focus',keys:[key],enabled:has,run:()=>setTool(id)});
  K.registerAll([
   T('edit','Chọn / sửa vùng','V'),T('rect','Khung chữ nhật','M'),T('ellipse','Elip','E'),T('polygon','Đa giác','P'),T('lasso','Lasso tự do','L'),
   {id:'focus.undo',label:'Hoàn tác vùng chọn',group:G,scope:'focus',keys:['Ctrl+Z'],repeat:true,enabled:has,run:undo},
   {id:'focus.redo',label:'Làm lại vùng chọn',group:G,scope:'focus',keys:['Ctrl+Shift+Z','Ctrl+Y'],repeat:true,enabled:has,run:redo},
   {id:'focus.invert',label:'Đảo vùng chọn',group:G,scope:'focus',keys:['Ctrl+Shift+I'],enabled:has,run:invert},
   {id:'focus.deselect',label:'Bỏ chọn hình',group:G,scope:'focus',keys:['Ctrl+D'],enabled:has,run:deselect},
   {id:'focus.clear',label:'Xóa toàn bộ mask',group:G,scope:'focus',keys:['Shift+Delete'],enabled:has,run:clearMask},
   {id:'focus.new',label:'Mask mới',group:G,scope:'focus',keys:['N'],enabled:has,run:newMask},
   {id:'focus.close',label:'Khép đa giác',group:G,scope:'focus',keys:['Enter'],enabled:()=>has()&&!!poly,run:()=>{if(poly.length>=3)closePolygon()}},
   {id:'focus.escape',label:'Hủy nét đang vẽ / bỏ chọn',group:G,scope:'focus',keys:['Escape'],override:true,enabled:has,run:()=>{if(poly||drag)cancelDraw();else deselect()}},
   {id:'focus.delete',label:'Xóa hình đang chọn (khi vẽ đa giác: bỏ điểm cuối)',group:G,scope:'focus',keys:['Delete','Backspace'],enabled:()=>has()&&(!!poly||selected>=0),run:()=>{if(poly)undoPoint();else deleteSelected()}},
   {id:'focus.peek',label:'Giữ để xem ảnh gốc',group:G,scope:'focus',keys:['\\'],fixed:true,enabled:has,run:()=>{if(!peek){peek=true;renderNow()}}},
   {id:'focus.overlay',label:'Ẩn / hiện viền vùng chọn',group:G,scope:'focus',keys:['O','Ctrl+H'],enabled:has,run:toggleOverlay},
   {id:'focus.original',label:'Bật / tắt xem ảnh gốc',group:G,scope:'focus',keys:['Shift+O'],act:'focusOriginal',enabled:has,run:()=>{const b=document.getElementById('bFocusOrig');showOriginal=!showOriginal;schedule();if(b)b.classList.toggle('active',showOriginal)}},
   {id:'focus.reseed',label:'Đổi vị trí splatter',group:G,scope:'focus',keys:['R'],enabled:has,run:()=>{s.seed=1+Math.floor(Math.random()*1e6);schedule()}}
  ]);
  // right click on the picture: tools and mask actions; on a shape: select it first
  K.contextMenu('.fx-canvasbox',e=>{
   if(!active||!preview)return [{cmd:'file.open'},{cmd:'file.paste'}];
   if(e.target===over&&!poly){const [x,y]=pos(e),[tx,ty]=tol(),hit=Mask.hitTest(mask,x,y,tx,ty,selected);if(hit&&hit.shape!==selected){selected=hit.shape;refresh()}}
   const c=id=>({cmd:'focus.tool.'+id,checked:tool===id});
   if(poly)return [{cmd:'focus.close',disabled:poly.length<3},{label:'Bỏ điểm cuối',key:'Backspace',run:undoPoint},{label:'Hủy đa giác',key:'Esc',run:cancelDraw}];
   return [c('rect'),c('ellipse'),c('polygon'),c('lasso'),c('edit'),'-',
    {cmd:'focus.delete',label:'Xóa hình đang chọn',disabled:selected<0},{cmd:'focus.deselect',disabled:selected<0},{cmd:'focus.invert',checked:mask.inverted},{cmd:'focus.clear',disabled:Mask.isEmpty(mask)&&!mask.inverted},{cmd:'focus.new'},'-',
    {cmd:'focus.undo',disabled:!undoStack.length},{cmd:'focus.redo',disabled:!redoStack.length},'-',
    {cmd:'focus.overlay',checked:overlayOn()},{cmd:'focus.original',checked:showOriginal},{cmd:'focus.reseed'},'-',{cmd:'file.export'},{label:'Mở ảnh này trong Studio',key:K.label('app.studio'),run:()=>K.run('app.studio')}];
  });
 }
 document.addEventListener('keyup',e=>{if(e.key==='\\'&&peek){peek=false;renderNow()}});

 // ----- export (re-rendered at full resolution, capped for memory) -----
 function exportImage(format){
  if(!entry){host.setStatus('Hãy mở ảnh trước');return}
  host.setStatus('Đang dựng ảnh độ phân giải đầy đủ...');
  setTimeout(()=>{
   const t0=performance.now(),full=toBuffer(entry.img,EXPORT_MAX),rr=FR.createRenderer({crop:true}),res=showOriginal?{image:full}:{image:post(rr.render(full,mask,s).image,full,rr)},c=toCanvas(res.image);
   const a=document.createElement('a');a.href=c.toDataURL('image/'+format,format==='jpeg'?.93:.92);a.download=FR.fileName(entry.name,showOriginal?'original':s.style,format);
   document.body.append(a);a.click();a.remove();host.setStatus('Đã xuất '+a.download+' · '+full.width+' × '+full.height+' · '+Math.round(performance.now()-t0)+' ms');
  },20);
 }

 setTool('rect');writeInputs();
 return {
  setImage,exportImage,
  setActive(on){active=!!on;if(!active){poly=null;drag=null}refresh()},
  toggleOriginal(){showOriginal=!showOriginal;schedule();return showOriginal},
  get showOriginal(){return showOriginal},
  getState(){return {mask:Mask.cloneMask(mask),settings:Object.assign({},s),tool,selected,polygonPoints:poly?poly.length:0,undo:undoStack.length,redo:redoStack.length}},
  setSettings(next){s=FR.settings(next);writeInputs();schedule()},
  // Semantic Vision: add recognised regions as normal, editable selection shapes (one undo step).
  addShapes(shapes,opts){const ok=(shapes||[]).filter(x=>x&&Mask.isUsable(x,.002));if(!ok.length)return 0;commit();if(opts&&opts.replace)mask.shapes=[];for(const x of ok)mask.shapes.push(JSON.parse(JSON.stringify(x)));selected=mask.shapes.length-1;refresh();schedule();return ok.length}
 };
}

window.T17FocusUI={init,icons:P};
})();
