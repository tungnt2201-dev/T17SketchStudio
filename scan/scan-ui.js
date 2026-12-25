/* T17 Smart Scan — UI mode (F4). Self-contained: builds its stage into host.stage and its panel into host.panel.
   Everything runs on this computer: page processing in a Web Worker (scan-worker.js), OCR through the existing
   Semantic Vision engine (Tesseract, offline). The photo is never modified: each image keeps a "job" (geometry,
   mode, settings, manual edits) that is re-applied from the original at preview and export resolution. */
(function(){
'use strict';
const Scan=window.T17Scan,Pdf=window.T17ScanPdf,Doc=window.T17OcrDoc;
const SRC_MAX=6000,OCR_LIMIT=2400,LS='t17.scan.';
const PARAMS={flatten:['Khử bóng & ánh sáng không đều',0,1],crease:['Khử nếp gấp / vết nhăn',0,1],clean:['Làm trắng nền (xóa ố, vết bẩn nhạt)',0,1],denoise:['Khử nhiễu',0,1],despeckle:['Xóa đốm bẩn nhỏ',0,1],
 boost:['Làm đậm nét chữ / nét bút',0,1],sharpen:['Độ sắc nét',0,1],sat:['Màu mực (độ bão hòa)',0,1.6],threshold:['Ngưỡng đen trắng (cao = nhiều nét hơn)',0,1],patternStrength:['Mức xóa nền kẻ',0,1]};
const P={
 move:'<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
 corners:'<path d="M5 6l14-2 1 15-15 1z"/><circle cx="5" cy="6" r="1.8"/><circle cx="19" cy="4" r="1.8"/><circle cx="20" cy="19" r="1.8"/><circle cx="5" cy="20" r="1.8"/>',
 crop:'<path d="M6 2v16h16"/><path d="M2 6h16v16"/>',
 brush:'<path d="M14.5 4.5l5 5L11 18l-5-5z"/><path d="M6 13c-2 0-3 1.5-3 3.5S2 20 2 20s3 .5 5-1.5S8 15 6 13"/>',
 eraser:'<path d="M3 17l9-9 6 6-6 6H6z"/><path d="M12 20h9"/><path d="M8 12l6 6"/>',
 lasso:'<path d="M7.5 17.5C4 15.5 3 12 5 8.8 7.4 5 14 4 18 6.6c3.4 2.2 2.4 6.6-1.8 8.2-2.7 1-6 1-8.4.4"/><path d="M7.5 17.5c-1 1.3-.6 3 1.2 3.2"/>',
 protect:'<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
 rotl:'<path d="M4 11a8 8 0 1 1 2.3 5.7"/><path d="M4 4v7h7"/>',rotr:'<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
 undo:'<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/>',redo:'<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 000 11H13"/>',
 fit:'<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>'
};
const ico=n=>'<svg class="ss-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+P[n]+'</svg>';
const TOOLS=[['move','Di chuyển / xem (V)','V'],['corners','Sửa 4 góc giấy, nắn phối cảnh (K)','K'],['crop','Cắt khung (X)','X'],['brush','Cọ khôi phục nét gốc (B)','B'],['eraser','Tẩy: xóa vết bẩn, nét thừa (E)','E'],['lasso','Lasso: khoanh vùng để bảo vệ / tẩy / khôi phục (L)','L'],['protect','Vùng bảo vệ hình chữ nhật: giữ nguyên ảnh (P)','P']];
const VIEWS=[['result','Kết quả'],['compare','Trước / sau'],['page','Khung giấy'],['original','Ảnh gốc']];
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const ls=(k,d)=>{try{const v=localStorage.getItem(LS+k);return v==null?d:JSON.parse(v)}catch(e){return d}},lss=(k,v)=>{try{localStorage.setItem(LS+k,JSON.stringify(v))}catch(e){}};

/* ---------------- engine: worker with main-thread fallback ---------------- */
const Eng=(()=>{let w=null,seq=0;const waits=new Map(),local=new Map();
 const ready=new Promise(res=>{try{w=new Worker('scan/scan-worker.js')}catch(e){res(false);return}
  const t=setTimeout(()=>{fail();res(false)},5000);
  w.onerror=ev=>{if(ev&&ev.preventDefault)ev.preventDefault();clearTimeout(t);fail();res(false)};
  w.onmessage=ev=>{const m=ev.data;if(m.type==='pong'){clearTimeout(t);res(true);return}const f=waits.get(m.job);if(f){waits.delete(m.job);f(m)}};
  w.postMessage({type:'ping',job:0})});
 function fail(){if(w)w.terminate();w=null;for(const [,f] of waits)f({type:'lost'});waits.clear()}
 const call=(msg,tr)=>new Promise(r=>{const id=++seq;waits.set(id,r);msg.job=id;w.postMessage(msg,tr||[])});
 async function run(type,key,getPixels,extra){extra=extra||{};
  if(await ready&&w){let m=await call(Object.assign({type,key},extra));
   if(m.type==='need'){const px=getPixels(),buf=px.data.buffer;m=await call(Object.assign({type,key,width:px.width,height:px.height,buffer:buf},extra),[buf])}
   if(m.type==='error')throw new Error(m.error);if(m.type==='done'){m.where='worker';return m}}
  let e=local.get(key);if(!e){e={img:getPixels(),caches:{}};local.set(key,e);while(local.size>2)local.delete(local.keys().next().value)}
  if(type==='detect')return {detected:Scan.detectPage(e.img)};
  const c=e.caches[extra.limit]||(e.caches[extra.limit]={}),r=Scan.processPage(e.img,extra.scanJob,{limit:extra.limit,cache:extra.noCache?null:c});
  const out={width:r.image.width,height:r.image.height,buffer:r.image.data.buffer,meta:r.meta,where:'main'};
  if(extra.before){const b=Scan.geometryOnly(e.img,Object.assign({},extra.scanJob,{quad:r.meta.quad,skew:r.meta.skew}),{limit:extra.limit});out.before={width:b.width,height:b.height,buffer:b.data.buffer}}
  return out}
 function forget(prefix){for(const k of [...local.keys()])if(k.startsWith(prefix))local.delete(k);if(w)for(const l of [0,1])w.postMessage({type:'drop',key:prefix+'@'+l})}
 return {run,forget,ready,drop:key=>{local.delete(key);if(w)w.postMessage({type:'drop',key})}};
})();

/* ---------------- state ---------------- */
let H=null,stage=null,panel=null;
const U={active:false,entry:null,view:'result',tool:'move',lassoOp:'protect',brush:.018,quality:ls('quality',1400),showOcr:true,langs:ls('langs',['vie','eng']),
 ocrEngine:ls('ocrEngine','auto'),ocrOnlyLow:false,ocrOnlyReviewed:ls('ocrOnlyReviewed',false),ocrSel:-1,fmt:ls('fmt','pdf'),exportSize:ls('exportSize','0'),pdfSize:ls('pdfSize','auto'),pdfOcr:ls('pdfOcr',true),zoom:'fit',scale:1,panX:0,panY:0,split:.5,token:0,busy:0,cancel:false,space:false};
const msg=t=>H.setStatus(t);
function busy(on,t){U.busy+=on?1:-1;if(U.busy<0)U.busy=0;if(H.busy)H.busy(U.busy>0,t)}
function busyText(t){if(U.busy>0&&H.busy)H.busy(true,t)} // new text for the running task (the busy count stays)
function natural(en){return Math.max(en.img.naturalWidth,en.img.naturalHeight)}
function pixels(en,limit){return ()=>{const im=en.img,s=Math.min(1,limit/natural(en)),w=Math.max(1,Math.round(im.naturalWidth*s)),h=Math.max(1,Math.round(im.naturalHeight*s)),c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';x.drawImage(im,0,0,w,h);return {width:w,height:h,data:x.getImageData(0,0,w,h).data}}}
function canvasOf(r){const c=document.createElement('canvas');c.width=r.width;c.height=r.height;const x=c.getContext('2d'),d=x.createImageData(r.width,r.height);d.data.set(new Uint8ClampedArray(r.buffer||r.data.buffer));x.putImageData(d,0,0);return c}
function photoCanvas(en,limit){const p=pixels(en,limit)();return canvasOf({width:p.width,height:p.height,buffer:p.data.buffer})}
const base=n=>String(n).replace(/\.[^.]+$/,'');

/* ---------------- jobs, presets, persistence ---------------- */
function defaults(){const d=ls('defaults',null);const j=Scan.defaultJob(d&&d.mode||'document');if(d){Object.assign(j.params,d.params||{});for(const k of ['autoCrop','deskew','aspect'])if(d[k]!=null)j[k]=d[k]}return j}
function page(en){if(!en.scan){en.scan={job:defaults(),history:[],future:[],last:null,result:null,before:null,ocr:null,detected:null,loaded:false};en.scan.last=JSON.stringify(en.scan.job);restoreSaved(en)}return en.scan}
async function storeKey(en){try{if(window.T17VisionEngine)return await window.T17VisionEngine.imageKey(en)}catch(e){}return en.name+':'+en.img.naturalWidth+'x'+en.img.naturalHeight}
async function restoreSaved(en){const pg=en.scan;try{const k=await storeKey(en);pg.key=k;const saved=ls('job.'+k,null);if(saved&&saved.job&&saved.job.version===1&&!pg.touched){pg.job=Object.assign(Scan.defaultJob(saved.job.mode),saved.job);pg.ocr=migrateOcr(saved.ocr);pg.last=JSON.stringify(pg.job);pg.restored=true;if(U.entry===en){buildPanel();render();msg('Đã khôi phục cấu hình scan đã lưu cho ảnh này')}}}catch(e){}pg.loaded=true}
let saveT=null;function save(en){clearTimeout(saveT);saveT=setTimeout(async()=>{const pg=en.scan;if(!pg)return;const k=pg.key||await storeKey(en);pg.key=k;lss('job.'+k,{job:pg.job,ocr:pg.ocr,at:Date.now()});
 const idx=ls('index',[]).filter(x=>x!==k);idx.push(k);while(idx.length>150){const old=idx.shift();try{localStorage.removeItem(LS+'job.'+old)}catch(e){}}lss('index',idx)},400)}
// Undo / redo per page with T17History (history.js): many steps, memory-bounded, listed in the History popover.
const JOBKEYS={mode:'Chế độ scan',params:'Thông số',quad:'Góc giấy',crop:'Cắt khung',rotate:'Xoay trang',edits:'Vùng chỉnh tay',autoCrop:'Tự cắt mép',deskew:'Chỉnh nghiêng',aspect:'Tỉ lệ trang',angle:'Góc nghiêng tinh chỉnh'};
function hist(pg){if(!pg.hist&&window.T17History)pg.hist=window.T17History.create({limit:200,capture:()=>pg.last,
  apply:str=>{pg.job=JSON.parse(str);pg.last=str;const en=U.entry;if(en&&en.scan===pg){save(en);buildPanel();render()}},onChange:()=>{updateUndo();if(H&&H.onHistory)H.onHistory()}});if(pg.hist&&pg.histData){const d=pg.histData;pg.histData=null;pg.hist.load(d)}return pg.hist}
function labelFor(a,b){try{const x=JSON.parse(a),y=JSON.parse(b),ch=Object.keys(JOBKEYS).filter(k=>JSON.stringify(x[k])!==JSON.stringify(y[k]));
  const k=ch.includes('params')&&!ch.includes('mode')?Object.keys(Object.assign({},x.params,y.params)).filter(q=>x.params[q]!==y.params[q]):[];
  if(k.length===1)return 'Chỉnh '+(PARAMS[k[0]]?PARAMS[k[0]][0]:{colour:'Màu',pattern:'Xóa nền kẻ',blueprintColour:'Màu nền blueprint'}[k[0]]||k[0]);
  return ch.length?ch.map(k=>JOBKEYS[k]).join(', '):'Chỉnh Smart Scan'}catch(e){return 'Chỉnh Smart Scan'}}
function commit(en){en=en||U.entry;if(!en)return;const pg=page(en),s=JSON.stringify(pg.job);if(s===pg.last)return;const h=hist(pg),before=pg.last;
 pg.last=s;const label=labelFor(before,s);if(h)h.commit(label,{before,merge:label});pg.touched=true;save(en);updateUndo()}
function undo(){const en=U.entry;if(!en)return;const h=hist(page(en));const l=h&&h.undo();if(l)msg('Đã hoàn tác: '+l)}
function redo(){const en=U.entry;if(!en)return;const h=hist(page(en));const l=h&&h.redo();if(l)msg('Đã làm lại: '+l)}
function updateUndo(){const pg=U.entry&&U.entry.scan,h=pg&&hist(pg),u=!h||!h.canUndo,r=!h||!h.canRedo;for(const root of [panel,stage]){if(!root)continue;root.querySelectorAll('[data-ss=undo]').forEach(b=>b.disabled=u);root.querySelectorAll('[data-ss=redo]').forEach(b=>b.disabled=r)}}
const geomSig=j=>JSON.stringify([j.quad,j.rotate,j.skew,j.angle,j.crop,j.aspect,j.deskew]);
function userPresets(){return ls('presets',[])}
function presetOf(job,name){return {name,mode:job.mode,params:Object.assign({},job.params),autoCrop:job.autoCrop,deskew:job.deskew,aspect:job.aspect}}
function applyPreset(job,p){job.mode=p.mode;job.params=Object.assign({},Scan.MODE[p.mode].params,p.params||{});for(const k of ['autoCrop','deskew','aspect'])if(p[k]!=null&&k!=='autoCrop')job[k]=p[k]}

/* ---------------- stage ---------------- */
let box=null,mainC=null,beforeC=null,ov=null,splitEl=null,hint=null,loupe=null;
function stageHTML(){return '<div class="ss-tools" role="toolbar" aria-label="Công cụ Smart Scan">'+TOOLS.map(([id,t])=>'<button type="button" data-tool="'+id+'" title="'+t+'">'+ico(id)+'</button>').join('')+
 '<hr><button type="button" data-ss="rotl" title="Xoay trái 90° (Shift+R)">'+ico('rotl')+'</button><button type="button" data-ss="rotr" title="Xoay phải 90° (R)">'+ico('rotr')+'</button><hr>'+
 '<button type="button" data-ss="undo" title="Hoàn tác (Ctrl+Z)">'+ico('undo')+'</button><button type="button" data-ss="redo" title="Làm lại (Ctrl+Y)">'+ico('redo')+'</button><button type="button" data-ss="fit" title="Vừa khung (0)">'+ico('fit')+'</button></div>'+
 '<div class="ss-views" role="group" aria-label="Chế độ xem">'+VIEWS.map(([id,t])=>'<button type="button" data-view="'+id+'">'+t+'</button>').join('')+'</div>'+
 '<div class="ss-empty" data-ss-empty>Mở ảnh chụp tài liệu, trang vở, sổ tay hoặc bản vẽ (Ctrl+O).<br>Smart Scan tự tìm mép giấy, nắn phẳng, khử bóng và làm rõ nét.<br>Mọi xử lý chạy trên máy, không gửi tài liệu lên Internet.</div><div class="ss-hint"></div>'}
function setHint(t){if(hint)hint.textContent=t||''}
function clearStage(){stage.querySelectorAll('.ss-box,.ss-split,.ss-tag').forEach(e=>e.remove());box=mainC=beforeC=ov=splitEl=null}
function mount(main,before,tags){clearStage();stage.querySelector('[data-ss-empty]').hidden=true;box=document.createElement('div');box.className='ss-box';mainC=main;box.append(main);
 if(before){beforeC=before;before.className='ss-before';if(before.width!==main.width||before.height!==main.height){before.style.width=main.width+'px';before.style.height=main.height+'px'}box.append(before);
  splitEl=document.createElement('div');splitEl.className='ss-split';stage.append(splitEl);bindSplit();
  const l=document.createElement('div');l.className='ss-tag';l.textContent=tags[0];l.style.left='60px';const r=document.createElement('div');r.className='ss-tag';r.textContent=tags[1];r.style.right='12px';stage.append(l,r)}
 ov=document.createElement('canvas');ov.className='ss-ov';ov.width=main.width;ov.height=main.height;box.append(ov);stage.append(box);layout();drawOverlay()}
function fitScale(){if(!mainC)return 1;return Math.min((stage.clientWidth-90)/mainC.width,(stage.clientHeight-70)/mainC.height,4)}
function layout(){if(!box)return;if(U.zoom==='fit'){U.scale=fitScale();U.panX=(stage.clientWidth-mainC.width*U.scale)/2+20;U.panY=(stage.clientHeight-mainC.height*U.scale)/2+18}
 box.style.transform='translate('+U.panX+'px,'+U.panY+'px) scale('+U.scale+')';
 if(splitEl){splitEl.style.left=(U.panX+mainC.width*U.scale*U.split)+'px';if(beforeC)beforeC.style.clipPath='inset(0 '+((1-U.split)*100)+'% 0 0)'}
 if(H.setZoom)H.setZoom(U.scale)}
function zoomTo(s,cx,cy){if(!box)return;const old=U.scale;s=clamp(s,.05,16);if(cx==null){cx=stage.clientWidth/2;cy=stage.clientHeight/2}U.panX=cx-(cx-U.panX)*s/old;U.panY=cy-(cy-U.panY)*s/old;U.scale=s;U.zoom='manual';layout();drawOverlay()}
function bindSplit(){splitEl.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();splitEl.setPointerCapture(e.pointerId);
 const mv=ev=>{const r=stage.getBoundingClientRect();U.split=clamp((ev.clientX-r.left-U.panX)/(mainC.width*U.scale),0,1);layout()};const up=()=>{splitEl.removeEventListener('pointermove',mv);splitEl.removeEventListener('pointerup',up)};splitEl.addEventListener('pointermove',mv);splitEl.addEventListener('pointerup',up)})}
function toImg(e){const r=stage.getBoundingClientRect();return [(e.clientX-r.left-U.panX)/U.scale,(e.clientY-r.top-U.panY)/U.scale]}
// display (normalised result) <-> page coordinates (before crop)
function toPage(u){const c=U.entry.scan.job.crop;return c?[c[0]+u[0]*(c[2]-c[0]),c[1]+u[1]*(c[3]-c[1])]:u}
function fromPage(p){const c=U.entry.scan.job.crop;return c?[(p[0]-c[0])/(c[2]-c[0]),(p[1]-c[1])/(c[3]-c[1])]:p}

/* ---------------- overlay ---------------- */
let drag=null,cursor=null;
function drawOverlay(){if(!ov||!U.entry)return;const x=ov.getContext('2d'),W=ov.width,Hh=ov.height,pg=U.entry.scan,lw=1.5/U.scale;x.clearRect(0,0,W,Hh);x.lineWidth=lw;
 if(U.view==='page'){const q=(pg.job.quad||[[0,0],[1,0],[1,1],[0,1]]).map(p=>[p[0]*W,p[1]*Hh]);
  x.fillStyle='rgba(0,0,0,.45)';x.beginPath();x.rect(0,0,W,Hh);x.moveTo(q[0][0],q[0][1]);for(let i=3;i>=0;i--)x.lineTo(q[i][0],q[i][1]);x.closePath();x.fill('evenodd');
  x.strokeStyle='#4c8dff';x.lineWidth=2.5/U.scale;x.beginPath();q.forEach((p,i)=>i?x.lineTo(p[0],p[1]):x.moveTo(p[0],p[1]));x.closePath();x.stroke();
  for(const p of q){x.fillStyle='#fff';x.strokeStyle='#4c8dff';x.lineWidth=2.5/U.scale;x.beginPath();x.arc(p[0],p[1],9/U.scale,0,7);x.fill();x.stroke()}
  if(pg.detected&&!pg.job.quad&&pg.detected.method!=='full'){const d=pg.detected.quad.map(p=>[p[0]*W,p[1]*Hh]);x.setLineDash([8/U.scale,6/U.scale]);x.strokeStyle='#ffd166';x.beginPath();d.forEach((p,i)=>i?x.lineTo(p[0],p[1]):x.moveTo(p[0],p[1]));x.closePath();x.stroke();x.setLineDash([])}
  return}
 if(U.view==='original')return;
 const N=p=>{const u=fromPage(p);return [u[0]*W,u[1]*Hh]};
 const col={protect:'#3ccf7a',erase:'#ff5d6c',restore:'#4c8dff'};
 for(const e of pg.job.edits||[]){x.strokeStyle=col[e.op]||'#fff';x.fillStyle=(col[e.op]||'#fff')+'22';x.lineWidth=lw*1.2;
  if(e.rect){const a=N([e.rect[0],e.rect[1]]),b=N([e.rect[2],e.rect[3]]);x.setLineDash([6/U.scale,4/U.scale]);x.fillRect(a[0],a[1],b[0]-a[0],b[1]-a[1]);x.strokeRect(a[0],a[1],b[0]-a[0],b[1]-a[1]);x.setLineDash([])}
  else if(e.poly){x.setLineDash([6/U.scale,4/U.scale]);x.beginPath();e.poly.map(N).forEach((p,i)=>i?x.lineTo(p[0],p[1]):x.moveTo(p[0],p[1]));x.closePath();x.fill();x.stroke();x.setLineDash([])}
  else if(e.points&&U.tool!=='move'){x.globalAlpha=.35;x.lineCap=x.lineJoin='round';x.lineWidth=(e.size||.02)*Math.max(W,Hh);x.beginPath();e.points.map(N).forEach((p,i)=>i?x.lineTo(p[0],p[1]):x.moveTo(p[0],p[1]));if(e.points.length===1){const p=N(e.points[0]);x.lineTo(p[0]+.1,p[1])}x.stroke();x.globalAlpha=1}}
 if(U.showOcr&&pg.ocr&&pg.ocr.sig===geomSig(pg.job)&&U.view==='result'){x.lineWidth=lw;for(const [i,l] of pg.ocr.lines.entries()){const b=l.bbox;x.strokeStyle=i===U.ocrSel?'#ffd166':l.status==='edited'?'#9fe3b4':l.status==='confirmed'?'#3ccf7a':Doc.isLow(pg.ocr,l)?'#f2a65a':'#4c8dffaa';x.strokeRect(b.x*W,b.y*Hh,b.w*W,b.h*Hh)}}
 if(drag&&drag.kind==='rect'){const [a,b]=[drag.a,drag.b];x.strokeStyle=drag.tool==='crop'?'#fff':'#3ccf7a';x.lineWidth=2/U.scale;x.setLineDash([7/U.scale,5/U.scale]);x.strokeRect(a[0],a[1],b[0]-a[0],b[1]-a[1]);x.setLineDash([])}
 if(drag&&drag.kind==='lasso'){x.strokeStyle=col[U.lassoOp];x.lineWidth=2/U.scale;x.beginPath();drag.pts.forEach((p,i)=>i?x.lineTo(p[0],p[1]):x.moveTo(p[0],p[1]));x.stroke()}
 if(drag&&drag.kind==='stroke'){x.strokeStyle=drag.tool==='eraser'?'#ff5d6c':'#4c8dff';x.globalAlpha=.45;x.lineCap=x.lineJoin='round';x.lineWidth=U.brush*Math.max(W,Hh);x.beginPath();drag.pts.forEach((p,i)=>i?x.lineTo(p[0],p[1]):x.moveTo(p[0],p[1]));x.stroke();x.globalAlpha=1}
 if(U.pendingCrop){const r=U.pendingCrop;x.fillStyle='rgba(0,0,0,.5)';x.beginPath();x.rect(0,0,W,Hh);x.rect(r[0]*W,r[1]*Hh,(r[2]-r[0])*W,(r[3]-r[1])*Hh);x.fill('evenodd');x.strokeStyle='#fff';x.lineWidth=2/U.scale;x.strokeRect(r[0]*W,r[1]*Hh,(r[2]-r[0])*W,(r[3]-r[1])*Hh)}
 if(cursor&&(U.tool==='brush'||U.tool==='eraser')){x.strokeStyle='#fff';x.lineWidth=1.5/U.scale;x.beginPath();x.arc(cursor[0],cursor[1],U.brush*Math.max(W,Hh)/2,0,7);x.stroke();x.strokeStyle='#000';x.beginPath();x.arc(cursor[0],cursor[1],U.brush*Math.max(W,Hh)/2+1.5/U.scale,0,7);x.stroke()}
}
function showLoupe(e,p){if(!mainC)return;if(!loupe){loupe=document.createElement('div');loupe.className='ss-loupe';loupe.innerHTML='<canvas width="132" height="132"></canvas>';stage.append(loupe)}
 const r=stage.getBoundingClientRect();loupe.style.left=(e.clientX-r.left+24)+'px';loupe.style.top=(e.clientY-r.top-156)+'px';const c=loupe.firstChild,x=c.getContext('2d'),z=4,s=132/z;
 x.imageSmoothingEnabled=false;x.fillStyle='#000';x.fillRect(0,0,132,132);x.drawImage(mainC,p[0]-s/2,p[1]-s/2,s,s,0,0,132,132);x.strokeStyle='#ff4d6d';x.beginPath();x.moveTo(66,56);x.lineTo(66,76);x.moveTo(56,66);x.lineTo(76,66);x.stroke()}
function hideLoupe(){if(loupe){loupe.remove();loupe=null}}

function bindStage(){
 stage.addEventListener('wheel',e=>{if(!box)return;e.preventDefault();const r=stage.getBoundingClientRect();zoomTo(U.scale*Math.pow(1.0015,-e.deltaY),e.clientX-r.left,e.clientY-r.top)},{passive:false});
 stage.addEventListener('pointerdown',e=>{if(!box||e.target.closest('.ss-tools,.ss-views,.ss-split'))return;if(e.button!==0&&e.button!==1)return;
  e.preventDefault(); // no text selection / native drag (it would reach the app's file drop zone)
  const p=toImg(e),W=mainC.width,Hh=mainC.height,pg=U.entry.scan;
  const pan=e.button===1||U.space||U.tool==='move'||U.view==='original'||U.view==='compare'&&U.tool!=='move';
  if(U.view==='page'&&!(e.button===1||U.space)){const q=(pg.job.quad||[[0,0],[1,0],[1,1],[0,1]]).map(v=>[v[0]*W,v[1]*Hh]);let k=-1,bd=18/U.scale;q.forEach((v,i)=>{const d=Math.hypot(v[0]-p[0],v[1]-p[1]);if(d<bd){bd=d;k=i}});
   if(k>=0){drag={kind:'corner',k,q};stage.setPointerCapture(e.pointerId);return}}
  if(pan||U.view==='page'){drag={kind:'pan',x:e.clientX,y:e.clientY,px:U.panX,py:U.panY};stage.classList.add('ss-drag');stage.setPointerCapture(e.pointerId);return}
  if(U.view!=='result')return;
  if(U.tool==='crop'||U.tool==='protect'){drag={kind:'rect',tool:U.tool,a:p,b:p};U.pendingCrop=null}
  else if(U.tool==='lasso')drag={kind:'lasso',pts:[p]};
  else if(U.tool==='brush'||U.tool==='eraser')drag={kind:'stroke',tool:U.tool,pts:[p]};
  else return;stage.setPointerCapture(e.pointerId);drawOverlay()});
 stage.addEventListener('pointermove',e=>{const p=box?toImg(e):null;if(p&&(U.tool==='brush'||U.tool==='eraser')&&U.view==='result'){cursor=p;if(!drag)drawOverlay()}
  if(!drag)return;
  if(drag.kind==='pan'){U.panX=drag.px+e.clientX-drag.x;U.panY=drag.py+e.clientY-drag.y;U.zoom='manual';layout();return}
  if(drag.kind==='corner'){const W=mainC.width,Hh=mainC.height,pg=U.entry.scan;const q=(pg.job.quad||[[0,0],[1,0],[1,1],[0,1]]).map(v=>v.slice());q[drag.k]=[clamp(p[0]/W,0,1),clamp(p[1]/Hh,0,1)];pg.job.quad=q;pg.job.quadSource='manual';drawOverlay();showLoupe(e,p);return}
  if(drag.kind==='rect'){drag.b=p}else if(drag.kind==='lasso'||drag.kind==='stroke'){const l=drag.pts[drag.pts.length-1];if(Math.hypot(l[0]-p[0],l[1]-p[1])>2/U.scale)drag.pts.push(p)}
  drawOverlay()});
 const end=e=>{if(!drag)return;const d=drag;drag=null;stage.classList.remove('ss-drag');hideLoupe();const pg=U.entry&&U.entry.scan;if(!pg)return;
  const W=mainC.width,Hh=mainC.height,n=p=>[clamp(p[0]/W,0,1),clamp(p[1]/Hh,0,1)];
  if(d.kind==='corner'){const q=Scan.orderQuad(pg.job.quad);pg.job.quad=q;pg.job.skew=null;pg.job.crop=null;commit();drawOverlay();msg('Đã chỉnh góc giấy · bấm "Kết quả" (hoặc Enter) để xem trang đã nắn');return}
  if(d.kind==='rect'){const a=n(d.a),b=n(d.b),r=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];if(r[2]-r[0]<.01||r[3]-r[1]<.01){drawOverlay();return}
   if(d.tool==='crop'){U.pendingCrop=r;setHint('Enter: áp dụng vùng cắt · Esc: hủy');drawOverlay();return}
   const pa=toPage([r[0],r[1]]),pb=toPage([r[2],r[3]]);pg.job.edits.push({op:'protect',rect:[pa[0],pa[1],pb[0],pb[1]]});commit();render();msg('Đã thêm vùng bảo vệ: phần này giữ nguyên như ảnh gốc (chỉ nắn phẳng và cân sáng)');return}
  if(d.kind==='lasso'){if(d.pts.length<3){drawOverlay();return}pg.job.edits.push({op:U.lassoOp,poly:d.pts.map(p=>toPage(n(p)))});commit();render();msg('Đã thêm vùng lasso · '+({protect:'bảo vệ',erase:'tẩy',restore:'khôi phục'})[U.lassoOp]);return}
  if(d.kind==='stroke'){const c=pg.job.crop,sz=U.brush*(c?Math.max(c[2]-c[0],c[3]-c[1]):1);pg.job.edits.push({op:d.tool==='eraser'?'erase':'restore',points:d.pts.map(p=>toPage(n(p))),size:U.brush});void sz;commit();render();return}};
 stage.addEventListener('pointerup',end);stage.addEventListener('pointercancel',end);
 stage.addEventListener('pointerleave',()=>{cursor=null;if(!drag)drawOverlay()});
 stage.addEventListener('dblclick',e=>{if(U.view==='result'&&U.showOcr&&U.entry&&U.entry.scan.ocr&&mainC){const p=toImg(e),W=mainC.width,Hh=mainC.height;const i=U.entry.scan.ocr.lines.findIndex(l=>p[0]>=l.bbox.x*W&&p[0]<=(l.bbox.x+l.bbox.w)*W&&p[1]>=l.bbox.y*Hh&&p[1]<=(l.bbox.y+l.bbox.h)*Hh);if(i>=0)focusOcr(i)}});
 stage.addEventListener('click',e=>{const t=e.target.closest('[data-tool],[data-view],[data-ss]');if(!t)return;if(t.dataset.tool)setTool(t.dataset.tool);else if(t.dataset.view)setView(t.dataset.view);else act(t.dataset.ss)});
 new ResizeObserver(()=>{if(U.active){layout();drawOverlay()}}).observe(stage);
}
function setTool(t){if(t==='corners'){U.tool='corners';setView('page');return}U.tool=t;if(U.view==='page'||U.view==='original'||(U.view==='compare'&&t!=='move'))setView('result');
 refreshTools();const hints={crop:'Kéo để chọn vùng cắt, Enter để áp dụng',brush:'Tô lên chỗ muốn khôi phục nét gốc (bị xóa nhầm) · [ ] đổi cỡ cọ',eraser:'Tô lên vết bẩn / nét thừa để tẩy trắng · [ ] đổi cỡ cọ',lasso:'Giữ chuột và khoanh vùng · thao tác: '+({protect:'bảo vệ',erase:'tẩy',restore:'khôi phục'})[U.lassoOp],protect:'Kéo hình chữ nhật quanh ảnh / con dấu / hình vẽ màu cần giữ nguyên'};setHint(hints[t]||'');drawOverlay()}
function refreshTools(){stage.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('on',b.dataset.tool===U.tool||(b.dataset.tool==='corners'&&U.view==='page')));stage.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('on',b.dataset.view===U.view));
 stage.classList.toggle('ss-move',U.tool==='move'||U.view==='original');stage.classList.toggle('ss-draw',['crop','lasso','protect'].includes(U.tool)&&U.view==='result');stage.classList.toggle('ss-brush',(U.tool==='brush'||U.tool==='eraser')&&U.view==='result');
 if(panel)panel.querySelectorAll('[data-ptool]').forEach(b=>b.classList.toggle('on',b.dataset.ptool===U.tool))}
