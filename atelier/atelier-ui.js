/* T17 Art Atelier — Studio panel (tab "Atelier").
   Chooses the rendering mode of the artist styles (Classic Full Image / Semantic Assisted / Region Directed),
   shows which regions Semantic Vision found and how much each is trusted, edits the Semantic Policy of the
   current artist region by region (saved in the style's settings, so undo/redo and .t17proj keep it),
   loads / saves the policy as JSON, and draws the region map over the picture.
   The artist renderers run in the render worker; this file only prepares their input. */
(function(){
'use strict';
const A=window.T17Atelier,F=window.T17Filters;
let App=null,pane=null,overlay=false,selCls='face',ovCache={key:'',canvas:null};
const $=id=>document.getElementById(id);
const MODES=[['classic','Classic','Toàn ảnh dùng một bộ quy tắc như nhau (giống các bộ lọc thường)'],['assisted','Semantic Assisted','Mặt, mắt, môi, tay, chữ… được vẽ theo quy tắc riêng từ kết quả Semantic Vision'],['directed','Region Directed','Thêm vùng do bạn tự khoanh / tô, đổi họa sĩ từng vùng (P3)']];
const COLORS={background:'#5a6b7d',object:'#d8a23a',animal:'#c0692f',person:'#7b61c9',clothes:'#4c79c9',skin:'#e0a080',hair:'#7a4a2a',hand:'#e85a8a',animalDetail:'#ff8a3a',face:'#f2c14e',brows:'#6b3f2a',nose:'#f07f5c',eyes:'#38c6d9',lips:'#e0405a',text:'#3cd07a'};
// Recognition that does not exist in the app yet: never presented as working
const NOT_YET=['Depth (độ sâu)','Animal Face (mắt / tai / mõm thú)','Scene Vision (trời / cây / nước)'];

const isArtist=id=>{const i=F.info(id);return !!(i&&i.group==='artist')};
const style=()=>App.state.style,cfg=()=>App.cfgFor(style()),artist=()=>isArtist(style())?style():null;
/* What the renderer needs besides the sliders: mode, strength, policy overrides, scene, own regions. */
function withScene(en,id,c){
  if(!isArtist(id))return c;
  const mode=c.amode||'assisted',scene=mode!=='classic'&&en&&en.scene?{objects:en.scene.objects}:null;
  return Object.assign({},c,{atelier:{mode,strength:c.astrength==null?1:c.astrength,policy:c.apolicy||null,scene,regions:mode==='directed'&&en&&en.atelier?en.atelier.regions:null}});
}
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
    if(m==='directed'){b.disabled=true;b.title+=' · sẽ có ở phase 3'}
    b.onclick=()=>change('Atelier: chế độ '+l,null,c=>{c.amode=m});seg.append(b)}
  pane.append(el('div','at-lab','Chế độ dựng'),seg,el('p','note at-mode-note',MODES.find(x=>x[0]===mode)[2]));
  if(mode==='classic'){pane.append(el('p','note','Classic: không dùng kết quả nhận diện. Dùng để so sánh với Semantic Assisted trên cùng ảnh và cùng tham số (nút Chia đôi / Xem trước gốc vẫn dùng được).'));return}
  // strength
  const st=el('div','prm'),top=el('div','top'),lab=el('label',null,'Mức áp dụng quy tắc vùng'),out=el('output'),inp=document.createElement('input');
  inp.type='range';inp.min=0;inp.max=100;inp.value=Math.round((c.astrength==null?1:c.astrength)*100);out.textContent=inp.value;
  inp.oninput=()=>{out.textContent=inp.value;App.commit('Atelier: mức áp dụng',{merge:'at:strength'});cfg().astrength=+inp.value/100;App.scheduleRender()};
  top.append(lab,out);st.append(top,inp);pane.append(st);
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
function attach(){if(overlay)drawOverlay();else document.querySelectorAll('.at-ov,.at-legend').forEach(e=>e.remove())}
function init(app){
  App=app;pane=$('paneAtelier');refresh();
  const K=window.T17Keys;
  if(K&&K.registerAll)K.registerAll([{id:'atelier.overlay',label:'Art Atelier · Xem / ẩn vùng',group:'Art Atelier',scope:'studio',keys:[],run:()=>{overlay=!overlay;refresh();drawOverlay()}}]);
}
window.T17AtelierUI={init,refresh,attach,withScene,isArtist,drawOverlay,get overlay(){return overlay}};
})();
