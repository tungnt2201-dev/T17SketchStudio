/* T17 Sketch Studio — application UI (Studio). Runs offline; all processing stays on this device. */
'use strict';
(function(){
const $=id=>document.getElementById(id),F=window.T17Filters;
const MAX_EXPORT=4000,THUMB=170,GALLERY=420;
const S={app:'studio',images:[],active:-1,style:'loose',settings:{},mode:'result',tool:null,zoom:'fit',scale:1,panX:0,panY:0,split:.5,
  result:null,original:null,history:[],future:[],token:0,thumbToken:0};

/* ---------------- render engine: Web Workers when available, main thread otherwise ----------------
   Two workers ("lanes") so the picture you are editing never waits behind background work:
   'view' = the preview and Sketch Focus Studio layers, 'bg' = style thumbnails, gallery and export.
   Each lane runs one job at a time; queued jobs with the same slot are replaced by the newest one
   (moving a slider fast renders only the last value), and a group can be cancelled (thumbnails of a
   photo you already left). A cancelled or replaced job resolves to null. */
const Engine=(()=>{
  const local=new Map();let job=0;
  function lane(name){
    const L={name,worker:null,busy:null,queue:[],waits:new Map()};
    L.ready=new Promise(res=>{
      try{L.worker=new Worker('filters-worker.js')}catch(e){L.worker=null;res(false);return}
      const t=setTimeout(()=>{fail(L);res(false)},4000);
      L.worker.onerror=ev=>{if(ev&&ev.preventDefault)ev.preventDefault();clearTimeout(t);fail(L);res(false)};
      L.worker.onmessage=ev=>{const m=ev.data;if(m.type==='pong'){clearTimeout(t);res(true);return}const w=L.waits.get(m.job);if(w){L.waits.delete(m.job);w(m)}};
      L.worker.postMessage({type:'ping',job:0});
    });
    return L;
  }
  const lanes={view:lane('view'),bg:lane('bg')};
  const ready=Promise.all([lanes.view.ready,lanes.bg.ready]).then(([a])=>a);
  function fail(L){if(L.worker)L.worker.terminate();L.worker=null;for(const [,w] of L.waits)w({type:'lost'});L.waits.clear()}
  function call(L,msg){return new Promise(r=>{if(!L.worker){r({type:'lost'});return}const id=++job;L.waits.set(id,r);msg.job=id;L.worker.postMessage(msg)})}
  function pump(L){
    if(L.busy||!L.queue.length)return;const j=L.queue.shift();L.busy=j;
    run(L,j).then(j.resolve,j.reject).finally(()=>{L.busy=null;pump(L)});
  }
  async function run(L,j){
    const {key,getPixels,id,cfg}=j;
    if(await L.ready&&L.worker){
      let m=await call(L,{type:'render',key,style:id,cfg});
      if(m.type==='need'){const px=getPixels();m=await call(L,{type:'render',key,style:id,cfg,width:px.width,height:px.height,buffer:px.data.buffer.slice(0)})}
      if(m.type==='done')return {width:m.width,height:m.height,data:new Uint8ClampedArray(m.buffer),ms:m.ms,where:'worker'};
      if(m.type==='error')throw new Error(m.error);
    }
    let e=local.get(key);if(!e){e={img:getPixels(),cache:F.createCache()};local.set(key,e);while(local.size>3)local.delete(local.keys().next().value)}
    await new Promise(r=>setTimeout(r,0)); // let the UI paint the busy state first
    const t=performance.now(),r=F.renderImageData(e.img,id,cfg,{cache:e.cache});r.ms=Math.round(performance.now()-t);r.where='main';return r;
  }
  // opts: {lane:'view'|'bg', slot, group}
  function render(key,getPixels,id,cfg,opts){
    const o=opts||{},L=lanes[o.lane]||lanes.view;
    return new Promise((resolve,reject)=>{
      if(o.slot)L.queue=L.queue.filter(q=>{if(q.slot===o.slot){q.resolve(null);return false}return true});
      L.queue.push({key,getPixels,id,cfg:JSON.parse(JSON.stringify(cfg)),slot:o.slot,group:o.group,resolve,reject});pump(L);
    });
  }
  function cancel(group){for(const L of Object.values(lanes))L.queue=L.queue.filter(q=>{if(q.group===group){q.resolve(null);return false}return true})}
  function forget(key){local.delete(key);for(const L of Object.values(lanes))if(L.worker)L.worker.postMessage({type:'drop',key})}
  function pending(){return Object.values(lanes).reduce((n,L)=>n+L.queue.length+(L.busy?1:0),0)}
  return {render,forget,cancel,pending,ready};
})();

/* ---------------- helpers ---------------- */
const icon=n=>'<svg class="i"><use href="#i-'+n+'"/></svg>';
const entry=()=>S.images[S.active];
function msg(t){$('msg').textContent=t}
function busy(on,t){$('busy').classList.toggle('on',!!on);if(t)$('busyText').textContent=t}
function cfgFor(id){if(!S.settings[id])S.settings[id]=F.defaults(id);return S.settings[id]}
function scaled(img,limit){const s=limit?Math.min(1,limit/Math.max(img.naturalWidth,img.naturalHeight)):1;return [Math.max(1,Math.round(img.naturalWidth*s)),Math.max(1,Math.round(img.naturalHeight*s))]}
function sourceCanvas(img,limit){const [w,h]=scaled(img,limit),c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';x.drawImage(img,0,0,w,h);return c}
function pixelsOf(img,limit){return ()=>{const c=sourceCanvas(img,limit),d=c.getContext('2d').getImageData(0,0,c.width,c.height);return {width:c.width,height:c.height,data:d.data}}}
function toCanvas(r){const c=document.createElement('canvas');c.width=r.width;c.height=r.height;const x=c.getContext('2d'),d=x.createImageData(r.width,r.height);d.data.set(r.data);x.putImageData(d,0,0);return c}
function renderAt(en,id,cfg,limit,opts){const AU=window.T17AtelierUI;if(AU)cfg=AU.withScene(en,id,cfg);return Engine.render(en.id+'@'+limit,pixelsOf(en.img,limit),id,cfg,opts)} // Art Atelier styles also get the image's Semantic Scene
const previewLimit=()=>+$('quality').value;
const exportLimit=()=>+$('exportSize').value||MAX_EXPORT;
const base=n=>n.replace(/\.[^.]+$/,'');

/* ---------------- history (multi-step undo / redo of style + settings, see history.js) ---------------- */
// Art Atelier regions belong to the image: the active image's regions ride along so Ctrl+Z covers drawing them
function snapshot(){const en=entry();return JSON.stringify({style:S.style,cfg:cfgFor(S.style),ar:en?{id:en.id,regions:en.atelier&&en.atelier.regions||[]}:null})}
function restore(str){const o=JSON.parse(str);S.style=o.style;S.settings[o.style]=o.cfg;
  if(o.ar){const e=S.images.find(x=>x.id===o.ar.id);if(e)e.atelier=Object.assign(e.atelier||{},{regions:o.ar.regions||[]})}
  if(window.T17AtelierUI)window.T17AtelierUI.restored();refreshStyles();buildControls();if(S.mode==='gallery'||S.mode==='original')setMode('result');else render()}
const History=window.T17History.create({capture:snapshot,apply:restore,limit:200,onChange:()=>{updateUndo();markDirty()}});
// commit(label) is called just BEFORE a change; slider drags merge into one step.
function commit(label,cfg){History.commit(label,cfg)}
function curHist(){return S.app==='focus'?Focus.history:S.app==='scan'?ScanUI.history:S.app==='compose'?ComposeUI.history:S.app==='grade'?GradeUI.history:S.app==='pdf'?PdfUI.history:History}
function undo(){if(S.app==='grade'){GradeUI.undo();return}if(S.app==='pdf'){PdfUI.undo();return}if(S.app==='focus'){Focus.undo();return}if(S.app==='compose'){ComposeUI.undo();return}if(S.app==='scan'){ScanUI.undo();return}const l=History.undo();if(l)msg('Đã hoàn tác: '+l+' · còn '+History.list().past.length+' bước')}
function redo(){if(S.app==='grade'){GradeUI.redo();return}if(S.app==='pdf'){PdfUI.redo();return}if(S.app==='focus'){Focus.redo();return}if(S.app==='compose'){ComposeUI.redo();return}if(S.app==='scan'){ScanUI.redo();return}const l=History.redo();if(l)msg('Đã làm lại: '+l)}
function showHistory(anchor){const h=curHist();if(!h)return;window.T17History.popover(anchor&&anchor.getBoundingClientRect?anchor:$('bHist'),h,{title:S.app==='focus'?'Sketch Focus':S.app==='scan'?'Smart Scan':S.app==='compose'?'Ghép văn bản':S.app==='grade'?'Màu ảnh':S.app==='pdf'?'PDF':'Studio'})}
function updateUndo(){let h=History;try{h=curHist()}catch(e){}
  if(!h){$('bUndo').disabled=$('bRedo').disabled=true;return}
  const u=!h.canUndo,r=!h.canRedo;$('bUndo').disabled=u;$('bRedo').disabled=r;
  const K=window.T17Keys,key=(id,d)=>K&&K.label?K.label(id)||d:d,sc=S.app==='focus'||S.app==='scan'||S.app==='compose'||S.app==='grade'||S.app==='pdf'?S.app:'studio';
  $('bUndo').dataset.tip='Hoàn tác'+(h.undoLabel?': '+h.undoLabel:'')+' ('+key(sc+'.undo','Ctrl+Z')+')';$('bRedo').dataset.tip='Làm lại'+(h.redoLabel?': '+h.redoLabel:'')+' ('+key(sc+'.redo','Ctrl+Y')+')';
  if($('bHist'))$('bHist').dataset.tip='Lịch sử · '+h.list().past.length+' bước hoàn tác, '+h.list().future.length+' bước làm lại';
  document.querySelectorAll('.dd [data-act=undo]').forEach(b=>b.disabled=u);document.querySelectorAll('.dd [data-act=redo]').forEach(b=>b.disabled=r)}

/* ---------------- style browser & controls ---------------- */
const closedGroups=new Set();
function buildStyles(){
  const pane=$('paneStyles');pane.replaceChildren();
  for(const g of F.groups){
    const box=document.createElement('div');box.className='grp'+(closedGroups.has(g.id)?' closed':'');
    const hd=document.createElement('button');hd.innerHTML=icon('chev')+'<span></span>';hd.querySelector('span').textContent=g.label+' · '+g.styles.length;
    hd.onclick=()=>{box.classList.toggle('closed');closedGroups[box.classList.contains('closed')?'add':'delete'](g.id)};
    const grid=document.createElement('div');grid.className='sgrid';
    for(const id of g.styles){const b=document.createElement('button');b.className='st';b.dataset.style=id;b.title=F.info(id).bestFor;
      const pv=document.createElement('span');pv.className='pv ph';pv.innerHTML=icon('brush');const nm=document.createElement('span');nm.className='nm';nm.textContent=F.info(id).label;
      b.append(pv,nm);b.onclick=()=>selectStyle(id);grid.append(b)}
    box.append(hd,grid);pane.append(box);
  }
  refreshStyles();
}
function refreshStyles(){document.querySelectorAll('[data-style]').forEach(b=>b.classList.toggle('active',b.dataset.style===S.style));
  document.querySelectorAll('.card').forEach(c=>c.classList.toggle('active',c.dataset.id===S.style))}
function selectStyle(id){if(id===S.style&&S.mode!=='gallery')return;if(id!==S.style)commit('Đổi phong cách: '+F.info(id).label);S.style=id;refreshStyles();buildControls();if(S.mode==='gallery'||S.mode==='original')setMode('result');else render()}
function buildControls(){
  const inf=F.info(S.style),cfg=cfgFor(S.style),preset=F.defaults(S.style);
  $('bestFor').innerHTML='<b></b><span></span>';$('bestFor').querySelector('b').textContent=inf.label;$('bestFor').querySelector('span').textContent='Hợp với: '+inf.bestFor;
  const box=$('controls');box.replaceChildren();
  for(const key of inf.params){const p=F.params[key];if(!p)continue;
    const wrap=document.createElement('div');wrap.className='prm';const top=document.createElement('div');top.className='top';const lab=document.createElement('label');lab.textContent=p.label;const out=document.createElement('output');top.append(lab,out);
    let input;
    if(p.type==='select'){input=document.createElement('select');for(const [v,t] of p.options){const o=document.createElement('option');o.value=v;o.textContent=t;input.append(o)}input.value=cfg[key];out.textContent=''}
    else{input=document.createElement('input');input.type='range';input.min=0;input.max=100;input.value=Math.round(cfg[key]*100);out.textContent=input.value;
      input.ondblclick=()=>{commit(p.label+' về mặc định');cfg[key]=preset[key];input.value=Math.round(preset[key]*100);out.textContent=input.value;scheduleRender()}}
    input.id='p_'+key;lab.htmlFor=input.id;
    input.addEventListener('input',()=>{commit('Chỉnh '+p.label,{merge:'p:'+S.style+':'+key});cfg[key]=p.type==='select'?input.value:+input.value/100;if(p.type!=='select')out.textContent=input.value;scheduleRender()});
    wrap.append(top,input);box.append(wrap)}
  if(window.T17AtelierUI&&$("paneAtelier")&&!$("paneAtelier").hidden)window.T17AtelierUI.refresh();
}
function resetPreset(){commit('Khôi phục preset');S.settings[S.style]=F.defaults(S.style);buildControls();render();msg('Đã khôi phục preset của '+F.info(S.style).label)}
function reseed(){commit('Biến thể nét mới');const c=cfgFor(S.style);c.seed=1+Math.floor(Math.random()*98);render();msg('Biến thể nét mới')}
document.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tabs button').forEach(x=>x.classList.toggle('active',x===b));$('paneStyles').hidden=b.dataset.tab!=='styles';$('paneAdjust').hidden=b.dataset.tab!=='adjust';if($('paneSemantic'))$('paneSemantic').hidden=b.dataset.tab!=='semantic';if($('paneAtelier')){$('paneAtelier').hidden=b.dataset.tab!=='atelier';if(b.dataset.tab==='atelier'&&window.T17AtelierUI)window.T17AtelierUI.refresh()}});

/* style preview thumbnails rendered from the current photo */
async function renderStyleThumbs(){
  const tok=++S.thumbToken,en=entry();Engine.cancel('thumbs');
  document.querySelectorAll('.st .pv').forEach(pv=>{const n=document.createElement('span');n.className='pv ph';n.innerHTML=icon('brush');pv.replaceWith(n)});
  if(!en)return;
  for(const id of F.styles.map(s=>s[0])){
    if(tok!==S.thumbToken||entry()!==en)return;
    try{const r=await renderAt(en,id,cfgFor(id),THUMB,{lane:'bg',group:'thumbs'});if(tok!==S.thumbToken||!r)return;
      const c=toCanvas(r);c.className='pv';const old=document.querySelector('.st[data-style="'+id+'"] .pv');if(old)old.replaceWith(c)}catch(e){}
  }
}

/* ---------------- images & filmstrip ---------------- */
let seq=0;
function loadImage(file){return new Promise((resolve,reject)=>{const url=URL.createObjectURL(file),im=new Image();im.onload=()=>{resolve({name:file.name,img:im,id:'i'+(++seq),url,file})};im.onerror=()=>{URL.revokeObjectURL(url);reject(Error('Không đọc được: '+file.name))};im.src=url})}
async function addFiles(list){
  const proj=[...list].find(f=>/\.t17proj$/i.test(f.name||''));if(proj){openProjectFile(proj);return}
  if(S.app==='pdf'||[...list].some(f=>/\.pdf$/i.test(f.name||'')||f.type==='application/pdf')){setApp('pdf');await PdfUI.addFiles(list);return} // PDFs always open in PDF Studio
  const files=[...list].filter(f=>/^image\/(jpeg|png|webp)$/.test(f.type));if(!files.length){msg('Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP');return}
  let n=0,first=-1;for(const f of files){try{S.images.push(await loadImage(f));if(first<0)first=S.images.length-1;n++}catch(e){msg(e.message)}}
  if(first>=0){S.active=first;S.zoom='fit';buildFilm();if(S.mode==='original'||S.mode==='gallery')S.mode='result';updateModeButtons();render();renderStyleThumbs()}
  msg('Đã mở '+n+' ảnh · xử lý hoàn toàn trên máy');updateNeed();if(n)markDirty();
}
function buildFilm(){
  const film=$('film');film.querySelectorAll('.thumb').forEach(t=>t.remove());
  S.images.forEach((im,i)=>{const t=document.createElement('button');t.className='thumb'+(i===S.active?' active':'');t.dataset.i=i;t.style.backgroundImage='url("'+im.url+'")';t.title=im.name+' ('+im.img.naturalWidth+'×'+im.img.naturalHeight+')';
    const s=document.createElement('span');s.textContent=im.name;const x=document.createElement('button');x.className='x';x.title='Đóng ảnh';x.innerHTML=icon('close');
    x.onclick=e=>{e.stopPropagation();closeImage(i)};t.onclick=()=>activate(i);t.append(s,x);film.insertBefore(t,film.querySelector('.addthumb'))});
  $('filmhint').textContent=S.images.length?S.images.length+' ảnh':'Chưa có ảnh nào';
}
function activate(i){if(i<0||i>=S.images.length||i===S.active)return;S.active=i;S.zoom='fit';buildFilm();render();renderStyleThumbs()}
function closeImage(i){
  if(i==null)i=S.active;const im=S.images[i];if(!im)return;
  for(const k of [previewLimit(),THUMB,GALLERY,exportLimit()])Engine.forget(im.id+'@'+k);ScanUI.forget(im);ComposeUI.forget(im);GradeUI.forget(im);URL.revokeObjectURL(im.url);
  S.images.splice(i,1);if(S.active>=S.images.length)S.active=S.images.length-1;else if(i<S.active)S.active--;
  buildFilm();updateNeed();msg('Đã đóng '+im.name);markDirty();
  if(!S.images.length){S.result=S.original=null;showEmpty();renderStyleThumbs();if(!Proj.loading&&!PdfUI.hasContent)newProject();return}
  S.zoom='fit';render();renderStyleThumbs();
}
function closeAll(){while(S.images.length)closeImage(0)}
function updateNeed(){const has=S.images.length>0||S.app==='compose'&&typeof ComposeUI!=='undefined'&&ComposeUI.hasContent||S.app==='pdf'&&typeof PdfUI!=='undefined'&&PdfUI.hasContent;document.querySelectorAll('[data-need=image]').forEach(b=>b.disabled=!has)}

/* ---------------- viewport: zoom, pan, before/after ---------------- */
const view=$('view');
function showEmpty(){view.querySelectorAll('.wrap,.gallery,.tag,.split').forEach(e=>e.remove());$('empty').hidden=false;$('stSize').textContent='';$('stTime').textContent='';$('zoomv').textContent='–';$('stZoom').textContent=''}
let wrap=null,splitEl=null;
function mountCanvas(main,before){
  view.querySelectorAll('.wrap,.gallery,.tag,.split').forEach(e=>e.remove());$('empty').hidden=true;
  wrap=document.createElement('div');wrap.className='wrap';wrap.append(main);
  if(before){before.className='before';wrap.append(before);splitEl=document.createElement('div');splitEl.className='split';view.append(splitEl);
    const l=document.createElement('div');l.className='tag';l.textContent='Ảnh gốc';l.style.left='12px';const r=document.createElement('div');r.className='tag';r.textContent=F.info(S.style).label;r.style.right='12px';view.append(l,r);bindSplit()}
  else splitEl=null;
  view.append(wrap);layout();
}
function fitScale(){const c=wrap&&wrap.firstChild;if(!c)return 1;const vw=view.clientWidth-40,vh=view.clientHeight-40;return Math.min(vw/c.width,vh/c.height,1)}
function layout(){
  if(!wrap)return;const c=wrap.firstChild;
  if(S.zoom==='fit'){S.scale=fitScale();S.panX=(view.clientWidth-c.width*S.scale)/2;S.panY=(view.clientHeight-c.height*S.scale)/2}
  wrap.style.transform='translate('+S.panX+'px,'+S.panY+'px) scale('+S.scale+')';
  const pct=Math.round(S.scale*100)+'%';$('zoomv').textContent=pct;$('stZoom').textContent='Thu phóng '+pct;
  if(splitEl){const x=S.panX+c.width*S.scale*S.split;splitEl.style.left=x+'px';const b=wrap.querySelector('.before');if(b)b.style.clipPath='inset(0 '+((1-S.split)*100)+'% 0 0)'}
}
function zoomTo(scale,cx,cy){
  if(!wrap)return;const old=S.scale;scale=Math.max(.05,Math.min(16,scale));
  if(cx==null){cx=view.clientWidth/2;cy=view.clientHeight/2}
  S.panX=cx-(cx-S.panX)*scale/old;S.panY=cy-(cy-S.panY)*scale/old;S.scale=scale;S.zoom='manual';layout();
}
const STEPS=[.1,.17,.25,.33,.5,.67,.75,1,1.5,2,3,4,6,8];
function zoomStep(dir){const s=S.scale;const next=dir>0?STEPS.find(v=>v>s*1.01)||s*1.5:[...STEPS].reverse().find(v=>v<s*.99)||s/1.5;zoomTo(next)}
view.addEventListener('wheel',e=>{if(!wrap)return;e.preventDefault();const r=view.getBoundingClientRect();zoomTo(S.scale*Math.pow(1.0015,-e.deltaY),e.clientX-r.left,e.clientY-r.top)},{passive:false});
let drag=null,spaceDown=false;
view.addEventListener('pointerdown',e=>{
  if(!wrap||e.target.closest('.split')||e.target.closest('.gallery')||e.button!==0&&e.button!==1)return;
  const panning=S.tool==='hand'||spaceDown||e.button===1||S.scale>fitScale()*1.01;
  if(!panning)return;drag={x:e.clientX,y:e.clientY,px:S.panX,py:S.panY};view.classList.add('drag');view.setPointerCapture(e.pointerId);
});
view.addEventListener('pointermove',e=>{if(!drag)return;S.panX=drag.px+e.clientX-drag.x;S.panY=drag.py+e.clientY-drag.y;S.zoom='manual';layout()});
view.addEventListener('pointerup',()=>{drag=null;view.classList.remove('drag')});
function bindSplit(){splitEl.addEventListener('pointerdown',e=>{e.preventDefault();splitEl.setPointerCapture(e.pointerId);
  const mv=ev=>{const c=wrap.firstChild,r=view.getBoundingClientRect();S.split=Math.max(0,Math.min(1,(ev.clientX-r.left-S.panX)/(c.width*S.scale)));layout()};
  const up=()=>{splitEl.removeEventListener('pointermove',mv);splitEl.removeEventListener('pointerup',up)};splitEl.addEventListener('pointermove',mv);splitEl.addEventListener('pointerup',up)})}
new ResizeObserver(()=>layout()).observe(view);
function setTool(t){S.tool=S.tool===t?null:t;$('tHand').classList.toggle('active',S.tool==='hand');view.classList.toggle('hand',S.tool==='hand')}
view.addEventListener('dragover',e=>{e.preventDefault();view.classList.add('dragover')});
view.addEventListener('dragleave',()=>view.classList.remove('dragover'));
view.addEventListener('drop',e=>{e.preventDefault();view.classList.remove('dragover');addFiles(e.dataTransfer.files)});
$('drop').addEventListener('click',e=>{if(!e.target.closest('button'))$('files').click()});

/* ---------------- modes & rendering ---------------- */
function setMode(m){if(S.mode===m&&m!=='result')m='result';S.mode=m;updateModeButtons();render()}
function updateModeButtons(){document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('active',b.dataset.mode===S.mode))}
const slowMs={}; // last full preview time per style (decides the quick draft)
let timer=null;function scheduleRender(){clearTimeout(timer);timer=setTimeout(render,110)}
async function render(){
  const tok=++S.token,en=entry();
  if(S.app==='pdf'){$('empty').hidden=true;$('pdfStage').hidden=false;return}
  if(S.app==='grade'){$('gradeStage').hidden=!en;$('empty').hidden=!!en;$('stTime').textContent='';$('stSize').textContent=en?en.img.naturalWidth+' × '+en.img.naturalHeight+' px':'';GradeUI.setImage(en||null);return}
  if(S.app==='compose'){$('composeStage').hidden=false;$('empty').hidden=true;$('stTime').textContent='';$('stSize').textContent=en?'Ảnh nguồn: '+en.name:'';ComposeUI.setImage(en||null);return}
  if(S.app==='scan'){$('scanStage').hidden=!en;$('empty').hidden=!!en;if(!en){$('stSize').textContent='';$('stTime').textContent=''}$('stTime').textContent='';ScanUI.setImage(en||null);return}
  if(S.app==='focus'){$('focusStage').hidden=!en;if(!en){Focus.setImage(null);showEmpty();return}$('empty').hidden=true;$('stSize').textContent=en.img.naturalWidth+' × '+en.img.naturalHeight+' px';$('stTime').textContent='';$('stZoom').textContent='';Focus.setImage(en);return}
  if(!en){showEmpty();return}
  const limit=previewLimit(),keepView=S.zoom!=='fit'&&wrap&&wrap.firstChild&&wrap.dataset.key===en.id+'@'+limit;
  if(S.mode==='gallery')return renderGallery(tok,en);
  busy(true,'Đang dựng '+F.info(S.style).label+'…');
  try{
    const orig=sourceCanvas(en.img,limit);
    if(S.mode==='original'){S.result=null;mountCanvas(orig);$('stTime').textContent=''}
    else{
      // Art Atelier paintings take seconds: show a quick low-resolution draft first, then the full preview
      const AU=window.T17AtelierUI,DRAFT=560;
      if(AU&&AU.isArtist(S.style)&&S.zoom==='fit'&&S.mode==='result'&&limit>DRAFT&&(slowMs[S.style]||0)>1200){
        const d=await renderAt(en,S.style,cfgFor(S.style),DRAFT,{lane:'view',slot:'preview'});if(tok!==S.token)return;
        if(d){const [W,H]=scaled(en.img,limit),big=document.createElement('canvas');big.width=W;big.height=H;const x=big.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(toCanvas(d),0,0,W,H);mountCanvas(big);wrap.dataset.key='draft';layout();busy(true,'Bản nháp · đang vẽ chi tiết '+F.info(S.style).label+'…')}}
      let r=await renderAt(en,S.style,cfgFor(S.style),limit,{lane:'view',slot:'preview'});if(tok!==S.token||!r)return;
      if(r.ms!=null)slowMs[S.style]=r.ms;
      r=await semantic(en,r,limit);if(tok!==S.token)return;
      const c=toCanvas(r);S.result=c;
      if(S.mode==='split')mountCanvas(c,orig);else mountCanvas(c);
      $('stTime').textContent=r.ms+' ms'+(r.where==='worker'?' · luồng nền':'');
      msg(en.name+' · '+F.info(S.style).label);
    }
    wrap.dataset.key=en.id+'@'+limit;if(!keepView)S.zoom='fit';layout();
    if(window.T17SemanticUI)window.T17SemanticUI.attach(wrap,en);
    if(window.T17AtelierUI){window.T17AtelierUI.attach(wrap,en);if(!$('paneAtelier').hidden)window.T17AtelierUI.refresh()}
    $('stSize').textContent=en.img.naturalWidth+' × '+en.img.naturalHeight+' px (xem trước '+orig.width+' × '+orig.height+')';
  }catch(e){msg('Lỗi khi dựng: '+e.message)}
  finally{if(tok===S.token)busy(false)}
}
async function renderGallery(tok,en){
  Engine.cancel('gallery');
  view.querySelectorAll('.wrap,.gallery,.tag,.split').forEach(e=>e.remove());wrap=null;$('empty').hidden=true;
  const g=document.createElement('div');g.className='gallery';view.append(g);busy(true,'Đang dựng thư viện…');
  for(const grp of F.groups){const h=document.createElement('h3');h.textContent=grp.label;const grid=document.createElement('div');grid.className='ggrid';g.append(h,grid);
    for(const id of grp.styles){const card=document.createElement('div');card.className='card'+(id===S.style?' active':'');card.dataset.id=id;const ph=document.createElement('div');ph.className='ph';const cap=document.createElement('div');cap.textContent=F.info(id).label;card.append(ph,cap);card.onclick=()=>selectStyle(id);grid.append(card)}}
  for(const id of F.styles.map(s=>s[0])){
    if(tok!==S.token)return;
    try{const r=await renderAt(en,id,cfgFor(id),GALLERY,{lane:'bg',group:'gallery'});if(tok!==S.token||!r)return;const c=toCanvas(r);const ph=g.querySelector('.card[data-id="'+id+'"] .ph');if(ph)ph.replaceWith(c)}catch(e){}
  }
  if(tok===S.token){busy(false);msg(en.name+' · '+F.styles.length+' phong cách · bấm vào một ô để chọn')}
}

/* ---------------- Semantic Vision: region-aware post-process (face / text protection) ----------------
   No-op unless the image has an analysed scene with protected regions (Classic Only stays unchanged). */
async function semantic(en,r,limit){
  const UI=window.T17SemanticUI;if(!UI||!UI.needs(en))return r;
  if(window.T17AtelierUI&&window.T17AtelierUI.isArtist(S.style))return r; // Art Atelier uses the scene inside its own painting (no second pass)
  try{return await UI.postProcess(en,r,{style:S.style,cfg:cfgFor(S.style),limit,renderWith:c=>renderAt(en,S.style,c,limit,{lane:limit===previewLimit()?'view':'bg'}),original:()=>pixelsOf(en.img,limit)()})}
  catch(e){msg('Semantic: '+e.message);return r}
}

/* shortcut scopes, one per mode (shortcuts.js); the modes register their own commands */
const K=window.T17Keys;K.setStatus(msg);
const modalOn=()=>$('modal').classList.contains('on');
K.scope('studio',{label:'Studio',active:()=>S.app==='studio'});
K.scope('focus',{label:'Sketch Focus',active:()=>S.app==='focus'});
K.scope('scan',{label:'Smart Scan',active:()=>S.app==='scan'});
K.scope('compose',{label:'Ghép văn bản',active:()=>S.app==='compose'});
K.scope('grade',{label:'Màu ảnh',active:()=>S.app==='grade'});
K.scope('pdf',{label:'PDF',active:()=>S.app==='pdf'});
K.scope('dialog',{label:'Hộp thoại',exclusive:true,active:modalOn});
/* ---------------- Sketch Focus mode (select regions to draw, soften the rest) ---------------- */
const Focus=window.T17FocusUI.init({stage:$('focusStage'),panel:$('focusPanel'),setStatus:msg,studioRender:(key,px,id,cfg)=>Engine.render(key,px,id,cfg,{lane:'view'}),busy,onHistory:()=>{updateUndo();markDirty()},
  postProcess:(en,img,ctx)=>window.T17SemanticUI&&window.T17SemanticUI.needs(en)?window.T17SemanticUI.focusPost(en,img,ctx):img});
let Harvest={setActive(){}}; // Image Harvester (F3), created at start-up below
/* ---------------- Smart Scan mode (document / handwriting / sketch photo -> clean scan) ---------------- */
const ScanUI=window.T17ScanUI.init({stage:$('scanStage'),panel:$('scanPanel'),setStatus:msg,busy,onHistory:()=>{updateUndo();markDirty()},images:()=>S.images,
  setInfo:t=>{$('stSize').textContent=t},setZoom:s=>{const p=Math.round(s*100)+'%';$('stZoom').textContent='Thu phóng '+p}});
/* ---------------- Doc Compose mode (cut text / stamps / details from several photos onto one page, as layers) ---------------- */
var ComposeUI=window.T17ComposeUI.init({stage:$('composeStage'),panel:$('composePanel'),setStatus:msg,busy,onHistory:()=>{updateUndo();markDirty();updateNeed()},images:()=>S.images,addFiles,
  step:d=>activate(S.active+d),scanClean:en=>ScanUI.cleanCanvas(en),scanSig:en=>ScanUI.jobSig(en),setZoom:s=>{$('stZoom').textContent='Thu phóng '+Math.round(s*100)+'%'}});
/* ---------------- Photo Grade mode (film / camera colour, light, curves; the photo stays a photo) ---------------- */
var GradeUI=window.T17GradeUI.init({stage:$('gradeStage'),panel:$('gradePanel'),setStatus:msg,busy,images:()=>S.images,addFiles,modal,closeModal:()=>ACT.closeModal(),
  onHistory:same=>{updateUndo();if(!same)markDirty()},setTime:ms=>{$('stTime').textContent=ms+' ms'},setZoom:s=>{$('stZoom').textContent='Thu phóng '+Math.round(s*100)+'%'}});
/* ---------------- PDF Studio mode (open, merge, split, reorder, sign, number, search, OCR and export PDF files) ---------------- */
var PdfUI=window.T17PdfUI.init({stage:$('pdfStage'),panel:$('pdfPanel'),setStatus:msg,busy,onHistory:()=>{updateUndo();markDirty();updateNeed()},onContent:()=>updateNeed(),images:()=>S.images,ocr:(c,k)=>ScanUI.ocrCanvas(c,k),
  setInfo:t=>{$('stSize').textContent=t},setZoom:s=>{$('stZoom').textContent='Thu phóng '+Math.round(s*100)+'%'},toApp:async(m,files)=>{setApp(m);await addFiles(files)}});
const APPS={studio:'Studio · chọn phong cách cho cả ảnh',focus:'Sketch Focus · vẽ khung chọn vùng muốn giữ nét vẽ, phần còn lại sẽ mờ đi',harvest:'',scan:'Smart Scan · tự tìm mép giấy, nắn phẳng, khử bóng, làm rõ chữ · chọn chế độ ở bảng bên phải',compose:'Ghép văn bản · gắp chữ, con dấu, chi tiết từ nhiều ảnh lên một trang thành các layer',grade:'Màu ảnh · chọn màu film hoặc máy ảnh ở bảng bên phải, rồi kéo các thanh để chỉnh thêm',pdf:'PDF · mở, gộp, sắp xếp, tách, ký, đánh số, tìm chữ và OCR tệp PDF'};
function setApp(m){
  if(!(m in APPS))m='studio';if(S.app===m)return;S.app=m;document.body.classList.toggle('focus',m==='focus');document.body.classList.toggle('harvest',m==='harvest');document.body.classList.toggle('scan',m==='scan');document.body.classList.toggle('compose',m==='compose');document.body.classList.toggle('grade',m==='grade');document.body.classList.toggle('pdf',m==='pdf');
  document.querySelectorAll('[data-app]').forEach(b=>b.classList.toggle('active',b.dataset.app===m));
  document.querySelectorAll('.menu.open').forEach(x=>x.classList.remove('open'));
  Focus.setActive(m==='focus');Harvest.setActive(m==='harvest');ScanUI.setActive(m==='scan');ComposeUI.setActive(m==='compose');GradeUI.setActive(m==='grade');if(m!=='grade')$('gradeStage').hidden=true;PdfUI.setActive(m==='pdf');if(m!=='pdf')$('pdfStage').hidden=true;$('bExportT').textContent=m==='pdf'?'Xuất PDF':'Xuất ảnh';if(m!=='scan')$('scanStage').hidden=true;if(m!=='compose')$('composeStage').hidden=true;updateNeed();
  updateUndo();if(m==='harvest')return;
  if(m==='studio'){$('focusStage').hidden=true;S.zoom='fit';render();renderStyleThumbs()}else{view.querySelectorAll('.wrap,.gallery,.tag,.split').forEach(e=>e.remove());wrap=null;busy(false);render()}
  msg(APPS[m]);
}
function focusOriginal(){$('bFocusOrig').classList.toggle('active',Focus.toggleOriginal())}

/* ---------------- export ---------------- */
function download(canvas,name,fmt){return new Promise(res=>canvas.toBlob(b=>{const a=document.createElement('a'),url=URL.createObjectURL(b);a.href=url;a.download=name+'.'+(fmt==='jpeg'?'jpg':fmt);document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);res()},'image/'+fmt,fmt==='jpeg'?.93:.95))}
async function exportOne(){
  if(S.app==='pdf')return PdfUI.exportNow();
  if(S.app==='compose'){ComposeUI.exportImage($('format').value);return}
  const en=entry();if(!en){msg('Hãy mở ảnh trước');return}
  const fmt=$('format').value;if(S.app==='grade'){await GradeUI.exportImage(fmt);return}if(S.app==='scan'){ScanUI.exportCurrent();return}if(S.app==='focus'){Focus.exportImage(fmt);return}$('bExport').disabled=true;
  try{
    if(S.mode==='original'){await download(sourceCanvas(en.img,0),base(en.name)+'_original',fmt);return}
    const [w,h]=scaled(en.img,exportLimit());busy(true,'Đang xuất '+w+' × '+h+'…');msg('Đang dựng bản xuất độ phân giải cao…');
    const r=await semantic(en,await renderAt(en,S.style,cfgFor(S.style),exportLimit(),{lane:'bg'}),exportLimit());await download(toCanvas(r),base(en.name)+'_'+S.style,fmt);
    Engine.forget(en.id+'@'+exportLimit());msg('Đã xuất '+r.width+' × '+r.height+' px ('+(r.ms/1000).toFixed(1)+' giây)');
  }catch(e){msg('Lỗi khi xuất: '+e.message)}finally{busy(false);$('bExport').disabled=false;updateNeed()}
}
async function exportAll(){
  if(S.app==='grade'){await GradeUI.exportAll($('format').value);return}
  if(!S.images.length||S.app==='focus')return;const fmt=$('format').value;
  try{for(let i=0;i<S.images.length;i++){const en=S.images[i];busy(true,'Đang xuất '+(i+1)+'/'+S.images.length+'…');
      const r=await semantic(en,await renderAt(en,S.style,cfgFor(S.style),exportLimit(),{lane:'bg'}),exportLimit());await download(toCanvas(r),base(en.name)+'_'+S.style,fmt);Engine.forget(en.id+'@'+exportLimit())}
    msg('Đã xuất '+S.images.length+' ảnh. Trình duyệt có thể hỏi quyền tải nhiều tệp.')}
  catch(e){msg('Lỗi khi xuất: '+e.message)}finally{busy(false)}
}

/* ---------------- dialogs ---------------- */
/* Keep the whole window pinned: nothing may scroll the page itself, or the menu bar and toolbar slide out of view (v0.3 bug). */
function restoreLayout(){
  const se=document.scrollingElement||document.documentElement;
  for(const el of [se,document.documentElement,document.body,$('app')]){if(el&&(el.scrollTop||el.scrollLeft)){el.scrollTop=0;el.scrollLeft=0}}
  if(window.scrollX||window.scrollY)window.scrollTo(0,0);
  document.querySelectorAll('.menu.open').forEach(x=>x.classList.remove('open'));
}
window.addEventListener('scroll',restoreLayout,{passive:true});$('app').addEventListener('scroll',restoreLayout,{passive:true});
window.addEventListener('resize',restoreLayout);
function modal(html){$('modalBody').innerHTML=html;$('modal').classList.add('on')}
function help(){window.T17Keys.showSheet()}
function about(){modal('<h2>T17 Sketch Studio '+F.version+'</h2><p>Công cụ chuyển ảnh thành tranh vẽ bằng thuật toán xử lý ảnh cổ điển: làm mượt giữ biên, phân cấp nét, nét theo hướng hình khối, mô phỏng giấy và màu nước. Ứng dụng chạy hoàn toàn offline và không tải ảnh lên mạng. Bộ lọc là thuật toán cổ điển; Semantic Vision (tùy chọn, gỡ được) dùng model nhận diện khuôn mặt / chữ chạy cục bộ để bảo vệ các vùng đó khi dựng.</p><p><b>Smart Scan</b> (F4, lõi '+(window.T17Scan?window.T17Scan.VERSION:'')+'): biến ảnh chụp tài liệu, vở viết tay, sổ tay, bản vẽ thành bản scan: tự tìm mép giấy, nắn phối cảnh, khử bóng và nếp gấp, làm rõ nét, xóa nền ô ly / kẻ ngang / chấm, OCR offline và PDF tìm kiếm được. Thuật toán xử lý ảnh cổ điển viết bằng JavaScript, chạy trên máy.</p><p><b>Ghép văn bản</b> (F5, lõi '+(window.T17Compose?window.T17Compose.VERSION:'')+'): gắp chữ, con dấu, chữ ký, chi tiết hình từ nhiều ảnh lên một trang thành các layer: 16 chế độ hòa trộn như Photoshop (Multiply, Overlay…), Hue / Saturation / RGB, tô lại màu mực, xóa màu nền thành trong suốt (mặc định nền trắng).</p><p><b>Màu ảnh</b> (F6, lõi '+(window.T17Grade?window.T17Grade.VERSION:'')+'): chỉnh ánh sáng, màu, đường cong và áp '+(window.T17GradeLooks?window.T17GradeLooks.looks.length:'')+' màu film / máy ảnh; ảnh vẫn là ảnh. Màu film là mô phỏng tinh chỉnh bằng mắt, không phải thông số hay sản phẩm của các hãng được nhắc tên.</p><p><b>PDF</b> (F7): mở, gộp, sắp xếp, xoay, tách PDF; viết chữ, ký, tô sáng, che thông tin, đánh số trang, dấu chìm; tìm chữ, OCR, nén, đặt mật khẩu. Dùng PDF.js (Apache-2.0), pdf-lib và fontkit (MIT), phông Arimo và Tinos (OFL).</p><p>'+F.styles.length+' phong cách trong '+F.groups.length+' nhóm chất liệu. Kết quả là diễn giải lại hình và sáng tối của chính bức ảnh, nên chất lượng phụ thuộc vào ảnh gốc.</p>')}

/* ---------------- project files (.t17proj): save the work itself, export stays separate ----------------
   Ctrl+S saves (asks for a name the first time), Ctrl+Shift+S saves under a new name, Ctrl+Shift+O opens.
   A project holds the original photos (unchanged), Studio style + settings, Sketch Focus layers and masks,
   Semantic Vision regions, Smart Scan settings and OCR text, and every editor's undo history (project.js). */
const PH=window.T17ProjectHost||null,PJ=window.T17Project;
const Proj={path:null,name:'Chưa đặt tên',rev:0,dirty:false,loading:false,saving:false,savedAt:0};
const hasContent=()=>!!(S.images.length||PdfUI.hasContent||ComposeUI.hasContent);
function markDirty(){if(Proj.loading)return;Proj.rev++;if(Proj.dirty)return;if(!Proj.path&&!hasContent())return;Proj.dirty=true;projTitle()}
function setClean(){Proj.dirty=false;projTitle();Auto.clear()}
function projTitle(){const n=(Proj.dirty?'● ':'')+Proj.name;document.title=n+' — T17 Sketch Studio';const e=$('projName');if(e){e.textContent=n;e.classList.toggle('dirty',Proj.dirty);
  e.title=(Proj.path?Proj.path:'Dự án chưa lưu')+(Proj.dirty?' · có thay đổi chưa lưu (Ctrl+S để lưu)':Proj.savedAt?' · đã lưu lúc '+new Date(Proj.savedAt).toLocaleTimeString('vi-VN'):'')}
  if(PH)PH.setDirty(Proj.dirty)}
function newProject(){Proj.path=null;Proj.name='Chưa đặt tên';Proj.savedAt=0;setClean()}
// skip(en): the caller already holds this photo's bytes (autosave), so they are not read again
async function collectProject(skip){
  const SUI=window.T17SemanticUI,images=[],list=[];
  for(const en of S.images){const blob=en.file||await (await fetch(en.url)).blob();images.push({id:en.id,size:blob.size,name:en.name,type:blob.type||'image/png',data:skip&&skip({id:en.id,size:blob.size})?null:new Uint8Array(await blob.arrayBuffer())});
    list.push({name:en.name,type:blob.type||'image/png',width:en.img.naturalWidth,height:en.img.naturalHeight,key:en.key||null,scene:en.scene?JSON.parse(JSON.stringify(en.scene)):null,scan:ScanUI.serializePage(en),grade:GradeUI.serializePage(en),atelier:en.atelier&&en.atelier.regions&&en.atelier.regions.length?{regions:JSON.parse(JSON.stringify(en.atelier.regions))}:null})}
  const pdf=PdfUI.serialize();
  return {files:pdf?pdf.files:[],state:{pdf:pdf&&pdf.state,app:APP_VERSION,name:Proj.name,mode:S.app==='harvest'?'studio':S.app,compose:await ComposeUI.serialize(),active:S.active,view:S.mode,images:list,
    studio:{style:S.style,settings:S.settings,history:History.serialize()},focus:Focus.serialize(),
    semantic:SUI&&SUI.state&&SUI.state.protect?{protect:Object.assign({},SUI.state.protect)}:null},images};
}
const APP_VERSION=(document.querySelector('.brand small')||{}).textContent||'';
async function saveProject(saveAs){
  if(Proj.saving)return false;if(!S.images.length&&!ComposeUI.hasContent&&!PdfUI.hasContent){msg('Chưa có ảnh nào để lưu · mở ảnh trước');return false}
  Proj.saving=true;busy(true,'Đang lưu dự án…');
  try{
    const {state,images,files}=await collectProject(),bytes=PJ.pack(state,images,files),name=Proj.path?Proj.name:S.images.length?base(S.images[0].name):PdfUI.hasContent?PdfUI.state.exp.name||'tai-lieu-pdf':'ghep-van-ban';
    if(PH){const r=await PH.save({bytes,path:Proj.path,name,saveAs:!!saveAs});if(!r.ok)throw new Error(r.error);if(!r.value){msg('Đã hủy lưu');return false}
      Proj.path=r.value.path;Proj.name=r.value.name}
    else{const a=document.createElement('a'),url=URL.createObjectURL(new Blob([bytes],{type:'application/zip'}));a.href=url;a.download=(saveAs||!Proj.name||Proj.name==='Chưa đặt tên'?name:Proj.name)+'.'+PJ.EXT;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);Proj.name=a.download.replace(/\.t17proj$/,'')}
    Proj.savedAt=Date.now();setClean();msg('Đã lưu kết quả: '+(Proj.path||Proj.name+'.'+PJ.EXT)+' · '+(bytes.length/1048576).toFixed(1)+' MB · lúc '+new Date().toLocaleTimeString('vi-VN'));return true;
  }catch(e){msg('Lưu dự án lỗi: '+e.message);return false}
  finally{Proj.saving=false;busy(false)}
}
// true when it is fine to replace the current work (saved, or the user chose)
async function confirmDiscard(what){
  if(!Proj.dirty||!S.images.length&&!PdfUI.hasContent)return true;
  let r;if(PH){const a=await PH.ask({message:'Lưu kết quả hiện tại trước khi '+what+'?',detail:'Dự án "'+Proj.name+'" có thay đổi chưa lưu.'});r=a.ok?a.value:2}
  else r=window.confirm('Dự án "'+Proj.name+'" có thay đổi chưa lưu. Bỏ các thay đổi và '+what+'?')?1:2;
  if(r===0)return await saveProject(false);return r===1;
}
async function openProject(path){
  if(!await confirmDiscard('mở dự án khác'))return;
  if(!PH){$('projFile').click();return}
  const r=await PH.open({path:path||null});if(!r.ok){msg('Mở dự án lỗi: '+r.error);return}if(!r.value)return;
  await loadProject(r.value.bytes,r.value.path,r.value.name);
}
async function openProjectFile(file){if(!await confirmDiscard('mở dự án khác'))return;await loadProject(await file.arrayBuffer(),null,PJ.baseName(file.name))}
async function loadProject(bytes,path,name){
  let pk;try{pk=PJ.unpack(new Uint8Array(bytes))}catch(e){msg('Không mở được dự án: '+e.message);return false}
  return loadUnpacked(pk,path,name);
}
async function loadUnpacked(pk,path,name){
  const st=pk.state,SUI=window.T17SemanticUI,SC=window.T17Semantic;Proj.loading=true;busy(true,'Đang mở dự án…');
  try{
    closeAll();
    for(const im of pk.images){const f=new File([im.data],im.name,{type:im.type||'image/png'}),en=await loadImage(f);
      if(im.key)en.key=im.key;if(im.scene&&SC){try{en.scene=SC.sanitize(im.scene)}catch(e){en.scene=null}en.sceneTried=true}
      if(im.scan)ScanUI.loadPage(en,im.scan);if(im.grade)GradeUI.loadPage(en,im.grade);if(im.atelier&&Array.isArray(im.atelier.regions)&&window.T17Atelier)en.atelier={regions:window.T17Atelier.sanitizeRegions(im.atelier.regions)};S.images.push(en)}
    if(st.studio){if(st.studio.settings&&typeof st.studio.settings==='object')S.settings=st.studio.settings;if(st.studio.style&&F.styles.some(x=>x[0]===st.studio.style))S.style=st.studio.style;History.load(st.studio.history)}
    if(st.semantic&&st.semantic.protect&&SUI&&SUI.state)Object.assign(SUI.state.protect,st.semantic.protect);
    if(st.focus)Focus.load(st.focus);
    await ComposeUI.load(st.compose||null);await PdfUI.load(st.pdf||null,pk.file);
    S.active=Math.max(0,Math.min(S.images.length-1,st.active|0));S.mode=['result','split','original','gallery'].includes(st.view)?st.view:'result';S.zoom='fit';
    Proj.path=path||null;Proj.name=name||st.name||'Dự án';Proj.savedAt=Date.parse(st.savedAt)||0;
    buildFilm();updateNeed();updateModeButtons();refreshStyles();buildControls();
    const m=['studio','focus','scan','compose','grade','pdf'].includes(st.mode)?st.mode:'studio';if(S.app!==m)setApp(m);else{render();if(m==='studio')renderStyleThumbs()}
    if(SUI&&SUI.renderPanel)try{SUI.renderPanel()}catch(e){}
    updateUndo();msg('Đã mở dự án "'+Proj.name+'" · '+S.images.length+' ảnh'+(PdfUI.hasContent?', '+PdfUI.doc.pages.length+' trang PDF':'')+(path?' · '+path:''));return true;
  }catch(e){msg('Mở dự án lỗi: '+e.message);return false}
  finally{Proj.loading=false;setClean();busy(false)}
}
/* ---------------- autosave and crash recovery (desktop) ----------------
   While there are unsaved changes the state goes to a recovery folder (electron/recovery.cjs): soon after the user
   pauses, at least once a minute while they keep working. Photos and PDFs are written once, then only the state.
   It never touches the user's .t17proj; saving, discarding or closing normally removes it. */
