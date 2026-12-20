/* T17 Art Atelier — Studio panel (tab "Atelier").
   Chooses the rendering mode of the artist styles (Classic Full Image / Semantic Assisted / Region Directed),
   shows which regions Semantic Vision found and how much each is trusted, edits the Semantic Policy of the
   current artist region by region (saved in the style's settings, so undo/redo and .t17proj keep it),
   loads / saves the policy as JSON, and draws the region map over the picture.
   The artist renderers run in the render worker; this file only prepares their input. */
(function(){
'use strict';
const A=window.T17Atelier,F=window.T17Filters;
let App=null,pane=null,overlay=false,selCls='face',tool=null,size=.03,selReg=null,drag=null;
const $=id=>document.getElementById(id);
const MODES=[['classic','Classic','Toàn ảnh dùng một bộ quy tắc như nhau (giống các bộ lọc thường)'],['assisted','Semantic Assisted','Mặt, mắt, môi, tay, chữ… được vẽ theo quy tắc riêng từ kết quả Semantic Vision'],['directed','Region Directed','Như Semantic Assisted, cộng thêm vùng do bạn tự khoanh (Lasso) / tô (Cọ), mỗi vùng có quy tắc và họa sĩ riêng']];
const COLORS={joint:'#b06bd8',handDetail:'#ff6fa8',background:'#5a6b7d',object:'#d8a23a',animal:'#c0692f',person:'#7b61c9',clothes:'#4c79c9',skin:'#e0a080',hair:'#7a4a2a',hand:'#e85a8a',animalDetail:'#ff8a3a',face:'#f2c14e',brows:'#6b3f2a',nose:'#f07f5c',eyes:'#38c6d9',lips:'#e0405a',text:'#3cd07a'};
// Recognition that does not exist in the app yet: never presented as working
const NOT_YET=['Depth (độ sâu)','Animal Face (mắt / tai / mõm thú)','Scene Vision (trời / cây / nước)'];

const isArtist=id=>{const i=F.info(id);return !!(i&&i.group==='artist')};
const style=()=>App.state.style,cfg=()=>App.cfgFor(style()),artist=()=>isArtist(style())?style():null;
/* What the renderer needs besides the sliders: mode, strength, policy overrides, scene, own regions. */
function withScene(en,id,c){
  if(!isArtist(id))return c;
  const mode=c.amode||'assisted',scene=mode!=='classic'&&en&&en.scene?{objects:en.scene.objects}:null;
  const fuse=mode!=='classic'&&c.afuse&&c.afuse.artist&&c.afuse.artist!==id?Object.assign({},c.afuse):null,regions=mode==='directed'&&en&&en.atelier?en.atelier.regions:null;
  // other artists used by fusion / region artists paint with their own saved policy
  const others=new Set();if(fuse)others.add(fuse.artist);for(const r of regions||[])if(r&&r.artist&&r.artist!==id)others.add(r.artist);
  const policies={};if(App)for(const o of others){const oc=App.state.settings[o];if(oc&&oc.apolicy)policies[o]=oc.apolicy}
  return Object.assign({},c,{atelier:{mode,strength:c.astrength==null?1:c.astrength,policy:c.apolicy||null,scene,regions,fuse,depth:mode!=='classic'&&c.adepth>0?+c.adepth:0,policies}});
}
const ARTIST_IDS=()=>F.groups.find(g=>g.id==='artist').styles;
const regs=()=>{const en=App.entry();if(!en)return null;en.atelier=en.atelier||{regions:[]};en.atelier.regions=en.atelier.regions||[];return en.atelier.regions};
const curReg=()=>{const l=regs();return l&&l.find(r=>r.id===selReg)||null};
/* Change the active image's regions as one undo step. */
function editRegions(label,fn,merge){App.commit(label,merge?{merge}:undefined);fn(regs());if(merge)App.scheduleRender();else{App.render();refresh()}}
const KIND_CLASS={face:'face',hand:'hand',pose:'person',animal:'animal',text:'text'},SEG_CLS={hair:'hair','body-skin':'skin','face-skin':'face',clothes:'clothes',person:'person'};
function classOf(o){if(o.kind==='segment')return SEG_CLS[o.label]||'object';if(o.kind==='object')return A.ANIMAL_LABELS&&A.ANIMAL_LABELS.has(o.label)?'animal':'object';return KIND_CLASS[o.kind]||'object'}
function newRegion(base){const l=regs();if(!l)return;let n=l.length+1;while(l.some(r=>r.id==='r'+n))n++;
  const o=base?App.entry().scene.objects.find(x=>x.id===base):null,cls=o?classOf(o):'object';
  editRegions('Atelier: thêm vùng',l=>{l.push({id:'r'+n,name:o?(A.CLASS_VI[cls]+' · '+(o.label||o.kind)):'Vùng '+n,cls,shapes:[],base:base||null,policy:null,artist:null,hidden:false,feather:.006})});
  selReg='r'+n;if(!o)setTool('lasso');refresh()}
let ovBefore=null;
function setTool(t){if(t&&!tool){ovBefore=overlay;overlay=true}else if(!t&&tool&&ovBefore!=null){overlay=ovBefore;ovBefore=null}tool=t;drag=null;refresh();drawOverlay();attachDraw()} // the region map shows while drawing, then goes back to how it was
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
function change(label,merge,fn){App.commit(label,merge?{merge}:undefined);fn(cfg());App.render();refresh()}

function regionInfo(en,a){
  if(!en||!en.scene||!en.scene.objects.length)return null;
  const img=en.img,s=Math.min(1,160/Math.max(img.naturalWidth,img.naturalHeight)),w=Math.max(8,Math.round(img.naturalWidth*s)),h=Math.max(8,Math.round(img.naturalHeight*s));
  const map=A.buildRegionMap({objects:en.scene.objects},en.atelier&&cfg().amode==='directed'?en.atelier.regions:null,w,h,A.policyOf(a,cfg().apolicy));
  const by={};for(const L of map.layers){const b=by[L.cls]||(by[L.cls]={n:0,weight:0,conf:null});b.n++;b.weight=Math.max(b.weight,L.weight);if(L.conf!=null)b.conf=Math.max(b.conf||0,L.conf)}
  return {by,map};
}
function refresh(){
  if(!pane)return;pane.replaceChildren();const en=App.entry(),a=artist();
  pane.append(el('h3','at-h','Art Atelier · vẽ theo họa sĩ'));
  if(!a){const p=el('p','note','Chọn một họa sĩ để dùng Art Atelier:');const row=el('div','at-artists');
    for(const id of F.groups.find(g=>g.id==='artist').styles){const b=el('button','btn',F.info(id).label);b.onclick=()=>{App.selectStyle(id)};row.append(b)}
    pane.append(p,row);return}
  const c=cfg(),mode=c.amode||'assisted';
  // mode
  const seg=el('div','at-seg');for(const [m,l,t] of MODES){const b=el('button','ib'+(m===mode?' active':''),l);b.title=t;b.dataset.mode=m;
    b.onclick=()=>{if(m!=='directed'&&tool)setTool(null);change('Atelier: chế độ '+l,null,c=>{c.amode=m})};seg.append(b)}
  pane.append(el('div','at-lab','Chế độ dựng'),seg,el('p','note at-mode-note',MODES.find(x=>x[0]===mode)[2]));
  if(mode==='classic'){pane.append(el('p','note','Classic: không dùng kết quả nhận diện. Dùng để so sánh với Semantic Assisted trên cùng ảnh và cùng tham số (nút Chia đôi / Xem trước gốc vẫn dùng được).'));return}
  // strength
  const st=el('div','prm'),top=el('div','top'),lab=el('label',null,'Mức áp dụng quy tắc vùng'),out=el('output'),inp=document.createElement('input');
  inp.type='range';inp.min=0;inp.max=100;inp.value=Math.round((c.astrength==null?1:c.astrength)*100);out.textContent=inp.value;
  inp.oninput=()=>{out.textContent=inp.value;App.commit('Atelier: mức áp dụng',{merge:'at:strength'});cfg().astrength=+inp.value/100;App.scheduleRender()};
  top.append(lab,out);st.append(top,inp);pane.append(st);
  if(mode==='directed')regionSection(en,a);
  // regions found
  const info=regionInfo(en,a);
  const box=el('div','at-regions');pane.append(el('div','at-lab','Vùng đã nhận biết'),box);
  if(!en){box.append(el('p','note','Chưa mở ảnh.'))}
  else if(!info||!Object.keys(info.by).length){const p=el('p','note','Ảnh này chưa có kết quả Semantic Vision, nên Semantic Assisted đang vẽ giống Classic (an toàn, không đoán vùng).');
    const b=el('button','btn','Phân tích ảnh (A)');b.onclick=()=>{if(window.T17SemanticUI){App.showTab('semantic');window.T17SemanticUI.analyze()}};box.append(p,b)}
  else for(const cls of A.CLASSES){const b=info.by[cls];if(!b)continue;
    const row=el('button','at-reg'+(cls===selCls?' active':''));const dot=el('i');dot.style.background=COLORS[cls];
    const wt=Math.round(b.weight*100),name=el('span',null,A.CLASS_VI[cls]+(b.n>1?' ×'+b.n:'')),tr=el('small',null,wt>=90?'tin cậy':wt>=40?'tin cậy '+wt+'%':wt>0?'yếu · giảm tác dụng':'quá yếu · bỏ qua');
    if(wt<40)row.classList.add('weak');row.append(dot,name,tr);row.onclick=()=>{selCls=cls;refresh()};box.append(row)}
  pane.append(el('p','note at-missing','Chưa có trong ứng dụng: '+NOT_YET.join(', ')+'. Atelier không giả định các vùng này; khi thiếu, vùng đó dùng quy tắc chung của họa sĩ.'));
  // policy editor for one class
  const pol=A.policyOf(a,c.apolicy),ed=el('div','at-policy'),sel=document.createElement('select');sel.className='sel';
  for(const k of A.CLASSES){const o=document.createElement('option');o.value=k;o.textContent=A.CLASS_VI[k]+(info&&info.by[k]?' •':'');sel.append(o)}
  sel.value=selCls;sel.onchange=()=>{selCls=sel.value;refresh()};
  ed.append(el('div','at-lab','Quy tắc vùng của '+F.info(a).label),sel);
  const ref=A.policyOf(a),rule=pol.classes[selCls];
  for(const k of A.KEYS){if(k==='swirl'&&a==='monet')continue;
    const w=el('div','prm'),t=el('div','top'),l=el('label',null,A.KEY_VI[k]),o=el('output'),i=document.createElement('input');
    i.type='range';i.min=0;i.max=100;i.value=Math.round(rule[k]*100);o.textContent=i.value+(Math.abs(rule[k]-ref.classes[selCls][k])>1e-3?' *':'');
    i.oninput=()=>{o.textContent=i.value+' *';App.commit('Atelier: '+A.CLASS_VI[selCls]+' · '+A.KEY_VI[k],{merge:'at:'+selCls+':'+k});
      const cc=cfg(),p=cc.apolicy=JSON.parse(JSON.stringify(cc.apolicy||{}));p.classes=p.classes||{};p.classes[selCls]=Object.assign({},p.classes[selCls],{[k]:+i.value/100});App.scheduleRender()};
    i.ondblclick=()=>change('Atelier: '+A.CLASS_VI[selCls]+' · '+A.KEY_VI[k]+' mặc định',null,cc=>{const p=cc.apolicy=JSON.parse(JSON.stringify(cc.apolicy||{}));if(p.classes&&p.classes[selCls]){delete p.classes[selCls][k];if(!Object.keys(p.classes[selCls]).length)delete p.classes[selCls]}});
    t.append(l,o);w.append(t,i);ed.append(w)}
  pane.append(ed);
  fusionSection(a,c);
  const row=el('div','row2');
  const bOv=el('button','btn'+(overlay?' active':''),overlay?'Ẩn vùng':'Xem vùng');bOv.onclick=()=>{overlay=!overlay;refresh();drawOverlay()};
  const bReset=el('button','btn','Quy tắc mặc định');bReset.onclick=()=>change('Atelier: quy tắc mặc định',null,cc=>{cc.apolicy=null});
  row.append(bOv,bReset);
  const row2=el('div','row2');
  const bOut=el('button','btn','Lưu quy tắc (.json)');bOut.onclick=()=>{const p=A.policyOf(a,cfg().apolicy),blob=new Blob([JSON.stringify(p,null,1)],{type:'application/json'}),u=URL.createObjectURL(blob),x=document.createElement('a');x.href=u;x.download='atelier-'+a+'.policy.json';document.body.append(x);x.click();x.remove();setTimeout(()=>URL.revokeObjectURL(u),3000)};
  const bIn=el('button','btn','Nạp quy tắc…');bIn.onclick=()=>{const f=document.createElement('input');f.type='file';f.accept='.json,application/json';f.onchange=async()=>{const file=f.files[0];if(!file)return;
    try{const o=A.sanitizePolicy(await file.text()),full=A.applyPolicy(A.policyOf(a),o);change('Atelier: nạp quy tắc',null,cc=>{cc.apolicy=A.diffPolicy(a,full)});App.msg('Đã nạp quy tắc '+file.name)}catch(e){App.msg('Không nạp được: '+e.message)}};f.click()};
  row2.append(bOut,bIn);pane.append(row,row2);
  pane.append(el('p','note','Mỗi họa sĩ có thuật toán nét cọ riêng. Ở Semantic Assisted, nét cọ nhỏ lại và tránh đè qua mắt, môi, ngón tay, chữ; vùng nhận diện yếu tự quay về quy tắc chung. Nhấp đúp một thanh trượt để về mặc định; dấu * là giá trị đã đổi.'));
}
/* ---------- Region Directed: the user's own regions ---------- */
function slider(label,val,fn,opts){opts=opts||{};const w=el('div','prm'),t=el('div','top'),l=el('label',null,label),o=el('output'),i=document.createElement('input');
  i.type='range';i.min=opts.min||0;i.max=opts.max||100;i.value=Math.round(val);o.textContent=opts.fmt?opts.fmt(+i.value):i.value;
  i.oninput=()=>{o.textContent=opts.fmt?opts.fmt(+i.value):i.value;fn(+i.value)};if(opts.reset)i.ondblclick=opts.reset;t.append(l,o);w.append(t,i);return w}
function regionSection(en,a){
  pane.append(el('div','at-lab','Vùng tự vẽ (Region Directed)'));
  if(!en){pane.append(el('p','note','Chưa mở ảnh.'));return}
  const l=regs(),list=el('div','at-regions at-own');pane.append(list);
  if(!l.length)list.append(el('p','note','Chưa có vùng nào. Bấm "Vùng mới" rồi khoanh bằng Lasso hoặc tô bằng Cọ trên ảnh; hoặc bắt đầu từ một vùng đã nhận biết.'));
  if(selReg&&!l.some(r=>r.id===selReg))selReg=null;
  for(const r of l){const row=el('button','at-reg'+(r.id===selReg?' active':'')+(r.hidden?' weak':''));row.dataset.region=r.id;const dot=el('i');dot.style.background=COLORS[r.cls]||'#888';
    row.append(dot,el('span',null,r.name||r.id),el('small',null,A.CLASS_VI[r.cls]+(r.artist&&r.artist!==a?' · '+F.info(r.artist).label:'')+(r.hidden?' · ẩn':'')+(!r.shapes.length&&!r.base?' · trống':'')));
    row.onclick=()=>{selReg=r.id===selReg?null:r.id;refresh();drawOverlay()};list.append(row)}
  const row=el('div','row2'),bNew=el('button','btn','+ Vùng mới');bNew.dataset.at='new';bNew.onclick=()=>newRegion(null);
  const from=document.createElement('select');from.className='sel';from.dataset.at='from';const o0=document.createElement('option');o0.value='';o0.textContent='Từ vùng có sẵn…';from.append(o0);
  for(const o of en.scene&&en.scene.objects||[]){if(o.hidden)continue;const op=document.createElement('option');op.value=o.id;op.textContent=A.CLASS_VI[classOf(o)]+' · '+(o.label||o.kind)+(o.confidence!=null?' ('+Math.round(o.confidence*100)+'%)':'');from.append(op)}
  from.disabled=from.options.length<2;from.onchange=()=>{if(from.value)newRegion(from.value)};row.append(bNew,from);pane.append(row);
  // drawing tools
  const tb=el('div','at-seg at-tools');
  for(const [t,lab,tip] of [['lasso','Lasso','Giữ chuột và khoanh quanh vùng · Alt: khoanh để xóa'],['brush','Cọ','Tô thêm vào vùng'],['erase','Tẩy','Tô để xóa khỏi vùng']]){
    const b=el('button','ib'+(tool===t?' active':''),lab);b.title=tip;b.dataset.tool=t;b.onclick=()=>{if(!curReg())newRegion(null);setTool(tool===t?null:t)};tb.append(b)}
  const bDone=el('button','ib','Xong');bDone.title='Thôi vẽ (Esc / Enter)';bDone.disabled=!tool;bDone.onclick=()=>setTool(null);tb.append(bDone);pane.append(tb);
  if(tool!=='lasso')pane.append(slider('Cỡ cọ',size*1000,v=>{size=Math.max(.002,v/1000)},{min:3,max:120,fmt:v=>(v/10).toFixed(1)+'%'}));
  if(tool)pane.append(el('p','note at-draw-note',tool==='lasso'?'Giữ chuột kéo quanh vùng trên ảnh · giữ Alt để khoanh phần cần bỏ · Esc để thôi.':'Kéo trên ảnh để '+(tool==='erase'?'xóa':'tô')+' · [ ] đổi cỡ cọ · Esc để thôi.'));
  const r=curReg();if(!r)return;
  // the selected region
  const box=el('div','at-policy at-region-edit');pane.append(box);
  const nm=document.createElement('input');nm.type='text';nm.className='sel';nm.value=r.name||'';nm.maxLength=60;nm.placeholder='Tên vùng';
  nm.onchange=()=>editRegions('Atelier: đổi tên vùng',()=>{curReg().name=nm.value.trim()||r.id});
  const cls=document.createElement('select');cls.className='sel';cls.dataset.at='cls';for(const k of A.CLASSES){const o=document.createElement('option');o.value=k;o.textContent='Loại: '+A.CLASS_VI[k];cls.append(o)}cls.value=r.cls;
  cls.onchange=()=>editRegions('Atelier: loại vùng',()=>{curReg().cls=cls.value});
  const art=document.createElement('select');art.className='sel';art.dataset.at='artist';const oa=document.createElement('option');oa.value='';oa.textContent='Họa sĩ: như cả tranh ('+F.info(a).label+')';art.append(oa);
  for(const id of ARTIST_IDS()){if(id===a)continue;const o=document.createElement('option');o.value=id;o.textContent='Họa sĩ: '+F.info(id).label;art.append(o)}art.value=r.artist&&r.artist!==a?r.artist:'';
  art.onchange=()=>editRegions('Atelier: họa sĩ của vùng',()=>{curReg().artist=art.value||null});
  box.append(el('div','at-lab','Vùng đang chọn'),nm,cls,art);
  const rule=Object.assign({},A.policyOf(a,cfg().apolicy).classes[r.cls],r.policy||{});
  for(const k of ['protect','detail','abstraction','color']){
    box.append(slider(A.KEY_VI[k]+(r.policy&&r.policy[k]!=null?' *':''),rule[k]*100,v=>editRegions('Atelier: '+(r.name||r.id)+' · '+A.KEY_VI[k],()=>{const x=curReg();x.policy=Object.assign({},x.policy,{[k]:v/100})},'at:reg:'+r.id+':'+k),
      {reset:()=>editRegions('Atelier: '+A.KEY_VI[k]+' theo loại vùng',()=>{const x=curReg();if(x.policy){delete x.policy[k];if(!Object.keys(x.policy).length)x.policy=null}})}))}
  box.append(slider('Viền mềm',(r.feather==null?.006:r.feather)*1000,v=>editRegions('Atelier: viền mềm',()=>{curReg().feather=v/1000},'at:reg:'+r.id+':feather'),{min:0,max:40,fmt:v=>(v/10).toFixed(1)+'%'}));
  const rr=el('div','row2'),bHide=el('button','btn',r.hidden?'Hiện vùng':'Ẩn vùng'),bDel=el('button','btn','Xóa vùng');bDel.dataset.at='delete';
  bHide.onclick=()=>editRegions(r.hidden?'Atelier: hiện vùng':'Atelier: ẩn vùng',()=>{curReg().hidden=!r.hidden});
  bDel.onclick=()=>{const id=r.id;selReg=null;if(tool)setTool(null);editRegions('Atelier: xóa vùng',l=>{const i=l.findIndex(x=>x.id===id);if(i>=0)l.splice(i,1)})};
  rr.append(bHide,bDel);box.append(rr);
  box.append(el('p','note','Vùng tự vẽ được tin cậy hoàn toàn (không phụ thuộc nhận diện). Quy tắc của vùng ghi đè quy tắc theo loại; dấu * là giá trị riêng, nhấp đúp để bỏ.'));
}
/* ---------- Artist Fusion + estimated depth ---------- */
function fusionSection(a,c){
  const fu=c.afuse||{},box=el('div','at-policy at-fusion');pane.append(box);box.append(el('div','at-lab','Artist Fusion · pha họa sĩ thứ hai'));
  const sel=document.createElement('select');sel.className='sel';sel.dataset.at='fuse';const o0=document.createElement('option');o0.value='';o0.textContent='Không pha';sel.append(o0);
  for(const id of ARTIST_IDS()){if(id===a)continue;const o=document.createElement('option');o.value=id;o.textContent='Pha với '+F.info(id).label;sel.append(o)}
  sel.value=fu.artist&&fu.artist!==a?fu.artist:'';
  sel.onchange=()=>change('Atelier: pha họa sĩ',null,cc=>{cc.afuse=sel.value?Object.assign({amount:.4,harmonize:.6,transition:.012},cc.afuse,{artist:sel.value}):null});box.append(sel);
  const set=(k,label,merge)=>v=>{App.commit('Atelier: '+label,{merge});const cc=cfg();cc.afuse=Object.assign({},cc.afuse,{[k]:v});App.scheduleRender()};
  if(sel.value){
    box.append(slider('Tỉ lệ họa sĩ thứ hai',(fu.amount==null?.4:fu.amount)*100,v=>set('amount','tỉ lệ pha','at:fuse:amount')(v/100)));
    box.append(slider('Hòa màu hai bức',(fu.harmonize==null?.6:fu.harmonize)*100,v=>set('harmonize','hòa màu','at:fuse:harm')(v/100)));
  }
  if((c.amode||'assisted')==='directed')box.append(slider('Độ rộng chuyển tiếp giữa các vùng',(fu.transition==null?.012:fu.transition)*1000,v=>set('transition','chuyển tiếp','at:fuse:tr')(v/1000),{min:0,max:60,fmt:v=>(v/10).toFixed(1)+'%'}));
  box.append(el('p','note','Pha cả tranh: hai họa sĩ chia nhau từng mảng (không phải làm mờ chồng ảnh), màu họa sĩ thứ hai được kéo về bảng màu của bức chính. Ở Region Directed, chọn họa sĩ riêng cho từng vùng ở phần trên.'));
  box.append(el('div','at-lab','Phối cảnh xa gần'));
  box.append(slider('Độ sâu ước lượng',(c.adepth||0)*100,v=>{App.commit('Atelier: độ sâu ước lượng',{merge:'at:depth'});cfg().adepth=v/100;App.scheduleRender()}));
  box.append(el('p','note','Ứng dụng chưa có model độ sâu. Đây là ước lượng đơn giản (độ nét, vị trí trong khung, chủ thể nhận biết được ở gần): phần xa vẽ nét to hơn, mềm và nhạt hơn. Có thể sai trên ảnh chụp từ trên xuống hoặc nền nhiều chi tiết.'));
}
/* ---------- drawing on the picture ---------- */
const DIST=.0025;
function viewCanvas(){const wrapEl=document.querySelector('#view > .wrap');return wrapEl&&wrapEl.querySelector('canvas:not(.at-ov):not(.at-draw)')}
function norm(e,cv){const r=cv.getBoundingClientRect();return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]}
function attachDraw(){
  document.querySelectorAll('.at-draw').forEach(e=>e.remove());
  if(!tool||!artist()||(cfg().amode||'assisted')!=='directed')return;const main=viewCanvas();if(!main)return;
  const cv=document.createElement('canvas');cv.className='at-draw';const k=Math.min(1,900/Math.max(main.width,main.height));cv.width=Math.max(8,Math.round(main.width*k));cv.height=Math.max(8,Math.round(main.height*k));
  cv.style.width=main.width+'px';cv.style.height=main.height+'px';cv.style.cursor=tool==='lasso'?'crosshair':'none';main.parentElement.append(cv);
  let hover=null;
  const paint=()=>{const x=cv.getContext('2d'),W=cv.width,H=cv.height;x.clearRect(0,0,W,H);
    if(drag&&drag.points.length>1){x.lineWidth=Math.max(1.5,W/400);x.lineJoin=x.lineCap='round';
      if(drag.type==='lasso'){x.setLineDash([6,4]);x.strokeStyle=drag.erase?'#ff6060':'#ffe14a';x.fillStyle=drag.erase?'#ff606033':'#ffe14a33';x.beginPath();drag.points.forEach((p,i)=>i?x.lineTo(p[0]*W,p[1]*H):x.moveTo(p[0]*W,p[1]*H));x.closePath();x.fill();x.stroke();x.setLineDash([])}
      else{x.strokeStyle=drag.erase?'#ff606088':'#ffe14a88';x.lineWidth=2*size*Math.max(W,H);x.beginPath();drag.points.forEach((p,i)=>i?x.lineTo(p[0]*W,p[1]*H):x.moveTo(p[0]*W,p[1]*H));x.stroke()}}
    if(hover&&tool!=='lasso'){x.lineWidth=1.5;x.strokeStyle=tool==='erase'?'#ff6060':'#fff';x.beginPath();x.arc(hover[0]*W,hover[1]*H,size*Math.max(W,H),0,2*Math.PI);x.stroke()}};
  cv.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();cv.setPointerCapture(e.pointerId);
    drag={type:tool==='lasso'?'lasso':'stroke',erase:tool==='erase'||(tool==='lasso'&&e.altKey),points:[norm(e,cv)]};paint()});
  cv.addEventListener('pointermove',e=>{hover=norm(e,cv);if(drag){const p=hover,q=drag.points[drag.points.length-1];if(Math.hypot(p[0]-q[0],p[1]-q[1])>=DIST)drag.points.push(p)}paint();e.stopPropagation()});
  cv.addEventListener('pointerleave',()=>{hover=null;paint()});
  cv.addEventListener('pointerup',e=>{e.stopPropagation();const d=drag;drag=null;paint();if(!d)return;finishShape(d)});
  cv.addEventListener('wheel',e=>{if(tool!=='lasso'&&e.altKey){e.preventDefault();e.stopPropagation();size=Math.min(.12,Math.max(.003,size*(e.deltaY<0?1.15:1/1.15)));paint()}},{passive:false});
  paint();
}
function finishShape(d){
  const r=curReg();if(!r)return;const pts=d.points.map(p=>[+p[0].toFixed(4),+p[1].toFixed(4)]);
  let sh;if(d.type==='lasso'){if(pts.length<3)return;let ar=0;for(let i=0,j=pts.length-1;i<pts.length;j=i++)ar+=(pts[j][0]+pts[i][0])*(pts[j][1]-pts[i][1]);if(Math.abs(ar/2)<1e-4){App.msg('Vùng khoanh quá nhỏ');return}sh={type:'lasso',points:pts}}
  else sh={type:'stroke',points:pts,r:+size.toFixed(4)};
  if(d.erase)sh.erase=true;
  editRegions('Atelier: '+(d.erase?'xóa bớt':d.type==='lasso'?'khoanh':'tô')+' · '+(r.name||r.id),()=>{curReg().shapes.push(sh)});
}
/* Region map over the picture (colour per class, opacity = how strongly the rule applies). */
function drawOverlay(){
  document.querySelectorAll('.at-ov,.at-legend').forEach(e=>e.remove());
  if(!overlay||!artist())return;const en=App.entry(),wrapEl=document.querySelector('#view > .wrap');if(!en||!wrapEl||!en.scene)return;
  const main=wrapEl.querySelector('canvas');if(!main)return;
  const w=Math.max(8,Math.round(main.width/3)),h=Math.max(8,Math.round(main.height/3)),c=cfg(),pol=A.policyOf(artist(),c.apolicy);
  const map=A.buildRegionMap({objects:en.scene.objects},c.amode==='directed'&&en.atelier?en.atelier.regions:null,w,h,pol),F2=A.fields(pol,map,'assisted',c.astrength==null?1:c.astrength,w,h);
  const cv=document.createElement('canvas');cv.width=w;cv.height=h;cv.className='at-ov';const x=cv.getContext('2d'),im=x.createImageData(w,h);
  const rgb=Object.fromEntries(Object.entries(COLORS).map(([k,v])=>[k,[parseInt(v.slice(1,3),16),parseInt(v.slice(3,5),16),parseInt(v.slice(5,7),16)]]));
  for(let i=0;i<w*h;i++){const a=F2.regionWeight[i];if(a<.05)continue;const col=rgb[A.CLASSES[F2.label[i]]]||rgb.object;im.data[4*i]=col[0];im.data[4*i+1]=col[1];im.data[4*i+2]=col[2];im.data[4*i+3]=Math.round(160*a)}
  x.putImageData(im,0,0);cv.style.width=main.width+'px';cv.style.height=main.height+'px';wrapEl.append(cv);
  const lg=el('div','at-legend');for(const cls of map.present){const s=el('span');const d=el('i');d.style.background=COLORS[cls];s.append(d,document.createTextNode(A.CLASS_VI[cls]));lg.append(s)}
  document.getElementById('view').append(lg);
}
function attach(){if(overlay)drawOverlay();else document.querySelectorAll('.at-ov,.at-legend').forEach(e=>e.remove());attachDraw()}
function restored(){if(selReg&&!(regs()||[]).some(r=>r.id===selReg))selReg=null}
function init(app){
  App=app;pane=$('paneAtelier');refresh();
  const K=window.T17Keys;
  if(K&&K.scope)K.scope('atelierDraw',{label:'Art Atelier · đang vẽ vùng',parent:'studio',active:()=>!!tool});
  const G='Art Atelier',canDraw=()=>!!App.entry()&&!!artist()&&(cfg().amode||'assisted')==='directed';
  if(K&&K.registerAll)K.registerAll([{id:'atelier.overlay',label:'Art Atelier · Xem / ẩn vùng',group:G,scope:'studio',keys:[],run:()=>{overlay=!overlay;refresh();drawOverlay()}},
    {id:'atelier.lasso',label:'Art Atelier · Lasso vùng',group:G,scope:'studio',keys:[],enabled:canDraw,run:()=>{if(!curReg())newRegion(null);setTool('lasso')}},
    {id:'atelier.brush',label:'Art Atelier · Cọ tô vùng',group:G,scope:'studio',keys:[],enabled:canDraw,run:()=>{if(!curReg())newRegion(null);setTool('brush')}},
    {id:'atelier.erase',label:'Art Atelier · Tẩy vùng',group:G,scope:'studio',keys:[],enabled:canDraw,run:()=>{if(!curReg())newRegion(null);setTool('erase')}},
    {id:'atelier.done',label:'Thôi vẽ vùng',group:G,scope:'atelierDraw',keys:['Escape','Enter'],override:true,run:()=>setTool(null)},
    {id:'atelier.smaller',label:'Cọ vùng nhỏ hơn',group:G,scope:'atelierDraw',keys:['['],override:true,repeat:true,run:()=>{size=Math.max(.003,size/1.15);refresh()}},
    {id:'atelier.bigger',label:'Cọ vùng to hơn',group:G,scope:'atelierDraw',keys:[']'],override:true,repeat:true,run:()=>{size=Math.min(.12,size*1.15);refresh()}}]);
}
window.T17AtelierUI={init,refresh,attach,restored,withScene,isArtist,drawOverlay,setTool,newRegion,get overlay(){return overlay},get tool(){return tool},get selected(){return selReg},set selected(v){selReg=v;refresh()}};
})();
