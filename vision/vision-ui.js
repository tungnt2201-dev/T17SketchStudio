/* T17 Semantic Vision — UI: Semantic panel (Studio side tab), editable overlay on the canvas,
   and the AI Module Manager dialog. Everything runs locally; without the desktop host or without
   installed modules the app stays in Classic Only and this UI only explains how to enable it. */
(function(){
'use strict';
const Scene=window.T17Semantic,Apply=window.T17SemanticApply,Eng=window.T17VisionEngine,FD=window.T17FaceDetail,RM=window.T17RasterMask,host=Eng&&Eng.host;
const $=id=>document.getElementById(id);
const esc=t=>String(t==null?'':t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=n=>'<svg class="i"><use href="#i-'+n+'"/></svg>';
const MB=b=>b==null?'–':b<1048576?(b/1024).toFixed(0)+' KB':(b/1048576).toFixed(1)+' MB';
const KIND_VI={animal:'Động vật',segment:'Vùng người (mask)',face:'Khuôn mặt',text:'Chữ / số',object:'Đồ vật',hand:'Bàn tay',pose:'Tư thế',region:'Vùng thủ công',group:'Nhóm'};
const TASK_KIND={face:'face',ocr:'text',object:'object',hand:'hand',pose:'pose',segment:'segment',animal:'animal'};
// Vietnamese names for model labels (COCO objects, hands, pose); the label itself stays in English for the data.
const LABEL_VI={person:'Người',bicycle:'Xe đạp',car:'Ô tô',motorcycle:'Xe máy',airplane:'Máy bay',bus:'Xe buýt',train:'Tàu hỏa',truck:'Xe tải',boat:'Thuyền','traffic light':'Đèn giao thông','fire hydrant':'Trụ cứu hỏa','stop sign':'Biển dừng','parking meter':'Đồng hồ đỗ xe',bench:'Ghế dài',
 bird:'Chim',cat:'Mèo',dog:'Chó',horse:'Ngựa',sheep:'Cừu',cow:'Bò',elephant:'Voi',bear:'Gấu',zebra:'Ngựa vằn',giraffe:'Hươu cao cổ',backpack:'Ba lô',umbrella:'Ô (dù)',handbag:'Túi xách',tie:'Cà vạt',suitcase:'Va li',frisbee:'Đĩa ném',skis:'Ván trượt tuyết',snowboard:'Ván trượt',
 'sports ball':'Quả bóng',kite:'Diều','baseball bat':'Gậy bóng chày','baseball glove':'Găng bóng chày',skateboard:'Ván trượt',surfboard:'Ván lướt sóng','tennis racket':'Vợt tennis',bottle:'Chai','wine glass':'Ly rượu',cup:'Cốc',fork:'Nĩa',knife:'Dao',spoon:'Thìa',bowl:'Bát',
 banana:'Chuối',apple:'Táo',sandwich:'Bánh mì kẹp',orange:'Cam',broccoli:'Bông cải',carrot:'Cà rốt','hot dog':'Xúc xích',pizza:'Pizza',donut:'Bánh vòng',cake:'Bánh ngọt',chair:'Ghế',couch:'Ghế sofa','potted plant':'Chậu cây',bed:'Giường','dining table':'Bàn ăn',toilet:'Bồn cầu',
 tv:'Tivi',laptop:'Laptop',mouse:'Chuột máy tính',remote:'Điều khiển',keyboard:'Bàn phím','cell phone':'Điện thoại',microwave:'Lò vi sóng',oven:'Lò nướng',toaster:'Máy nướng bánh',sink:'Bồn rửa',refrigerator:'Tủ lạnh',book:'Sách',clock:'Đồng hồ',vase:'Bình hoa',scissors:'Kéo',
 'teddy bear':'Gấu bông','hair drier':'Máy sấy tóc',toothbrush:'Bàn chải','hand-left':'Bàn tay trái','hand-right':'Bàn tay phải',hand:'Bàn tay','person-pose':'Tư thế người'};
const REGION_TREAT=[['face','Vẽ nét dịu hơn (như mặt)'],['preserve','Giữ nguyên ảnh gốc'],['stylize','Giữ nét đậm, dễ đọc'],['hide','Che vùng (làm mờ)']];
const MASK_COLOR={person:'#7aa2ff',hair:'#ffb35c','face-skin':'#ff7aa8','body-skin':'#ffd6a0',clothes:'#4cd6c8',others:'#c9a0ff',animal:'#9be36b','magic-select':'#ffe066'};
const OCR_MODES=[['all','All Text · toàn bộ văn bản'],['numbers','Numbers Only · số, ngày, số đo'],['alnum','Alphanumeric · mã chữ + số'],['regions','Detect Regions · chỉ vùng chữ']];
const TEXT_TREAT=[['preserve','Preserve Text · giữ nguyên chữ (bỏ qua filter)'],['stylize','Stylize Text · vẫn vẽ nhưng giữ dễ đọc'],['hide','Hide Text · che vùng chữ (không phục hồi nền)'],['none','Không xử lý riêng']];
const LS=k=>{try{return JSON.parse(localStorage.getItem('t17v.'+k))}catch(e){return null}},SS=(k,v)=>{try{localStorage.setItem('t17v.'+k,JSON.stringify(v))}catch(e){}};
const U=Object.assign({modules:{},ocrMode:'all',langs:['vie','eng'],textTreat:'preserve',gpu:false,smallFaces:true,unsureFaces:false,overlay:true,kinds:{face:true,landmarks:true,parts:true,text:true,object:true,hand:true,pose:true,region:true,group:true},
  protect:{enabled:true,faceCalm:.7,faceFeather:.5,textFeather:.25}},LS('ui')||{});
U.kinds=Object.assign({parts:true,segment:true,animal:true},U.kinds);if(!Array.isArray(U.partSel))U.partSel=['leftEye','rightEye','leftIris','rightIris','leftBrow','rightBrow','nose','lips'];
const saveUI=()=>SS('ui',U);
let editParts=false;
const magic={active:false,strokes:[],objId:null,busy:false};// Magic Select session (interactive segmentation)// Face Details: dragging the points of the selected face's parts
let App=null,mods=[],running=false,sel=new Set(),drawKind=null,lastReport='',pane=null;

/* ---------------- module list ---------------- */
async function refreshModules(){if(!host){mods=[];return mods}const r=await host.list();mods=r.ok?r.value:[];updatePill();return mods}
const analyzers=()=>mods.filter(m=>m.kind==='model'&&m.task&&m.task!=='interactive'&&m.task!=='handwriting'&&m.task!=='handwriting-vl'&&m.status!=='planned'); // handwriting OCR is a Smart Scan engine (slow, line by line): not part of photo analysis
const magicModule=()=>mods.find(m=>m.task==='interactive');
const usable=m=>m.status==='installed'&&m.state==='enabled';
function updatePill(){const p=$('aiPill');if(!p)return;const n=mods.filter(m=>m.kind==='model'&&usable(m)).length;p.innerHTML='<i></i>'+(n?'Offline · AI cục bộ ('+n+')':'Offline · Classic Only');p.title=n?'Các model nhận diện chạy trên máy này, không gửi ảnh ra Internet':'Không có model AI nào đang bật — bộ lọc cổ điển chạy đầy đủ'}

/* ---------------- scene per image ---------------- */
const saveTimers=new WeakMap();
function persist(en){if(!host||!en||!en.scene||!en.key)return;clearTimeout(saveTimers.get(en));saveTimers.set(en,setTimeout(()=>host.saveScene(en.key,en.scene),500))}
async function ensureScene(en){
 if(en.scene)return en.scene;const key=await Eng.imageKey(en);
 if(host&&!en.sceneTried){en.sceneTried=true;const r=await host.loadScene(key);if(r.ok&&r.value){try{en.scene=Scene.sanitize(r.value)}catch(e){en.scene=null}}}
 if(!en.scene)en.scene=Scene.createScene({key,name:en.name,width:en.img.naturalWidth,height:en.img.naturalHeight});
 return en.scene;
}
function changed(en,{rerender=true}={}){persist(en);if(App&&App.project)App.project.markDirty();renderPanel();if(rerender&&App)App.render();else drawOverlay()}

/* ---------------- analysis ---------------- */
function optionsFor(m){if(m.task==='ocr')return {mode:U.ocrMode,languages:U.langs,gpu:false};if(m.task==='face')return {smallFaces:U.smallFaces,uncertain:U.unsureFaces,gpu:U.gpu};return {gpu:U.gpu}}
async function analyze(){
 const en=App.entry();if(!en){App.msg('Hãy mở ảnh trước');return}
 if(!host){App.msg('Semantic Vision chỉ có trong bản desktop (Electron)');return}
 await refreshModules();const list=analyzers().filter(m=>U.modules[m.id]!==false&&usable(m));
 if(!list.length){showPane();renderPanel('Chưa có module nhận diện nào được cài và bật. Mở AI Module Manager để cài hoặc bật Human Face Vision / Text & Number Vision.');return}
 running=true;renderPanel();const scene=await ensureScene(en),report=[];
 try{
  for(const m of list){
   const memBefore=await renderMem();App.busy(true,'Đang phân tích: '+m.name+'…');App.msg('Semantic Vision · '+m.name+' (chạy cục bộ)…');
   const res=await Eng.run(m.id,en.img,{imageKey:en.key,options:optionsFor(m)});
   const dets=res.detections.map(d=>{if(d.kind==='text'){d.textClass=Scene.classifyText(d.text);d.name=(d.text||'Vùng chữ').slice(0,40);d.protect={enabled:U.textTreat!=='none',mode:U.textTreat,amount:1}}
    else if(d.kind==='face')d.name=d.label==='face-uncertain'?'Khuôn mặt (chưa chắc)':'Khuôn mặt';else d.name=d.name||LABEL_VI[d.label]||d.label;return d});
   const st=Scene.mergeAnalysis(scene,{moduleId:m.id,version:res.version,ms:res.ms,loadMs:res.loadMs,options:optionsFor(m),topology:res.topology},dets);
   const memAfter=await renderMem();if(memBefore&&memAfter&&!res.cached&&res.loadMs)SS('ram.'+m.id,Math.max(0,memAfter-memBefore));
   report.push(m.name+': '+res.detections.length+' kết quả'+(res.meta&&res.meta.uncertain?(U.unsureFaces?' (':' · đã bỏ ')+res.meta.uncertain+' vùng chưa chắc'+(U.unsureFaces?')':''):'')+' · '+(res.cached?'cache':(res.loadMs?'nạp '+res.loadMs+' ms + ':'')+res.ms+' ms')+(st.kept?' · giữ '+st.kept+' chỉnh sửa tay':'')+(st.skipped?' · bỏ '+st.skipped+' trùng':''));
  }
  lastReport=report.join('\n');App.msg('Semantic Vision xong · '+report.join(' · '));
 }catch(e){lastReport=(e.cancelled?'Đã hủy phân tích':'Lỗi: '+e.message);App.msg('Semantic Vision · '+lastReport);if(e.code==='dependency'||e.code==='disabled')lastReport+=' — hãy mở AI Module Manager.'}
 finally{running=false;App.busy(false);persist(en);renderPanel();App.render()}
}
async function renderMem(){try{const r=await host.memory();if(!r.ok)return 0;return r.value.filter(p=>p.type==='Tab'||p.type==='Renderer').reduce((s,p)=>s+p.workingSetKB,0)*1024}catch(e){return 0}}
function cancel(){Eng.cancel();App.msg('Đã hủy phân tích, runtime đã được giải phóng')}

/* ---------------- Studio post-process ---------------- */
function needs(en){return !!(en&&en.scene&&Apply.hasWork(en.scene,U.protect))}
async function postProcess(en,r,ctx){
 const sc=en.scene,needCalm=Apply.active(sc,null,'face').length>0;
 const calm=needCalm?await ctx.renderWith(Apply.calmConfig(ctx.cfg,U.protect.faceCalm)):null;
 const orig=ctx.original();if(orig.width!==r.width||orig.height!==r.height)return r;
 const out=Apply.composite({styled:r.data,calm:calm&&calm.data,original:orig.data,w:r.width,h:r.height,scene:sc,settings:U.protect});
 return Object.assign({},r,{data:out.data,ms:r.ms+(calm?calm.ms:0),semantic:out.info});
}

// Sketch Focus: same protection rules on the Focus render (calm variant = gentler Focus settings).
// ctx.renderWith may return a Promise (the Focus render runs in a worker), so this is async.
async function focusPost(en,img,ctx){
 const sc=en.scene,needCalm=Apply.active(sc,null,'face').length>0,a=U.protect.faceCalm,s=ctx.settings||{};
 const calm=needCalm?await ctx.renderWith({strength:(s.strength||.7)*(1-.45*a),detail:Math.min(1,(s.detail||.5)+(1-(s.detail||.5))*.35*a),texture:(s.texture||0)*(1-.6*a),splatter:0,contrast:(s.contrast||.5)*(1-.2*a)}):null;
 const o=ctx.original;if(!o||o.width!==img.width||o.height!==img.height)return img;
 const out=Apply.composite({styled:img.data,calm:calm&&calm.data,original:o.data,w:img.width,h:img.height,scene:sc,settings:U.protect});
 return {width:img.width,height:img.height,data:out.data};
}

/* ---------------- overlay (SVG over the Studio canvas) ---------------- */
const SVGNS='http://www.w3.org/2000/svg';let svg=null,curWrap=null,curEn=null;
function attach(wrap,en){curWrap=wrap;curEn=en;if(en&&!en.scene&&host&&!en.sceneTried)ensureScene(en).then(()=>{if(App.entry()===en){renderPanel();if(needs(en))App.render();else drawOverlay()}});drawOverlay()}
function el(n,a){const e=document.createElementNS(SVGNS,n);for(const k in a)e.setAttribute(k,a[k]);return e}
function drawOverlay(){
 if(svg)svg.remove();svg=null;const en=curEn;if(!curWrap||!curWrap.isConnected||!en||App.entry()!==en)return;
 const c=curWrap.querySelector('canvas');if(!c)return;const W=c.width,H=c.height;
 svg=el('svg',{class:'sv-overlay',viewBox:'0 0 '+W+' '+H,width:W,height:H});svg.style.width=W+'px';svg.style.height=H+'px';
 if(drawKind||magic.active)svg.classList.add('drawing');curWrap.append(svg);bindOverlay(W,H);
 if(magic.active)for(const st of magic.strokes)svg.append(el('polyline',{points:st.points.map(p=>(p[0]*W).toFixed(1)+','+(p[1]*H).toFixed(1)).join(' '),class:'sv-stroke'+(st.negative?' neg':'')}));
 const sc=en.scene;if(!sc||!U.overlay)return;const fs=Math.max(11,Math.round(Math.max(W,H)/80));
 for(const o of sc.objects){
  if(o.hidden||U.kinds[o.kind]===false)continue;const b=o.bbox,g=el('g',{class:'sv-obj k-'+o.kind+(sel.has(o.id)?' on':'')+(o.locked?' locked':''),'data-id':o.id});
  if(U.kinds.landmarks!==false&&o.landmarks){const topo=sc.topologies[o.landmarkSet];
   if(topo&&topo.edges){let d='';for(const [a,z] of topo.edges){const p=o.landmarks[a],q=o.landmarks[z];if(p&&q)d+='M'+(p[0]*W).toFixed(1)+' '+(p[1]*H).toFixed(1)+'L'+(q[0]*W).toFixed(1)+' '+(q[1]*H).toFixed(1)}g.append(el('path',{d,class:'sv-mesh'}))}
   if(o.kind!=='face'||!topo)for(const p of o.landmarks)g.append(el('circle',{cx:p[0]*W,cy:p[1]*H,r:Math.max(1.5,fs/6),class:'sv-pt'}))}
  if(o.mask&&o.mask.type==='raster'&&RM){const m=o.mask;g.append(el('image',{href:rasterURL(m,MASK_COLOR[o.label]||MASK_COLOR[o.kind]||'#7aa2ff'),x:m.box.x*W,y:m.box.y*H,width:m.box.w*W,height:m.box.h*H,preserveAspectRatio:'none',class:'sv-raster'+(sel.has(o.id)?' on':'')}))}
  g.append(el('rect',{x:b.x*W,y:b.y*H,width:b.w*W,height:b.h*H,class:'sv-box'}));
  if(o.kind==='face'&&o.features&&U.kinds.parts!==false&&(sel.has(o.id)||sel.size===0)){const editing=editParts&&sel.has(o.id)&&sel.size===1&&!o.locked;
   // big skin areas first, small features on top, point handles above every polygon
   const keys=Object.keys(o.features).filter(k=>o.features[k]&&o.features[k].length>=3).sort((x,y)=>(partGroup(y)==='skin')-(partGroup(x)==='skin'));
   for(const k of keys){const poly=o.features[k],on=U.partSel.includes(k);if(!editing&&!on&&!sel.has(o.id))continue;
    g.append(el('polygon',{points:poly.map(p=>(p[0]*W).toFixed(1)+','+(p[1]*H).toFixed(1)).join(' '),class:'sv-part p-'+partGroup(k)+(on?' on':'')+(editing&&on?' edit':''),'data-part':k}))}
   if(editing)for(const k of keys){if(!U.partSel.includes(k))continue;o.features[k].forEach((p,i)=>g.append(el('circle',{cx:p[0]*W,cy:p[1]*H,r:Math.max(2.2,fs/5),class:'sv-pv','data-part':k,'data-i':i})))}}
  const t=el('text',{x:b.x*W+3,y:Math.max(fs,b.y*H-4),class:'sv-label','font-size':fs});t.textContent=(o.kind==='text'&&o.text?o.text.slice(0,32):o.name)+(o.confidence!=null?' · '+Math.round(o.confidence*100)+'%':'')+(o.userEdited?' ✎':'')+(o.locked?' 🔒':'');g.append(t);
  if(sel.has(o.id)&&sel.size===1&&!o.locked)for(const [hx,hy,hn] of [[b.x,b.y,'nw'],[b.x+b.w,b.y,'ne'],[b.x,b.y+b.h,'sw'],[b.x+b.w,b.y+b.h,'se']])g.append(el('rect',{x:hx*W-fs/2,y:hy*H-fs/2,width:fs,height:fs,class:'sv-h','data-h':hn}));
  svg.append(g);
 }
}
const rasterCache=new WeakMap();
function rasterURL(m,color){let c=rasterCache.get(m);if(c&&c.color===color)return c.url;const cv=document.createElement('canvas');cv.width=m.w;cv.height=m.h;const x=cv.getContext('2d'),id=x.createImageData(m.w,m.h),g=RM.grid(m);
 const r=parseInt(color.slice(1,3),16),gg=parseInt(color.slice(3,5),16),bb=parseInt(color.slice(5,7),16);for(let i=0;i<g.length;i++){id.data[i*4]=r;id.data[i*4+1]=gg;id.data[i*4+2]=bb;id.data[i*4+3]=Math.round(g[i]*120)}
 x.putImageData(id,0,0);const url=cv.toDataURL();rasterCache.set(m,{color,url});return url}
function partGroup(k){if(!FD)return 'x';for(const [g,ks] of Object.entries(FD.GROUPS))if(ks.includes(k))return g;return 'x'}
function bindOverlay(W,H){
 const pt=e=>{const m=svg.getScreenCTM().inverse(),p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m);return [Math.max(0,Math.min(1,p.x/W)),Math.max(0,Math.min(1,p.y/H))]};
 let drag=null;
 svg.addEventListener('pointerdown',e=>{
  const en=curEn,sc=en&&en.scene;if(e.button!==0)return;const g=e.target.closest('.sv-obj'),h=e.target.dataset&&e.target.dataset.h;
  if(magic.active){e.stopPropagation();e.preventDefault();if(magic.busy)return;const p=pt(e);drag={mode:'stroke',negative:e.altKey,points:[p],line:el('polyline',{class:'sv-stroke'+(e.altKey?' neg':'')})};svg.append(drag.line);svg.setPointerCapture(e.pointerId);return}
  if(drawKind){e.stopPropagation();e.preventDefault();ensureScene(en).then(()=>{});const p=pt(e);drag={mode:'draw',p0:p,p1:p,rect:el('rect',{class:'sv-draft'})};svg.append(drag.rect);svg.setPointerCapture(e.pointerId);return}
  if(!g||!sc)return;e.stopPropagation();const id=g.dataset.id,o=Scene.find(sc,id);if(!o)return;
  const part=e.target.dataset&&e.target.dataset.part;
  if(editParts&&part&&sel.has(id)&&sel.size===1&&!o.locked){ // Face Details: drag one point, or Shift+drag the whole part
   const vi=e.target.dataset.i;drag={mode:vi!=null&&!e.shiftKey?'vertex':'part',id,part,i:vi==null?null:+vi,p0:pt(e),pts0:o.features[part].map(p=>p.slice()),moved:false};svg.setPointerCapture(e.pointerId);return}
  if(e.ctrlKey||e.metaKey){sel.has(id)?sel.delete(id):sel.add(id)}else if(!sel.has(id)||sel.size>1){sel.clear();sel.add(id)}
  renderPanel();if(o.locked){drawOverlay();return}
  drag={mode:h||'move',id,p0:pt(e),b0:Object.assign({},o.bbox),moved:false};svg.setPointerCapture(e.pointerId);drawOverlay();
 });
 svg.addEventListener('pointermove',e=>{if(!drag)return;const p=pt(e);
  if(drag.mode==='stroke'){const q=drag.points[drag.points.length-1];if(Math.hypot((p[0]-q[0])*W,(p[1]-q[1])*H)>3)drag.points.push(p);drag.line.setAttribute('points',drag.points.map(p=>(p[0]*W).toFixed(1)+','+(p[1]*H).toFixed(1)).join(' '));return}
  if(drag.mode==='draw'){drag.p1=p;const [x0,y0]=drag.p0;drag.rect.setAttribute('x',Math.min(x0,p[0])*W);drag.rect.setAttribute('y',Math.min(y0,p[1])*H);drag.rect.setAttribute('width',Math.abs(p[0]-x0)*W);drag.rect.setAttribute('height',Math.abs(p[1]-y0)*H);return}
  const dx=p[0]-drag.p0[0],dy=p[1]-drag.p0[1];
  if(drag.mode==='vertex'||drag.mode==='part'){const pts=drag.pts0.map((q,i)=>drag.mode==='part'||i===drag.i?[q[0]+dx,q[1]+dy]:q);Scene.setPart(curEn.scene,drag.id,drag.part,pts);drag.moved=true;drawOverlay();return}
  const b=Object.assign({},drag.b0);
  if(drag.mode==='move'){b.x=Math.max(0,Math.min(1-b.w,b.x+dx));b.y=Math.max(0,Math.min(1-b.h,b.y+dy))}
  else{if(drag.mode.includes('w')){b.x=Math.min(drag.b0.x+drag.b0.w-.005,drag.b0.x+dx);b.w=drag.b0.x+drag.b0.w-b.x}if(drag.mode.includes('e'))b.w=Math.max(.005,drag.b0.w+dx);
   if(drag.mode.includes('n')){b.y=Math.min(drag.b0.y+drag.b0.h-.005,drag.b0.y+dy);b.h=drag.b0.y+drag.b0.h-b.y}if(drag.mode.includes('s'))b.h=Math.max(.005,drag.b0.h+dy)}
  drag.moved=true;Scene.updateObject(curEn.scene,drag.id,{bbox:b});drawOverlay()});
 const end=async e=>{if(!drag)return;const d=drag;drag=null;const en=curEn;
  if(d.mode==='stroke'){magic.strokes.push({negative:d.negative,points:d.points.slice(0,200)});runMagic(en);return}
  if(d.mode==='draw'){const [x0,y0]=d.p0,[x1,y1]=d.p1;if(Math.abs(x1-x0)>.005&&Math.abs(y1-y0)>.005){const sc=await ensureScene(en);
    const o=Scene.addObject(sc,{kind:drawKind,label:drawKind==='region'?'region':drawKind,name:KIND_VI[drawKind]+' (vẽ tay)',bbox:{x:Math.min(x0,x1),y:Math.min(y0,y1),w:Math.abs(x1-x0),h:Math.abs(y1-y0)},text:drawKind==='text'?'':null,
     protect:drawKind==='text'?{enabled:U.textTreat!=='none',mode:U.textTreat,amount:1}:drawKind==='face'?{enabled:true,mode:'face',amount:.7}:{enabled:false,mode:'preserve',amount:1}});
    sel.clear();sel.add(o.id);drawKind=null;changed(en)}else{drawKind=null;drawOverlay();renderPanel()}return}
  if(d.moved){const o=Scene.find(en.scene,d.id);changed(en,{rerender:!!(o&&o.protect&&o.protect.enabled)})}else if(d.mode==='vertex'||d.mode==='part')drawOverlay()};
 svg.addEventListener('pointerup',end);svg.addEventListener('pointercancel',end);
}

/* ---------------- Semantic panel ---------------- */
function showPane(){App.setApp('studio');App.showTab('semantic')}
function selected(sc){return sc?sc.objects.filter(o=>sel.has(o.id)):[]}
function renderPanel(note){
 pane=$('paneSemantic');if(!pane)return;const en=App&&App.entry(),sc=en&&en.scene;
 if(!host){pane.innerHTML='<div class="sv-card"><b>Semantic Vision</b><p>Chỉ có trong bản desktop (T17SketchStudio.exe). Trong trình duyệt ứng dụng chạy ở chế độ Classic Only.</p></div>';return}
 const an=analyzers(),h=[];
 h.push('<div class="sv-head"><b>Semantic Vision</b><span>chạy cục bộ · không gửi ảnh</span></div>');
 if(note)h.push('<div class="sv-note warn">'+esc(note)+'</div>');
 h.push('<div class="sv-sec"><div class="sv-t">Module nhận diện</div>');
 if(!an.some(usable))h.push('<div class="sv-note">Classic Only: chưa có module nào được bật. Bộ lọc vẫn chạy đầy đủ.</div>');
 for(const m of an){const ok=usable(m),st=m.status==='installed'?(m.state==='enabled'?'':m.state==='broken'?'lỗi toàn vẹn':'đang tắt'):'chưa cài';
  h.push('<label class="sv-mod'+(ok?'':' off')+'"><input type="checkbox" data-mod="'+esc(m.id)+'"'+(ok&&U.modules[m.id]!==false?' checked':'')+(ok?'':' disabled')+'><span>'+esc(m.name)+'</span>'+(st?'<em>'+st+'</em>':'')+'</label>')}
 h.push('<button class="sv-link" data-sv="manager">'+icon('chip')+'AI Module Manager…</button></div>');
 const ocr=an.find(m=>m.task==='ocr'&&usable(m));
 if(ocr){const langs=mods.filter(m=>m.type==='ocr-language'&&usable(m));
  h.push('<div class="sv-sec"><div class="sv-t">OCR</div><select class="sv-in" data-u="ocrMode">'+OCR_MODES.map(([v,t])=>'<option value="'+v+'"'+(U.ocrMode===v?' selected':'')+'>'+t+'</option>').join('')+'</select>'+
   '<div class="sv-row">'+langs.map(l=>{const c=(l.config&&l.config.language)||'';return '<label class="sv-chk"><input type="checkbox" data-lang="'+esc(c)+'"'+(U.langs.includes(c)?' checked':'')+'>'+esc(c)+'</label>'}).join('')+'</div>'+
   '<div class="sv-t2">Khi dựng tranh, vùng chữ sẽ:</div><select class="sv-in" data-u="textTreat">'+TEXT_TREAT.map(([v,t])=>'<option value="'+v+'"'+(U.textTreat===v?' selected':'')+'>'+t+'</option>').join('')+'</select>'+
   (sc&&sc.objects.some(o=>o.kind==='text')?'<button class="sv-btn sm" data-sv="applyTreat">Áp dụng cho mọi vùng chữ</button>':'')+'</div>')}
 h.push('<div class="sv-sec"><label class="sv-chk"><input type="checkbox" data-u="smallFaces"'+(U.smallFaces?' checked':'')+'>Tìm cả mặt nhỏ (quét thêm 4 ô, chậm hơn)</label><label class="sv-chk" title="Bình thường app bỏ các vùng nhìn thoáng qua giống khuôn mặt nhưng kiểm tra lại thì không chắc. Bật khi app bỏ sót một khuôn mặt thật."><input type="checkbox" data-u="unsureFaces"'+(U.unsureFaces?' checked':'')+'>Hiện cả khuôn mặt chưa chắc</label><label class="sv-chk"><input type="checkbox" data-u="gpu"'+(U.gpu?' checked':'')+'>Dùng GPU nếu có (tự quay về CPU)</label></div>');
 h.push('<div class="sv-actions">'+(running?'<button class="sv-btn warn" data-sv="cancel">Hủy phân tích</button>':'<button class="sv-btn pri" data-sv="analyze"'+(en&&an.some(usable)?'':' disabled')+'>'+icon('scan')+(sc&&sc.analyses.length?'Phân tích lại (giữ chỉnh sửa tay)':'Analyze Image')+'</button>')+'</div>');
 if(lastReport)h.push('<pre class="sv-report">'+esc(lastReport)+'</pre>');
 if(sc){
  const miss=Scene.moduleStatus(sc,id=>mods.some(m=>m.id===id&&usable(m))).filter(x=>!x.available);
  if(miss.length)h.push('<div class="sv-note warn">Dữ liệu này được tạo bởi module hiện không khả dụng: '+miss.map(x=>esc(x.id)).join(', ')+'. Vẫn xem / sửa / dùng mask được; muốn phân tích lại hãy cài hoặc bật lại trong AI Module Manager.</div>');
  h.push('<div class="sv-sec"><div class="sv-t">Hiển thị</div><div class="sv-row"><label class="sv-chk"><input type="checkbox" data-u="overlay"'+(U.overlay?' checked':'')+'>Overlay</label>'+
   ['face','landmarks','parts','text','segment','animal','object','hand','pose'].map(k=>'<label class="sv-chk"><input type="checkbox" data-kind="'+k+'"'+(U.kinds[k]!==false?' checked':'')+'>'+(k==='landmarks'?'Landmark':k==='parts'?'Bộ phận mặt':KIND_VI[k])+'</label>').join('')+'</div></div>');
  h.push('<div class="sv-sec"><div class="sv-t">Đối tượng ('+sc.objects.length+')<span class="sv-sp"></span>'+(magicModule()&&usable(magicModule())?'<button class="sv-ib'+(magic.active?' on':'')+'" data-sv="magic" title="Magic Select (W): tô lên một vật để lấy mask theo điểm ảnh">✦ Magic</button>':'')+'<button class="sv-ib" data-sv="draw:region" title="Vẽ thêm vùng thủ công">＋ Vùng</button><button class="sv-ib" data-sv="draw:text" title="Vẽ thêm vùng chữ">＋ Chữ</button><button class="sv-ib" data-sv="draw:face" title="Vẽ thêm khuôn mặt">＋ Mặt</button></div>');
  if(magic.active)h.push('<div class="sv-note">Magic Select: tô một nét lên vật cần chọn · tô thêm để mở rộng · giữ <b>Alt</b> khi tô để trừ bớt · <b>Enter</b> hoặc Esc để xong'+(magic.busy?' · <b>đang tính…</b>':'')+' <button class="sv-ib" data-sv="magicDone">Xong</button></div>');
  if(drawKind)h.push('<div class="sv-note">Kéo trên ảnh để vẽ '+KIND_VI[drawKind].toLowerCase()+' · Esc để hủy</div>');
  h.push('<div class="sv-list">'+(sc.objects.length?sc.objects.map(o=>'<div class="sv-item'+(sel.has(o.id)?' on':'')+(o.hidden?' hid':'')+'" data-obj="'+esc(o.id)+'"><span class="sv-k k-'+o.kind+'"></span><span class="sv-nm">'+esc(o.kind==='text'&&o.text?o.text:o.name)+'</span><span class="sv-cf">'+(o.confidence!=null?Math.round(o.confidence*100)+'%':o.source.type==='manual'?'tay':'')+'</span>'+
   '<button class="sv-ib'+(o.protect.enabled?' on':'')+'" data-tog="protect" title="Bảo vệ vùng khi dựng">🛡</button><button class="sv-ib'+(o.hidden?'':' on')+'" data-tog="hidden" title="Ẩn/hiện overlay">👁</button><button class="sv-ib'+(o.locked?' on':'')+'" data-tog="locked" title="Khóa">🔒</button></div>').join(''):'<div class="sv-note">Không tìm thấy đối tượng nào. Bạn có thể vẽ vùng thủ công.</div>')+'</div>');
  const s=selected(sc);
  if(s.length===1){const o=s[0];
   h.push('<div class="sv-edit"><div class="sv-t2">'+KIND_VI[o.kind]+(o.modelId?' · '+esc(o.modelId)+' '+esc(o.modelVersion||''):' · thủ công')+(o.userEdited?' · đã chỉnh tay':'')+'</div>'+
    '<input class="sv-in" data-f="name" value="'+esc(o.name)+'" placeholder="Tên"><input class="sv-in" data-f="label" value="'+esc(o.label)+'" placeholder="Nhãn / class">'+
    (o.kind==='text'||o.text!=null?'<textarea class="sv-in" data-f="text" rows="2" placeholder="Nội dung chữ (sửa tay được)">'+esc(o.text||'')+'</textarea><div class="sv-t2">Loại: '+esc(o.textClass||Scene.classifyText(o.text))+'</div>':'')+
    (o.maskSource==='bbox'&&o.kind!=='face'?'<div class="sv-note">Vùng này chỉ là khung bao (không phải mask chính xác). Dùng “Chuyển thành vùng chọn” rồi sửa bằng Lasso/Đa giác trong Sketch Focus.</div>':'')+
    '<div class="sv-row"><select class="sv-in" data-p="mode">'+(o.kind==='face'?[['face','Bảo vệ chi tiết mặt']]:o.kind==='text'?TEXT_TREAT.slice(0,3):REGION_TREAT).map(([v,t])=>'<option value="'+v+'"'+(o.protect.mode===v?' selected':'')+'>'+t+'</option>').join('')+'</select></div>'+
    '<div class="sv-prm"><span>Mức bảo vệ</span><input type="range" min="0" max="100" data-p="amount" value="'+Math.round(o.protect.amount*100)+'"></div>'+
    '<div class="sv-row">'+(o.members||(o.words&&o.words.length>1)?'<button class="sv-btn sm" data-sv="split">Tách</button>':'')+'<button class="sv-btn sm" data-sv="delete"'+(o.locked?' disabled':'')+'>Xóa</button></div></div>');
   if(o.kind==='face')h.push(faceDetailHtml(o))}
  else if(s.length>1)h.push('<div class="sv-edit"><div class="sv-t2">'+s.length+' đối tượng đã chọn (Ctrl+nhấp để chọn thêm)</div><div class="sv-row"><button class="sv-btn sm" data-sv="merge">Gộp vùng</button><button class="sv-btn sm" data-sv="delete">Xóa</button></div></div>');
  h.push('<div class="sv-sec"><div class="sv-t">Khi dựng tranh</div><label class="sv-chk"><input type="checkbox" data-pu="enabled"'+(U.protect.enabled?' checked':'')+'>Áp dụng vùng bảo vệ (Preserve Details)</label>'+
   '<div class="sv-prm"><span>Làm dịu nét trên mặt</span><input type="range" min="0" max="100" data-pu="faceCalm" value="'+Math.round(U.protect.faceCalm*100)+'"></div>'+
   '<div class="sv-prm"><span>Feather mặt</span><input type="range" min="0" max="100" data-pu="faceFeather" value="'+Math.round(U.protect.faceFeather*100)+'"></div>'+
   '<div class="sv-prm"><span>Feather chữ</span><input type="range" min="0" max="100" data-pu="textFeather" value="'+Math.round(U.protect.textFeather*100)+'"></div></div>');
  h.push('<div class="sv-sec"><div class="sv-t">Chuyển đổi & xuất</div><div class="sv-grid">'+
   '<button class="sv-btn sm" data-sv="toSelection" title="Đưa vùng đang chọn (hoặc mọi vùng được bảo vệ) sang Sketch Focus để sửa bằng Lasso/Đa giác">Convert to Selection</button><button class="sv-btn sm" data-sv="toMask">Convert to Mask (PNG)</button>'+
   '<button class="sv-btn sm" data-sv="textLayer">Layer vùng chữ (PNG)</button><button class="sv-btn sm" data-sv="copyText">Copy văn bản</button>'+
   '<button class="sv-btn sm" data-sv="exportTxt">Xuất OCR (.txt)</button><button class="sv-btn sm" data-sv="exportJson">Export Semantic JSON</button>'+
   '<button class="sv-btn sm" data-sv="importJson">Nhập JSON</button><button class="sv-btn sm" data-sv="clear">Xóa dữ liệu ảnh này</button></div></div>');
 }
 pane.innerHTML=h.join('');
}
/* ---------------- Magic Select (MediaPipe Interactive Segmenter, MagicTouch) ---------------- */
async function startMagic(){const en=App.entry();if(!en){App.msg('Hãy mở ảnh trước');return}await ensureScene(en);drawKind=null;editParts=false;Object.assign(magic,{active:true,strokes:[],objId:null,busy:false});showPane();renderPanel();drawOverlay();App.msg('Magic Select: tô một nét lên vật cần chọn (Alt = trừ bớt)')}
function endMagic(){Object.assign(magic,{active:false,strokes:[],objId:null});renderPanel();drawOverlay()}
async function runMagic(en){
 const m=magicModule();if(!m||!usable(m)){App.msg('Hãy cài và bật Magic Select trong AI Module Manager');endMagic();return}
 if(!magic.strokes.some(s=>!s.negative)){App.msg('Nét đầu tiên phải là nét chọn (không giữ Alt)');magic.strokes=[];drawOverlay();return}
 magic.busy=true;renderPanel();drawOverlay();App.busy(true,'Magic Select đang tính mask (chạy cục bộ, vài giây trên CPU)…');
 try{const sc=await ensureScene(en),res=await Eng.run(m.id,en.img,{imageKey:en.key,options:{imageKey:en.key,strokes:magic.strokes}});const d=res.detections[0];
  if(!d){App.msg('Magic Select không tìm được vùng nào — thử tô vào giữa vật');return}
  let o=magic.objId&&Scene.find(sc,magic.objId);
  if(o){o.mask=d.mask;o.bbox=d.bbox;o.confidence=d.confidence;o.userEdited=true;o.maskSource='segmentation';sc.updatedAt=new Date().toISOString()}
  else{const n=sc.objects.filter(x=>x.label==='magic-select').length+1;o=Scene.addObject(sc,{kind:'region',label:'magic-select',name:'Vùng chọn '+n,bbox:d.bbox,mask:d.mask,maskSource:'segmentation',confidence:d.confidence,modelId:m.id,modelVersion:res.version,protect:{enabled:false,mode:'preserve',amount:1}});magic.objId=o.id}
  sel.clear();sel.add(o.id);App.msg('Magic Select: '+Math.round(RM.area(o.mask)*100)+'% ảnh · '+res.ms+' ms'+(res.loadMs?' (nạp '+res.loadMs+' ms)':''));
 }catch(e){App.msg('Magic Select lỗi: '+e.message)}
 finally{magic.busy=false;App.busy(false);if(en===App.entry())changed(en,{rerender:false})}
}

/* ---------------- Face Details (parts, pose, gaze, expression) ---------------- */
const pct=v=>v==null?'–':Math.round(v*100)+'%';
function faceDetailHtml(o){
 const d=o.faceDetail,h=['<div class="sv-sec sv-fd"><div class="sv-t">Chi tiết khuôn mặt</div>'];
 if(!o.features){h.push('<div class="sv-note">Khuôn mặt này chưa có điểm mốc (vẽ tay hoặc model không tìm được 478 điểm). Bấm “Phân tích lại” để lấy chi tiết.</div></div>');return h.join('')}
 if(d){
  if(d.pose)h.push('<div class="sv-fdrow"><span>Hướng đầu</span><b>'+esc(FD.poseText(d.pose))+'</b></div><div class="sv-fdnum">Yaw '+d.pose.yaw+'° · Pitch '+d.pose.pitch+'° · Roll '+d.pose.roll+'°'+(d.pose.source==='matrix'?'':' (ước lượng 2D)')+'</div>');
  if(d.measures&&d.measures.gaze)h.push('<div class="sv-fdrow"><span>Ánh mắt</span><b>'+esc(FD.gazeText(d.measures.gaze))+'</b></div>');
  if(d.expression){const ex=d.expression;h.push('<div class="sv-fdrow"><span>Nét mặt</span><b>'+(d.tags&&d.tags.length?d.tags.map(esc).join(', '):'bình thường')+'</b></div>'+
   '<div class="sv-bars">'+[['Cười',ex.smile],['Miệng mở',ex.mouthOpen],['Nhắm mắt trái',ex.eyeClosedLeft],['Nhắm mắt phải',ex.eyeClosedRight],['Nhướng mày',ex.browRaise],['Nhíu mày',ex.browFrown]].filter(x=>x[1]!=null)
    .map(([k,v])=>'<span>'+k+'</span><i><b style="width:'+Math.round(v*100)+'%"></b></i><em>'+pct(v)+'</em>').join('')+'</div>')}
  if(d.measures){const m=d.measures;h.push('<div class="sv-fdnum">Độ mở mắt T/P '+(m.eyeOpenLeft*100).toFixed(0)+' / '+(m.eyeOpenRight*100).toFixed(0)+' · độ mở miệng '+(m.mouthOpen*100).toFixed(0)+' · khoảng cách 2 mắt '+m.interocularPx+' px'+(m.irisRadiusPx?' · mống mắt r≈'+m.irisRadiusPx+' px':'')+'</div>')}
  if(d.blendshapes){const top=Object.entries(d.blendshapes).sort((a,b)=>b[1]-a[1]).slice(0,52);h.push('<details class="sv-bs"><summary>'+top.length+' blendshape (điểm số model)</summary><div>'+top.map(([k,v])=>'<span>'+esc(k)+'</span><em>'+v.toFixed(2)+'</em>').join('')+'</div></details>')}
 }
 h.push('<div class="sv-t2">Bộ phận · mức bảo vệ riêng khi dựng (“mặt” = theo Mức bảo vệ của cả khuôn mặt)</div><div class="sv-parts">');
 for(const k of FD.PARTS){if(!o.features[k])continue;const w0=FD.weightOf(o,k),w=w0==null?o.protect.amount:w0;
  h.push('<label class="sv-part-row" title="'+esc(FD.PART_VI[k])+' (bên '+(/left|Left/.test(k)?'trái':'phải')+' của người trong ảnh)"><input type="checkbox" data-psel="'+k+'"'+(U.partSel.includes(k)?' checked':'')+'><i class="sv-pk p-'+partGroup(k)+'"></i><span>'+FD.PART_VI[k]+((o.partsEdited||[]).includes(k)?' ✎':'')+'</span><input type="range" min="0" max="100" data-pw="'+k+'" value="'+Math.round(w*100)+'"><em title="'+(w0==null?'theo mức bảo vệ của cả mặt':'mức riêng của bộ phận')+'">'+(w0==null?'mặt':Math.round(w*100))+'</em></label>')}
 h.push('</div><div class="sv-grid">'+
  '<button class="sv-btn sm'+(editParts?' pri':'')+'" data-sv="editParts"'+(o.locked?' disabled':'')+'>'+(editParts?'Xong sửa điểm':'Sửa điểm bộ phận')+'</button><button class="sv-btn sm" data-sv="partsReset">Mức bảo vệ mặc định</button>'+
  '<button class="sv-btn sm" data-sv="partsFocus" title="Đưa các bộ phận đã tích sang Sketch Focus">Bộ phận → Sketch Focus</button><button class="sv-btn sm" data-sv="partsSplit" title="Tạo vùng riêng cho từng bộ phận đã tích">Tách thành vùng riêng</button>'+
  '<button class="sv-btn sm" data-sv="partsMask">Mask bộ phận (PNG)</button><button class="sv-btn sm" data-sv="partsAll">'+(U.partSel.length>=FD.PARTS.length?'Bỏ tích tất cả':'Tích tất cả')+'</button></div>'+
  (editParts?'<div class="sv-note">Kéo từng điểm để sửa đường viền · giữ Shift rồi kéo để dời cả bộ phận · chỉ bộ phận đã tích mới hiện điểm · Esc để xong.</div>':'')+
  '<div class="sv-dim sm">Chỉ mô tả hình học của khuôn mặt trong ảnh này. Không nhận diện danh tính, không đoán tuổi, giới tính hay cảm xúc thật. “Trái/phải” là bên của người trong ảnh.</div></div>');
 return h.join('');
}
function faceParts(en,o){return Scene.faceParts(o,U.partSel)}
function bindPanel(){
 const p=$('paneSemantic');if(!p)return;
 p.addEventListener('click',async e=>{const b=e.target.closest('[data-sv],[data-tog],.sv-item');if(!b)return;const en=App.entry(),sc=en&&en.scene;
  if(b.dataset.tog){e.stopPropagation();const id=b.closest('.sv-item').dataset.obj,o=Scene.find(sc,id);if(!o)return;
   if(b.dataset.tog==='protect')Scene.updateObject(sc,id,{protect:{enabled:!o.protect.enabled,mode:o.protect.mode==='none'?(o.kind==='face'?'face':'preserve'):o.protect.mode,amount:o.protect.amount||1}});else Scene.updateObject(sc,id,{[b.dataset.tog]:!o[b.dataset.tog]});
   changed(en,{rerender:b.dataset.tog==='protect'});return}
  if(b.classList.contains('sv-item')){const id=b.dataset.obj;if(e.ctrlKey||e.metaKey){sel.has(id)?sel.delete(id):sel.add(id)}else{sel.clear();sel.add(id)}renderPanel();drawOverlay();return}
  const a=b.dataset.sv;
  if(a==='analyze')return analyze();if(a==='cancel')return cancel();if(a==='manager')return openManager();
  if(a.startsWith('draw:')){drawKind=drawKind===a.slice(5)?null:a.slice(5);if(en&&!en.scene)await ensureScene(en);renderPanel();drawOverlay();return}
  if(!sc)return;const s=selected(sc);
  if(a==='magic'){magic.active?endMagic():startMagic();return}
  if(a==='magicDone'){endMagic();return}
  if(a==='editParts'){editParts=!editParts;renderPanel();drawOverlay();return}
  if(a.startsWith('parts')&&s[0]&&s[0].kind==='face'){const o=s[0];
   if(a==='partsReset'){o.partProtect=null;changed(en);return}
   if(a==='partsAll'){U.partSel=U.partSel.length>=FD.PARTS.length?[]:FD.PARTS.slice();saveUI();renderPanel();drawOverlay();return}
   const parts=faceParts(en,o);if(!Object.keys(parts).length){App.msg('Hãy tích ít nhất một bộ phận');return}
   if(a==='partsFocus'){App.setApp('focus');const n=App.focus.addShapes(Object.values(parts).map(points=>({type:'polygon',points})));App.msg('Đã thêm '+n+' bộ phận khuôn mặt vào Sketch Focus');return}
   if(a==='partsSplit'){const made=Scene.splitParts(sc,o.id,Object.keys(parts));sel.clear();made.forEach(r=>sel.add(r.id));changed(en);App.msg('Đã tạo '+made.length+' vùng bộ phận (mặc định: giữ chi tiết 60%)');return}
   if(a==='partsMask'){exportPartsMask(en,[o],Object.keys(parts));return}
  }
  if(a==='delete'){for(const o of s)Scene.removeObject(sc,o.id);sel.clear();changed(en)}
  else if(a==='merge'){const g=Scene.merge(sc,s.map(o=>o.id));if(g){sel.clear();sel.add(g.id)}changed(en)}
  else if(a==='split'){const parts=Scene.split(sc,s[0].id);sel.clear();if(parts)parts.forEach(o=>sel.add(o.id));changed(en)}
  else if(a==='applyTreat'){for(const o of sc.objects)if(o.kind==='text')Scene.updateObject(sc,o.id,{protect:{enabled:U.textTreat!=='none',mode:U.textTreat==='none'?'preserve':U.textTreat}});changed(en)}
  else if(a==='toSelection')toSelection(en,s);
  else if(a==='toMask')exportMask(en,s,false);else if(a==='textLayer')exportMask(en,sc.objects.filter(o=>o.kind==='text'),true);
  else if(a==='copyText')copyText(Scene.textOf(sc));else if(a==='exportTxt')downloadBlob(new Blob([Scene.textOf(sc)],{type:'text/plain'}),base(en.name)+'_ocr.txt');
  else if(a==='exportJson'){const r=await host.exportJson(base(en.name)+'_semantic',Scene.toJSON(sc));if(r.ok&&r.value)App.msg('Đã xuất '+r.value)}
  else if(a==='importJson'){const r=await host.importJson();if(!r.ok||!r.value)return;try{const s2=Scene.sanitize(JSON.parse(r.value));s2.image.key=en.key;en.scene=s2;sel.clear();changed(en);App.msg('Đã nhập '+s2.objects.length+' đối tượng')}catch(err){App.msg('Không nhập được: '+err.message)}}
  else if(a==='clear'){if(await confirmBox('Xóa toàn bộ dữ liệu Semantic của ảnh này (kể cả chỉnh sửa tay)?')){en.scene=Scene.createScene({key:en.key,name:en.name,width:en.img.naturalWidth,height:en.img.naturalHeight});sel.clear();changed(en)}}
 });
 p.addEventListener('change',e=>{const t=e.target,en=App.entry(),sc=en&&en.scene;
  if(t.dataset.mod){U.modules[t.dataset.mod]=t.checked;saveUI();return}
  if(t.dataset.lang){U.langs=t.checked?[...new Set(U.langs.concat(t.dataset.lang))]:U.langs.filter(x=>x!==t.dataset.lang);saveUI();return}
  if(t.dataset.u){U[t.dataset.u]=t.type==='checkbox'?t.checked:t.value;saveUI();if(t.dataset.u==='overlay')drawOverlay();renderPanel();return}
  if(t.dataset.kind){U.kinds[t.dataset.kind]=t.checked;saveUI();drawOverlay();return}
  if(t.dataset.psel){U.partSel=t.checked?[...new Set(U.partSel.concat(t.dataset.psel))]:U.partSel.filter(k=>k!==t.dataset.psel);saveUI();renderPanel();drawOverlay();return}
  if(t.dataset.pw){const o=sc&&selected(sc)[0];if(!o)return;Scene.updateObject(sc,o.id,{partProtect:{[t.dataset.pw]:+t.value/100}});changed(en);return}
  if(t.dataset.pu){U.protect[t.dataset.pu]=t.type==='checkbox'?t.checked:+t.value/100;saveUI();if(en&&en.scene)App.render();return}
  const o=sc&&selected(sc)[0];if(!o)return;
  if(t.dataset.f){Scene.updateObject(sc,o.id,{[t.dataset.f]:t.value});if(t.dataset.f==='text')Scene.updateObject(sc,o.id,{textClass:Scene.classifyText(t.value)});changed(en,{rerender:false})}
  if(t.dataset.p){Scene.updateObject(sc,o.id,{protect:t.dataset.p==='amount'?{amount:+t.value/100,enabled:true}:{mode:t.value,enabled:true}});changed(en)}
 });
}
const base=n=>String(n||'image').replace(/\.[^.]+$/,'');
function downloadBlob(blob,name){const a=document.createElement('a'),u=URL.createObjectURL(blob);a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000)}
async function copyText(t){try{await navigator.clipboard.writeText(t)}catch(e){const ta=document.createElement('textarea');ta.value=t;document.body.append(ta);ta.select();document.execCommand('copy');ta.remove()}App.msg('Đã copy '+t.length+' ký tự văn bản nhận diện')}
function targets(sc,s){return s.length?s:sc.objects.filter(o=>o.protect.enabled&&!o.hidden)}
function toSelection(en,s){const sc=en.scene,list=targets(sc,s);if(!list.length){App.msg('Chưa có vùng nào để chuyển');return}
 const shapes=list.flatMap(o=>Scene.shapesOf(o));App.setApp('focus');const n=App.focus.addShapes(shapes);App.msg('Đã thêm '+n+' vùng nhận diện vào Sketch Focus · chỉnh bằng công cụ Chọn/sửa, Lasso, Đa giác')}
function exportMask(en,list,layer){const sc=en.scene;list=list.length?list:targets(sc,[]);if(!list.length){App.msg('Chưa có vùng nào');return}
 const img=en.img,s=Math.min(1,4000/Math.max(img.naturalWidth,img.naturalHeight)),w=Math.round(img.naturalWidth*s),h=Math.round(img.naturalHeight*s);
 const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');let data;
 if(layer){x.drawImage(img,0,0,w,h);data=Apply.layerImage(list,x.getImageData(0,0,w,h).data,w,h,1)}else data=Apply.maskImage(list,w,h,Math.max(w,h)*.004*U.protect.textFeather);
 x.putImageData(new ImageData(data,w,h),0,0);c.toBlob(b=>downloadBlob(b,base(en.name)+(layer?'_text-layer.png':'_semantic-mask.png')),'image/png');App.msg('Đã xuất '+(layer?'layer vùng chữ':'mask')+' '+w+'×'+h)}

function exportPartsMask(en,faces,keys){const img=en.img,s=Math.min(1,4000/Math.max(img.naturalWidth,img.naturalHeight)),w=Math.round(img.naturalWidth*s),h=Math.round(img.naturalHeight*s);
 const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.putImageData(new ImageData(Apply.partsMaskImage(faces,keys,w,h,Math.max(1,Math.max(w,h)*.0015)),w,h),0,0);
 c.toBlob(b=>downloadBlob(b,base(en.name)+'_face-parts.png'),'image/png');App.msg('Đã xuất mask '+keys.length+' bộ phận '+w+'×'+h)}

/* ---------------- small confirm dialog (no blocking browser dialogs) ---------------- */
function confirmBox(text,ok){return new Promise(res=>{const d=document.createElement('div');d.className='sv-confirm';d.innerHTML='<div class="sv-cbox"><p></p><div class="sv-row"><button class="sv-btn" data-r="0">Hủy</button><button class="sv-btn pri" data-r="1"></button></div></div>';
 d.querySelector('p').textContent=text;d.querySelector('[data-r="1"]').textContent=ok||'Đồng ý';d.onclick=e=>{const b=e.target.closest('[data-r]');if(!b)return;d.remove();res(b.dataset.r==='1')};document.body.append(d)})}

/* ---------------- AI Module Manager ---------------- */
let mgrEl=null,progress={},detailsOpen=new Set();
const STATUS_VI={planned:'Planned',available:'Available',installed:'Installed'};
async function openManager(){
 if(!host){App.modal('<h2>AI Module Manager</h2><p>Chỉ có trong bản desktop.</p>');return}
 if(!mgrEl){mgrEl=document.createElement('div');mgrEl.className='sv-mgr';document.body.append(mgrEl);mgrEl.addEventListener('click',mgrClick)}
 mgrEl.hidden=false;await renderManager();
}
async function renderManager(msg,kind){
 if(!mgrEl||mgrEl.hidden)return;await refreshModules();const L=await host.location(),loc=L.ok?L.value:{};
 const card=m=>{const st=m.status,stt=st==='installed'?(m.state==='enabled'?'Đang bật':m.state==='broken'?'Lỗi toàn vẹn':'Đã tắt'):STATUS_VI[st];const pr=progress[m.id];
  const ram=LS('ram.'+m.id);const btn=(a,t,c)=>'<button class="sv-btn sm'+(c?' '+c:'')+'" data-m="'+a+'" data-id="'+esc(m.id)+'">'+t+'</button>';
  const acts=st==='planned'?'<span class="sv-dim">Chưa triển khai — chưa thể cài</span>':st==='available'&&m.supported===false?'<span class="sv-dim">Chưa có cho hệ điều hành này</span>':st==='available'?btn('install','Install','pri'):[m.state==='enabled'?btn('disable','Disable'):btn('enable','Enable'),m.updateAvailable?btn('update','Update '+esc(m.catalogVersion),'pri'):'',btn('reinstall','Reinstall'),btn('verify','Verify Integrity'),btn('uninstall','Uninstall','warn')].join('');
  return '<div class="sv-mcard s-'+st+' st-'+(m.state||'')+'"><div class="sv-mtop"><b>'+esc(m.name)+'</b><span class="sv-badge b-'+st+(m.state==='disabled'?' b-off':'')+(m.state==='broken'?' b-bad':'')+'">'+stt+'</span>'+(m.trust==='unverified'?'<span class="sv-badge b-bad">Chưa xác minh</span>':'')+'</div>'+
   '<p>'+esc(m.description)+'</p><div class="sv-meta">'+[
    ['Loại',m.type],['Phiên bản',m.version?(m.version+(m.catalogVersion&&m.catalogVersion!==m.version?' (mới nhất '+m.catalogVersion+')':'')):(m.catalogVersion||'–')],['Nhà phát triển',m.developer],['Giấy phép',m.license],
    ['Tải xuống',m.downloadBytes?MB(m.downloadBytes):'–'],['Trên ổ đĩa',st==='installed'?MB(m.diskBytes):'–'],['RAM',ram?'≈ +'+MB(ram)+' (đo khi nạp lần gần nhất)':'đo khi chạy lần đầu'],['Runtime',m.runtime],
    ['Phụ thuộc',m.dependencies.length?m.dependencies.join(', '):'không'],['Được dùng bởi',m.dependents&&m.dependents.length?m.dependents.join(', '):'–']
   ].map(([k,v])=>'<span>'+k+'</span><span>'+esc(v||'–')+'</span>').join('')+'</div>'+
   (pr?'<div class="sv-prog"><i style="width:'+Math.round(100*pr.done/Math.max(1,pr.total))+'%"></i><span>'+MB(pr.done)+' / '+MB(pr.total)+'</span></div>':'')+
   '<div class="sv-row sv-wrap">'+acts+btn('details',detailsOpen.has(m.id)?'Ẩn chi tiết':'View Details')+'</div>'+
   (detailsOpen.has(m.id)?'<div class="sv-det"><div><b>ID</b> '+esc(m.id)+'</div><div><b>Checksum tổng (SHA-256)</b> <code>'+esc(m.sha256)+'</code></div><div><b>Nguồn tải</b> '+(m.sources.length?m.sources.map(esc).join('<br>'):'gói cục bộ')+'</div>'+(m.dir?'<div><b>Thư mục</b> '+esc(m.dir)+'</div>':'')+(m.source?'<div><b>Cài từ</b> '+esc(m.source)+' · '+esc(m.installedAt||'')+'</div>':'')+
    '<table>'+m.files.map(f=>'<tr><td>'+esc(f.path)+'</td><td>'+MB(f.size)+'</td><td><code>'+esc(f.sha256.slice(0,16))+'…</code></td></tr>').join('')+'</table></div>':'')+'</div>'};
 const grp=(t,list)=>list.length?'<h3>'+t+'</h3><div class="sv-mgrid">'+list.map(card).join('')+'</div>':'';
 const core=mods.filter(m=>m.tier==='core'&&m.kind==='model'),opt=mods.filter(m=>m.tier!=='core'&&m.kind==='model'&&m.status!=='planned'),comp=mods.filter(m=>m.kind!=='model'),planned=mods.filter(m=>m.status==='planned');
 const anyInstalled=mods.some(m=>m.status==='installed');
 mgrEl.innerHTML='<div class="sv-mbox"><div class="sv-mhead"><h2>'+icon('chip')+'AI Module Manager</h2><button class="sv-btn sm" data-m="close">Đóng</button></div>'+
  '<div class="sv-loc"><div><b>'+(loc.mode==='portable'?'Portable Workspace':loc.mode==='custom'?'Thư mục tùy chọn':'Hồ sơ người dùng Windows')+'</b> · '+esc(loc.root||'')+'</div><div>Model: '+MB(loc.modelsBytes)+' · Cache: '+MB(loc.cacheBytes)+' · Dữ liệu semantic: '+MB(loc.projectsBytes)+'</div>'+
  '<div class="sv-row sv-wrap"><button class="sv-btn sm pri" data-m="installFile">Install from Local File…</button><button class="sv-btn sm" data-m="clearCache">Clear Cache</button><button class="sv-btn sm" data-m="move">Đổi vị trí lưu…</button>'+(loc.mode==='custom'?'<button class="sv-btn sm" data-m="resetLoc">Về vị trí mặc định</button>':'')+'<button class="sv-btn sm" data-m="openFolder">Mở thư mục</button>'+(anyInstalled?'<button class="sv-btn sm warn" data-m="classic">Classic Only (gỡ tất cả model)</button>':'')+'</div></div>'+
  (msg?'<div class="sv-note '+(kind||'')+'">'+esc(msg)+'</div>':'')+
  '<p class="sv-dim">Không có tải ngầm, không tự cập nhật. Chỉ tải khi bạn bấm Install/Update, từ nguồn phát hành được khai báo (HTTPS) và kiểm tra SHA-256. Disable giải phóng runtime khỏi RAM; Uninstall xóa thật tệp model trên ổ đĩa.</p>'+
  grp('Core AI',core)+grp('Optional AI',opt)+grp('Thành phần dùng chung (runtime & dữ liệu ngôn ngữ)',comp)+grp('Planned — chưa triển khai',planned)+'</div>';
}
async function mgrClick(e){
 if(e.target===mgrEl){mgrEl.hidden=true;return}const b=e.target.closest('[data-m]');if(!b)return;const a=b.dataset.m,id=b.dataset.id,m=mods.find(x=>x.id===id);
 const done=async(r,okMsg)=>{if(r.ok){await renderManager(okMsg,'ok');renderPanel()}else{await renderManager(r.error,'warn')}return r};
 if(a==='close'){mgrEl.hidden=true;renderPanel();return}
 if(a==='details'){detailsOpen.has(id)?detailsOpen.delete(id):detailsOpen.add(id);return renderManager()}
 if(a==='install'||a==='update'||a==='reinstall'){
  const deps=m.dependencies.filter(d=>!mods.some(x=>x.id===d&&x.status==='installed'));const size=[m,...deps.map(d=>mods.find(x=>x.id===d))].filter(Boolean).reduce((s,x)=>s+(x.downloadBytes||0),0);
  if(!await confirmBox((a==='install'?'Cài ':a==='update'?'Cập nhật ':'Cài lại ')+m.name+(deps.length?' và phụ thuộc '+deps.join(', '):'')+'. Sẽ tải khoảng '+MB(size)+' từ: '+m.sources.join(', ')+' (HTTPS, kiểm tra SHA-256).','Tải và cài'))return;
  b.disabled=true;await renderManager('Đang tải '+m.name+'…');
  const r=await (a==='install'?host.install(id):host.update(id));delete progress[id];return done(r,'Đã cài '+m.name+' — chạy hoàn toàn offline từ bây giờ')}
 if(a==='enable'){let r=await host.setEnabled(id,true);if(!r.ok&&/Cần bật trước/.test(r.error||'')){if(await confirmBox(r.error+'. Bật luôn các module này?'))r=await host.setEnabled(id,true,{withDeps:true})}return done(r,'Đã bật '+m.name)}
 if(a==='disable'){const r=await host.setEnabled(id,false);if(r.ok)Eng.unloadAll('disabled');return done(r,'Đã tắt '+m.name+' và giải phóng runtime khỏi RAM')}
 if(a==='uninstall'){if(m.dependents&&m.dependents.length)return renderManager('Không thể gỡ '+m.name+': đang được dùng bởi '+m.dependents.join(', '),'warn');
  if(!await confirmBox('Gỡ '+m.name+' và xóa '+MB(m.diskBytes)+' khỏi ổ đĩa? Dữ liệu semantic đã lưu của ảnh vẫn được giữ.','Gỡ cài đặt'))return;
  const r=await host.uninstall(id);return done(r,r.ok?'Đã gỡ '+m.name+', giải phóng '+MB(r.value.freedBytes):'')}
 if(a==='verify'){const r=await host.verify(id);return done(r,r.ok?(r.value.ok?m.name+': toàn vẹn ('+r.value.files+' tệp khớp SHA-256, '+r.value.trust+')':m.name+': LỖI — '+r.value.problems.join('; ')):'')}
 if(a==='clearCache'){Eng.clearCache();const r=await host.clearCache();return done(r,r.ok?'Đã xóa cache ('+MB(r.value.freedBytes)+')':'')}
 if(a==='installFile'){let r=await host.installFile({});if(r.ok&&!r.value)return;
  if(!r.ok&&r.code==='unverified'){const mf=r.manifest||{};if(!await confirmBox('Gói chưa xác minh: '+(mf.name||'')+' '+(mf.version||'')+' ('+(mf.type||'')+', giấy phép '+(mf.license||'không rõ')+', '+(mf.developer||'không rõ nhà phát triển')+'). Gói chỉ được chứa dữ liệu model, không chứa mã. Chỉ cài nếu bạn tin nguồn này.','Vẫn cài'))return;r=await host.installFile({allowUnverified:true,file:r.file})}
  return done(r,r.ok?'Đã cài '+r.value.name+' '+r.value.version+(r.value.replaced?' (thay '+r.value.replaced+')':''):'')}
 if(a==='move'){const r=await host.moveStorage();if(r.ok&&!r.value)return;return done(r,r.ok?'Đã chuyển dữ liệu sang '+r.value.to:'')}
 if(a==='resetLoc'){return done(await host.resetStorage(),'Đã chuyển về vị trí mặc định')}
 if(a==='openFolder'){host.openFolder();return}
 if(a==='classic'){if(!await confirmBox('Gỡ TẤT CẢ module AI (kể cả Core) để chuyển sang Classic Only? Có thể cài lại sau từ AI Module Manager hoặc gói .t17model.','Gỡ tất cả'))return;Eng.unloadAll('classic');
  const r=await host.uninstallAll();return done(r,r.ok?'Classic Only: đã gỡ '+r.value.removed+' module, giải phóng '+MB(r.value.freedBytes):'')}
}
if(host)host.onEvent(ev=>{if(ev.type==='progress'){progress[ev.id]={done:ev.done,total:ev.total};const bar=mgrEl&&mgrEl.querySelector('.sv-prog');if(!bar)renderManager();else{const pr=progress[ev.id];bar.querySelector('i').style.width=Math.round(100*pr.done/Math.max(1,pr.total))+'%';bar.querySelector('span').textContent=MB(pr.done)+' / '+MB(pr.total)}}
 else if(['installed','uninstalled','enabled','disabled','broken'].includes(ev.type)){refreshModules().then(()=>renderPanel())}});

/* ---------------- wiring ---------------- */
function init(app){
 App=app;bindPanel();refreshModules().then(()=>renderPanel());
 document.addEventListener('click',e=>{const b=e.target.closest('[data-act^="vision:"]');if(!b||b.disabled)return;const a=b.dataset.act.slice(7);document.querySelectorAll('.menu.open').forEach(x=>x.classList.remove('open'));
  if(a==='manager')openManager();else if(a==='panel')showPane();else if(a==='analyze'){showPane();analyze()}});
 // shortcuts live in the app-wide registry (shortcuts.js): scope "studio" plus two sub-modes
 const K=window.T17Keys,G='Semantic Vision',studio=()=>App.state.app==='studio';
 if(K){
  K.scope('studio.magic',{parent:'studio',label:'Magic Select',active:()=>studio()&&magic.active});
  K.scope('studio.vision',{parent:'studio',label:'Semantic Vision · vẽ / sửa điểm',active:()=>studio()&&(!!drawKind||editParts)});
  K.scope('vision.manager',{label:'AI Module Manager',exclusive:true,active:()=>!!mgrEl&&!mgrEl.hidden});
  K.registerAll([
   {id:'vision.analyze',label:'Semantic Vision · Phân tích ảnh',group:G,scope:'studio',keys:['A'],act:'vision:analyze',enabled:()=>!!App.entry(),run:()=>{showPane();analyze()}},
   {id:'vision.magic',label:'Magic Select (bật / tắt)',group:G,scope:'studio',keys:['W'],enabled:()=>!!App.entry()&&!!magicModule()&&usable(magicModule()),run:()=>magic.active?endMagic():startMagic()},
   {id:'vision.panel',label:'Mở bảng Semantic Vision',group:G,scope:'studio',keys:[],act:'vision:panel',run:showPane},
   {id:'vision.manager',label:'AI Module Manager…',group:G,keys:[],act:'vision:manager',run:openManager},
   {id:'vision.delete',label:'Xóa vùng Semantic đang chọn',group:G,scope:'studio',keys:['Delete','Backspace'],enabled:()=>{const en=App.entry();return sel.size>0&&!!(en&&en.scene)},run:()=>{const en=App.entry();for(const id of sel)Scene.removeObject(en.scene,id);sel.clear();changed(en)}},
   {id:'vision.magicEnd',label:'Kết thúc Magic Select',group:G,scope:'studio.magic',keys:['Enter','Escape'],override:true,run:endMagic},
   {id:'vision.drawEnd',label:'Thoát chế độ vẽ vùng / sửa điểm',group:G,scope:'studio.vision',keys:['Escape'],override:true,run:()=>{if(drawKind){drawKind=null}if(editParts){editParts=false}renderPanel();drawOverlay()}},
   {id:'vision.managerClose',label:'Đóng AI Module Manager',group:G,scope:'vision.manager',keys:['Escape'],input:true,override:true,run:()=>{mgrEl.hidden=true}}
  ]);
  K.contextMenu('.sv-pane, #paneSemantic',()=>[{cmd:'vision.analyze'},{cmd:'vision.magic',checked:magic.active},{cmd:'vision.delete'},'-',{cmd:'vision.manager'}]);
 }
 const film=$('film');if(film)film.addEventListener('click',()=>setTimeout(()=>{sel.clear();renderPanel()},0));
}
window.T17SemanticUI={init,attach,needs,postProcess,analyze,cancel,openManager,renderPanel,refreshModules,state:U,get selection(){return sel},focusPost,magic,startMagic,endMagic,runMagic,get editParts(){return editParts},set editParts(v){editParts=!!v;renderPanel();drawOverlay()}};
})();