const Auto=(()=>{
  const TICK=3000,PAUSE=4000,MIN_GAP=15000,MAX_GAP=60000;
  let stored=new Set(),rev=0,seen=0,changedAt=0,last=0,cost=0,running=false,any=false,warned=false;
  const nameOf=(logical,size)=>size+'-'+logical.replace(/[^\w.-]+/g,'_').slice(-90);
  async function save(){
    if(!PH||running)return false;running=true;const at=Proj.rev,t=performance.now();
    try{
      const imgName=im=>nameOf('img'+im.id,im.size),{state,images,files}=await collectProject(im=>stored.has(imgName(im)));
      const map={},list=[];const add=(logical,name,data)=>{map[logical]=name;if(data&&!stored.has(name))list.push({name,data})};
      const paths=images.map((im,i)=>{const p='images/'+i;add(p,imgName(im),im.data);return p});
      for(const f of files)add(f.name,nameOf(f.name,f.data.byteLength||f.data.length),f.data);
      const doc=Object.assign({format:PJ.FORMAT,version:PJ.VERSION,savedAt:new Date().toISOString()},state,{images:state.images.map((x,i)=>Object.assign({},x,{file:paths[i]})),recovery:{path:Proj.path,files:map}});
      if(!Proj.dirty)return false; // saved or discarded meanwhile
      const keep=Object.values(map),r=await PH.autosave({doc:JSON.stringify(doc),files:list,keep});if(!r.ok)throw new Error(r.error);
      if(r.value.missing.length){for(const n of r.value.missing)stored.delete(n);return false}
      stored=new Set(keep);any=true;rev=at;warned=false;return true;
    }catch(e){if(!warned)msg('Tự lưu dự phòng chưa được: '+e.message+' · hãy bấm Ctrl+S để lưu');warned=true;return false}
    finally{last=Date.now();cost=performance.now()-t;running=false}
  }
  function tick(){
    if(!Proj.dirty||Proj.loading||Proj.saving||running||!hasContent()||$('busy').classList.contains('on'))return;
    const now=Date.now();if(Proj.rev!==seen){seen=Proj.rev;changedAt=now}
    if(Proj.rev===rev)return;const gap=Math.max(MIN_GAP,cost*20); // big projects: at most 5% of the time
    if(now-last>=gap&&(now-changedAt>=PAUSE||now-last>=Math.max(MAX_GAP,gap)))save();
  }
  function clear(){rev=Proj.rev;stored=new Set();if(PH&&(any||running))PH.autosaveClear();any=false}
  async function restore(x){
    const r=await PH.recoveryLoad(x.id);if(!r.ok){msg('Không khôi phục được: '+r.error);return false}
    let pk;try{const doc=JSON.parse(r.value.doc),by=new Map(r.value.files.map(f=>[f.name,f.data])),map=doc.recovery&&doc.recovery.files||{},file=n=>by.get(map[n]);
      pk={state:doc,file,images:doc.images.map(im=>{const data=file(im.file);if(!data)throw new Error('thiếu ảnh '+im.name);return Object.assign({},im,{data})})}}
    catch(e){msg('Không khôi phục được: '+e.message);return false}
    if(!await loadUnpacked(pk,x.path,x.name))return false;
    markDirty();if(await save())await PH.recoveryDrop(x.id); // the old copy goes only once the new one is on disk
    msg('Đã khôi phục công việc chưa lưu · bấm Ctrl+S để lưu lại');return true;
  }
  async function offer(){
    if(!PH)return;const r=await PH.recoveryList(),list=r.ok?r.value:[];if(!list.length)return;
    modal('<h2>Khôi phục công việc chưa lưu?</h2><p>Lần trước ứng dụng bị tắt đột ngột. Bản tự lưu gần nhất vẫn còn:</p><div class="recovs">'+list.map((x,i)=>'<div class="recov"><div><b></b><small></small></div><button type="button" class="btn-primary" data-rec="'+i+'">Khôi phục</button><button type="button" class="btn" data-recdrop="'+i+'">Bỏ</button></div>').join('')+'</div><p class="hint">Đóng hộp này nếu muốn quyết định sau: ứng dụng sẽ hỏi lại ở lần mở tới.</p>');
    document.querySelectorAll('.recov').forEach((row,i)=>{const x=list[i],n=x.images.length;
      row.querySelector('b').textContent=x.name&&x.name!=='Chưa đặt tên'?x.name:x.images[0]||'Chưa đặt tên';
      row.querySelector('small').textContent=[new Date(x.time).toLocaleString('vi-VN'),n?n+' ảnh':'',x.pages?x.pages+' trang PDF':''].filter(Boolean).join(' · ');
      row.querySelector('[data-rec]').onclick=async()=>{ACT.closeModal();if(await confirmDiscard('khôi phục'))await restore(x)};
      row.querySelector('[data-recdrop]').onclick=async()=>{await PH.recoveryDrop(x.id);row.remove();if(!document.querySelector('.recov'))ACT.closeModal()}});
  }
  if(PH)setInterval(tick,TICK);
  return {save,clear,offer,restore};
})();
function recentProjects(){
  if(!PH){modal('<h2>Dự án gần đây</h2><p>Danh sách dự án gần đây chỉ có trong bản desktop. Dùng "Mở dự án…" để chọn tệp .t17proj.</p>');return}
  PH.recent().then(r=>{const list=r.ok?r.value:[];
    modal('<h2>Dự án gần đây</h2>'+(list.length?'<div class="recent">'+list.map((x,i)=>'<button type="button" data-recent="'+i+'"'+(x.exists?'':' disabled')+'><b></b><small></small></button>').join('')+'</div><p class="hint">Dự án mặc định được lưu ở Documents\\T17 Sketch Studio\\Projects.</p>':'<p>Chưa có dự án nào. Bấm Ctrl+S để lưu kết quả đang làm.</p>'));
    document.querySelectorAll('[data-recent]').forEach(b=>{const x=list[+b.dataset.recent];b.querySelector('b').textContent=x.name+(x.exists?'':' (không còn tệp)');b.querySelector('small').textContent=x.path+' · '+new Date(x.time).toLocaleString('vi-VN');
      b.onclick=()=>{ACT.closeModal();openProject(x.path)}})});
}
if(PH)PH.onEvent(ev=>{if(ev&&ev.type==='saveAndClose')saveProject(false).then(ok=>{if(ok)PH.closeNow()})});
window.addEventListener('beforeunload',e=>{if(!PH&&Proj.dirty&&S.images.length){e.preventDefault();e.returnValue=''}});