function setView(v){if(U.view==='page'&&v!=='page'&&U.tool==='corners')U.tool='move';U.view=v;if(v==='page'){U.tool='corners';setHint('Kéo 4 chấm tròn tới 4 góc tờ giấy · Enter hoặc "Kết quả" để nắn phẳng')}else if(v!=='result')setHint('');else if(U.tool==='move')setHint('');U.zoom='fit';refreshTools();render()}

/* ---------------- render ---------------- */
let rT=null;function scheduleRender(){clearTimeout(rT);rT=setTimeout(render,140)}
function exportJob(pg){return Object.assign({},pg.job,{autoCrop:pg.job.autoCrop&&!pg.detected})}
function absorb(pg,meta){if(!pg.job.quad&&pg.job.autoCrop&&!pg.detected&&meta.detected){pg.detected=meta.detected;if(meta.quad){pg.job.quad=meta.quad;pg.job.quadSource='auto'}pg.last=JSON.stringify(pg.job)}
 if(pg.job.deskew&&pg.job.skew==null&&meta.skew!=null){pg.job.skew=meta.skew;pg.last=JSON.stringify(pg.job)}}
// Latest wins: one page render at a time; changes made meanwhile are rendered once it finishes
// (moving a slider fast does not queue a render per step in the worker).
let running=null,again=false;
function render(){if(running){again=true;return running}
 running=(async()=>{do{again=false;await renderOnce()}while(again&&U.active)})().finally(()=>{running=null});return running}
