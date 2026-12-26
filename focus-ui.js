/* T17 Sketch Focus — UI: editor toolbar, mask drawing/editing on the preview,
   side panel, live preview, history and export. Everything stays on the device.
   Self-contained: builds its own panel into host.panel and its own stage view,
   so the host page only needs a container, a stage and a status callback.
   Depends on focus-mask.js, focus-render.js and focus-layers.js; styles in focus-ui.css.
   v0.7: several region layers, each with its own filter (Sketch Focus or any Studio style),
   a stacking order and a transition (soft edge, linear / radial gradient, luminosity, bleed). */
(function(){
'use strict';
const Mask=window.T17FocusMask,FR=window.T17FocusRender,FL=window.T17FocusLayers;
const EXPORT_MAX=4000,HISTORY=200,H=window.T17History;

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
 compare:'<path d="M12 3v18"/><rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M3.5 19L12 10"/>',
 layerAdd:'<path d="M12 4l8.5 4.5L12 13 3.5 8.5z"/><path d="M3.5 12.5L12 17l4-2.1"/><path d="M19 14v6M16 17h6"/>',
 layerDup:'<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5.5A1.5 1.5 0 0014.5 4h-9A1.5 1.5 0 004 5.5v9A1.5 1.5 0 005.5 16H8"/>',
 up:'<path d="M12 19V5M6 11l6-6 6 6"/>',
 down:'<path d="M12 5v14M6 13l6 6 6-6"/>',
 eye:'<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
 eyeOff:'<path d="M3 3l18 18"/><path d="M10.6 6.6A9.6 9.6 0 0112 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 01-3 3.7M6.4 6.9A15.6 15.6 0 002.5 12S6 18.5 12 18.5c1.5 0 2.9-.4 4.1-1"/>'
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

function filterOptions(withSoft){
 return (withSoft?'<option value="soft">Làm mờ / nhạt (mặc định)</option>':'')+FL.filterList().filter(g=>withSoft?g.group.startsWith('Studio'):true).map(g=>'<optgroup label="'+g.group+'">'+g.items.map(([id,l])=>'<option value="'+id+'">'+l+'</option>').join('')+'</optgroup>').join('');
}
function panelHTML(){
 const trans=FL.TRANSITIONS.map(([id,l])=>'<option value="'+id+'">'+l+'</option>').join('');
 const presets=Object.entries(FR.PRESETS).map(([id,p])=>{const [code,...rest]=p.label.split(' · ');return '<button type="button" class="fx-preset" data-preset="'+id+'" title="'+p.label+' (nhấp đúp để áp dụng ngay)"><i style="background:linear-gradient(135deg,'+p.values.paper+' 0 55%,'+p.values.ink+' 55% 75%,'+p.values.paper+' 75%)"></i><b>'+code+'</b><span>'+rest.join(' · ')+'</span></button>'}).join('');
 return `
<section class="fx-sec"><h3>Preset</h3><div class="fx-presets">${presets}</div>
 ${btn('focusApplyPreset','close','Apply Preset','Áp dụng preset đang chọn','primary wide')}</section>
<section class="fx-sec"><h3>Lớp vùng</h3>
 <div class="fx-layers" id="focusLayers" role="listbox" aria-label="Các vùng, lớp trên cùng ở đầu danh sách"></div>
 <div class="fx-layerbar">${btn('focusLayerAdd','layerAdd','Thêm vùng','Thêm một vùng mới với bộ lọc riêng')}${btn('focusLayerDup','layerDup','','Nhân bản vùng đang chọn')}${btn('focusLayerUp','up','','Đưa vùng lên trên (vẽ đè lên các vùng khác)')}${btn('focusLayerDown','down','','Đưa vùng xuống dưới')}${btn('focusLayerDel','trash','','Xóa vùng đang chọn','danger')}</div>
</section>
<section class="fx-sec"><h3>Hình của vùng</h3>
 <div class="fx-grid2">${btn('focusNew','newMask','New Mask','Bắt đầu mask mới (N)')}${btn('focusEdit','edit','Edit Mask','Chọn và chỉnh sửa hình (V)')}${btn('focusClear','clear','Clear Mask','Xóa toàn bộ mask')}${btn('focusInvert','invert','Invert Mask','Đảo vùng trong / ngoài (Ctrl+Shift+I)')}</div>
 <div class="fx-maskinfo" id="focusMaskInfo"></div>
 ${toggle(null,'Hiện overlay vùng chọn','focusOverlay')}
</section>
<section class="fx-sec"><h3>Chuyển tiếp với lớp dưới</h3>
 <div class="fx-field"><label for="focusTrans">Kiểu chuyển</label><select id="focusTrans" data-tr="type">${trans}</select></div>
 ${slider('feather','Độ rộng chuyển tiếp')}
 <div data-trshow="linear">${slider('tr_angle','Hướng gradient',0,360,' data-trk="angle"')}</div>
 <div data-trshow="luminosity"><div class="fx-field"><label for="focusLumaMode">Hiện ở vùng</label><select id="focusLumaMode" data-tr="lumaMode"><option value="dark">Tối (bóng đổ)</option><option value="light">Sáng (vùng sáng)</option></select></div>${slider('tr_luma','Ngưỡng độ sáng',0,100,' data-trk="luma"')}</div>
 <div data-trshow="bleed">${slider('tr_spread','Độ loang',0,100,' data-trk="spread"')}</div>
 ${slider('lopacity','Độ đậm của vùng (opacity)',0,100,' data-lk="opacity"')}
</section>
<section class="fx-sec"><h3>Bộ lọc của vùng</h3>
 <div class="fx-field"><label for="focusStyle">Bộ lọc</label><select id="focusStyle">${filterOptions(false)}</select></div>
 <p class="fx-hint" id="focusBestFor"></p>
 <div id="focusFocusParams">
 ${slider('strength','Cường độ')}${slider('detail','Chi tiết')}${slider('contrast','Tương phản')}
 ${slider('wash','Màu nước / mực loang')}${slider('colorKeep','Giữ màu gốc')}
 <div class="fx-colors"><label>Mực<input type="color" data-focus="ink"></label></div>
 </div>
 <div id="focusStudioParams" hidden></div>
</section>
<section class="fx-sec"><h3>Giấy &amp; chất liệu (cả ảnh)</h3>
 ${slider('texture','Texture giấy')}${slider('splatter','Splatter / chấm màu')}
 ${btn('focusReseed','reseed','Đổi vị trí splatter','Rải lại các chấm màu','wide ghost')}
 <div class="fx-colors"><label>Giấy<input type="color" data-focus="paper"></label></div>
</section>
<section class="fx-sec"><h3>Vùng ngoài (nền)</h3>
 <div class="fx-field"><label for="focusBg">Bộ lọc nền</label><select id="focusBg">${filterOptions(true)}</select></div>
 ${toggle('keepOriginal','Giữ nguyên ảnh gốc')}
 ${slider('blur','Làm mờ',0,100,' data-outer')}${slider('fade','Làm nhạt (fade)',0,100,' data-outer')}
 ${slider('desaturate','Giảm bão hòa',0,100,' data-outer')}${slider('brightness','Độ sáng',-50,100,' data-outer')}
</section>
<section class="fx-sec"><h3>Xem trước</h3>
 <div class="fx-seg" id="focusQuality" role="radiogroup"><button type="button" data-q="600">Nhanh</button><button type="button" data-q="900" class="on">Cân bằng</button><button type="button" data-q="1400">Nét</button></div>
 <p class="fx-hint">Bộ lọc Studio chạy ở luồng nền, lần đầu mất khoảng 1–2 giây mỗi vùng. Thuật toán stylization cổ điển chạy offline trên máy, không phải AI. Xuất ảnh luôn dựng lại ở độ phân giải gốc (tối đa ${EXPORT_MAX}px).</p>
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

// Client for focus-worker.js. render() resolves {image,ms}; sources are sent once per key.
function createEngine(){
 let w;try{w=new Worker('focus-worker.js')}catch(e){return null}
 let job=0,dead=false;const waits=new Map();
 w.onerror=ev=>{if(ev&&ev.preventDefault)ev.preventDefault();dead=true;for(const [,f] of waits)f({type:'error',error:'worker'});waits.clear()};
 w.onmessage=ev=>{const m=ev.data,f=waits.get(m.job);if(f){waits.delete(m.job);f(m)}};
 const call=msg=>new Promise(r=>{if(dead){r({type:'error',error:'worker'});return}const id=++job;waits.set(id,r);msg.job=id;w.postMessage(msg)});
 const plain=o=>JSON.parse(JSON.stringify(o));
 async function render(key,buf,doc,settings,over,crop){
  const msg={type:'render',key,doc:plain(doc),settings:plain(settings),over:over?plain(over):null,crop:!!crop};
  let m=await call(Object.assign({},msg));
  if(m.type==='need'){const data=buf.data.slice(0);w.postMessage({type:'source',key,width:buf.width,height:buf.height,buffer:data.buffer},[data.buffer]);m=await call(Object.assign({},msg))}
  if(m.type==='done')return {image:{width:m.width,height:m.height,data:new Uint8ClampedArray(m.buffer)},ms:m.ms};
  throw new Error(m.error||'render');
 }
 return {render,close(){dead=true;w.terminate()}};
}

function init(host){
 let entry=null,preview=null,s=FR.settings(),tool='rect',selected=-1,drag=null,poly=null,hover=null,showOriginal=false,peek=false,token=0,lastMs=0,liveQueued=false,active=false,previewMax=900,presetPick='classic';
 // doc.layers is bottom -> top; `mask` always aliases the active layer's mask (the drawing tools edit it).
 const doc={layers:[FL.createLayer({name:'Vùng 1',filter:'focus:'+s.style,settings:s,transition:{type:'feather',amount:s.feather}})],background:{filter:'soft',params:{}}};
 let cur=0,mask=doc.layers[0].mask,layerSeq=1;
 const L=()=>doc.layers[cur];
 function syncMask(){cur=Math.max(0,Math.min(doc.layers.length-1,cur));mask=L().mask}
 function setMask(m){L().mask=m;mask=m}
 const studioMode=typeof host.studioRender==='function'?'async':undefined;
 const renderer=FL.createCompositor({studio:studioMode});
 // Off-thread renderer (focus-worker.js). Falls back to this thread when workers are unavailable.
 let engine=host.worker===false?null:createEngine();

 // ----- DOM -----
 const panel=host.panel;panel.classList.add('fx-panel');panel.innerHTML=panelHTML();
 const root=el('div',{class:'fx-stage'}),bar=el('div',{class:'fx-bar'},toolbarHTML());
 const wrap=el('div',{class:'fx-wrap'}),view=el('canvas',{class:'fx-view'}),over=el('canvas',{class:'fx-overlay',tabindex:'0'}),box=el('div',{class:'fx-canvasbox'});
 wrap.append(view,over);box.append(wrap);root.append(bar,box);
 const q=sel=>root.querySelector(sel)||panel.querySelector(sel);
 const overlayOn=()=>q('#focusOverlay').checked;
 const cid=e=>e.dataset.focus||'';
 q('#focusOverlay').checked=true;

 // ----- settings binding -----
 const inputs=[...panel.querySelectorAll('[data-focus]')];
 const outOf=k=>panel.querySelector('[data-out="'+k+'"]');
 // Where a control's value lives: the active layer (filter settings, transition, opacity) or the whole picture.
 const LK=new Set(FL.LAYER_KEYS);
 function getV(k){const l=L();if(k==='feather')return l.transition.amount;if(k.startsWith('tr_'))return l.transition[k.slice(3)];if(k==='lopacity')return l.opacity;return LK.has(k)?l.settings[k]:s[k]}
 function setV(k,v){const l=L();if(k==='feather')l.transition.amount=v;else if(k.startsWith('tr_'))l.transition[k.slice(3)]=v;else if(k==='lopacity')l.opacity=v;else if(LK.has(k))l.settings[k]=v;else s[k]=v}
 const unit=k=>k==='tr_angle'?'°':'%';
 function readInput(e){const k=cid(e);if(e.type==='checkbox')setV(k,e.checked);else if(e.type==='range')setV(k,k==='tr_angle'?+e.value:+e.value/100);else setV(k,e.value);const o=outOf(k);if(o)o.textContent=e.value+unit(k)}
 function writeInputs(){for(const e of inputs){const k=cid(e),v=getV(k);if(v===undefined)continue;if(e.type==='checkbox')e.checked=!!v;else if(e.type==='range')e.value=k==='tr_angle'?Math.round(v):Math.round(v*100);else e.value=v;const o=outOf(k);if(o)o.textContent=e.value+unit(k)}
  q('#focusStyle').value=L().filter;q('#focusTrans').value=L().transition.type;q('#focusLumaMode').value=L().transition.lumaMode;q('#focusBg').value=doc.background.filter;
  syncFilterUI();syncTransUI();syncOuter();markPreset();renderLayers()}
 function syncOuter(){const off=!!s.keepOriginal||FL.isStudio(doc.background.filter);panel.querySelectorAll('[data-outer]').forEach(f=>{f.classList.toggle('off',off);f.querySelector('input').disabled=off});const ko=panel.querySelector('[data-focus="keepOriginal"]');if(ko)ko.disabled=FL.isStudio(doc.background.filter)}
 const labelOf=e=>{const l=e.id&&panel.querySelector('label[for="'+e.id+'"]');return (l?l.textContent:e.closest('label')?e.closest('label').textContent:cid(e)).trim()};
 inputs.forEach(e=>e.addEventListener('input',()=>{commit('Chỉnh '+labelOf(e)+(LK.has(cid(e))||/^(feather|tr_|lopacity)/.test(cid(e))?' · '+L().name:''),{merge:'in:'+cid(e)+':'+L().id});readInput(e);syncOuter();if(e.dataset.focus==='lopacity')renderLayers();schedule()}));
 // ----- filter of the active layer -----
 function syncFilterUI(){
  const f=L().filter,studio=FL.isStudio(f),F=window.T17Filters,box=q('#focusStudioParams');
  q('#focusFocusParams').hidden=studio;box.hidden=!studio;
  const info=studio&&F?F.info(FL.studioId(f)):null;q('#focusBestFor').textContent=info&&info.bestFor?'Hợp với: '+info.bestFor:studio?'':'Bộ lọc gốc của Sketch Focus.';
  if(!studio||!info){box.innerHTML='';return}
  const P=F.params,cfg=FL.studioCfg(info.id,L().params);
  box.innerHTML=info.params.filter(k=>P[k]).map(k=>{const p=P[k];
   if(p.type==='select')return '<div class="fx-field"><label>'+p.label+'</label><select data-sp="'+k+'">'+p.options.map(([v,l])=>'<option value="'+v+'"'+(cfg[k]===v?' selected':'')+'>'+l+'</option>').join('')+'</select></div>';
   if(p.type==='int')return '<div class="fx-field"><div class="fx-row"><label>'+p.label+'</label><output>'+cfg[k]+'</output></div><input type="range" min="'+p.min+'" max="'+p.max+'" step="1" value="'+cfg[k]+'" data-sp="'+k+'" data-int></div>';
   return '<div class="fx-field"><div class="fx-row"><label>'+p.label+'</label><output>'+Math.round(cfg[k]*100)+'%</output></div><input type="range" min="0" max="100" value="'+Math.round(cfg[k]*100)+'" data-sp="'+k+'"></div>'}).join('')+
   '<button type="button" class="fx-btn wide ghost" id="focusStudioReset">'+icon('reseed')+'<span>Về thông số mặc định của bộ lọc</span></button>';
  box.querySelectorAll('[data-sp]').forEach(e=>e.addEventListener('input',()=>{const k=e.dataset.sp,o=e.parentNode.querySelector('output');commit('Chỉnh '+(P[k]&&P[k].label||k)+' · '+L().name,{merge:'sp:'+k+':'+L().id});
   L().params[k]=e.tagName==='SELECT'?e.value:e.dataset.int!=null?+e.value:+e.value/100;if(o)o.textContent=e.dataset.int!=null?e.value:e.value+'%';schedule()}));
  box.querySelector('#focusStudioReset').onclick=()=>{commit('Thông số mặc định · '+L().name);L().params={};syncFilterUI();schedule()};
 }
 function setFilter(f){const l=L();if(l.filter===f)return;commit('Đổi bộ lọc: '+FL.filterLabel(f)+' · '+l.name);l.filter=f;if(!FL.isStudio(f))l.settings.style=f.slice(6);l.params={};syncFilterUI();renderLayers();schedule()}
 q('#focusStyle').addEventListener('change',e=>setFilter(e.target.value));
 function syncTransUI(){const t=L().transition.type;panel.querySelectorAll('[data-trshow]').forEach(d=>d.hidden=d.dataset.trshow!==t);
  const lab=panel.querySelector('label[for="fx_feather"]');if(lab)lab.textContent={feather:'Feather mép',linear:'Độ dài gradient',radial:'Độ rộng vùng mờ dần',luminosity:'Feather mép',bleed:'Độ rộng vệt loang'}[t]||'Độ rộng chuyển tiếp'}
 q('#focusTrans').addEventListener('change',e=>{commit('Kiểu chuyển · '+L().name);L().transition.type=e.target.value;syncTransUI();renderLayers();schedule()});
 q('#focusLumaMode').addEventListener('change',e=>{commit('Vùng độ sáng · '+L().name);L().transition.lumaMode=e.target.value;schedule()});
 q('#focusBg').addEventListener('change',e=>{commit('Bộ lọc nền');doc.background={filter:e.target.value,params:{}};syncOuter();schedule()});

 // ----- layers list -----
 function renderLayers(){
  const box=q('#focusLayers'),rows=[];
  for(let i=doc.layers.length-1;i>=0;i--){const l=doc.layers[i],n=l.mask.shapes.length;
   rows.push('<div class="fx-layer'+(i===cur?' on':'')+(l.visible?'':' hid')+'" role="option" aria-selected="'+(i===cur)+'" data-layer="'+i+'"><i style="background:'+FL.colorOf(l,i)+'"></i><span class="fx-lname"><b>'+l.name+'</b><small>'+FL.filterLabel(l.filter)+' · '+(FL.TRANSITIONS.find(t=>t[0]===l.transition.type)||['',''])[1]+(l.opacity<1?' · '+Math.round(l.opacity*100)+'%':'')+' · '+(n?n+' hình':'chưa vẽ')+'</small></span><button type="button" class="fx-eye" data-eye="'+i+'" title="Ẩn / hiện vùng">'+icon(l.visible?'eye':'eyeOff')+'</button></div>')}
  rows.push('<div class="fx-layer base"><i></i><span class="fx-lname"><b>Nền (vùng ngoài)</b><small>'+(doc.background.filter==='soft'?'Làm mờ / nhạt':FL.filterLabel(doc.background.filter))+'</small></span></div>');
  box.innerHTML=rows.join('');
  box.querySelectorAll('[data-layer]').forEach(r=>r.onclick=e=>{if(e.target.closest('[data-eye]'))return;selectLayer(+r.dataset.layer)});
  box.querySelectorAll('[data-eye]').forEach(b=>b.onclick=()=>{const l=doc.layers[+b.dataset.eye];commit((l.visible?'Ẩn ':'Hiện ')+l.name);l.visible=!l.visible;renderLayers();drawOverlay();schedule()});
  q('#focusLayerDel').disabled=doc.layers.length<2;q('#focusLayerUp').disabled=cur>=doc.layers.length-1;q('#focusLayerDown').disabled=cur<=0;
 }
 function selectLayer(i){if(i===cur||!doc.layers[i])return;cur=i;syncMask();selected=-1;poly=null;writeInputs();refresh()}
 function addLayer(opts){commit('Thêm vùng');const base=L(),l=FL.createLayer(Object.assign({name:'Vùng '+(++layerSeq),filter:base.filter,settings:base.settings,params:base.params,transition:{type:base.transition.type,amount:base.transition.amount}},opts||{}));
  doc.layers.splice(cur+1,0,l);cur++;syncMask();selected=-1;poly=null;if(tool==='edit')setTool('rect');writeInputs();refresh();schedule();host.setStatus(l.name+' · vẽ hình cho vùng mới, chọn bộ lọc và kiểu chuyển riêng');return l}
 function dupLayer(){commit('Nhân bản '+L().name);const l=FL.cloneLayer(L(),{name:L().name+' (bản sao)'});doc.layers.splice(cur+1,0,l);cur++;syncMask();selected=-1;writeInputs();refresh();schedule()}
 function delLayer(){if(doc.layers.length<2)return;commit('Xóa '+L().name);doc.layers.splice(cur,1);cur=Math.min(cur,doc.layers.length-1);syncMask();selected=-1;poly=null;writeInputs();refresh();schedule()}
 function moveLayer(d){const j=cur+d;if(j<0||j>=doc.layers.length)return;commit(d>0?'Đưa '+L().name+' lên':'Đưa '+L().name+' xuống');const t=doc.layers[cur];doc.layers[cur]=doc.layers[j];doc.layers[j]=t;cur=j;syncMask();renderLayers();refresh();schedule()}
 q('#focusLayerAdd').onclick=()=>addLayer();q('#focusLayerDup').onclick=dupLayer;q('#focusLayerDel').onclick=delLayer;q('#focusLayerUp').onclick=()=>moveLayer(1);q('#focusLayerDown').onclick=()=>moveLayer(-1);
 function markPreset(){panel.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('on',b.dataset.preset===presetPick))}
 panel.querySelectorAll('[data-preset]').forEach(b=>{b.onclick=()=>{presetPick=b.dataset.preset;markPreset()};b.ondblclick=()=>{presetPick=b.dataset.preset;applyPreset()}});
 // A preset sets the active layer's Sketch Focus style and the shared paper / outer settings.
 function applyPreset(){const v=FR.PRESETS[presetPick].values,l=L();commit('Preset '+FR.PRESETS[presetPick].label.split(' · ')[0]+' · '+l.name);
  for(const k in v){if(LK.has(k))l.settings[k]=v[k];else if(k==='feather')l.transition.amount=v[k];else s[k]=v[k]}
  l.filter='focus:'+l.settings.style;l.params={};writeInputs();schedule();host.setStatus('Đã áp dụng preset '+FR.PRESETS[presetPick].label+' cho '+l.name)}
 q('#focusApplyPreset').onclick=applyPreset;
 q('#focusReseed').onclick=()=>{commit('Đổi vị trí splatter');s.seed=1+Math.floor(Math.random()*1e6);schedule()};
 const qbtns=[...panel.querySelectorAll('#focusQuality [data-q]')];
 qbtns.forEach(b=>b.onclick=()=>{previewMax=+b.dataset.q;qbtns.forEach(x=>x.classList.toggle('on',x===b));if(entry){const e=entry;entry=null;setImage(e)}});

 // ----- history (multi-step undo / redo, memory-bounded) -----
 // A step stores the whole editor state: shapes, layers with their filters and settings, background and paper.
 const snap=()=>JSON.stringify({layers:doc.layers,cur,selected,background:doc.background,s,layerSeq});
 function apply(str){const st=JSON.parse(str);doc.layers=st.layers;doc.background=st.background;s=FR.settings(st.s);layerSeq=st.layerSeq||layerSeq;cur=st.cur;syncMask();
  selected=Math.min(st.selected,mask.shapes.length-1);poly=null;drag=null;writeInputs();refresh();schedule()}
 const hist=H.create({capture:snap,apply,limit:HISTORY,onChange:h=>{if(host.onHistory)host.onHistory(h)}});
 const commit=(label,cfg)=>hist.commit(label,cfg);
 function undo(){if(poly){undoPoint();return}const l=hist.undo();if(l)host.setStatus('Đã hoàn tác: '+l+' · còn '+hist.list().past.length+' bước')}
 function redo(){const l=hist.redo();if(l)host.setStatus('Đã làm lại: '+l)}

 // ----- actions -----
 function newMask(){if(!Mask.isEmpty(mask)||mask.inverted)commit('Mask mới · '+L().name);setMask(Mask.createMask());selected=-1;poly=null;if(tool==='edit')tool='rect';setTool(tool);schedule();host.setStatus('Mask mới: chọn công cụ và khoanh vùng trên ảnh')}
 function clearMask(){if(Mask.isEmpty(mask)&&!mask.inverted&&!poly)return;commit('Xóa mask · '+L().name);setMask(Mask.createMask());selected=-1;poly=null;refresh();schedule();host.setStatus('Đã xóa mask')}
 function invert(){commit('Đảo vùng chọn · '+L().name);mask.inverted=!mask.inverted;refresh();schedule()}
 function deselect(){selected=-1;refresh()}
 function deleteSelected(){if(selected<0)return;commit('Xóa hình · '+L().name);mask.shapes.splice(selected,1);selected=-1;refresh();schedule()}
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
  q('#fxUndo').disabled=!hist.canUndo&&!poly;q('#fxRedo').disabled=!hist.canRedo;q('#fxUndo').title='Hoàn tác'+(hist.undoLabel?': '+hist.undoLabel:'')+' (Ctrl+Z)';q('#fxRedo').title='Làm lại'+(hist.redoLabel?': '+hist.redoLabel:'')+' (Ctrl+Shift+Z)';
  const n=mask.shapes.length;q('#focusMaskInfo').textContent=L().name+' · '+(n?n+' hình'+(mask.inverted?' · đã đảo':''):'chưa có hình nào');
  renderLayers();context();drawOverlay();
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
 // renders the same picture with other settings (e.g. a calmer variant for faces); it may return a Promise.
 // The settings Semantic Vision sees: shared settings + the active layer's style settings.
 const merged=()=>Object.assign({},s,L().settings,{feather:L().transition.amount,filter:L().filter});
 const calmOver=(over,m)=>({calm:over&&over.strength!=null?Math.max(0,1-over.strength/Math.max(.05,+m.strength||.75)):0,texture:over&&over.texture,splatter:over&&over.splatter});
 async function post(img,src,renderWith){if(!host.postProcess||!entry)return img;const m=merged();
  try{return (await host.postProcess(entry,img,{original:src,settings:m,renderWith:over=>renderWith(calmOver(over,m))}))||img}catch(e){host.setStatus('Semantic: '+e.message);return img}}
 // Fallback path (no worker): Studio filters come from the host's render worker, then are cached by the compositor.
 const srcKey=(b,tag)=>'focus'+(tag||'')+':'+(entry&&(entry.id||entry.key||entry.name))+'@'+b.width+'x'+b.height;
 async function fetchStudio(r,buf,tag){
  const jobs=r.missing(buf,doc);if(!jobs.length)return 0;
  for(const j of jobs){host.setStatus('Đang dựng bộ lọc Studio: '+FL.filterLabel('studio:'+j.id)+'...');
   const res=await host.studioRender(srcKey(buf,tag),()=>({width:buf.width,height:buf.height,data:new Uint8ClampedArray(buf.data)}),j.id,j.cfg);r.putStudio(buf,j.key,res)}
  return jobs.length;
 }
 // One finished picture for buf with doc d / settings st: in the worker when there is one.
 async function produce(eng,comp,buf,d,st,tag,crop){
  if(eng){const key=srcKey(buf,tag),r=await eng.render(key,buf,d,st,null,crop);
   return {ms:r.ms,image:await post(r.image,buf,over=>eng.render(key,buf,d,st,over,crop).then(x=>x.image))}}
  if(studioMode)await fetchStudio(comp,buf,tag);
  const t0=performance.now(),img=comp.render(buf,d,st).image;
  return {ms:Math.round(performance.now()-t0),image:await post(img,buf,over=>comp.render(buf,d,st,over).image)};
 }
 // Latest wins: at most one render in flight; changes made meanwhile are drawn right after it.
 let inflight=false,again=false;
 function schedule(){if(!preview)return;const t=++token;setTimeout(()=>{if(t===token)renderNow()},16)}
 function liveDoc(){return {layers:doc.layers.map((l,i)=>i===cur?Object.assign({},l,{mask:Object.assign(Mask.cloneMask(mask),{shapes:mask.shapes.concat(drag.preview?[drag.preview]:[])})}):l),background:doc.background}}
 function renderNow(){
  if(!preview)return;
  if(showOriginal||peek){toCanvas(preview,view);drawOverlay();host.setStatus(entry.name+' · Ảnh gốc');return}
  if(inflight){again=true;return}
  inflight=true;again=false;const p=preview,e=entry,d=drag&&drag.preview?liveDoc():doc,t0=performance.now();
  if(!drag)host.setStatus('Đang dựng Sketch Focus'+(engine?' (luồng nền)':'')+'...');
  produce(engine,renderer,p,d,s,'',false).then(r=>{
   if(preview!==p||entry!==e||showOriginal||peek)return;
   toCanvas(r.image,view);drawOverlay();lastMs=r.ms;
   if(again||drag)return;
   const vis=doc.layers.filter(l=>l.visible&&l.mask.shapes.length).length;
   host.setStatus(e.name+' · xem trước '+p.width+' × '+p.height+' · '+L().name+': '+FL.filterLabel(L().filter)+(doc.layers.length>1?' · '+vis+'/'+doc.layers.length+' vùng':'')+' · '+Math.round(performance.now()-t0)+' ms'+(engine?' · luồng nền':'')+' · Offline');
  }).catch(err=>{if(err.message==='worker'&&engine){engine=null;again=true}else host.setStatus('Sketch Focus lỗi: '+err.message)}).finally(()=>{inflight=false;if(again)renderNow()});
 }
 function live(){
  if(liveQueued||showOriginal||!preview)return;liveQueued=true;
  requestAnimationFrame(()=>{liveQueued=false;if(drag)renderNow()});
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
  // other layers: a thin outline in the layer's colour, so the stack stays readable
  if(overlayOn())doc.layers.forEach((l,i)=>{if(i===cur||!l.visible||!l.mask.shapes.length)return;ctx.save();ctx.lineWidth=lw;ctx.setLineDash([2*lw,3*lw]);ctx.strokeStyle=FL.colorOf(l,i);ctx.beginPath();l.mask.shapes.forEach(sh=>pathShape(ctx,sh,w,h));ctx.stroke();ctx.restore()});
  if(overlayOn()&&shapes.length){const c=FL.colorOf(L(),cur),rgb=[1,3,5].map(k=>parseInt(c.slice(k,k+2),16));ctx.save();ctx.beginPath();if(mask.inverted)ctx.rect(0,0,w,h);shapes.forEach(sh=>pathShape(ctx,sh,w,h));ctx.fillStyle='rgba('+rgb.join(',')+',.2)';ctx.fill(mask.inverted?'evenodd':'nonzero');ctx.restore()}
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
  if(tool==='edit'){const [tx,ty]=tol(),hit=Mask.hitTest(mask,x,y,tx,ty,selected);selected=hit?hit.shape:-1;if(hit){drag={mode:hit.handle>=0?'handle':'move',handle:hit.handle,x,y,moved:false}}else drag=null;refresh();return}
  if(tool==='polygon'){if(!poly)poly=[];if(poly.length>=3&&near([x,y],poly[0]))closePolygon();else{poly.push([x,y]);refresh()}return}
  if(tool==='lasso'){drag={mode:'lasso',points:[[x,y]],preview:null};return}
  drag={mode:'create',x0:x,y0:y,preview:null};
 });
 function closePolygon(){
  if(poly){const pts=Mask.simplify(poly,.002);if(pts.length>=3){commit('Vẽ đa giác · '+L().name);mask.shapes.push(Mask.polygon(pts));selected=mask.shapes.length-1}}
  poly=null;hover=null;refresh();schedule();
 }
 over.addEventListener('dblclick',e=>{if(tool==='polygon'&&poly){e.preventDefault();if(poly.length>=3)closePolygon()}});
 over.addEventListener('pointermove',e=>{
  if(poly&&!drag){hover=pos(e);drawOverlay();return}
  if(!drag)return;const [x,y]=pos(e);if(!drag.moved&&(drag.mode==='move'||drag.mode==='handle'))commit((drag.mode==='move'?'Di chuyển hình':'Đổi kích thước hình')+' · '+L().name);drag.moved=true;
  if(drag.mode==='create'){drag.preview=tool==='ellipse'?(e.shiftKey?circle(drag.x0,drag.y0,x,y):Mask.ellipseFromBox(drag.x0,drag.y0,x,y)):(e.shiftKey?square(drag.x0,drag.y0,x,y):Mask.rect(drag.x0,drag.y0,x,y))}
  else if(drag.mode==='move'){Mask.translate(mask.shapes[selected],x-drag.x,y-drag.y);drag.x=x;drag.y=y}
  else if(drag.mode==='handle'){drag.handle=Mask.moveHandle(mask.shapes[selected],drag.handle,x,y)}
  else if(drag.mode==='lasso'){drag.points.push([x,y]);drag.preview=drag.points.length>=3?{type:'lasso',points:drag.points}:null}
  drawOverlay();if(lastMs<90)live();
 });
 function finish(){
  if(!drag)return;
  if(drag.mode==='lasso')drag.preview=drag.points.length>=3?Mask.lasso(drag.points):null;
  if((drag.mode==='create'||drag.mode==='lasso')&&drag.preview&&Mask.isUsable(drag.preview,.004)){commit('Vẽ '+({rect:'chữ nhật',ellipse:'elip',lasso:'lasso'}[drag.preview.type]||'hình')+' · '+L().name);mask.shapes.push(drag.preview);selected=mask.shapes.length-1}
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
   {id:'focus.undo',label:'Hoàn tác (Sketch Focus)',group:G,scope:'focus',keys:['Ctrl+Z'],repeat:true,enabled:has,run:undo},
   {id:'focus.redo',label:'Làm lại (Sketch Focus)',group:G,scope:'focus',keys:['Ctrl+Shift+Z','Ctrl+Y'],repeat:true,enabled:has,run:redo},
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
   {id:'focus.reseed',label:'Đổi vị trí splatter',group:G,scope:'focus',keys:['R'],enabled:has,run:()=>{commit('Đổi vị trí splatter');s.seed=1+Math.floor(Math.random()*1e6);schedule()}},
   // region layers (Photoshop: Ctrl+Shift+N new layer, Ctrl+J duplicate, Ctrl+[ ] move, Alt+[ ] select)
   {id:'focus.layer.new',label:'Vùng (layer) mới',group:G,scope:'focus',keys:['Ctrl+Shift+N'],enabled:has,run:()=>addLayer()},
   {id:'focus.layer.dup',label:'Nhân bản vùng đang chọn',group:G,scope:'focus',keys:['Ctrl+J'],enabled:has,run:dupLayer},
   {id:'focus.layer.del',label:'Xóa vùng (layer) đang chọn',group:G,scope:'focus',keys:[],enabled:()=>has()&&doc.layers.length>1,run:delLayer},
   {id:'focus.layer.up',label:'Đưa vùng lên trên',group:G,scope:'focus',keys:['Ctrl+]'],enabled:()=>has()&&cur<doc.layers.length-1,run:()=>moveLayer(1)},
   {id:'focus.layer.down',label:'Đưa vùng xuống dưới',group:G,scope:'focus',keys:['Ctrl+['],enabled:()=>has()&&cur>0,run:()=>moveLayer(-1)},
   {id:'focus.layer.above',label:'Chọn vùng phía trên',group:G,scope:'focus',keys:['Alt+]'],enabled:()=>has()&&cur<doc.layers.length-1,run:()=>{selectLayer(cur+1);renderLayers()}},
   {id:'focus.layer.below',label:'Chọn vùng phía dưới',group:G,scope:'focus',keys:['Alt+['],enabled:()=>has()&&cur>0,run:()=>{selectLayer(cur-1);renderLayers()}}
  ]);
  K.contextMenu('#focusLayers',(e)=>{const r=e.target.closest('[data-layer]');if(r){const i=+r.dataset.layer;if(i!==cur){selectLayer(i);renderLayers()}}
   return [{cmd:'focus.layer.new'},{cmd:'focus.layer.dup'},'-',{cmd:'focus.layer.up'},{cmd:'focus.layer.down'},{cmd:'focus.layer.above'},{cmd:'focus.layer.below'},'-',{cmd:'focus.layer.del'}]});
  // right click on the picture: tools and mask actions; on a shape: select it first
  K.contextMenu('.fx-canvasbox',e=>{
   if(!active||!preview)return [{cmd:'file.open'},{cmd:'file.paste'}];
   if(e.target===over&&!poly){const [x,y]=pos(e),[tx,ty]=tol(),hit=Mask.hitTest(mask,x,y,tx,ty,selected);if(hit&&hit.shape!==selected){selected=hit.shape;refresh()}}
   const c=id=>({cmd:'focus.tool.'+id,checked:tool===id});
   if(poly)return [{cmd:'focus.close',disabled:poly.length<3},{label:'Bỏ điểm cuối',key:'Backspace',run:undoPoint},{label:'Hủy đa giác',key:'Esc',run:cancelDraw}];
   return [c('rect'),c('ellipse'),c('polygon'),c('lasso'),c('edit'),'-',
    {cmd:'focus.delete',label:'Xóa hình đang chọn',disabled:selected<0},{cmd:'focus.deselect',disabled:selected<0},{cmd:'focus.invert',checked:mask.inverted},{cmd:'focus.clear',disabled:Mask.isEmpty(mask)&&!mask.inverted},{cmd:'focus.new'},'-',
    {cmd:'focus.layer.new'},{cmd:'focus.layer.dup'},{cmd:'focus.layer.up'},{cmd:'focus.layer.down'},{cmd:'focus.layer.del'},'-',
    {cmd:'focus.undo',disabled:!hist.canUndo&&!poly},{cmd:'focus.redo',disabled:!hist.canRedo},'-',
    {cmd:'focus.overlay',checked:overlayOn()},{cmd:'focus.original',checked:showOriginal},{cmd:'focus.reseed'},'-',{cmd:'file.export'},{label:'Mở ảnh này trong Studio',key:K.label('app.studio'),run:()=>K.run('app.studio')}];
  });
 }
 document.addEventListener('keyup',e=>{if(e.key==='\\'&&peek){peek=false;renderNow()}});

 // ----- export (re-rendered at full resolution, capped for memory) -----
 // Runs in its own short-lived worker, so the preview stays usable and the memory is given back afterwards.
 let exporting=false;
 async function exportImage(format){
  if(!entry){host.setStatus('Hãy mở ảnh trước');return}
  if(exporting){host.setStatus('Đang xuất ảnh, vui lòng chờ...');return}
  exporting=true;const e=entry,d=JSON.parse(JSON.stringify(doc)),st=Object.assign({},s),orig=showOriginal;
  host.setStatus('Đang dựng ảnh độ phân giải đầy đủ'+(engine?' (luồng nền, vẫn có thể thao tác)':'')+'...');if(host.busy)host.busy(true,'Đang xuất Sketch Focus…');
  await new Promise(r=>setTimeout(r,20));
  let eng=null;
  try{
   const t0=performance.now(),full=toBuffer(e.img,EXPORT_MAX);let image=full;
   if(!orig){eng=engine?createEngine():null;const comp=FL.createCompositor({crop:true,studio:studioMode});
    image=(await produce(eng,comp,full,d,st,'-export',true).catch(err=>{if(err.message!=='worker')throw err;eng.close();eng=null;return produce(null,comp,full,d,st,'-export',true)})).image}
   const c=toCanvas(image),name=d.layers.length>1?'layers':FL.isStudio(L().filter)?FL.studioId(L().filter):L().settings.style;
   const blob=await new Promise(r=>c.toBlob(r,'image/'+format,format==='jpeg'?.93:.92));
   const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=FR.fileName(e.name,orig?'original':name,format);
   document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);
   host.setStatus('Đã xuất '+a.download+' · '+full.width+' × '+full.height+' · '+Math.round(performance.now()-t0)+' ms');
  }catch(err){host.setStatus('Xuất ảnh lỗi: '+err.message)}
  finally{if(eng)eng.close();exporting=false;if(host.busy)host.busy(false)}
 }

 setTool('rect');writeInputs();
 return {
  setImage,exportImage,undo,redo,history:hist,get busy(){return exporting},
  // Project files: the whole editor (layers, masks, filters, transitions, background, paper, history).
  serialize(){return {v:1,state:JSON.parse(snap()),history:hist.serialize(),tool,previewMax,presetPick}},
  load(d){if(!d||d.v!==1||!d.state)return false;poly=null;drag=null;apply(JSON.stringify(d.state));hist.load(d.history);
   if(d.presetPick&&FR.PRESETS[d.presetPick])presetPick=d.presetPick;if(TOOLS.some(t=>t[0]===d.tool))setTool(d.tool);writeInputs();refresh();return true},
  setActive(on){active=!!on;if(!active){poly=null;drag=null}refresh()},
  toggleOriginal(){showOriginal=!showOriginal;schedule();return showOriginal},
  get showOriginal(){return showOriginal},
  getState(){return {mask:Mask.cloneMask(mask),settings:merged(),layers:JSON.parse(JSON.stringify(doc.layers)),activeLayer:cur,background:Object.assign({},doc.background),tool,selected,polygonPoints:poly?poly.length:0,undo:hist.list().past.length,redo:hist.list().future.length}},
  // Shared settings + the active layer's style settings (as getState().settings returns them).
  setSettings(next){next=next||{};commit('Đổi thiết lập');s=FR.settings(next);const l=L();for(const k of FL.LAYER_KEYS)if(next[k]!==undefined)l.settings[k]=next[k];if(next.feather!=null)l.transition.amount=next.feather;
   if(next.filter)l.filter=next.filter;else if(next.style&&!FL.isStudio(l.filter))l.filter='focus:'+next.style;writeInputs();schedule()},
  // Region layers: opts {name, filter:'focus:<style>'|'studio:<style>', params, settings, transition:{type,amount,angle,luma,lumaMode,spread}, opacity}
  addLayer(opts){return addLayer(opts).id},
  updateLayer(patch,index){const l=doc.layers[index==null?cur:index];if(!l)return false;commit('Sửa '+l.name);for(const k of ['name','filter','opacity','visible'])if(patch[k]!==undefined)l[k]=patch[k];
   if(patch.settings)Object.assign(l.settings,patch.settings);if(patch.params)Object.assign(l.params,patch.params);if(patch.transition)Object.assign(l.transition,patch.transition);if(!FL.isStudio(l.filter))l.settings.style=l.filter.slice(6);writeInputs();schedule();return true},
  selectLayer,moveLayer,deleteLayer:delLayer,duplicateLayer:dupLayer,
  setBackground(filter,params){commit('Bộ lọc nền');doc.background={filter:filter||'soft',params:params||{}};writeInputs();schedule()},
  // Semantic Vision: add recognised regions as normal, editable selection shapes (one undo step).
  // opts.newLayer puts them on a new layer (own filter), otherwise on the active layer.
  addShapes(shapes,opts){const ok=(shapes||[]).filter(x=>x&&Mask.isUsable(x,.002));if(!ok.length)return 0;if(opts&&opts.newLayer)addLayer({name:typeof opts.newLayer==='string'?opts.newLayer:undefined});commit('Thêm vùng nhận diện');if(opts&&opts.replace)mask.shapes=[];for(const x of ok)mask.shapes.push(JSON.parse(JSON.stringify(x)));selected=mask.shapes.length-1;refresh();schedule();return ok.length}
 };
}

window.T17FocusUI={init,icons:P};
})();