/* ---------------- actions, menus, keyboard ---------------- */
const ACT={save:()=>saveProject(false),saveAs:()=>saveProject(true),openProject:()=>openProject(),recent:recentProjects,open:()=>S.app==='pdf'?PdfUI.openDialog():$('files').click(),close:()=>S.app==='pdf'?PdfUI.clearAll():closeImage(),closeAll:()=>S.app==='pdf'?PdfUI.clearAll():closeAll(),export:exportOne,batch:exportAll,scanAll:()=>ScanUI.exportAll(),gradeAll:exportAll,undo,redo,history:()=>showHistory($('bHist')),reset:resetPreset,reseed,
  fit:()=>{S.zoom='fit';layout()},actual:()=>zoomTo(1),zoomIn:()=>zoomStep(1),zoomOut:()=>zoomStep(-1),
  focusOriginal,restoreLayout:()=>{restoreLayout();ACT.closeModal();msg('Đã khôi phục giao diện')},prev:()=>activate(S.active-1),next:()=>activate(S.active+1),help,about,shortcuts:()=>window.T17Keys.openEditor(),paste:()=>pasteImages(),copy:()=>copyResult(),fullscreen:()=>fullscreen(),panels:()=>togglePanels(),closeModal:()=>{window.T17Keys.closeSheet();$('modal').classList.remove('on')}};