async function renderOnce(){const en=U.entry;if(!U.active)return;stage.querySelector('[data-ss-empty]').hidden=!!en;if(!en){clearStage();return}
 const tok=++U.token,pg=page(en);refreshTools();
 if(U.view==='page'||U.view==='original'){const c=photoCanvas(en,1800);mount(c);if(U.view==='page'&&!pg.job.quad&&!pg.detected){try{const r=await Eng.run('detect',en.id+'@'+srcLimit(en),pixels(en,srcLimit(en)));if(tok!==U.token)return;pg.detected=r.detected;drawOverlay()}catch(e){}}
  H.setInfo(en.img.naturalWidth+' × '+en.img.naturalHeight+' px · ảnh gốc');return}
 busy(true,'Smart Scan · đang xử lý…');
 try{const m=await Eng.run('process',en.id+'@'+srcLimit(en),pixels(en,srcLimit(en)),{scanJob:pg.job,limit:U.quality,before:U.view==='compare'});if(tok!==U.token)return;
  absorb(pg,m.meta);const c=canvasOf(m);pg.result={canvas:c,meta:m.meta};const keep=U.zoom!=='fit'&&mainC&&mainC.width===c.width&&mainC.height===c.height;
  if(U.view==='compare')mount(c,canvasOf(m.before),['Trước (chỉ nắn giấy)','Sau · '+Scan.MODE[pg.job.mode].label]);else mount(c);if(!keep)U.zoom='fit';layout();drawOverlay();
  H.setInfo(en.img.naturalWidth+' × '+en.img.naturalHeight+' px → trang '+c.width+' × '+c.height+' (xem trước) · '+m.meta.ms.total+' ms'+(m.where==='worker'?' · luồng nền':''));
  updateInfo();if(!pg.toldDetect){pg.toldDetect=true;const d=pg.detected;msg(en.name+' · '+(d?(m.meta.quad?'đã tìm thấy mép giấy (độ tin cậy '+Math.round(d.confidence*100)+'%)':'không chắc chắn về mép giấy, dùng cả ảnh · bấm K để chỉnh góc'):'đã scan')+(m.meta.pattern&&m.meta.pattern.type!=='none'?' · '+m.meta.pattern.label:''))}
 }catch(e){msg('Lỗi Smart Scan: '+e.message)}finally{busy(false)}}
function srcLimit(en){return Math.min(natural(en),Math.round(U.quality*1.6))}