document.addEventListener('click',e=>{
  const m=e.target.closest('.menu');document.querySelectorAll('.menu.open').forEach(x=>{if(x!==m)x.classList.remove('open')});
  if(m&&e.target.closest('.menu>button')){if(m.dataset.hoverOpen)delete m.dataset.hoverOpen;else m.classList.toggle('open');return}
  const b=e.target.closest('[data-act]');if(!b||b.disabled)return;
  if(m)m.classList.remove('open');
  const a=b.dataset.act;if(a.startsWith('app:'))setApp(a.slice(4));else if(a.startsWith('mode:')&&S.app==='focus'){if(a==='mode:original')focusOriginal();else{setApp('studio');setMode(a.slice(5))}}else if(a.startsWith('mode:'))setMode(a.slice(5));else if(a.startsWith('tool:'))setTool(a.slice(5));else if(ACT[a])ACT[a]();
});
document.querySelectorAll('.menu').forEach(m=>m.addEventListener('mouseenter',()=>{if(document.querySelector('.menu.open')&&!m.classList.contains('open')){document.querySelectorAll('.menu.open').forEach(x=>x.classList.remove('open'));m.classList.add('open');m.dataset.hoverOpen='1'}}));
document.querySelectorAll('.menu').forEach(m=>m.addEventListener('mouseleave',()=>{delete m.dataset.hoverOpen}));
$('modal').addEventListener('click',e=>{if(e.target===$('modal'))ACT.closeModal()});
$('files').onchange=e=>{addFiles(e.target.files);e.target.value=''};
$('projFile').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)f.arrayBuffer().then(b=>loadProject(b,null,PJ.baseName(f.name)))};
$('quality').onchange=()=>{S.zoom='fit';render();};
/* ---------------- keyboard shortcuts (central registry: shortcuts.js) ----------------
   Photoshop habits where they fit. Each mode owns a scope; a key may mean different things in
   different modes but never two things at once (tests/shortcuts.test.cjs checks every binding). */
const inStudio=()=>S.app==='studio',hasImg=()=>!!entry(),hasWork=()=>hasImg()||S.app==='compose'&&ComposeUI.hasContent||S.app==='pdf'&&PdfUI.hasContent;
function closeMenus(){document.querySelectorAll('.menu.open').forEach(x=>x.classList.remove('open'))}
function togglePanels(){const on=document.body.classList.toggle('nopanels');requestAnimationFrame(()=>{layout()});msg(on?'Đã ẩn bảng bên (Tab để hiện lại)':'Đã hiện bảng bên')}
function fullscreen(){const d=document;if(d.fullscreenElement)d.exitFullscreen().catch(()=>{});else d.documentElement.requestFullscreen().catch(()=>msg('Không bật được toàn màn hình'))}
function stepStyle(d){const ids=F.styles.map(x=>x[0]),i=ids.indexOf(S.style);selectStyle(ids[(i+d+ids.length)%ids.length]);msg('Phong cách: '+F.info(S.style).label+' ('+(ids.indexOf(S.style)+1)+'/'+ids.length+')')}
function closeOthers(i){const keep=S.images[i];if(!keep)return;for(let j=S.images.length-1;j>=0;j--)if(S.images[j]!==keep)closeImage(j)}
async function copyResult(){
  const c=S.app==='studio'&&S.mode!=='gallery'?(S.mode==='original'?sourceCanvas(entry().img,previewLimit()):S.result):null;
  if(!c){msg(S.app==='focus'?'Trong Sketch Focus, dùng Xuất ảnh (Ctrl+E)':'Chưa có kết quả để sao chép');return}
  try{const blob=await new Promise(r=>c.toBlob(r,'image/png'));await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);msg('Đã sao chép ảnh '+c.width+' × '+c.height+' vào bộ nhớ tạm')}
  catch(e){msg('Không sao chép được ảnh: '+e.message)}
}
async function pasteImages(){
  try{const items=await navigator.clipboard.read(),files=[];let n=0;
    for(const it of items){const t=it.types.find(x=>/^image\/(png|jpeg|webp)$/.test(x));if(t){const b=await it.getType(t);files.push(new File([b],'clipboard-'+(++n)+'.'+(t.split('/')[1]==='jpeg'?'jpg':t.split('/')[1]),{type:t}))}}
    if(files.length)addFiles(files);else msg('Bộ nhớ tạm không có ảnh')}
  catch(e){msg('Nhấn Ctrl+V để dán ảnh từ bộ nhớ tạm')}
}
// Ctrl+V: the browser delivers clipboard images through the paste event (no permission prompt).
document.addEventListener('paste',e=>{if(S.app==='harvest'||K.fieldKind(e.target)==='text')return;
  const files=[...(e.clipboardData&&e.clipboardData.files||[])].filter(f=>/^image\/(jpeg|png|webp)$/.test(f.type));
  if(files.length){e.preventDefault();addFiles(files.map((f,i)=>new File([f],f.name&&f.name!=='image.png'?f.name:'clipboard-'+(i+1)+'.'+(f.type.split('/')[1]==='jpeg'?'jpg':f.type.split('/')[1]),{type:f.type})))}});