/* ---------------- panel ---------------- */
const sec=(id,title,body,closed)=>'<section class="ss-sec'+(closed?' closed':'')+'" data-sec="'+id+'"><h3>'+title+'</h3>'+body+'</section>';
const slider=k=>{const [l,a,b]=PARAMS[k];return '<div class="ss-f" data-pf="'+k+'"><div class="ss-r"><label for="ss_'+k+'">'+l+'</label><output></output></div><input id="ss_'+k+'" type="range" min="'+a*100+'" max="'+b*100+'" data-p="'+k+'"></div>'};
const chk=(k,l,attr)=>'<label class="ss-chk"><input type="checkbox" '+(attr||'data-j')+'="'+k+'"><span>'+l+'</span></label>';
function panelHTML(){
 const modes=Scan.MODES.map(m=>'<button type="button" class="ss-mode" data-mode="'+m.id+'" title="'+esc(m.desc)+'"><b>'+m.label+'</b><span>'+esc(m.vi)+'</span></button>').join('');
 const closed=ls('closed',{ocr:false,edit:false,preset:true,clean:false,ink:false,bg:false});
 return sec('mode','Chế độ scan','<div class="ss-modes">'+modes+'</div><p class="ss-desc" data-ss-desc></p>')+
 sec('geom','Trang & phối cảnh','<div class="ss-info" data-info="geom"></div>'+chk('autoCrop','Tự nhận diện mép giấy, cắt và nắn phối cảnh')+chk('deskew','Tự chỉnh nghiêng theo dòng chữ / dòng kẻ')+
  '<div class="ss-f"><div class="ss-r"><label for="ss_aspect">Khổ giấy đầu ra</label></div><select id="ss_aspect" data-j="aspect"><option value="auto">Tự động (khớp A4 / Letter nếu gần đúng)</option><option value="free">Giữ đúng tỉ lệ đo được</option><option value="a4">A4</option><option value="letter">Letter</option><option value="legal">Legal</option></select></div>'+
  '<div class="ss-f"><div class="ss-r"><label for="ss_angle">Xoay tinh chỉnh</label><output data-out="angle"></output></div><input id="ss_angle" type="range" min="-150" max="150" data-angle></div>'+
  '<div class="ss-g3"><button type="button" class="ss-b" data-ss="rotl" title="Shift+R">↺ 90°</button><button type="button" class="ss-b" data-ss="rotr" title="R">↻ 90°</button><button type="button" class="ss-b" data-ss="corners" title="K">Sửa góc</button></div>'+
  '<div class="ss-g3"><button type="button" class="ss-b" data-ss="redetect">Nhận diện lại</button><button type="button" class="ss-b" data-ss="fullframe">Toàn ảnh</button><button type="button" class="ss-b" data-ss="uncrop" title="Bỏ vùng cắt">Bỏ cắt</button></div>')+
 sec('clean','Làm sạch',slider('flatten')+slider('crease')+slider('clean')+slider('denoise')+slider('despeckle'),closed.clean)+
 sec('ink','Nét chữ & màu',slider('boost')+slider('sharpen')+slider('sat')+slider('threshold')+'<div class="ss-f" data-pf="blueprintColour"><div class="ss-r"><label for="ss_bpc">Màu nền blueprint</label></div><input id="ss_bpc" type="color" data-p="blueprintColour" style="width:100%;height:30px;background:none;border:1px solid #2a3343;border-radius:7px"></div>',closed.ink)+
 sec('bg','Nền giấy (chấm, ô ly, kẻ ngang)','<div class="ss-info" data-info="pattern"></div><div class="ss-f"><div class="ss-r"><label for="ss_pat">Xóa nền kẻ / chấm</label></div><select id="ss_pat" data-p="pattern"><option value="auto">Tự động (khi nhận diện chắc chắn)</option><option value="on">Luôn xóa</option><option value="off">Giữ nguyên nền giấy</option></select></div>'+slider('patternStrength')+'<p class="ss-small">Nét bút đậm hơn dòng kẻ, hoặc cắt ngang qua dòng kẻ, luôn được giữ lại.</p>',closed.bg)+
 sec('edit','Chỉnh sửa thủ công','<div class="ss-g2">'+TOOLS.slice(2).map(([id,t])=>'<button type="button" class="ss-b" data-ptool="'+id+'" title="'+t+'">'+ico(id)+({crop:'Cắt',brush:'Khôi phục',eraser:'Tẩy',lasso:'Lasso',protect:'Bảo vệ'})[id]+'</button>').join('')+'<button type="button" class="ss-b" data-ptool="move">'+ico('move')+'Xem</button></div>'+
  '<div class="ss-f"><div class="ss-r"><label for="ss_lop">Lasso dùng để</label></div><select id="ss_lop" data-lop><option value="protect">Bảo vệ vùng (giữ nguyên ảnh)</option><option value="erase">Tẩy trắng vùng</option><option value="restore">Khôi phục nét gốc trong vùng</option></select></div>'+
  '<div class="ss-f"><div class="ss-r"><label for="ss_bs">Cỡ cọ</label><output data-out="brush"></output></div><input id="ss_bs" type="range" min="3" max="80" data-brush></div>'+
  '<div class="ss-info" data-info="edits"></div><div class="ss-g2"><button type="button" class="ss-b" data-ss="popEdit">Bỏ thao tác cuối</button><button type="button" class="ss-b dng" data-ss="clearEdits">Xóa mọi chỉnh tay</button></div>'+
  '<button type="button" class="ss-b ss-wide" data-ss="autoProtect" title="Dùng Semantic Vision (Human Face Vision) tìm ảnh chân dung trên trang và tự thêm vùng bảo vệ">Tự bảo vệ ảnh chân dung (Semantic Vision)</button>',closed.edit)+
 sec('ocr','OCR · đọc chữ và số','<div class="ss-f"><div class="ss-r"><label for="ss_oe">Bộ máy OCR</label></div><select id="ss_oe" data-u="ocrEngine"><option value="auto">Tự động (theo chế độ scan)</option><option value="tesseract">Chữ in · Tesseract (nhanh)</option><option value="vietocr">Chữ viết tay tiếng Việt · VietOCR</option><option value="senocr">Chữ viết tay tiếng Việt · SenOCR-Vi (chính xác hơn, chậm hơn)</option></select></div>'+
  '<div class="ss-g2">'+chk('vie','Tiếng Việt','data-lang')+chk('eng','Tiếng Anh / số','data-lang')+'</div><button type="button" class="ss-b pri ss-wide" data-ss="ocr">Nhận dạng chữ (OCR)</button><button type="button" class="ss-b ss-wide" data-ss="ocrCancel" hidden>Dừng OCR</button><div class="ss-info" data-info="ocr"></div>'+chk('showOcr','Hiện khung chữ trên trang (nhấp đúp vào khung để sửa)','data-u')+
  '<div class="ss-rev" data-rev hidden><div class="ss-zoom" data-zoom hidden><canvas></canvas><div class="ss-zi"></div></div>'+
  '<div class="ss-g2"><button type="button" class="ss-b" data-ss="ocrNextLow" title="Tới dòng tin cậy thấp kế tiếp chưa xem (N)">Dòng cần xem kế tiếp</button><button type="button" class="ss-b" data-ss="ocrCompare" title="Chạy thêm bộ máy còn lại để so sánh từng dòng. Không tự gộp: bạn chọn bản đúng.">So sánh 2 bộ máy</button></div>'+
  chk('ocrOnlyLow','Chỉ hiện dòng cần xem lại','data-u')+'<div class="ss-ocr" data-ocr></div>'+
  '<p class="ss-small">Enter: xác nhận dòng và sang dòng sau · ↑ ↓ chuyển dòng · ✓ xác nhận · ↺ bỏ phần tự sửa dấu. Màu: cam = tin cậy thấp, xanh lá = đã xác nhận / đã sửa. Chạy lại OCR vẫn giữ các dòng bạn đã sửa / xác nhận.</p>'+
  '<div class="ss-g2"><button type="button" class="ss-b" data-ss="confirmAll" title="Đánh dấu mọi dòng còn lại là đã xem">Xác nhận tất cả</button><button type="button" class="ss-b" data-ss="copyText">Sao chép chữ</button></div>'+
  '<div class="ss-g2"><button type="button" class="ss-b" data-ss="saveTxt">Lưu .txt</button><button type="button" class="ss-b" data-ss="saveJson" title="Toàn bộ kết quả: vị trí, chữ, độ tin cậy, bộ máy / phiên bản model, trạng thái xác nhận">Lưu .json</button></div>'+
  chk('ocrOnlyReviewed','Khi xuất TXT / JSON / PDF: chỉ lấy dòng đã xác nhận hoặc đã sửa','data-u')+'</div>',closed.ocr)+
 sec('preset','Preset & cấu hình','<div class="ss-f"><select data-preset></select></div><div class="ss-g2"><button type="button" class="ss-b" data-ss="applyPreset">Áp dụng</button><button type="button" class="ss-b dng" data-ss="delPreset">Xóa preset</button></div>'+
  '<div class="ss-f"><input class="ss-in" data-pname placeholder="Tên preset mới…" maxlength="40"></div><button type="button" class="ss-b ss-wide" data-ss="savePreset">Lưu cài đặt hiện tại thành preset</button>'+
  '<div class="ss-g2"><button type="button" class="ss-b" data-ss="setDefault" title="Ảnh mới mở sẽ dùng chế độ và cài đặt này">Đặt làm mặc định</button><button type="button" class="ss-b" data-ss="applyAll">Áp dụng cho mọi ảnh</button></div>'+
  '<div class="ss-g2"><button type="button" class="ss-b" data-ss="exportCfg">Xuất cấu hình .json</button><button type="button" class="ss-b" data-ss="importCfg">Nhập cấu hình</button></div><input type="file" accept=".json,application/json" data-cfgfile hidden>',closed.preset)+
 sec('export','Xuất bản scan','<div class="ss-g3">'+['png','jpeg','pdf'].map(f=>'<button type="button" class="ss-b" data-fmt="'+f+'">'+(f==='jpeg'?'JPG':f.toUpperCase())+'</button>').join('')+'</div>'+
  '<div class="ss-f"><div class="ss-r"><label for="ss_es">Độ phân giải</label></div><select id="ss_es" data-u="exportSize"><option value="0">Gốc (tối đa 5000px)</option><option value="3508">300 dpi A4 (3508px)</option><option value="2480">200 dpi A4 (2480px)</option><option value="1600">Nhẹ (1600px)</option></select></div>'+
  '<div data-pdfonly><div class="ss-f"><div class="ss-r"><label for="ss_ps">Khổ trang PDF</label></div><select id="ss_ps" data-u="pdfSize"><option value="auto">Tự động</option><option value="a4">A4</option><option value="letter">Letter</option><option value="fit">Theo ảnh</option></select></div>'+
  chk('pdfOcr','PDF tìm kiếm được (kèm lớp chữ OCR)','data-u')+'</div>'+
  '<button type="button" class="ss-b pri ss-wide" data-ss="export">Xuất trang này</button><button type="button" class="ss-b ss-wide" data-ss="exportAll">Xuất tất cả ảnh (hàng loạt)</button><div class="ss-prog" hidden><i></i></div><button type="button" class="ss-b ss-wide" data-ss="cancel" hidden>Dừng</button>'+
  '<p class="ss-small">Xử lý không phá hủy: ảnh gốc không bị sửa. Mỗi ảnh nhớ cấu hình riêng (lưu trên máy) và được dựng lại từ ảnh gốc ở độ phân giải xuất.</p>');
}
function buildPanel(){if(!panel)return;const en=U.entry,pg=en?page(en):null,job=pg?pg.job:defaults(),p=Object.assign({},Scan.MODE[job.mode].params,job.params);
 panel.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('on',b.dataset.mode===job.mode));panel.querySelector('[data-ss-desc]').textContent=Scan.MODE[job.mode].desc;
 panel.querySelectorAll('[data-j]').forEach(i=>{if(i.type==='checkbox')i.checked=!!job[i.dataset.j];else i.value=job[i.dataset.j]});
 panel.querySelectorAll('[data-p]').forEach(i=>{const k=i.dataset.p;if(i.type==='range'){i.value=Math.round(p[k]*100);i.closest('.ss-f').querySelector('output').textContent=Math.round(p[k]*100)}else i.value=p[k]});
 const show=(k,on)=>{const f=panel.querySelector('[data-pf="'+k+'"]');if(f)f.hidden=!on};show('sat',p.colour==='colour');show('threshold',p.colour==='bw');show('blueprintColour',p.colour==='blueprint');
 const a=panel.querySelector('[data-angle]');a.value=Math.round((job.angle||0)*10);panel.querySelector('[data-out=angle]').textContent=(job.angle||0).toFixed(1)+'°';
 panel.querySelector('[data-brush]').value=Math.round(U.brush*1000);panel.querySelector('[data-out=brush]').textContent=(U.brush*100).toFixed(1)+'%';panel.querySelector('[data-lop]').value=U.lassoOp;
 panel.querySelectorAll('[data-lang]').forEach(i=>i.checked=U.langs.includes(i.dataset.lang));panel.querySelectorAll('[data-u]').forEach(i=>{if(i.type==='checkbox')i.checked=!!U[i.dataset.u];else i.value=U[i.dataset.u]});
 panel.querySelectorAll('[data-fmt]').forEach(b=>b.classList.toggle('on',b.dataset.fmt===U.fmt));panel.querySelector('[data-pdfonly]').hidden=U.fmt!=='pdf';
 const ps=panel.querySelector('[data-preset]'),up=userPresets();ps.innerHTML='<optgroup label="Chế độ có sẵn">'+Scan.MODES.map(m=>'<option value="m:'+m.id+'">'+m.label+' · '+esc(m.vi)+'</option>').join('')+'</optgroup>'+(up.length?'<optgroup label="Preset của bạn">'+up.map((x,i)=>'<option value="u:'+i+'">'+esc(x.name)+'</option>').join('')+'</optgroup>':'');
 panel.querySelectorAll('button[data-ss]').forEach(b=>{if(!['setDefault','exportCfg','importCfg','savePreset','applyPreset','delPreset','cancel'].includes(b.dataset.ss))b.disabled=!en});
 updateInfo();updateUndo();refreshTools()}