const G1='Tệp',G2='Chỉnh sửa',G3='Xem',G4='Chế độ & giao diện',G5='Công cụ';
K.registerAll([
  // global
  {id:'app.studio',label:'Chế độ Studio',group:G4,keys:['F1'],input:true,act:'app:studio',run:()=>setApp('studio')},
  {id:'app.focus',label:'Chế độ Sketch Focus',group:G4,keys:['F2'],input:true,act:'app:focus',run:()=>setApp('focus')},
  {id:'app.harvest',label:'Image Harvester',group:G4,keys:['F3'],input:true,act:'app:harvest',run:()=>setApp('harvest')},
  {id:'app.scan',label:'Chế độ Smart Scan (scan tài liệu)',group:G4,keys:['F4'],input:true,act:'app:scan',run:()=>setApp('scan')},
  {id:'app.compose',label:'Chế độ Ghép văn bản (gắp vùng từ nhiều ảnh)',group:G4,keys:['F5'],input:true,act:'app:compose',run:()=>setApp('compose')},
  {id:'app.grade',label:'Chế độ Màu ảnh (màu film, máy cơ, chỉnh sáng)',group:G4,keys:['F6'],input:true,act:'app:grade',run:()=>setApp('grade')},
  {id:'app.pdf',label:'Chế độ PDF (gộp, tách, sửa, ký tệp PDF)',group:G4,keys:['F7'],input:true,act:'app:pdf',run:()=>setApp('pdf')},
  {id:'app.restoreLayout',label:'Khôi phục giao diện / thanh công cụ',group:G4,keys:['Ctrl+Shift+L'],input:true,act:'restoreLayout',run:()=>ACT.restoreLayout()},
  {id:'app.fullscreen',label:'Toàn màn hình',group:G4,keys:['F11'],input:true,act:'fullscreen',run:fullscreen},
  {id:'app.help',label:'Bảng phím tắt',group:G4,keys:['?','Ctrl+/'],act:'help',run:()=>help()},
  {id:'app.shortcutEditor',label:'Tùy chỉnh phím tắt…',group:G4,keys:['Ctrl+Alt+Shift+K'],input:true,act:'shortcuts',run:()=>K.openEditor()},
  {id:'app.escape',label:'Đóng menu đang mở',group:G4,keys:['Escape'],run:closeMenus,hidden:true},
  {id:'file.open',label:'Mở ảnh…',group:G1,keys:['Ctrl+O'],input:true,act:'open',run:()=>ACT.open()},
  {id:'file.paste',label:'Dán ảnh từ bộ nhớ tạm',group:G1,keys:['Ctrl+V'],passive:true,fixed:true,act:'paste',run:pasteImages},
  // studio + focus (images)
  {id:'file.close',label:'Đóng ảnh đang xem',group:G1,scope:['studio','focus','scan','compose','grade','pdf'],keys:['Ctrl+W'],input:true,act:'close',enabled:hasWork,run:()=>ACT.close()},
  {id:'file.closeAll',label:'Đóng tất cả ảnh',group:G1,scope:['studio','focus','scan','compose','grade','pdf'],keys:['Ctrl+Alt+W'],act:'closeAll',enabled:hasWork,run:()=>ACT.closeAll()},
  {id:'file.save',label:'Lưu kết quả (dự án .t17proj)',group:G1,scope:['studio','focus','scan','compose','grade','pdf'],keys:['Ctrl+S'],input:true,act:'save',enabled:hasWork,run:()=>saveProject(false)},
  {id:'file.saveAs',label:'Lưu dự án thành…',group:G1,scope:['studio','focus','scan','compose','grade','pdf'],keys:['Ctrl+Shift+S'],input:true,act:'saveAs',enabled:hasWork,run:()=>saveProject(true)},
  {id:'file.openProject',label:'Mở dự án…',group:G1,scope:['studio','focus','scan','compose','grade','pdf'],keys:['Ctrl+Shift+O'],input:true,act:'openProject',run:()=>openProject()},
  {id:'file.export',label:'Xuất ảnh',group:G1,scope:['studio','focus','scan','compose','grade','pdf'],keys:['Ctrl+E'],input:true,act:'export',enabled:hasWork,run:exportOne},
  {id:'file.exportAll',label:'Xuất tất cả ảnh',group:G1,scope:'studio',keys:['Ctrl+Shift+E'],act:'batch',enabled:hasImg,run:exportAll},
  {id:'scan.exportAll',label:'Smart Scan · xuất tất cả ảnh (hàng loạt)',group:G1,scope:'scan',keys:['Ctrl+Shift+E'],act:'scanAll',enabled:hasImg,run:()=>ScanUI.exportAll()},
  {id:'grade.exportAll',label:'Màu ảnh · xuất tất cả ảnh',group:G1,scope:'grade',keys:['Ctrl+Shift+E'],act:'gradeAll',enabled:hasImg,run:exportAll},
  {id:'image.prev',label:'Ảnh trước',group:G3,scope:['studio','focus','scan','grade'],keys:['ArrowLeft','Ctrl+Shift+Tab'],act:'prev',repeat:true,run:()=>ACT.prev()},
  {id:'image.next',label:'Ảnh sau',group:G3,scope:['studio','focus','scan','grade'],keys:['ArrowRight','Ctrl+Tab'],act:'next',repeat:true,run:()=>ACT.next()},
  // studio
  {id:'studio.undo',label:'Hoàn tác',group:G2,scope:'studio',keys:['Ctrl+Z'],act:'undo',repeat:true,run:undo},
  {id:'studio.redo',label:'Làm lại',group:G2,scope:'studio',keys:['Ctrl+Y','Ctrl+Shift+Z'],act:'redo',repeat:true,run:redo},
  {id:'edit.history',label:'Lịch sử thao tác (danh sách bước hoàn tác)',group:G2,scope:['studio','focus','scan','grade','pdf'],keys:['Ctrl+Alt+Z'],act:'history',run:()=>ACT.history()},
  {id:'studio.copy',label:'Sao chép ảnh kết quả',group:G2,scope:'studio',keys:['Ctrl+C'],act:'copy',enabled:hasImg,run:copyResult},
  {id:'studio.reseed',label:'Biến thể nét mới',group:G2,scope:'studio',keys:['R'],act:'reseed',run:reseed},
  {id:'studio.reset',label:'Khôi phục preset của phong cách',group:G2,scope:'studio',keys:['Ctrl+Alt+R'],act:'reset',run:resetPreset},
  {id:'studio.prevStyle',label:'Phong cách trước',group:G2,scope:'studio',keys:['['],repeat:true,run:()=>stepStyle(-1)},
  {id:'studio.nextStyle',label:'Phong cách sau',group:G2,scope:'studio',keys:[']'],repeat:true,run:()=>stepStyle(1)},
  {id:'view.result',label:'Kết quả',group:G3,scope:'studio',keys:['V'],act:'mode:result',run:()=>setMode('result')},
  {id:'view.split',label:'So sánh trước / sau',group:G3,scope:'studio',keys:['C'],act:'mode:split',run:()=>setMode('split')},
  {id:'view.original',label:'Ảnh gốc',group:G3,scope:'studio',keys:['O'],act:'mode:original',run:()=>setMode('original')},
  {id:'view.gallery',label:'Thư viện phong cách',group:G3,scope:'studio',keys:['G'],act:'mode:gallery',run:()=>setMode('gallery')},
  {id:'view.fit',label:'Vừa khung',group:G3,scope:'studio',keys:['0','Ctrl+0'],act:'fit',run:()=>ACT.fit()},
  {id:'view.actual',label:'Kích thước thật (100%)',group:G3,scope:'studio',keys:['1','Ctrl+1'],act:'actual',run:()=>ACT.actual()},
  {id:'view.zoomIn',label:'Phóng to',group:G3,scope:'studio',keys:['+','=','Ctrl+=','Ctrl++'],act:'zoomIn',repeat:true,run:()=>zoomStep(1)},
  {id:'view.zoomOut',label:'Thu nhỏ',group:G3,scope:'studio',keys:['-','_','Ctrl+-'],act:'zoomOut',repeat:true,run:()=>zoomStep(-1)},
  {id:'view.hand',label:'Công cụ kéo ảnh (Hand)',group:G5,scope:'studio',keys:['H'],act:'tool:hand',run:()=>setTool('hand')},
  {id:'view.pan',label:'Giữ để kéo ảnh tạm thời',group:G5,scope:'studio',keys:['Space'],fixed:true,run:()=>{if(!spaceDown){spaceDown=true;view.classList.add('hand')}}},
  {id:'view.panels',label:'Ẩn / hiện bảng bên',group:G4,scope:'studio',keys:['Tab'],act:'panels',run:togglePanels},
  // dialogs
  {id:'dialog.close',label:'Đóng hộp thoại',group:G4,scope:'dialog',keys:['Escape'],input:true,override:true,act:'closeModal',run:()=>{K.closeSheet();ACT.closeModal()}}
]);

/* ---------------- right-click menus (T17Menu, shortcuts.js) ---------------- */
const M=window.T17Menu;
const chk=(cmd,on)=>({cmd,checked:on});
function viewMenu(){
  if(!inStudio())return null;
  if(!entry())return [{cmd:'file.open'},{cmd:'file.paste'},'-',{cmd:'app.help'},{cmd:'app.shortcutEditor'}];
  return [chk('view.result',S.mode==='result'),chk('view.split',S.mode==='split'),chk('view.original',S.mode==='original'),chk('view.gallery',S.mode==='gallery'),'-',
    {cmd:'view.fit'},{cmd:'view.actual'},{cmd:'view.zoomIn'},{cmd:'view.zoomOut'},chk('view.hand',S.tool==='hand'),'-',
    {cmd:'studio.reseed'},{cmd:'studio.reset'},{cmd:'studio.undo',disabled:!History.canUndo},{cmd:'studio.redo',disabled:!History.canRedo},{cmd:'edit.history'},'-',
    {cmd:'vision.analyze'},{cmd:'vision.magic'},{cmd:'vision.panel'},'-',
    {cmd:'studio.copy',disabled:!S.result&&S.mode!=='original'},{cmd:'file.export'},{label:'Mở ảnh này trong Sketch Focus',key:K.label('app.focus'),run:()=>setApp('focus')},{cmd:'app.grade'},{cmd:'file.close'}];
}
function styleMenu(id){
  const name=F.info(id).label,cur=id===S.style;
  return [{label:cur?'Đang dùng: '+name:'Dùng phong cách '+name,checked:cur,disabled:cur,run:()=>selectStyle(id)},
    {label:'Xuất ảnh với '+name,disabled:!entry(),run:()=>{if(!cur)selectStyle(id);exportOne()}},
    {label:'Khôi phục preset của '+name,run:()=>{if(cur)commit('Khôi phục preset');S.settings[id]=F.defaults(id);if(cur){buildControls();render()}else renderStyleThumbs();msg('Đã khôi phục preset của '+name)}},'-',
    {cmd:'studio.prevStyle'},{cmd:'studio.nextStyle'},chk('view.gallery',S.mode==='gallery')];
}
K.contextMenu('#view',()=>viewMenu());
K.contextMenu('#view .card',(e,el)=>inStudio()?styleMenu(el.dataset.id):null);
K.contextMenu('#paneStyles .st',(e,el)=>styleMenu(el.dataset.style));
K.contextMenu('#controls .prm',(e,el)=>{const inp=el.querySelector('[id^="p_"]');if(!inp)return null;const key=inp.id.slice(2),p=F.params[key];
  return [{label:'Đặt lại “'+(p?p.label:key)+'” về preset',run:()=>{commit((p?p.label:key)+' về mặc định');const cfg=cfgFor(S.style);cfg[key]=F.defaults(S.style)[key];buildControls();render()}},{cmd:'studio.reset'},'-',{cmd:'studio.undo',disabled:!History.canUndo},{cmd:'studio.redo',disabled:!History.canRedo},{cmd:'edit.history'}]});