function updateInfo(){if(!panel)return;const en=U.entry,pg=en&&en.scan,m=pg&&pg.result&&pg.result.meta,set=(k,h,warn)=>{const e=panel.querySelector('[data-info="'+k+'"]');if(e){e.innerHTML=h;e.classList.toggle('warn',!!warn)}};
 if(!pg){set('geom','Chưa có ảnh');set('pattern','—');set('edits','—');set('ocr','');return}
 const j=pg.job,d=pg.detected;let g;
 if(j.quad)g='<b>'+(j.quadSource==='manual'?'Khung giấy chỉnh tay':'Đã tìm thấy mép giấy')+'</b>'+(d&&j.quadSource!=='manual'?' · tin cậy '+Math.round(d.confidence*100)+'%':'');
 else if(j.autoCrop&&d&&d.method!=='full')g='<b>Mép giấy chưa chắc chắn</b> ('+Math.round(d.confidence*100)+'%) · đang dùng cả ảnh. Bấm "Sửa góc" để xem khung đề xuất (vàng) và kéo 4 góc.';
 else g='<b>Dùng toàn bộ ảnh</b>'+(j.autoCrop?' · không thấy mép giấy rõ ràng':'');
 if(m)g+='<br>Trang '+m.width+' × '+m.height+(m.paper?' · khổ '+(Math.abs(m.paper-Math.SQRT2)<.01?'A4':'Letter/Legal'):'')+(j.deskew?' · nghiêng '+((j.skew||0)>0?'+':'')+(j.skew||0).toFixed(1)+'°':'')+(j.rotate?' · xoay '+j.rotate*90+'°':'')+(j.crop?' · đã cắt':'')+(m.inverted?' · ảnh blueprint gốc (nền tối) đã được đảo':'');
 set('geom',g,!j.quad&&j.autoCrop&&d&&d.method!=='full');
 const pt=m&&m.pattern;set('pattern',!m?'…':!pt?'Không kiểm tra (đang giữ nguyên nền giấy)':pt.type==='none'?'Không thấy dòng kẻ / ô / chấm trên giấy':'<b>'+esc(pt.label)+'</b><br>khoảng cách '+(pt.spacing||'?')+' px · độ đều '+Math.round(pt.confidence*100)+'%'+(m.patternRemoved?' · đã xóa '+m.patternRemoved.toLocaleString('vi-VN')+' điểm ảnh':pt.confidence<.5?' · chưa chắc chắn nên chưa xóa (chọn "Luôn xóa")':''));
 const c={protect:0,erase:0,restore:0};for(const e of j.edits)c[e.op]++;set('edits',j.edits.length?'Bảo vệ: <b>'+c.protect+'</b> · Tẩy: <b>'+c.erase+'</b> · Khôi phục: <b>'+c.restore+'</b>':'Chưa có chỉnh tay. Các thao tác được lưu như lớp riêng, sửa/bỏ được bất cứ lúc nào.');
 const o=pg.ocr,ok=o&&o.sig===geomSig(j);set('ocr',!o?(window.T17VisionEngine&&window.T17VisionEngine.available?'Chưa nhận dạng. OCR chạy offline bằng module Text & Number Vision.':'OCR cần bản desktop có module Text & Number Vision (Cài đặt → AI Module Manager).'):(ok?'<b>'+o.lines.length+' dòng</b> · '+o.words+' từ · tin cậy TB '+Math.round(o.conf*100)+'%<br>'+esc(o.engine.label)+(o.engine.version?' '+esc(o.engine.version):'')+(o.engine.lexicon?' · từ điển':'')+' · '+(o.ms/1000).toFixed(1)+' s'+
  '<br>Cần xem lại: <b>'+o.review.low+'</b> · đã xác nhận: <b>'+o.review.confirmed+'</b> · đã sửa: <b>'+o.review.edited+'</b>'+(o.compared?' · đã so sánh '+Object.keys(o.compared).length+' bộ máy':''):'Trang đã thay đổi hình học sau khi OCR · bấm Nhận dạng lại'),o&&!ok);
 {const b=panel.querySelector('[data-ocr]');if(!b||!b.dataset.lock)renderOcrList()}}
function migrateOcr(o){if(!o||!o.lines)return null;if(o.schema)return Doc.stats(o); // saved by v0.9 or earlier
 const d=Doc.fromDetections(o.lines.map(l=>({text:l.text,bbox:l.bbox,words:l.words||[],confidence:l.conf})),{engine:'tesseract',languages:o.langs,ms:o.ms,at:o.at,sig:o.sig});
 o.lines.forEach((l,i)=>{if(l.edited&&d.lines[i])d.lines[i].status='edited'});return Doc.stats(d)}
function rowHtml(o,l,i){const low=Doc.isLow(o,l),st=l.status,pct=Math.round(l.conf*100);
 return '<div class="ss-ol st-'+st+(low?' low':'')+(i===U.ocrSel?' sel':'')+'" data-i="'+i+'"><div class="ss-oh"><span class="ss-oc" title="Độ tin cậy của bộ máy OCR">'+pct+'%</span>'+(st!=='auto'?'<span class="ss-os">'+(st==='edited'?'đã sửa':'đã xác nhận')+'</span>':'')+(l.orphan?'<span class="ss-os warn" title="Dòng bạn đã sửa nhưng lần OCR mới không tìm thấy ở vị trí này">giữ lại</span>':'')+
  '<span class="ss-sp"></span>'+(l.raw?'<button type="button" class="ss-ob" data-oa="revert" title="Đã tự sửa dấu: '+esc(l.raw)+' → '+esc(l.text)+'. Bấm để dùng bản máy đọc gốc">↺</button>':'')+'<button type="button" class="ss-ob'+(st==='confirmed'?' on':'')+'" data-oa="confirm" title="Xác nhận dòng này đúng (Enter)">✓</button></div>'+
  '<textarea rows="1" spellcheck="false" data-i="'+i+'">'+esc(l.text)+'</textarea>'+(l.alt||[]).map((a,k)=>'<button type="button" class="ss-alt" data-oa="alt" data-k="'+k+'" title="Bộ máy khác đọc là (tin cậy '+Math.round(a.conf*100)+'%). Bấm để dùng bản này">'+esc(a.label||a.engine)+': <b>'+esc(a.text)+'</b></button>').join('')+'</div>'}
function renderOcrList(force){const rev=panel.querySelector('[data-rev]'),box2=panel.querySelector('[data-ocr]'),pg=U.entry&&U.entry.scan,o=pg&&pg.ocr;if(!rev)return;
 if(!o||!o.lines.length){rev.hidden=true;box2.innerHTML='';box2.dataset.for='';return}rev.hidden=false;
 const key=o.at+':'+o.lines.length+':'+U.ocrOnlyLow+':'+(o.compared?Object.keys(o.compared).join():'');if(!force&&box2.dataset.for===key&&box2.childElementCount)return;box2.dataset.for=key;
 box2.innerHTML=o.lines.map((l,i)=>U.ocrOnlyLow&&!Doc.isLow(o,l)&&i!==U.ocrSel?'':rowHtml(o,l,i)).join('')||'<p class="ss-small">Không còn dòng nào cần xem lại.</p>';zoomLine()}
function refreshRow(i){const pg=U.entry&&U.entry.scan,o=pg&&pg.ocr,r=panel.querySelector('.ss-ol[data-i="'+i+'"]');if(!o||!r)return;const t=r.querySelector('textarea'),had=document.activeElement===t,pos=had?t.selectionStart:0;
 const tmp=document.createElement('div');tmp.innerHTML=rowHtml(o,o.lines[i],i);const n=tmp.firstChild;r.replaceWith(n);if(had){const nt=n.querySelector('textarea');nt.focus();nt.setSelectionRange(pos,pos)}}
function ocrChanged(i){const en=U.entry;if(i!=null)refreshRow(i);updateInfoOnly();drawOverlay();save(en);if(H.history)try{H.history.note&&H.history.note('scan.ocr')}catch(e){}}
function updateInfoOnly(){const keep=panel.querySelector('[data-ocr]');keep.dataset.lock='1';updateInfo();delete keep.dataset.lock}
function selectLine(i,focus){U.ocrSel=i;panel.querySelectorAll('.ss-ol.sel').forEach(e=>e.classList.remove('sel'));const r=panel.querySelector('.ss-ol[data-i="'+i+'"]');if(r){r.classList.add('sel');if(focus){const t=r.querySelector('textarea');t.focus();r.scrollIntoView({block:'nearest'})}}zoomLine();drawOverlay()}
// Zoomed crop of the selected line from the scanned page, low-confidence words outlined.
function zoomLine(){const z=panel.querySelector('[data-zoom]'),pg=U.entry&&U.entry.scan,o=pg&&pg.ocr,l=o&&o.lines[U.ocrSel],src=pg&&pg.result&&pg.result.canvas;
 if(!z)return;if(!l||!src||o.sig!==geomSig(pg.job)){z.hidden=true;return}z.hidden=false;
 const W=src.width,Hh=src.height,b=l.bbox,pad=b.h*Hh*.35,sx=Math.max(0,b.x*W-pad),sy=Math.max(0,b.y*Hh-pad),sw=Math.min(W-sx,b.w*W+2*pad),sh=Math.min(Hh-sy,b.h*Hh+2*pad);
 const c=z.querySelector('canvas'),maxW=Math.max(200,z.clientWidth||300),k=Math.min(4,maxW/sw,110/sh);c.width=Math.max(1,Math.round(sw*k));c.height=Math.max(1,Math.round(sh*k));
 const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(src,sx,sy,sw,sh,0,0,c.width,c.height);
 x.lineWidth=2;for(const w of l.words||[]){if(!w.bbox||w.conf>=(o.lowBelow||.6)*.75)continue;x.strokeStyle='#f2a65a';x.strokeRect((w.bbox.x*W-sx)*k,(w.bbox.y*Hh-sy)*k,w.bbox.w*W*k,w.bbox.h*Hh*k)}
 const lw=(l.words||[]).filter(w=>w.conf<(o.lowBelow||.6)*.75).map(w=>w.text);
 z.querySelector('.ss-zi').textContent='Dòng '+(U.ocrSel+1)+'/'+o.lines.length+' · tin cậy '+Math.round(l.conf*100)+'%'+(lw.length?' · từ cần xem: '+lw.join(', '):'')+(l.changes&&l.changes.length?' · tự sửa dấu: '+l.changes.map(c=>c.from+'→'+c.to).join(', '):'')}
function focusOcr(i){const s=panel.querySelector('[data-sec=ocr]');s.classList.remove('closed');if(U.ocrOnlyLow){U.ocrOnlyLow=false;panel.querySelector('[data-u=ocrOnlyLow]').checked=false;renderOcrList(true)}selectLine(i,true)}
// Enter in an OCR line (registered in T17Keys, scope scan): confirm it and go to the next one.
function ocrField(){const a=document.activeElement;return a&&a.tagName==='TEXTAREA'&&a.closest&&a.closest('.ss-ocr')?a:null}
function confirmAndNext(e){const t=ocrField();if(!t||e&&e.isComposing)return;const box2=panel.querySelector('[data-ocr]'),o=U.entry.scan.ocr,i=+t.dataset.i;Doc.confirm(o,i);ocrChanged(i);
 const rows=[...box2.querySelectorAll('.ss-ol')].map(r=>+r.dataset.i),k=rows.indexOf(i);if(k>=0&&k<rows.length-1)selectLine(rows[k+1],true)}
// Up / Down in a one-line OCR field: previous / next line of the list (multi-line text keeps the caret keys).
function stepLine(d){const t=ocrField();if(!t)return;const rows=[...panel.querySelectorAll('[data-ocr] .ss-ol')].map(r=>+r.dataset.i),k=rows.indexOf(+t.dataset.i)+d;if(k>=0&&k<rows.length)selectLine(rows[k],true)}
const oneLine=()=>{const t=ocrField();return !!t&&!t.value.includes('\n')};
function nextLow(){const o=U.entry&&U.entry.scan&&U.entry.scan.ocr;if(!o)return msg('Chưa có kết quả OCR');const n=o.lines.length;for(let d=1;d<=n;d++){const i=((U.ocrSel<0?-1:U.ocrSel)+d)%n;if(Doc.isLow(o,o.lines[i])){focusOcr(i);return}}msg('Không còn dòng tin cậy thấp chưa xem')}
function bindOcrList(){const box2=panel.querySelector('[data-ocr]');
 box2.addEventListener('focusin',e=>{const t=e.target.closest('textarea');if(t)selectLine(+t.dataset.i)});
 box2.addEventListener('input',e=>{const t=e.target.closest('textarea');if(!t)return;const o=U.entry.scan.ocr,i=+t.dataset.i,was=o.lines[i].status;Doc.edit(o,i,t.value);if(o.lines[i].status!==was)ocrChanged(i);else{updateInfoOnly();save(U.entry)}});
 box2.addEventListener('click',e=>{const b=e.target.closest('[data-oa]');if(!b)return;const r=b.closest('.ss-ol'),i=+r.dataset.i,o=U.entry.scan.ocr,a=b.dataset.oa;
  if(a==='confirm')Doc.confirm(o,i,o.lines[i].status!=='confirmed');else if(a==='revert')Doc.revert(o,i);else if(a==='alt')Doc.useAlt(o,i,+b.dataset.k);
  ocrChanged(i);selectLine(i,a!=='confirm')})}
function bindPanel(){bindOcrList();
 panel.addEventListener('click',e=>{const h=e.target.closest('.ss-sec>h3');if(h){const s=h.parentElement;s.classList.toggle('closed');const c=ls('closed',{});c[s.dataset.sec]=s.classList.contains('closed');lss('closed',c);return}
  const m=e.target.closest('[data-mode]');if(m&&U.entry){const pg=page(U.entry);if(pg.job.mode!==m.dataset.mode){pg.job.mode=m.dataset.mode;pg.job.params=Object.assign({},Scan.MODE[m.dataset.mode].params);commit();buildPanel();render();msg('Chế độ '+Scan.MODE[m.dataset.mode].label+' · '+Scan.MODE[m.dataset.mode].desc)}return}
  const t=e.target.closest('[data-ptool]');if(t){setTool(t.dataset.ptool);return}
  const f=e.target.closest('[data-fmt]');if(f){U.fmt=f.dataset.fmt;lss('fmt',U.fmt);buildPanel();return}
  const b=e.target.closest('button[data-ss]');if(b&&!b.disabled)act(b.dataset.ss)});
 panel.addEventListener('input',e=>{const i=e.target,en=U.entry;
  if(i.dataset.p&&en){const pg=page(en),k=i.dataset.p;pg.job.params[k]=i.type==='range'?+i.value/100:i.value;if(i.type==='range')i.closest('.ss-f').querySelector('output').textContent=i.value;scheduleRender()}
  else if(i.dataset.angle!=null&&en){const pg=page(en);pg.job.angle=+i.value/10;panel.querySelector('[data-out=angle]').textContent=pg.job.angle.toFixed(1)+'°';scheduleRender()}
  else if(i.dataset.brush!=null){U.brush=+i.value/1000;panel.querySelector('[data-out=brush]').textContent=(U.brush*100).toFixed(1)+'%';drawOverlay()}});
 panel.addEventListener('change',e=>{const i=e.target,en=U.entry;
  if(i.dataset.j&&en){const pg=page(en),k=i.dataset.j;pg.job[k]=i.type==='checkbox'?i.checked:i.value;if(k==='autoCrop'){pg.detected=null;pg.job.quad=null;pg.job.skew=null;pg.job.crop=null;pg.toldDetect=false}if(k==='deskew')pg.job.skew=null;commit();render();buildPanel()}
  else if(i.dataset.p||i.dataset.angle!=null){commit();if(i.tagName==='SELECT')render()}
  else if(i.dataset.lop!=null){U.lassoOp=i.value;if(U.tool==='lasso')setTool('lasso')}
  else if(i.dataset.lang){U.langs=[...panel.querySelectorAll('[data-lang]:checked')].map(x=>x.dataset.lang);if(!U.langs.length){U.langs=['eng'];i.checked=true}lss('langs',U.langs)}
  else if(i.dataset.u){const k=i.dataset.u;U[k]=i.type==='checkbox'?i.checked:i.value;lss(k,U[k]);if(k==='showOcr')drawOverlay();if(k==='ocrOnlyLow')renderOcrList(true)}
  else if(i.dataset.cfgfile!=null&&i.files[0]){importCfg(i.files[0]);i.value=''}});
 panel.addEventListener('dblclick',e=>{const i=e.target;if(i.dataset&&i.dataset.p&&i.type==='range'&&U.entry){const pg=page(U.entry),k=i.dataset.p;pg.job.params[k]=Scan.MODE[pg.job.mode].params[k];commit();buildPanel();render()}});
}

/* ---------------- actions ---------------- */
function rotate(k){const en=U.entry;if(!en)return;const pg=page(en),j=pg.job;j.rotate=(((j.rotate||0)+k)%4+4)%4;j.edits=Scan.rotateEdits(j.edits,k);
 if(j.crop){const f=[p=>p,p=>[1-p[1],p[0]],p=>[1-p[0],1-p[1]],p=>[p[1],1-p[0]]][((k%4)+4)%4],a=f([j.crop[0],j.crop[1]]),b=f([j.crop[2],j.crop[3]]);j.crop=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])]}
 if(pg.ocr)pg.ocr.sig='stale';commit();if(U.view==='page')setView('result');else render();msg('Đã xoay '+(k>0?'phải':'trái')+' 90°')}