K.contextMenu('#film',(e)=>{const t=e.target.closest('.thumb');const i=t?+t.dataset.i:-1;
  if(i<0)return [{cmd:'file.open'},{cmd:'file.paste'},'-',{cmd:'file.closeAll',disabled:!S.images.length}];
  const im=S.images[i];return [{label:i===S.active?'Đang xem: '+im.name:'Xem ảnh này',disabled:i===S.active,run:()=>activate(i)},
    {label:'Mở trong '+(S.app==='focus'?'Studio':'Sketch Focus'),run:()=>{activate(i);setApp(S.app==='focus'?'studio':'focus')}},
    {label:'Xuất ảnh này',key:i===S.active?K.label('file.export'):'',run:()=>{activate(i);exportOne()}},'-',
    {label:'Đóng ảnh',key:i===S.active?K.label('file.close'):'',run:()=>closeImage(i)},{label:'Đóng các ảnh khác',disabled:S.images.length<2,run:()=>closeOthers(i)},{cmd:'file.closeAll'},'-',{cmd:'file.open'}]});
K.setFallbackMenu(()=>[{cmd:'app.help'},{cmd:'app.shortcutEditor'},'-',{cmd:'app.restoreLayout'},{cmd:'app.fullscreen'},'-',{cmd:'app.studio',checked:S.app==='studio'},{cmd:'app.focus',checked:S.app==='focus'},{cmd:'app.harvest',checked:S.app==='harvest'},{cmd:'app.scan',checked:S.app==='scan'},{cmd:'app.compose',checked:S.app==='compose'},{cmd:'app.grade',checked:S.app==='grade'},{cmd:'app.pdf',checked:S.app==='pdf'}]);
document.addEventListener('keyup',e=>{if(e.key===' '){spaceDown=false;view.classList.toggle('hand',S.tool==='hand')}if(S.app==='scan')ScanUI.onKeyUp(e);if(S.app==='compose')ComposeUI.onKeyUp(e);if(S.app==='grade')GradeUI.onKeyUp(e);if(S.app==='pdf')PdfUI.onKeyUp(e)});

/* ---------------- start ---------------- */
$('focusStage').hidden=true;document.querySelectorAll('[data-app]').forEach(b=>b.classList.toggle('active',b.dataset.app===S.app));
buildStyles();buildControls();updateUndo();updateNeed();updateModeButtons();
Engine.ready.then(w=>{$('engineInfo').textContent=w?'Luồng nền':'Luồng chính';msg('Sẵn sàng · mở một ảnh để bắt đầu')});
window.T17App={project:{save:saveProject,open:openProject,load:loadProject,collect:collectProject,state:Proj,markDirty,autosave:Auto.save},state:S,addFiles,render,activate,closeImage,setMode,setApp,focus:Focus,scan:ScanUI,compose:ComposeUI,grade:GradeUI,pdf:PdfUI,entry,msg,modal,busy,
  commit,cfgFor,selectStyle,scheduleRender,
  showTab:t=>{const b=document.querySelector('.tabs [data-tab="'+t+'"]');if(b)b.click()}}; // also used by Semantic Vision and UI tests
if(window.T17SemanticUI)window.T17SemanticUI.init(window.T17App); // for automated UI tests
if(window.T17AtelierUI)window.T17AtelierUI.init(window.T17App);
Harvest=window.T17HarvesterUI?window.T17HarvesterUI.init({setStatus:msg,app:window.T17App}):Harvest;
Auto.offer();
K.syncLabels(); // menu bar <kbd> and tooltips show the user's own bindings
})();