function applyCrop(){const en=U.entry,r=U.pendingCrop;if(!en||!r)return;const pg=page(en),a=toPage([r[0],r[1]]),b=toPage([r[2],r[3]]);pg.job.crop=[a[0],a[1],b[0],b[1]];U.pendingCrop=null;setHint('');commit();U.zoom='fit';render();msg('Đã cắt khung · "Bỏ cắt" để lấy lại cả trang')}
function act(a){const en=U.entry,pg=en&&page(en);
 switch(a){
  case 'undo':return undo();case 'redo':return redo();case 'fit':U.zoom='fit';layout();drawOverlay();return;
  case 'rotl':return rotate(-1);case 'rotr':return rotate(1);case 'corners':return setTool('corners');
  case 'redetect':if(!en)return;pg.job.quad=null;pg.detected=null;pg.job.autoCrop=true;pg.job.skew=null;pg.job.crop=null;pg.toldDetect=false;commit();buildPanel();if(U.view==='page')render();else setView('result');return;
  case 'fullframe':if(!en)return;pg.job.quad=[[0,0],[1,0],[1,1],[0,1]];pg.job.quadSource='manual';pg.job.skew=null;pg.job.crop=null;commit();buildPanel();render();msg('Dùng toàn bộ ảnh (không cắt mép)');return;
  case 'uncrop':if(!en)return;pg.job.crop=null;U.pendingCrop=null;commit();render();return;
  case 'popEdit':if(!en||!pg.job.edits.length)return;pg.job.edits.pop();commit();render();return;
  case 'clearEdits':if(!en||!pg.job.edits.length)return;pg.job.edits=[];commit();render();msg('Đã xóa mọi chỉnh tay (Ctrl+Z để lấy lại)');return;
  case 'autoProtect':return autoProtect();case 'ocr':return ocrNow();
  case 'ocrCancel':try{V().cancel()}catch(e){}return;case 'ocrCompare':return compareNow();case 'ocrNextLow':return nextLow();
  case 'confirmAll':if(pg&&pg.ocr){pg.ocr.lines.forEach((l,i)=>Doc.confirm(pg.ocr,i));ocrChanged();renderOcrList(true);msg('Đã xác nhận '+pg.ocr.lines.length+' dòng')}else msg('Chưa có kết quả OCR');return;
  case 'saveJson':if(pg&&pg.ocr){const d=JSON.parse(Doc.toJSON(pg.ocr,{image:en.name,scanMode:pg.job.mode,app:'T17 Sketch Studio'}));if(U.ocrOnlyReviewed)d.lines=d.lines.filter(Doc.reviewed);saveBlob(new Blob([JSON.stringify(d,null,1)],{type:'application/json'}),base(en.name)+'_ocr.json');msg('Đã lưu '+d.lines.length+' dòng (.json)')}else msg('Chưa có kết quả OCR');return;
  case 'copyText':if(pg&&pg.ocr){const t=textOf(pg.ocr);(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(()=>msg('Đã sao chép '+t.length+' ký tự'),()=>msg('Không sao chép được'))}else msg('Chưa có kết quả OCR');return;
  case 'saveTxt':if(pg&&pg.ocr)saveBlob(new Blob([textOf(pg.ocr)],{type:'text/plain;charset=utf-8'}),base(en.name)+'_scan.txt');else msg('Chưa có kết quả OCR');return;
  case 'applyPreset':{const v=panel.querySelector('[data-preset]').value;if(!en)return;if(v.startsWith('m:')){pg.job.mode=v.slice(2);pg.job.params=Object.assign({},Scan.MODE[pg.job.mode].params)}else{const p=userPresets()[+v.slice(2)];if(p)applyPreset(pg.job,p)}commit();buildPanel();render();msg('Đã áp dụng preset');return}
  case 'savePreset':{const inp=panel.querySelector('[data-pname]'),name=inp.value.trim()||('Preset '+(userPresets().length+1));const job=pg?pg.job:defaults(),list=userPresets().filter(p=>p.name!==name);list.push(presetOf(job,name));lss('presets',list);inp.value='';buildPanel();msg('Đã lưu preset "'+name+'"');return}
  case 'delPreset':{const v=panel.querySelector('[data-preset]').value;if(!v.startsWith('u:'))return msg('Chỉ xóa được preset do bạn tạo');const list=userPresets();const p=list.splice(+v.slice(2),1)[0];lss('presets',list);buildPanel();msg('Đã xóa preset "'+(p&&p.name)+'"');return}
  case 'setDefault':{const job=pg?pg.job:defaults();lss('defaults',presetOf(job,'default'));msg('Ảnh mới sẽ dùng chế độ '+Scan.MODE[job.mode].label+' và cài đặt hiện tại');return}
  case 'applyAll':{if(!en)return;const p=presetOf(pg.job,'all');let n=0;for(const e of H.images()){if(e===en)continue;const q=page(e);applyPreset(q.job,p);q.job.autoCrop=pg.job.autoCrop;commit(e);n++}msg('Đã áp dụng chế độ và cài đặt cho '+n+' ảnh khác (khung giấy, vùng cắt, chỉnh tay của từng ảnh được giữ)');return}
  case 'exportCfg':{const job=pg?pg.job:defaults();saveBlob(new Blob([JSON.stringify({type:'t17-smart-scan',version:1,preset:presetOf(job,'export'),presets:userPresets(),job:pg?job:null},null,1)],{type:'application/json'}),'T17-SmartScan-config.json');return}
  case 'importCfg':panel.querySelector('[data-cfgfile]').click();return;
  case 'export':return exportCurrent();case 'exportAll':return exportAll();case 'cancel':U.cancel=true;msg('Đang dừng…');return;
 }}
async function importCfg(file){try{const o=JSON.parse(await file.text());if(o.type!=='t17-smart-scan')throw new Error('không phải tệp cấu hình Smart Scan');
 if(Array.isArray(o.presets)){const list=userPresets();for(const p of o.presets)if(p&&p.name&&Scan.MODE[p.mode]&&!list.some(x=>x.name===p.name))list.push(p);lss('presets',list)}
 if(o.preset&&Scan.MODE[o.preset.mode]&&U.entry){const pg=page(U.entry);applyPreset(pg.job,o.preset);if(o.job&&o.job.edits&&confirmJob(o.job))Object.assign(pg.job,{quad:o.job.quad,crop:o.job.crop,rotate:o.job.rotate,angle:o.job.angle,edits:o.job.edits,quadSource:o.job.quad?'manual':null});commit();render()}
 buildPanel();msg('Đã nhập cấu hình Smart Scan')}catch(e){msg('Không nhập được cấu hình: '+e.message)}}
function confirmJob(j){return Array.isArray(j.edits)&&(!j.quad||j.quad.length===4)}
function textOf(o){return Doc.toText(o,{onlyReviewed:U.ocrOnlyReviewed})}

/* ---------------- OCR & Semantic Vision ---------------- */
function V(){const v=window.T17VisionEngine;if(!v||!v.available)throw new Error('OCR / Semantic Vision chỉ có trong bản desktop, với module đã cài trong AI Module Manager');return v}
async function renderAt(en,limit,noCache){const pg=page(en),sl=Math.min(natural(en),SRC_MAX),m=await Eng.run('process',en.id+'@'+sl,pixels(en,sl),{scanJob:exportJob(pg),limit,noCache:!!noCache});absorb(pg,m.meta);return {canvas:canvasOf(m),meta:m.meta}}
function hash(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return (h>>>0).toString(36)}
async function planOk(id){const v=window.T17VisionEngine;if(!v||!v.host)return false;try{const r=await v.host.plan(id);return !!(r&&r.ok)}catch(e){return false}}
// Which engine to use: the user's choice, or by scan mode (handwriting / sketch -> the best installed handwriting
// engine: SenOCR-Vi, else VietOCR). Nothing is merged between engines; "So sánh" only adds alternatives.
const NEED={vietocr:'Chưa cài hoặc chưa bật module "Handwriting OCR tiếng Việt (VietOCR)". Mở Cài đặt → AI Module Manager → Install (app tự tải ~40 MB, hoặc lấy từ thư mục model-packs cạnh app)',
 senocr:'Chưa cài hoặc chưa bật module "Handwriting OCR tiếng Việt · SenOCR-Vi". Mở Cài đặt → AI Module Manager → Install (tải ~1 GB một lần, hoặc lấy từ thư mục model-packs cạnh app)'};
async function hasEngine(id){return id==='tesseract'||planOk(Doc.ENGINES[id].module)}
async function handEngine(){return await planOk('t17.handwriting-vl')?'senocr':await planOk('t17.handwriting-vi')?'vietocr':null}
async function engineFor(pg,want){want=want||U.ocrEngine;
 if(want==='vietocr'||want==='senocr'){if(!await hasEngine(want))throw new Error(NEED[want]);return want}
 if(want==='tesseract')return 'tesseract';
 const hand=U.langs.includes('vie')&&['handwriting','sketch'].includes(pg.job.mode)?await handEngine():null;return hand||'tesseract'}
async function runOcr(en,engine,onProgress){const v=V(),pg=page(en);const eid=engine||await engineFor(pg),E=Doc.ENGINES[eid];
 const r=await renderAt(en,Math.min(OCR_LIMIT,natural(en)*1.2|0),true);const key=(await v.imageKey(en))+':scan:'+hash(JSON.stringify(pg.job))+':'+U.langs.join('+')+':'+eid;
 const options=eid==='vietocr'?{correct:U.langs.includes('vie')}:eid==='senocr'?{}:{mode:'all',languages:U.langs};
 const out=await v.run(E.module,r.canvas,{imageKey:key,options,onProgress});
 return Doc.fromDetections(out.detections,{engine:eid,module:out.moduleId,version:out.version,languages:out.languages||['vie'],lexicon:out.lexicon,pipeline:out.meta&&out.meta.pipeline,recogniser:out.meta&&out.meta.recogniser,ms:out.ms,sig:geomSig(pg.job)})}
// New reading for the page; the user's edited / confirmed lines are carried over.
async function readPage(en,engine,onProgress){const pg=page(en),doc=await runOcr(en,engine,onProgress),c=Doc.carryOver(doc,pg.ocr);pg.ocr=doc;U.ocrSel=-1;save(en);return Object.assign(doc,{carried:c})}
function ocrRunning(on){const b=panel&&panel.querySelector('[data-ss=ocrCancel]'),g=panel&&panel.querySelector('[data-ss=ocr]');if(b)b.hidden=!on;if(g)g.disabled=on;U.ocrBusy=on}
const progressMsg=label=>p=>{const t=label+' · dòng '+Math.min(p.total,p.done+1)+'/'+p.total;msg(t);if(H.busy)H.busy(true,t)};
async function ocrNow(){const en=U.entry;if(!en||U.ocrBusy)return;let eid;try{eid=await engineFor(page(en))}catch(e){msg('OCR: '+e.message);return}const E=Doc.ENGINES[eid];
 busy(true,'OCR · '+E.label+'…');ocrRunning(true);msg('OCR đang chạy offline ('+E.label+(eid==='tesseract'?' · '+U.langs.join(' + '):'')+')…');
 try{let o=await readPage(en,eid,progressMsg('OCR · '+E.label)),why='';
  // "Tự động" on a page Tesseract is unsure of (usually handwriting scanned as a document): read it again with
  // VietOCR when that pack is installed, else say how to get it. The Tesseract reading stays as the alternative.
  if(U.ocrEngine==='auto'&&eid==='tesseract'&&Doc.handwritingLikely(o)){
   const he=await handEngine();
   if(he){const t=o,HE=Doc.ENGINES[he];why=' · Tesseract không chắc ('+Math.round(t.conf*100)+'%) nên đã đọc lại bằng '+HE.label.replace(/^.*· /,'');busyText('OCR · '+HE.label+'…');
    o=await readPage(en,he,progressMsg('OCR · '+HE.label));Doc.attachAlt(o,t);Doc.stats(o);save(en);eid=he}
   else why=' · Trang có vẻ là chữ viết tay: cài "Handwriting OCR tiếng Việt" (Cài đặt → AI Module Manager → Install) để đọc tốt hơn nhiều'}
  if(U.entry===en){updateInfo();renderOcrList(true);drawOverlay();panel.querySelector('[data-sec=ocr]').classList.remove('closed')}
  msg('OCR xong ('+Doc.ENGINES[eid].label+'): '+o.lines.length+' dòng, '+o.words+' từ trong '+(o.ms/1000).toFixed(1)+' giây · '+o.review.low+' dòng cần xem lại'+(o.carried.kept?' · giữ '+o.carried.kept+' dòng bạn đã sửa/xác nhận':'')+why)}
 catch(e){msg(e.cancelled?'Đã dừng OCR':'OCR: '+e.message)}finally{busy(false);ocrRunning(false)}}
async function compareNow(){const en=U.entry,pg=en&&page(en),o=pg&&pg.ocr;if(!o||U.ocrBusy){msg('Hãy nhận dạng trước, rồi so sánh');return}
 // every other installed engine reads the page; their readings become per-line alternatives (never merged)
 const others=[];for(const id of ['senocr','vietocr','tesseract'])if(id!==o.engine.id&&await hasEngine(id))others.push(id);
 if(!others.some(id=>id!=='tesseract')&&o.engine.id==='tesseract'){msg('So sánh cần một module chữ viết tay (VietOCR hoặc SenOCR-Vi) trong AI Module Manager');return}
 busy(true,'So sánh…');ocrRunning(true);const said=[];
 try{for(const other of others){const E=Doc.ENGINES[other];busyText('So sánh · '+E.label+'…');
   const d=await runOcr(en,other,progressMsg('So sánh · '+E.label));const n=Doc.attachAlt(o,d);Doc.stats(o);save(en);said.push(E.label.replace(/^.*· /,'')+' khác ở '+n+' dòng');if(U.entry===en){updateInfo();renderOcrList(true)}}
  msg(said.join(' · ')+' · bấm vào dòng gợi ý dưới ô chữ để dùng bản đó. Không có gì được gộp tự động.')}
 catch(e){msg(e.cancelled?'Đã dừng':'So sánh: '+e.message)}finally{busy(false);ocrRunning(false)}}
async function autoProtect(){const en=U.entry;if(!en)return;const pg=page(en);busy(true,'Semantic Vision · tìm ảnh chân dung…');
 try{const v=V(),c=pg.result&&pg.result.canvas;if(!c)throw new Error('Chưa có kết quả scan');const out=await v.run('t17.face-vision',c,{imageKey:(await v.imageKey(en))+':scanface:'+hash(geomSig(pg.job)),options:{smallFaces:true}});
  const faces=out.detections.filter(d=>d.kind==='face');for(const f of faces){const b=f.bbox,cx=b.x+b.w/2,cy=b.y+b.h/2,w=b.w*1.9,h=b.h*2.3;const a=toPage([clamp(cx-w/2,0,1),clamp(cy-h*.42,0,1)]),z=toPage([clamp(cx+w/2,0,1),clamp(cy+h*.58,0,1)]);pg.job.edits.push({op:'protect',rect:[a[0],a[1],z[0],z[1]],auto:'face'})}
  if(faces.length){commit();render()}msg(faces.length?'Đã thêm '+faces.length+' vùng bảo vệ quanh ảnh chân dung (Semantic Vision · Human Face Vision)':'Không tìm thấy ảnh chân dung trên trang')}
 catch(e){msg('Semantic Vision: '+e.message)}finally{busy(false)}}

/* ---------------- export ---------------- */
function saveBlob(blob,name){const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),8000)}
const toBlob=(c,type,q)=>new Promise(r=>c.toBlob(r,type,q));
async function deflate(u8){const s=new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'));return new Uint8Array(await new Response(s).arrayBuffer())}
function exportLimit(en){const v=+U.exportSize;return v?v:Math.min(5000,Math.round(natural(en)*1.15))}
async function pdfPage(en,c){const pg=page(en),colour=(Object.assign({},Scan.MODE[pg.job.mode].params,pg.job.params)).colour;let image;
 const hasEdits=(pg.job.edits||[]).some(e=>e.op==='protect'||e.op==='restore');
 if(colour==='bw'&&!hasEdits){const d=c.getContext('2d').getImageData(0,0,c.width,c.height);image={kind:'flate',bytes:await deflate(Pdf.grayRows(d,1)),width:c.width,height:c.height,colour:'gray',bpc:1}}
 else if(colour==='gray'&&!hasEdits){const d=c.getContext('2d').getImageData(0,0,c.width,c.height);image={kind:'flate',bytes:await deflate(Pdf.grayRows(d,8)),width:c.width,height:c.height,colour:'gray',bpc:8}}
 else image={kind:'jpeg',bytes:new Uint8Array(await (await toBlob(c,'image/jpeg',.9)).arrayBuffer()),width:c.width,height:c.height,colour:'rgb'};
 let lines=[];if(U.pdfOcr){let o=pg.ocr;if(!o||o.sig!==geomSig(pg.job)){try{o=await readPage(en)}catch(e){o=null;U.ocrMissing=e.message}}if(o)lines=Doc.linesFor(o,{onlyReviewed:U.ocrOnlyReviewed})}
 return {image,lines,size:U.pdfSize}}
async function exportCurrent(){const en=U.entry;if(!en){msg('Hãy mở ảnh trước');return}if(U.busyExport)return;U.busyExport=true;U.ocrMissing=null;
 const lim=exportLimit(en);busy(true,'Đang xuất bản scan…');try{const r=await renderAt(en,lim,true);const name=base(en.name)+'_scan';
  if(U.fmt==='pdf'){const p=await pdfPage(en,r.canvas);const bytes=Pdf.build([p],{title:base(en.name)});saveBlob(new Blob([bytes],{type:'application/pdf'}),name+'.pdf');
   msg('Đã xuất PDF '+r.canvas.width+' × '+r.canvas.height+' px, '+(bytes.length/1048576).toFixed(2)+' MB'+(p.lines.length?' · tìm kiếm được ('+p.lines.length+' dòng chữ)':U.pdfOcr?' · không có lớp chữ: '+(U.ocrMissing||'OCR không tìm thấy chữ'):''))}
  else{const b=await toBlob(r.canvas,U.fmt==='png'?'image/png':'image/jpeg',.92);saveBlob(b,name+(U.fmt==='png'?'.png':'.jpg'));msg('Đã xuất '+r.canvas.width+' × '+r.canvas.height+' px ('+(b.size/1048576).toFixed(2)+' MB)')}
 }catch(e){msg('Lỗi khi xuất: '+e.message)}finally{busy(false);U.busyExport=false}}
async function exportAll(){const list=H.images();if(!list.length||U.busyExport)return;U.busyExport=true;U.cancel=false;U.ocrMissing=null;
 const prog=panel.querySelector('.ss-prog'),bar=prog.firstChild,cancel=panel.querySelector('[data-ss=cancel]');prog.hidden=false;cancel.hidden=false;bar.style.width='0';
 const pages=[];let done=0;busy(true,'Hàng loạt…');
 try{for(let i=0;i<list.length;i++){if(U.cancel)break;const en=list[i];page(en);H.busy(true,'Smart Scan hàng loạt '+(i+1)+'/'+list.length+' · '+en.name);msg('Đang xử lý '+(i+1)+'/'+list.length+': '+en.name);
   const r=await renderAt(en,exportLimit(en),true);Eng.drop(en.id+'@'+Math.min(natural(en),SRC_MAX));
   if(U.fmt==='pdf')pages.push(await pdfPage(en,r.canvas));else{const b=await toBlob(r.canvas,U.fmt==='png'?'image/png':'image/jpeg',.92);saveBlob(b,base(en.name)+'_scan'+(U.fmt==='png'?'.png':'.jpg'))}
   done++;bar.style.width=(done/list.length*100)+'%';if(U.entry===en)updateInfo()}
  if(U.fmt==='pdf'&&pages.length){const bytes=Pdf.build(pages,{title:'T17 Smart Scan · '+pages.length+' trang'});const d=new Date(),z=n=>String(n).padStart(2,'0');saveBlob(new Blob([bytes],{type:'application/pdf'}),'T17-Scan-'+d.getFullYear()+z(d.getMonth()+1)+z(d.getDate())+'-'+z(d.getHours())+z(d.getMinutes())+'.pdf');
   const withText=pages.filter(p=>p.lines.length).length;msg('Đã xuất PDF '+pages.length+' trang ('+(bytes.length/1048576).toFixed(1)+' MB)'+(U.pdfOcr?' · '+withText+'/'+pages.length+' trang tìm kiếm được'+(U.ocrMissing?' ('+U.ocrMissing+')':''):'')+(U.cancel?' · đã dừng giữa chừng':''))}
  else msg('Đã xuất '+done+' ảnh'+(U.cancel?' (đã dừng)':'')+'. Trình duyệt có thể hỏi quyền tải nhiều tệp.')}
 catch(e){msg('Lỗi khi xuất hàng loạt: '+e.message)}finally{busy(false);H.busy(false);prog.hidden=true;cancel.hidden=true;U.busyExport=false;U.cancel=false}}

/* ---------------- keyboard (only while Smart Scan is active) ---------------- */
// Keyboard: registered in the app-wide shortcut registry (shortcuts.js), scope "scan" (declared by app.js).
function registerKeys(K){if(!K)return;const G='Smart Scan',has=()=>U.active&&!!U.entry,sc='scan';
 const T=(id,label,key)=>({id:'scan.tool.'+id,label:'Công cụ: '+label,group:G,scope:sc,keys:[key],enabled:has,run:()=>setTool(id)});
 K.registerAll([
  T('move','Di chuyển / xem','V'),T('corners','Sửa 4 góc giấy (nắn phối cảnh)','K'),T('crop','Cắt khung','X'),T('brush','Cọ khôi phục nét','B'),T('eraser','Tẩy','E'),T('lasso','Lasso (bảo vệ / tẩy / khôi phục)','L'),T('protect','Vùng bảo vệ chữ nhật','P'),
  {id:'scan.ocrConfirm',label:'OCR: xác nhận dòng đang sửa và sang dòng sau',group:G,scope:sc,keys:['Enter'],input:true,shares:'scan.enter',enabled:()=>has()&&!!ocrField(),run:confirmAndNext},
  {id:'scan.ocrPrevLine',label:'OCR: dòng trước',group:G,scope:sc,keys:['ArrowUp'],input:true,repeat:true,enabled:()=>has()&&oneLine(),run:()=>stepLine(-1)},
  {id:'scan.ocrNextLine',label:'OCR: dòng sau',group:G,scope:sc,keys:['ArrowDown'],input:true,repeat:true,enabled:()=>has()&&oneLine(),run:()=>stepLine(1)},
  {id:'scan.ocrNextLow',label:'OCR: tới dòng tin cậy thấp kế tiếp',group:G,scope:sc,keys:['N'],enabled:()=>has()&&!!(U.entry.scan&&U.entry.scan.ocr),run:nextLow},
  {id:'scan.undo',label:'Hoàn tác (Smart Scan)',group:G,scope:sc,keys:['Ctrl+Z'],repeat:true,enabled:has,run:undo},
  {id:'scan.redo',label:'Làm lại (Smart Scan)',group:G,scope:sc,keys:['Ctrl+Y','Ctrl+Shift+Z'],repeat:true,enabled:has,run:redo},
  {id:'scan.rotateRight',label:'Xoay phải 90°',group:G,scope:sc,keys:['R'],enabled:has,run:()=>rotate(1)},
  {id:'scan.rotateLeft',label:'Xoay trái 90°',group:G,scope:sc,keys:['Shift+R'],enabled:has,run:()=>rotate(-1)},
  {id:'scan.compare',label:'So sánh trước / sau',group:G,scope:sc,keys:['C'],enabled:has,run:()=>setView(U.view==='compare'?'result':'compare')},
  {id:'scan.original',label:'Xem ảnh gốc',group:G,scope:sc,keys:['O'],enabled:has,run:()=>setView(U.view==='original'?'result':'original')},
  {id:'scan.ocrBoxes',label:'Hiện / ẩn khung chữ OCR',group:G,scope:sc,keys:['T'],enabled:has,run:()=>{U.showOcr=!U.showOcr;lss('showOcr',U.showOcr);buildPanel();drawOverlay()}},
  {id:'scan.brushSmaller',label:'Cọ nhỏ hơn',group:G,scope:sc,keys:['['],repeat:true,enabled:has,run:()=>{U.brush=clamp(U.brush*.8,.003,.08);buildPanel();drawOverlay()}},
  {id:'scan.brushBigger',label:'Cọ lớn hơn',group:G,scope:sc,keys:[']'],repeat:true,enabled:has,run:()=>{U.brush=clamp(U.brush*1.25,.003,.08);buildPanel();drawOverlay()}},
  {id:'scan.fit',label:'Vừa khung',group:G,scope:sc,keys:['0','Ctrl+0'],enabled:has,run:()=>{U.zoom='fit';layout();drawOverlay()}},
  {id:'scan.actual',label:'Kích thước thật (100%)',group:G,scope:sc,keys:['1','Ctrl+1'],enabled:has,run:()=>zoomTo(1)},
  {id:'scan.zoomIn',label:'Phóng to',group:G,scope:sc,keys:['+','=','Ctrl+=','Ctrl++'],repeat:true,enabled:has,run:()=>zoomTo(U.scale*1.25)},
  {id:'scan.zoomOut',label:'Thu nhỏ',group:G,scope:sc,keys:['-','_','Ctrl+-'],repeat:true,enabled:has,run:()=>zoomTo(U.scale/1.25)},
  {id:'scan.popEdit',label:'Bỏ thao tác chỉnh tay cuối',group:G,scope:sc,keys:['Delete','Backspace'],enabled:has,run:()=>act('popEdit')},
  {id:'scan.apply',label:'Áp dụng khung cắt / nắn góc',group:G,scope:sc,keys:['Enter'],shares:'scan.enter',enabled:()=>has()&&!ocrField()&&(!!U.pendingCrop||U.view==='page'),run:()=>{if(U.pendingCrop)applyCrop();else setView('result')}},
  {id:'scan.escape',label:'Hủy thao tác / về công cụ Di chuyển',group:G,scope:sc,keys:['Escape'],override:true,enabled:has,run:()=>{if(drag){drag=null;drawOverlay()}else if(U.pendingCrop){U.pendingCrop=null;setHint('');drawOverlay()}else if(U.tool!=='move'){setTool('move');if(U.view==='page')setView('result')}else document.querySelectorAll('.menu.open').forEach(x=>x.classList.remove('open'))}},
  {id:'scan.pan',label:'Giữ để kéo ảnh tạm thời',group:G,scope:sc,keys:['Space'],fixed:true,enabled:has,run:()=>{if(!U.space){U.space=true;stage.classList.add('ss-move')}}}
 ]);
 // right click on the page: tools, views and edit actions
 K.contextMenu('#scanStage',()=>{if(!U.active)return null;if(!U.entry)return [{cmd:'file.open'},{cmd:'file.paste'}];const c=id=>({cmd:'scan.tool.'+id,checked:U.tool===id});
  return [c('move'),c('corners'),c('crop'),c('brush'),c('eraser'),c('lasso'),c('protect'),'-',{cmd:'scan.compare',checked:U.view==='compare'},{cmd:'scan.original',checked:U.view==='original'},{cmd:'scan.ocrBoxes',checked:!!U.showOcr},'-',
   {cmd:'scan.rotateLeft'},{cmd:'scan.rotateRight'},{cmd:'scan.popEdit'},{cmd:'scan.undo'},{cmd:'scan.redo'},'-',{cmd:'scan.fit'},{cmd:'scan.actual'},'-',{cmd:'file.export'},{cmd:'scan.exportAll'}]})}
function onKeyUp(e){if(e.key===' '){U.space=false;refreshTools()}}

/* ---------------- public ---------------- */
function init(host){H=host;stage=host.stage;panel=host.panel;stage.innerHTML=stageHTML();hint=stage.querySelector('.ss-hint');panel.classList.add('ss-panel');panel.innerHTML=panelHTML();bindStage();bindPanel();buildPanel();registerKeys(window.T17Keys);
 return {setActive(on){U.active=!!on;if(on){U.zoom='fit';buildPanel();render()}else{setHint('');hideLoupe()}},
  setImage(en){if(U.entry!==en){U.entry=en;U.pendingCrop=null;U.zoom='fit';if(en)page(en);buildPanel();updateUndo();if(H.onHistory)H.onHistory()}render()},
  forget(en){if(en&&en.id)Eng.forget(en.id+'@');if(U.entry===en)U.entry=null},exportCurrent,exportAll,onKeyUp,undo,redo,
  // Doc Compose: the cleaned page as a source to cut text from (same settings as the Smart Scan export)
  async cleanCanvas(en){return (await renderAt(en,Math.min(4000,natural(en)),false)).canvas},jobSig(en){return en&&en.scan?JSON.stringify(en.scan.job):'default'},
  // PDF Studio: printed text of one page picture (Tesseract, same languages as here), no scan processing
  async ocrCanvas(canvas,key){const v=V(),out=await v.run('t17.text-vision',canvas,{imageKey:key+':'+U.langs.join('+'),options:{mode:'all',languages:U.langs}});return Doc.fromDetections(out.detections,{engine:'tesseract',module:out.moduleId,version:out.version,languages:out.languages,ms:out.ms})},
  // Project files: a page's scan job, OCR text and undo history.
  serializePage(en){const pg=en&&en.scan;if(!pg)return null;return {v:1,job:pg.job,ocr:pg.ocr||null,detected:pg.detected||null,history:pg.hist?pg.hist.serialize():pg.histData||null}},
  loadPage(en,d){if(!en||!d||d.v!==1||!d.job)return false;const job=Object.assign(Scan.defaultJob(d.job.mode||'document'),d.job);
   en.scan={job,history:[],future:[],last:JSON.stringify(job),result:null,before:null,ocr:d.ocr||null,detected:d.detected||null,loaded:true,touched:true,restored:true,histData:d.history||null};
   if(U.entry===en){buildPanel();updateUndo();render()}return true},
  get history(){return U.entry?hist(page(U.entry)):null},
  state:U,job:()=>U.entry&&U.entry.scan&&U.entry.scan.job,render,runOcr,readPage,setView,setTool,act,engine:Eng,applyCrop,
  setCrop(r){U.pendingCrop=r;applyCrop()},addEdit(e){const pg=page(U.entry);pg.job.edits.push(e);commit();return render()},setMode(m){const pg=page(U.entry);pg.job.mode=m;pg.job.params=Object.assign({},Scan.MODE[m].params);commit();buildPanel();return render()}}}
window.T17ScanUI={init};
})();
