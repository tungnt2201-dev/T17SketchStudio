/* T17 Photo Grade — UI mode (F6, "Màu ảnh"). Film and camera colour, light, curves, colour mixer and
   film effects for photos. Each photo keeps its own settings (en.grade = {doc, hist}); the original
   pixels are never changed. Builds its stage into host.stage and its panel into host.panel. */
(function(){
'use strict';
const G=window.T17Grade,LK=window.T17GradeLooks;
const PREVIEW=1600,FULL=4000,THUMB=150,LS='t17.grade.';
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const ls=(k,d)=>{try{const v=localStorage.getItem(LS+k);return v==null?d:JSON.parse(v)}catch(e){return d}},lss=(k,v)=>{try{localStorage.setItem(LS+k,JSON.stringify(v));return true}catch(e){return false}};

/* ---------------- workers: 'view' for the picture being edited, 'bg' for thumbnails and export ---------------- */
const Engine=(()=>{
 let seq=0;const local=new Map();
 function lane(){
  const L={w:null,busy:false,queue:[],waits:new Map()};
  const fail=()=>{if(L.w)L.w.terminate();L.w=null;for(const f of L.waits.values())f({type:'lost'});L.waits.clear()};
  L.ready=new Promise(res=>{let t=0;try{L.w=new Worker('grade/grade-worker.js')}catch(e){L.w=null;res();return}
   t=setTimeout(()=>{fail();res()},5000);L.w.onerror=e=>{if(e&&e.preventDefault)e.preventDefault();clearTimeout(t);fail();res()};
   L.w.onmessage=e=>{const m=e.data;if(m.type==='pong'){clearTimeout(t);res();return}const f=L.waits.get(m.job);if(f){L.waits.delete(m.job);f(m)}};L.w.postMessage({type:'ping',job:0})});
  L.call=m=>new Promise(r=>{if(!L.w){r({type:'lost'});return}m.job=++seq;L.waits.set(m.job,r);L.w.postMessage(m)});
  return L;
 }
 const lanes={view:lane(),bg:lane()};
 async function run(L,j){
  await L.ready;
  if(L.w){let m=await L.call({type:'render',key:j.key,doc:j.doc,once:j.once,lutSize:j.lutSize});
   if(m.type==='need'){const px=j.pixels();m=await L.call({type:'render',key:j.key,doc:j.doc,once:j.once,lutSize:j.lutSize,width:px.width,height:px.height,buffer:px.data.buffer})}
   if(m.type==='done')return {width:m.width,height:m.height,data:new Uint8ClampedArray(m.buffer),ms:m.ms};
   if(m.type==='error')throw new Error(m.error)}
  let e=local.get(j.key);if(!e){e={img:j.pixels(),cache:G.createCache()};if(!j.once){local.set(j.key,e);while(local.size>3)local.delete(local.keys().next().value)}}
  await new Promise(r=>setTimeout(r,0));const t=performance.now(),r=G.render(e.img,j.doc,{cache:e.cache,lutSize:j.lutSize});r.ms=Math.round(performance.now()-t);return r;
 }
 function pump(L){if(L.busy||!L.queue.length)return;const j=L.queue.shift();L.busy=true;run(L,j).then(j.res,j.rej).finally(()=>{L.busy=false;pump(L)})}
 // j: {key,pixels(),doc,slot,once,lutSize}. A queued job with the same slot is replaced (its promise gives null).
 function render(name,j){const L=lanes[name];return new Promise((res,rej)=>{j.res=res;j.rej=rej;j.doc=JSON.parse(JSON.stringify(j.doc));if(j.slot)cancel(j.slot,L);L.queue.push(j);pump(L)})}
 function cancel(slot,only){for(const L of only?[only]:Object.values(lanes))L.queue=L.queue.filter(q=>{if(q.slot===slot){q.res(null);return false}return true})}
 function forget(key){for(const k of [...local.keys()])if(k.startsWith(key))local.delete(k);for(const L of Object.values(lanes))if(L.w)L.w.postMessage({type:'drop',key})}
 function cube(c){for(const L of Object.values(lanes))if(L.w)L.w.postMessage({type:'cube',id:c.id,name:c.name,size:c.size,data:c.data})}
 return {render,cancel,forget,cube};
})();

/* ---------------- imported LUTs: kept in IndexedDB, embedded in projects that use them ---------------- */
const DB={
 open(){return this.p||(this.p=new Promise((res,rej)=>{const r=indexedDB.open('t17grade',1);r.onupgradeneeded=()=>r.result.createObjectStore('cubes',{keyPath:'id'});r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}))},
 async tx(mode,fn){const db=await this.open();return new Promise((res,rej)=>{const t=db.transaction('cubes',mode),q=fn(t.objectStore('cubes'));t.oncomplete=()=>res(q&&q.result);t.onerror=()=>rej(t.error)})}
};
function addCube(id,name,size,data,keep){G.addCube(id,name,size,data);Engine.cube(G.cubes.get(id));if(keep)DB.tx('readwrite',s=>s.put({id,name,size,data})).catch(()=>{})}
const b64=u=>{let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(s)};
function packCube(c){const q=new Uint16Array(c.data.length);for(let i=0;i<q.length;i++)q[i]=Math.round(c.data[i]*65535);return {id:c.id,name:c.name,size:c.size,data:b64(new Uint8Array(q.buffer))}}
function unpackCube(c){try{if(!c||typeof c.id!=='string'||!/^cube:/.test(c.id)||!(c.size>=2&&c.size<=65))return;if(G.cubes.has(c.id))return;const s=atob(c.data),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);const q=new Uint16Array(u.buffer);if(q.length!==c.size**3*3)return;addCube(c.id,String(c.name||'LUT').slice(0,60),c.size,Float32Array.from(q,v=>v/65535),false)}catch(e){}}

/* ---------------- state ---------------- */
let H=null,stage=null,panel=null,cv=null,cvO=null,split=null,tagA=null,tagB=null,pickInput=null;
const U={active:false,en:null,view:'result',split:.5,fit:true,scale:1,panX:0,panY:0,space:false,pick:false,drag:null,peek:false,tok:0,timer:0,fullTimer:0,shown:null,orig:null,origKey:'',group:ls('group','neg'),band:'orange',curve:'m',closed:ls('closed',{curve:true,hsl:true,wheels:true,stamp:true}),withFx:ls('withFx',true),size:ls('size',0),clip:null,presets:ls('presets',[]).filter(p=>p&&p.id&&p.doc),thumbTok:0,W:0,H:0};
const msg=t=>H.setStatus(t);
const doc=()=>U.en?U.en.grade.doc:null,hist=()=>U.en&&U.en.grade?U.en.grade.hist:null;
function ensure(en){
 if(en.grade&&en.grade.hist)return en.grade;
 const g=en.grade||(en.grade={doc:G.newDoc()}),saved=g.histData;delete g.histData;
 g.hist=window.T17History.create({capture:()=>JSON.stringify(g.doc),apply:s=>{g.doc=G.sanitize(JSON.parse(s));if(U.en===en){buildPanel();render()}},limit:150,onChange:()=>H.onHistory()});
 if(saved)g.hist.load(saved);return g;
}
function commit(label,merge){const h=hist();if(h)h.commit(label,merge?{merge}:undefined)}
function sizeOf(en,limit){const w=en.img.naturalWidth,h=en.img.naturalHeight,s=limit?Math.min(1,limit/Math.max(w,h)):1;return [Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s))]}
function source(en,limit){const [w,h]=sizeOf(en,limit),c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';x.drawImage(en.img,0,0,w,h);return c}
const pixels=(en,limit)=>()=>{const c=source(en,limit),d=c.getContext('2d').getImageData(0,0,c.width,c.height);c.width=c.height=1;return {width:d.width,height:d.height,data:d.data}};
function paint(c,r){c.width=r.width;c.height=r.height;c.getContext('2d').putImageData(new ImageData(r.data,r.width,r.height),0,0);return c}
const lookName=id=>{const l=G.looks.get(id)||G.cubes.get(id);return l?l.label||l.name:id?'Màu không còn trong thư viện':'Không dùng màu film'};

/* ---------------- preview ---------------- */
function schedule(){clearTimeout(U.timer);U.timer=setTimeout(render,16)}
async function render(){
 const en=U.en;if(!en||!U.active)return;const tok=++U.tok,d=doc();clearTimeout(U.fullTimer);
 if(U.origKey!==en.id){U.origKey=en.id;const o=source(en,PREVIEW);cvO.width=o.width;cvO.height=o.height;cvO.getContext('2d').drawImage(o,0,0);layout()}
 try{
  const r=await Engine.render('view',{key:en.id+'@'+PREVIEW,pixels:pixels(en,PREVIEW),doc:d,slot:'preview'});if(!r||U.en!==en||tok<(U.done||0))return;U.done=tok;
  paint(cv,r);U.shown={key:en.id,w:r.width};layout();drawHistogram(r);H.setTime(r.ms);sharpen();
 }catch(e){msg('Lỗi chỉnh màu: '+e.message)}
}
// zoomed in past the preview resolution: replace it with a full-size render once the sliders rest
function sharpen(){
 clearTimeout(U.fullTimer);const en=U.en;if(!en||!U.shown)return;const [w]=sizeOf(en,FULL);if(U.scale*U.W*(window.devicePixelRatio||1)<U.shown.w*1.05||U.shown.w>=w)return;
 U.fullTimer=setTimeout(async()=>{const tok=U.tok;H.busy(true,'Đang dựng chi tiết 100%…');try{const r=await Engine.render('view',{key:en.id+'@'+FULL,pixels:pixels(en,FULL),doc:doc(),slot:'preview'});
  if(r&&tok===U.tok&&U.en===en){paint(cv,r);U.shown={key:en.id,w:r.width};const o=source(en,FULL);cvO.width=o.width;cvO.height=o.height;cvO.getContext('2d').drawImage(o,0,0);U.origKey=en.id;layout()}}catch(e){}finally{H.busy(false)}},350);
}
function layout(){
 if(!U.en||!stage.clientWidth)return;[U.W,U.H]=sizeOf(U.en,0);const vw=stage.clientWidth,vh=stage.clientHeight;
 if(U.fit){U.scale=Math.min((vw-40)/U.W,(vh-84)/U.H,1);U.panX=(vw-U.W*U.scale)/2;U.panY=46+(vh-84-U.H*U.scale)/2+8}
 for(const c of [cv,cvO])c.style.transform='translate('+U.panX+'px,'+U.panY+'px) scale('+U.scale*U.W/Math.max(1,c.width)+')';
 const v=U.peek?'original':U.view;cv.hidden=v==='original'||!U.shown||U.shown.key!==U.en.id;cvO.hidden=v==='result'&&!cv.hidden;
 const s=v==='split';split.hidden=tagA.hidden=tagB.hidden=!s;cvO.style.clipPath=s?'inset(0 '+(1-U.split)*100+'% 0 0)':'none';cvO.style.zIndex=s?2:1;
 if(s){split.style.left=U.panX+U.W*U.scale*U.split+'px';tagB.textContent=doc().look?lookName(doc().look):'Đã chỉnh'}
 H.setZoom(U.scale);stage.querySelectorAll('[data-v]').forEach(b=>b.classList.toggle('on',b.dataset.v===U.view));
 stage.classList.toggle('gr-pan',!U.pick);stage.classList.toggle('gr-pick',U.pick);
}
function setView(v){U.view=U.view===v?'result':v;layout()}
function fit(){U.fit=true;layout();sharpen()}
function zoomAt(s,x,y){if(!U.en)return;if(x==null){x=stage.clientWidth/2;y=stage.clientHeight/2}s=clamp(s,.02,8);const k=s/U.scale;U.panX=x-(x-U.panX)*k;U.panY=y-(y-U.panY)*k;U.scale=s;U.fit=false;layout();sharpen()}
function drawHistogram(r){
 const c=panel.querySelector('.gr-hist');if(!c)return;const W=c.width=300,Hh=c.height=74,x=c.getContext('2d'),b=[new Float32Array(256),new Float32Array(256),new Float32Array(256)],D=r.data,st=4*Math.max(1,Math.floor(D.length/4/120000));
 for(let i=0;i<D.length;i+=st){b[0][D[i]]++;b[1][D[i+1]]++;b[2][D[i+2]]++}
 let mx=1;for(const h of b){const s=[...h.subarray(2,254)].sort((p,q)=>q-p);mx=Math.max(mx,s[6]||1)}
 x.globalCompositeOperation='lighter';['#c83232','#2fa043','#3a62e0'].forEach((k,n)=>{x.fillStyle=k;x.beginPath();x.moveTo(0,Hh);for(let i=0;i<256;i++)x.lineTo(i/255*W,Hh-Math.min(1,Math.sqrt(b[n][i]/mx))*(Hh-6));x.lineTo(W,Hh);x.fill()});
}

/* ---------------- panel ---------------- */
function field(kind,k,def,v,neutral,cls){return '<label class="gr-f'+(v!==neutral?' set':'')+(cls?' '+cls:'')+'"><span class="gr-r">'+def[0]+'<output>'+fmt(v,def)+'</output></span><input type="range" data-k="'+kind+'" data-n="'+k+'" min="'+def[1]+'" max="'+def[2]+'" step="'+def[3]+'" value="'+v+'" data-def="'+neutral+'"></label>'}
const fmt=(v,def)=>(def[1]<0&&v>0?'+':'')+(def[3]<1?(+v).toFixed(2):Math.round(v));
function sec(id,title,body,reset){return '<section class="gr-sec'+(U.closed[id]?' closed':'')+'" data-sec="'+id+'"><h3>'+title+'<i class="gr-dot"></i>'+(reset===false?'':'<button type="button" data-a="secReset" data-v="'+id+'" title="Đưa phần này về mặc định">Đặt lại</button>')+'</h3>'+body+'</section>'}
const LIGHT=['ev','contrast','highlights','shadows','whites','blacks'],COLOR=['temp','tint','vibrance','saturation'],DETAIL=['clarity','sharp'];
function buildPanel(){
 if(!panel)return;const top=panel.scrollTop,d=doc();
 if(!d){panel.innerHTML='<p class="gr-desc">Mở một ảnh để chỉnh màu. Ảnh vẫn là ảnh: chế độ này chỉ đổi ánh sáng, màu và chất film, không biến ảnh thành tranh.</p>';return}
 const P=ks=>ks.map(k=>field('p',k,G.PARAMS[k],d.p[k],0,k==='temp'||k==='tint'?'gr-'+k:'')).join('');
 panel.innerHTML='<canvas class="gr-hist" title="Biểu đồ phân bố sáng tối theo từng kênh màu"></canvas>'+
  '<div class="gr-row"><button type="button" class="gr-b" data-a="auto" title="Tự cân sáng và màu, sau đó chỉnh tiếp được">Tự động</button><button type="button" class="gr-b" data-a="copy">Chép chỉnh</button><button type="button" class="gr-b" data-a="paste">Dán chỉnh</button></div>'+
  '<div class="gr-row"><button type="button" class="gr-b" data-a="all" title="Dùng đúng bộ chỉnh này cho mọi ảnh đang mở">Áp cho tất cả ảnh</button><button type="button" class="gr-b" data-a="reset">Về ảnh gốc</button></div>'+
  sec('look','Màu film và máy ảnh','<div class="gr-chips">'+[...LK.GROUPS,{id:'mine',label:'Của tôi'}].map(g=>'<button type="button" data-a="group" data-v="'+g.id+'" class="'+(U.group===g.id?'on':'')+'">'+g.label+'</button>').join('')+'</div><div class="gr-looks"></div><p class="gr-desc" data-role="lookDesc"></p>'+
   field('amount','amount',['Độ đậm màu film',0,150,1],d.amount,100)+'<label class="gr-chk"><input type="checkbox" data-a="withFx"'+(U.withFx?' checked':'')+'>Khi chọn màu, dùng luôn hạt, tối góc, quầng sáng của film / máy đó</label>'+
   '<div class="gr-row"><button type="button" class="gr-b" data-a="savePreset">Lưu vào Của tôi</button><button type="button" class="gr-b" data-a="importCube" title="Nhập bảng màu .cube tải trên mạng">Nhập LUT .cube</button><button type="button" class="gr-b" data-a="exportCube" title="Xuất phần màu thành .cube để dùng ở phần mềm khác">Xuất LUT</button></div>')+
  sec('light','Ánh sáng',P(LIGHT))+
  sec('color','Màu sắc',P(COLOR)+'<div class="gr-row"><button type="button" class="gr-b'+(U.pick?' on':'')+'" data-a="pick" title="Bấm vào một chỗ đáng lẽ màu trắng hoặc xám trong ảnh (W)">Hút điểm trắng / xám để cân màu</button></div>')+
  sec('detail','Chi tiết',P(DETAIL))+
  sec('fx','Hiệu ứng film và ống kính',Object.keys(G.FX).map(k=>field('fx',k,G.FX[k],d.fx[k],G.FX_DEF[k])).join('')+'<div class="gr-row"><button type="button" class="gr-b" data-a="reseed" title="Đổi vị trí lọt sáng, bụi và hạt">Đổi vị trí lọt sáng, bụi</button></div>')+
  sec('curve','Đường cong (Curves)','<div class="gr-chips">'+[['m','Chung'],['r','Đỏ'],['g','Lục'],['b','Lam']].map(c=>'<button type="button" data-a="curve" data-v="'+c[0]+'" class="'+(U.curve===c[0]?'on':'')+'">'+c[1]+'</button>').join('')+'</div><canvas class="gr-curve" width="560" height="400"></canvas><p class="gr-desc">Bấm để thêm điểm, kéo để uốn, nhấp đúp vào điểm để bỏ.</p>')+
  sec('hsl','Chỉnh riêng từng màu','<div class="gr-bands">'+G.BANDS.map(b=>'<button type="button" data-a="band" data-v="'+b[0]+'" title="'+b[1]+'" style="background:oklch(.68 .17 '+b[2]+')"></button>').join('')+'</div><div data-role="band"></div>')+
  sec('wheels','Phủ màu theo vùng sáng tối','<div class="gr-wheels">'+G.WHEELS.map(w=>'<div><canvas width="180" height="180" data-w="'+w[0]+'"></canvas>'+w[1]+'<input type="range" data-k="wl" data-n="'+w[0]+'" min="-100" max="100" value="'+d.wheels[w[0]][2]+'" data-def="0" title="Sáng / tối của vùng này"></div>').join('')+'</div>'+field('wb','balance',['Cân bằng sáng / tối',-100,100,1],d.wheels.balance,0)+'<p class="gr-desc">Kéo chấm ra xa tâm để phủ màu đậm hơn, nhấp đúp để bỏ. Thanh dưới mỗi vòng chỉnh sáng tối của vùng đó.</p>')+
  sec('stamp','Ngày chụp kiểu máy film','<label class="gr-chk"><input type="checkbox" data-a="stamp"'+(d.stamp.on?' checked':'')+'>In ngày màu cam ở góc phải dưới</label><div class="gr-row"><input class="gr-in" data-a="stampText" maxlength="16" value="'+esc(d.stamp.text)+'" title="Dùng số, dấu cách, dấu nháy, gạch ngang, chấm"><button type="button" class="gr-b" data-a="stampDate" title="Lấy ngày của tệp ảnh">Ngày của ảnh</button></div>',false)+
  sec('out','Xuất ảnh','<div class="gr-row"><select class="gr-in" data-a="size">'+[[0,'Đúng cỡ ảnh gốc'],[4000,'Cạnh dài 4000 px'],[2400,'Cạnh dài 2400 px'],[1600,'Cạnh dài 1600 px']].map(s=>'<option value="'+s[0]+'"'+(U.size===s[0]?' selected':'')+'>'+s[1]+'</option>').join('')+'</select><button type="button" class="gr-b" data-a="asNew" title="Đưa ảnh đã chỉnh vào danh sách ảnh để vẽ tranh, chọn vùng hoặc ghép tiếp">Dùng làm ảnh mới</button></div><p class="gr-desc">Bấm Xuất ảnh (Ctrl+E) ở thanh trên. Chọn JPG thì giữ được thông tin chụp (EXIF) của ảnh gốc.</p>',false);
 buildLooks();buildBand();drawCurve();drawWheels();refreshState();panel.scrollTop=top;if(U.shown&&U.shown.key===U.en.id&&cv.width)try{drawHistogram(cv.getContext('2d').getImageData(0,0,cv.width,cv.height))}catch(e){}
}
function groupItems(){
 if(U.group!=='mine')return LK.looks.filter(l=>l.group===U.group);
 return [...U.presets.map(p=>({id:p.id,label:p.name,preset:p,desc:'Bộ chỉnh bạn đã lưu.'})),...[...G.cubes.values()].map(c=>({id:c.id,label:c.name,cube:true,desc:'LUT .cube đã nhập ('+c.size+'³).'}))];
}
function thumbDoc(it){if(it.preset){const d=G.sanitize(it.preset.doc);d.fx.dust=0;return d}const d=G.newDoc();d.look=it.id;const l=G.looks.get(it.id);if(l)Object.assign(d.fx,l.fx,{grain:0,dust:0});return d}
function buildLooks(){
 const box=panel.querySelector('.gr-looks');if(!box)return;const items=groupItems(),en=U.en,d=doc(),tok=++U.thumbTok;Engine.cancel('thumb');box.replaceChildren();
 const add=(id,label,title,x)=>{const b=document.createElement('button');b.type='button';b.className='gr-look';b.dataset.look=id;b.title=title;b.innerHTML='<span class="gr-ph"></span><span class="gr-n"></span>'+(x?'<span class="gr-x" data-a="del" title="Xóa khỏi thư viện">✕</span>':'');b.querySelector('.gr-n').textContent=label;b.classList.toggle('on',(d.look||'')===id);box.append(b);return b};
 add('','Không dùng','Bỏ màu film, giữ các chỉnh tay');for(const it of items)add(it.id,it.label,it.desc,it.preset||it.cube);
 if(U.group==='mine'&&!items.length){const p=document.createElement('p');p.className='gr-desc';p.style.gridColumn='1/-1';p.textContent='Chưa có gì. Chỉnh một ảnh rồi bấm "Lưu vào Của tôi", hoặc nhập tệp LUT .cube.';box.append(p)}
 lookDesc();
 const cache=en.grade.thumbs||(en.grade.thumbs=new Map());
 (async()=>{for(const b of box.querySelectorAll('.gr-look')){const id=b.dataset.look,it=items.find(i=>i.id===id);let c=cache.get(id);
  if(!c){try{const r=await Engine.render('bg',{key:en.id+'@'+THUMB,pixels:pixels(en,THUMB),doc:it?thumbDoc(it):G.newDoc(),slot:'thumb',lutSize:17});if(!r||tok!==U.thumbTok)return;c=paint(document.createElement('canvas'),r);cache.set(id,c)}catch(e){continue}}
  if(tok!==U.thumbTok)return;const ph=b.querySelector('.gr-ph,canvas');if(ph)ph.replaceWith(c)}})();
}
function lookDesc(){const p=panel.querySelector('[data-role=lookDesc]'),l=G.looks.get(doc().look);if(p)p.textContent=l?l.label+': '+l.desc:doc().look?lookName(doc().look):'Màu film ở đây là mô phỏng tinh chỉnh bằng mắt, không phải thông số của hãng.'}
function buildBand(){
 const box=panel.querySelector('[data-role=band]');if(!box)return;const b=G.BANDS.find(x=>x[0]===U.band),v=doc().hsl[U.band];
 box.innerHTML='<p class="gr-desc">Đang chỉnh: <b>'+b[1]+'</b></p>'+['Đổi sắc (Hue)','Độ đậm','Độ sáng'].map((n,i)=>field('hsl',i,[n,-100,100,1],v[i],0)).join('');
 panel.querySelectorAll('[data-a=band]').forEach(x=>{x.classList.toggle('on',x.dataset.v===U.band);x.classList.toggle('set',doc().hsl[x.dataset.v].some(q=>q))});
}
const line=c=>c.length===2&&!c[0][0]&&!c[0][1]&&c[1][0]===1&&c[1][1]===1;
function refreshState(){ // blue dot on sections in use
 const d=doc();if(!d)return;const used={look:!!d.look,light:LIGHT.some(k=>d.p[k]),color:COLOR.some(k=>d.p[k]),detail:DETAIL.some(k=>d.p[k]),fx:Object.keys(G.FX).some(k=>k!=='grainSize'&&d.fx[k]),curve:G.CURVES.some(k=>!line(d.curve[k])),hsl:G.BANDS.some(b=>d.hsl[b[0]].some(v=>v)),wheels:G.WHEELS.some(w=>d.wheels[w[0]][1]||d.wheels[w[0]][2]),stamp:d.stamp.on};
 panel.querySelectorAll('.gr-sec').forEach(s=>s.classList.toggle('used',!!used[s.dataset.sec]));
}
function changed(){refreshState();schedule()}
function edit(label,fn,merge){if(!doc())return;commit(label,merge);fn(doc());buildPanel();render()}

/* curve editor */
const CP=16; // canvas padding
function drawCurve(){
 const c=panel.querySelector('.gr-curve');if(!c)return;const x=c.getContext('2d'),w=c.width-2*CP,h=c.height-2*CP,pts=doc().curve[U.curve],col={m:'#e6ebf3',r:'#ff6b6b',g:'#5fd07a',b:'#6f9bff'}[U.curve];
 x.clearRect(0,0,c.width,c.height);x.strokeStyle='#232c3a';x.lineWidth=2;for(let i=0;i<=4;i++){x.beginPath();x.moveTo(CP+w*i/4,CP);x.lineTo(CP+w*i/4,CP+h);x.moveTo(CP,CP+h*i/4);x.lineTo(CP+w,CP+h*i/4);x.stroke()}
 x.strokeStyle='#3a475c';x.beginPath();x.moveTo(CP,CP+h);x.lineTo(CP+w,CP);x.stroke();
 const t=G.curveTable(pts,256);x.strokeStyle=col;x.lineWidth=4;x.beginPath();for(let i=0;i<256;i++)x.lineTo(CP+w*i/255,CP+h*(1-t[i]));x.stroke();
 x.fillStyle=col;for(const p of pts){x.beginPath();x.arc(CP+w*p[0],CP+h*(1-p[1]),9,0,7);x.fill()}
}
function curveAt(c,e){const r=c.getBoundingClientRect();return [clamp(((e.clientX-r.left)/r.width*c.width-CP)/(c.width-2*CP),0,1),clamp(1-((e.clientY-r.top)/r.height*c.height-CP)/(c.height-2*CP),0,1),r.width]}
function nearPoint(pts,p,wpx){let b=-1,bd=16/wpx;pts.forEach((q,i)=>{const d=Math.hypot(q[0]-p[0],(q[1]-p[1])*.7);if(d<bd){bd=d;b=i}});return b}
function curveDown(c,e){
 const p=curveAt(c,e),pts=doc().curve[U.curve];let i=nearPoint(pts,p,p[2]);commit('Đường cong');
 if(i<0){if(pts.length>=16)return;i=pts.findIndex(q=>q[0]>p[0]);if(i<0)i=pts.length;pts.splice(i,0,[p[0],p[1]])}
 const mv=ev=>{const q=curveAt(c,ev),lo=i?pts[i-1][0]+.01:0,hi=i<pts.length-1?pts[i+1][0]-.01:1;pts[i]=[clamp(q[0],lo,Math.max(lo,hi)),q[1]];drawCurve();changed()};
 drag(c,e,mv);mv(e);
}
function drag(el,e,mv){el.setPointerCapture(e.pointerId);const up=()=>{el.removeEventListener('pointermove',mv);el.removeEventListener('pointerup',up);el.removeEventListener('pointercancel',up)};el.addEventListener('pointermove',mv);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up)}
/* colour wheels */
let disc=null;
function drawWheels(){
 if(!disc){disc=document.createElement('canvas');disc.width=disc.height=180;const x=disc.getContext('2d'),d=x.createImageData(180,180);for(let j=0;j<180;j++)for(let i=0;i<180;i++){const a=i-89.5,b=89.5-j,r=Math.hypot(a,b)/84,k=(j*180+i)*4;if(r>1.03)continue;const c=G.hueRGB((Math.atan2(b,a)*180/Math.PI+360)%360),m=Math.min(1,r);for(let q=0;q<3;q++)d.data[k+q]=(70+(c[q]*200-20)*m)+40*(1-m);d.data[k+3]=255*clamp((1.03-r)*20,0,1)}x.putImageData(d,0,0)}
 panel.querySelectorAll('canvas[data-w]').forEach(c=>{const x=c.getContext('2d'),v=doc().wheels[c.dataset.w],a=v[0]*Math.PI/180,r=v[1]/100*84;x.clearRect(0,0,180,180);x.drawImage(disc,0,0);x.strokeStyle='#fff';x.lineWidth=4;x.beginPath();x.arc(90+Math.cos(a)*r,90-Math.sin(a)*r,9,0,7);x.stroke()});
}
function wheelDown(c,e){const k=c.dataset.w;commit('Phủ màu '+G.WHEELS.find(w=>w[0]===k)[1].toLowerCase());const mv=ev=>{const r=c.getBoundingClientRect(),x=(ev.clientX-r.left)/r.width*180-90,y=90-(ev.clientY-r.top)/r.height*180,v=doc().wheels[k];v[0]=Math.round((Math.atan2(y,x)*180/Math.PI+360)%360);v[1]=Math.round(clamp(Math.hypot(x,y)/84,0,1)*100);drawWheels();changed()};drag(c,e,mv);mv(e)}

/* ---------------- actions ---------------- */
function chooseLook(id){
 const d=doc();if(!d)return;const pre=U.presets.find(p=>p.id===id);
 if(pre){edit('Bộ chỉnh: '+pre.name,()=>{const st=d.stamp;U.en.grade.doc=G.sanitize(pre.doc);if(!U.en.grade.doc.stamp.on)U.en.grade.doc.stamp=st});msg('Đã dùng bộ chỉnh "'+pre.name+'"');return}
 id=id||null;if(id===d.look)return;commit('Màu: '+lookName(id));const l=G.looks.get(id);d.look=id;
 if(U.withFx){Object.assign(d.fx,G.FX_DEF,l?l.fx:{});if(l&&l.stamp){d.stamp.on=true}else if(d.stamp.auto)d.stamp.on=false;d.stamp.auto=!!(l&&l.stamp)}
 buildPanel();render();msg(l?l.label+' · '+l.desc:id?'LUT: '+lookName(id):'Đã bỏ màu film');
}
function stepLook(n){if(!doc())return;const ids=['',...groupItems().map(l=>l.id)],i=Math.max(0,ids.indexOf(doc().look||''));chooseLook(ids[(i+n+ids.length)%ids.length])}
function autoFix(){const en=U.en;if(!en)return;const a=G.auto(pixels(en,600)());edit('Tự động cân sáng và màu',d=>Object.assign(d.p,a));msg('Đã tự cân sáng và màu · kéo các thanh để chỉnh thêm')}
function copyDoc(){if(!doc())return;U.clip=JSON.stringify(doc());msg('Đã chép bộ chỉnh màu của '+U.en.name)}
function pasteDoc(){if(!U.clip){msg('Chưa chép bộ chỉnh nào');return}edit('Dán chỉnh màu',()=>{U.en.grade.doc=G.sanitize(JSON.parse(U.clip))});msg('Đã dán bộ chỉnh màu')}
function applyAll(){const s=JSON.stringify(doc());let n=0;for(const en of H.images()){if(en===U.en)continue;const g=ensure(en);g.hist.commit('Áp chỉnh màu cho tất cả ảnh');g.doc=G.sanitize(JSON.parse(s));n++}msg(n?'Đã áp bộ chỉnh này cho '+n+' ảnh khác · mỗi ảnh vẫn hoàn tác riêng được':'Chỉ đang mở một ảnh')}
function resetAll(){edit('Về ảnh gốc',()=>{U.en.grade.doc=G.newDoc()});msg('Đã bỏ mọi chỉnh màu')}
function secReset(id){edit('Đặt lại một phần',d=>{const n=G.newDoc();if(id==='look'){d.look=null;d.amount=100}for(const k of {light:LIGHT,color:COLOR,detail:DETAIL}[id]||[])d.p[k]=0;if(id==='fx')d.fx=n.fx;if(id==='curve')d.curve=n.curve;if(id==='hsl')d.hsl=n.hsl;if(id==='wheels')d.wheels=n.wheels})}
function setPick(on){U.pick=on;panel.querySelectorAll('[data-a=pick]').forEach(b=>b.classList.toggle('on',on));layout();if(on)msg('Bấm vào chỗ đáng lẽ màu trắng hoặc xám trong ảnh (Esc để thôi)')}
function pickAt(sx,sy){
 const x=(sx-U.panX)/(U.W*U.scale)*cvO.width,y=(sy-U.panY)/(U.H*U.scale)*cvO.height;if(x<0||y<0||x>=cvO.width||y>=cvO.height)return;
 const q=cvO.getContext('2d').getImageData(clamp(Math.round(x)-3,0,Math.max(0,cvO.width-7)),clamp(Math.round(y)-3,0,Math.max(0,cvO.height-7)),7,7).data,s=[0,0,0];for(let i=0;i<q.length;i+=4)for(let c=0;c<3;c++)s[c]+=q[i+c]*4/q.length;
 setPick(false);if(Math.max(...s)<10){msg('Điểm này quá tối để cân màu · chọn chỗ sáng hơn');return}
 const nb=G.neutralise(s[0],s[1],s[2]);edit('Cân màu theo điểm chọn',d=>Object.assign(d.p,nb));msg('Đã cân màu theo điểm chọn');
}
function fileDate(){const f=U.en&&U.en.file,t=new Date(f&&f.lastModified||Date.now()),p=n=>String(n).padStart(2,'0');return "'"+p(t.getFullYear()%100)+' '+p(t.getMonth()+1)+' '+p(t.getDate())}
function ask(title,val,done){ // small in-app prompt (window.prompt does not exist in Electron)
 H.modal('<h2></h2><div class="gr-row"><input class="gr-in" id="grAsk" maxlength="40"><button type="button" class="gr-b" id="grOk" style="flex:none;padding:4px 16px">Lưu</button></div>');const i=document.getElementById('grAsk');i.closest('.box').querySelector('h2').textContent=title;i.value=val;i.focus();i.select();
 const ok=()=>{const v=i.value.trim();if(!v)return;H.closeModal();done(v)};document.getElementById('grOk').onclick=ok;i.addEventListener('keyup',e=>{if(e.key==='Enter')ok()});
}
function savePreset(){if(!doc())return;ask('Đặt tên bộ chỉnh màu',doc().look?lookName(doc().look)+' của tôi':'Bộ chỉnh của tôi',name=>{U.presets.push({id:'my:'+Date.now().toString(36),name,doc:JSON.parse(JSON.stringify(doc()))});const ok=lss('presets',U.presets);U.group='mine';lss('group','mine');buildPanel();msg(ok?'Đã lưu "'+name+'" vào Của tôi':'Không lưu được: bộ nhớ ứng dụng đầy')})}
function removeMine(id){if(id.startsWith('my:')){U.presets=U.presets.filter(p=>p.id!==id);lss('presets',U.presets);msg('Đã xóa bộ chỉnh')}
 else{const used=H.images().some(e=>e.grade&&e.grade.doc.look===id);if(used){msg('LUT này đang được dùng cho một ảnh đang mở · bỏ màu ở ảnh đó trước khi xóa');return}G.cubes.delete(id);DB.tx('readwrite',s=>s.delete(id)).catch(()=>{});msg('Đã xóa LUT')}buildPanel()}
async function importCubes(files){let last=null;for(const f of files){try{if(f.size>12e6)throw new Error('tệp quá lớn');const c=G.parseCube(await f.text()),id='cube:'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);addCube(id,(f.name.replace(/\.cube$/i,'')||c.title).slice(0,60),c.size,c.data,true);last=id}catch(e){msg('Không nhập được '+f.name+': '+e.message)}}
 if(last){U.group='mine';lss('group','mine');if(U.en)chooseLook(last);else buildPanel()}}
function saveBlob(blob,name){const a=document.createElement('a'),u=URL.createObjectURL(blob);a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),8000)}
const base=n=>n.replace(/\.[^.]+$/,'');
function exportCube(){if(!doc())return;const n=base(U.en.name)+'_'+(doc().look?lookName(doc().look):'mau');saveBlob(new Blob([G.toCube(doc(),n)],{type:'text/plain'}),n.replace(/[\\/:*?"<>|]/g,' ')+'.cube');msg('Đã xuất LUT .cube · chỉ gồm phần màu, không gồm hạt, tối góc, lọt sáng, vùng sáng / tối, độ trong, độ nét')}

/* ---------------- export ---------------- */
async function renderBlob(en,limit,fmt){
 ensure(en);const r=await Engine.render('bg',{key:en.id+'@out',pixels:pixels(en,limit),doc:en.grade.doc,once:true}),c=paint(document.createElement('canvas'),r);
 let blob=await new Promise(res=>c.toBlob(res,'image/'+fmt,fmt==='jpeg'?.95:.95));c.width=c.height=1;if(!blob)throw new Error('ảnh quá lớn để mã hóa');
 if(fmt==='jpeg'&&en.file&&/jpe?g/.test(en.file.type))blob=new Blob([G.withExif(new Uint8Array(await blob.arrayBuffer()),new Uint8Array(await en.file.arrayBuffer()))],{type:'image/jpeg'});
 return {blob,w:r.width,h:r.height,ms:r.ms};
}
const outName=(en,fmt)=>(base(en.name)+'_'+(en.grade.doc.look?lookName(en.grade.doc.look):'chinh-mau')).replace(/[\\/:*?"<>|]/g,' ')+'.'+(fmt==='jpeg'?'jpg':fmt);
async function exportList(list,fmt){
 if(!list.length||U.saving)return;U.saving=true;let n=0;
 try{for(const en of list){H.busy(true,'Đang xuất '+(list.length>1?n+1+'/'+list.length:en.name)+'…');const o=await renderBlob(en,U.size,fmt);saveBlob(o.blob,outName(en,fmt));n++;msg('Đã xuất '+(list.length>1?n+' ảnh':o.w+' × '+o.h+' px · '+(o.blob.size/1048576).toFixed(1)+' MB'))}}
 catch(e){msg('Lỗi khi xuất: '+e.message)}finally{H.busy(false);U.saving=false}
}
async function asNew(){const en=U.en;if(!en)return;H.busy(true,'Đang tạo ảnh mới…');try{const o=await renderBlob(en,FULL,'png');await H.addFiles([new File([o.blob],base(en.name)+' (đã chỉnh màu).png',{type:'image/png'})]);msg('Đã thêm ảnh đã chỉnh màu vào danh sách · dùng tiếp được ở Studio, Sketch Focus, Ghép văn bản')}catch(e){msg('Lỗi: '+e.message)}finally{H.busy(false)}}

/* ---------------- events ---------------- */
function onInput(t){
 const d=doc(),k=t.dataset.k;if(!d||!k)return;const n=t.dataset.n,v=+t.value,wrap=t.closest('.gr-f');let def,label;
 if(k==='p'){def=G.PARAMS[n];label=def[0]}else if(k==='fx'){def=G.FX[n];label=def[0]}else if(k==='amount'){def=['',0,150,1];label='Độ đậm màu film'}else if(k==='hsl'){def=['',-100,100,1];label='Chỉnh màu '+G.BANDS.find(b=>b[0]===U.band)[1]}else{def=['',-100,100,1];label='Phủ màu theo vùng'}
 commit(label,'g:'+k+n+U.band);
 if(k==='p')d.p[n]=v;else if(k==='fx')d.fx[n]=v;else if(k==='amount')d.amount=v;else if(k==='hsl'){d.hsl[U.band][+n]=v;const b=panel.querySelector('[data-a=band][data-v='+U.band+']');if(b)b.classList.toggle('set',d.hsl[U.band].some(q=>q))}else if(k==='wl')d.wheels[n][2]=v;else if(k==='wb')d.wheels.balance=v;
 if(wrap){wrap.querySelector('output').textContent=fmt(v,def);wrap.classList.toggle('set',v!==+t.dataset.def)}changed();
}
const ACT={auto:autoFix,copy:copyDoc,paste:pasteDoc,all:applyAll,reset:resetAll,savePreset,importCube:()=>pickInput.click(),exportCube,asNew,pick:()=>setPick(!U.pick),
 reseed:()=>edit('Đổi vị trí lọt sáng, bụi',d=>{d.seed=1+Math.floor(Math.random()*9998)}),
 group:v=>{U.group=v;lss('group',v);panel.querySelectorAll('[data-a=group]').forEach(b=>b.classList.toggle('on',b.dataset.v===v));buildLooks()},
 curve:v=>{U.curve=v;panel.querySelectorAll('[data-a=curve]').forEach(b=>b.classList.toggle('on',b.dataset.v===v));drawCurve()},
 band:v=>{U.band=v;buildBand()},secReset,stampDate:()=>edit('Ngày chụp',d=>{d.stamp={on:true,text:fileDate()}})};
function bindPanel(){
 panel.addEventListener('click',e=>{
  const x=e.target.closest('[data-a=del]');if(x){e.stopPropagation();removeMine(x.closest('.gr-look').dataset.look);return}
  const l=e.target.closest('.gr-look');if(l){chooseLook(l.dataset.look);return}
  const b=e.target.closest('button[data-a]');if(b){if(ACT[b.dataset.a])ACT[b.dataset.a](b.dataset.v);return}
  const h=e.target.closest('.gr-sec>h3');if(h){const s=h.parentElement;U.closed[s.dataset.sec]=s.classList.toggle('closed');lss('closed',U.closed)}});
 panel.addEventListener('input',e=>onInput(e.target));
 panel.addEventListener('change',e=>{const t=e.target,a=t.dataset.a,d=doc();if(!d)return;
  if(a==='withFx'){U.withFx=t.checked;lss('withFx',U.withFx)}else if(a==='size'){U.size=+t.value;lss('size',U.size)}
  else if(a==='stamp'){commit('Ngày chụp');d.stamp={on:t.checked,text:d.stamp.text};changed()}else if(a==='stampText'){commit('Ngày chụp');d.stamp={on:true,text:t.value.replace(G.STAMP_OK,'').slice(0,16)};buildPanel();render()}});
 panel.addEventListener('dblclick',e=>{const t=e.target;
  if(t.matches('input[type=range][data-k]')){t.value=t.dataset.def;onInput(t);return}
  if(!doc())return;if(t.matches('.gr-curve')){const p=curveAt(t,e),pts=doc().curve[U.curve],i=nearPoint(pts,p,p[2]);if(i>0&&i<pts.length-1){pts.splice(i,1);drawCurve();changed()}return}
  if(t.matches('canvas[data-w]')){commit('Bỏ phủ màu');doc().wheels[t.dataset.w][1]=0;drawWheels();changed()}});
 panel.addEventListener('pointerdown',e=>{if(e.button||!doc())return;if(e.target.matches('.gr-curve'))curveDown(e.target,e);else if(e.target.matches('canvas[data-w]'))wheelDown(e.target,e)});
}
function bindStage(){
 const pt=e=>{const r=stage.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]};
 stage.addEventListener('click',e=>{const b=e.target.closest('[data-v]');if(b)setView(b.dataset.v)});
 split.addEventListener('pointerdown',e=>{e.stopPropagation();drag(split,e,ev=>{U.split=clamp((pt(ev)[0]-U.panX)/(U.W*U.scale),0,1);layout()})});
 stage.addEventListener('pointerdown',e=>{if(!U.en||e.target.closest('.gr-views')||e.button>1)return;const [x,y]=pt(e);if(U.pick&&!e.button){pickAt(x,y);return}
  const px=U.panX,py=U.panY;stage.classList.add('gr-drag');drag(stage,e,ev=>{const q=pt(ev);if(Math.hypot(q[0]-x,q[1]-y)<3&&U.fit)return;U.panX=px+q[0]-x;U.panY=py+q[1]-y;U.fit=false;layout()})});
 stage.addEventListener('pointerup',()=>stage.classList.remove('gr-drag'));stage.addEventListener('pointercancel',()=>stage.classList.remove('gr-drag'));
 stage.addEventListener('dblclick',e=>{if(e.target.closest('.gr-views,.gr-split'))return;if(U.fit)zoomAt(1,...pt(e));else fit()});
 stage.addEventListener('wheel',e=>{if(!U.en)return;e.preventDefault();zoomAt(U.scale*Math.pow(1.0015,-e.deltaY),...pt(e))},{passive:false});
 new ResizeObserver(()=>{if(U.active)layout()}).observe(stage);
}
function registerKeys(K){
 const G0='Màu ảnh',sc='grade',on=()=>!!U.en,r=(id,label,keys,run,o)=>Object.assign({id:'grade.'+id,label,group:G0,scope:sc,keys,enabled:on,run},o||{});
 K.registerAll([r('undo','Hoàn tác',['Ctrl+Z'],undo,{repeat:true}),r('redo','Làm lại',['Ctrl+Y','Ctrl+Shift+Z'],redo,{repeat:true}),
  r('auto','Tự động cân sáng và màu',['Ctrl+Shift+U'],autoFix),r('copy','Chép bộ chỉnh màu',['Ctrl+Shift+C'],copyDoc),r('paste','Dán bộ chỉnh màu',['Ctrl+Shift+V'],pasteDoc),r('reset','Về ảnh gốc (bỏ mọi chỉnh màu)',['Ctrl+Alt+R'],resetAll),
  r('prevLook','Màu film trước',['['],()=>stepLook(-1),{repeat:true}),r('nextLook','Màu film sau',[']'],()=>stepLook(1),{repeat:true}),r('pick','Hút điểm trắng / xám để cân màu',['W'],()=>setPick(!U.pick)),r('unpick','Thôi hút màu',['Escape'],()=>setPick(false),{enabled:()=>U.pick,hidden:true,override:true}),
  r('result','Xem ảnh đã chỉnh',['V'],()=>{U.view='result';layout()}),r('split','So sánh trước / sau',['C'],()=>setView('split')),r('original','Xem ảnh gốc',['O'],()=>setView('original')),r('peek','Giữ để xem nhanh ảnh gốc',['\\'],()=>{if(!U.peek){U.peek=true;layout()}},{fixed:true}),
  r('fit','Vừa khung',['0','Ctrl+0'],fit),r('actual','Kích thước thật (100%)',['1','Ctrl+1'],()=>zoomAt(1)),r('zoomIn','Phóng to',['+','=','Ctrl+=','Ctrl++'],()=>zoomAt(U.scale*1.25),{repeat:true}),r('zoomOut','Thu nhỏ',['-','_','Ctrl+-'],()=>zoomAt(U.scale/1.25),{repeat:true})]);
 K.contextMenu('#gradeStage',()=>U.active&&U.en?[{cmd:'grade.result',checked:U.view==='result'},{cmd:'grade.split',checked:U.view==='split'},{cmd:'grade.original',checked:U.view==='original'},'-',{cmd:'grade.auto'},{cmd:'grade.pick'},{cmd:'grade.copy'},{cmd:'grade.paste',disabled:!U.clip},{label:'Áp cho tất cả ảnh',run:applyAll},{cmd:'grade.reset'},'-',{cmd:'grade.fit'},{cmd:'grade.actual'},'-',{cmd:'grade.undo',disabled:!hist().canUndo},{cmd:'grade.redo',disabled:!hist().canRedo},'-',{label:'Dùng ảnh đã chỉnh làm ảnh mới',run:asNew},{cmd:'file.export'}]:null);
 K.contextMenu('#gradePanel .gr-look[data-look]',(e,el)=>{const id=el.dataset.look;return [{label:'Dùng màu này',run:()=>chooseLook(id)},{label:'Xóa khỏi thư viện',disabled:!/^(my|cube):/.test(id),run:()=>removeMine(id)}]});
}
function undo(){const h=hist();if(!h)return;const l=h.undo();if(l)msg('Đã hoàn tác: '+l)}
function redo(){const h=hist();if(!h)return;const l=h.redo();if(l)msg('Đã làm lại: '+l)}

function init(host){
 H=host;stage=host.stage;panel=host.panel;panel.classList.add('gr-panel');
 stage.innerHTML='<canvas class="gr-cv"></canvas><canvas class="gr-cv"></canvas><div class="gr-split" hidden></div><div class="gr-tag" style="left:12px" hidden>Ảnh gốc</div><div class="gr-tag" style="right:12px" hidden></div><div class="gr-views" role="group" aria-label="Chế độ xem"><button type="button" data-v="result" title="Phím V">Đã chỉnh</button><button type="button" data-v="split" title="Phím C">Trước / sau</button><button type="button" data-v="original" title="Phím O, hoặc giữ phím \\ để xem nhanh">Ảnh gốc</button></div>';
 [cv,cvO]=stage.querySelectorAll('canvas');split=stage.querySelector('.gr-split');[tagA,tagB]=stage.querySelectorAll('.gr-tag');
 pickInput=document.createElement('input');pickInput.type='file';pickInput.accept='.cube';pickInput.multiple=true;pickInput.hidden=true;pickInput.onchange=()=>{importCubes([...pickInput.files]);pickInput.value=''};document.body.append(pickInput);
 bindStage();bindPanel();registerKeys(window.T17Keys);buildPanel();
 DB.tx('readonly',s=>s.getAll()).then(l=>{for(const c of l||[])addCube(c.id,c.name,c.size,c.data,false);if(l&&l.length&&U.active)buildPanel()}).catch(()=>{});
 return {setActive(on){U.active=on;if(!on){setPick(false);U.peek=false;U.thumbTok++;Engine.cancel('thumb')}else{U.fit=true}},
  setImage(en){if(!U.active)return;const same=U.en===en;U.en=en||null;if(en)ensure(en);if(!same){U.fit=true;U.origKey='';U.shown=null;cv.hidden=true}buildPanel();H.onHistory(true);if(en){layout();render()}},
  forget(en){Engine.forget(en.id+'@');if(U.en===en){U.en=null;U.shown=null;buildPanel()}},
  undo,redo,get history(){return hist()},onKeyUp(e){if(e.key==='\\'&&U.peek){U.peek=false;layout()}},
  exportImage(fmt){if(U.en)return exportList([U.en],fmt)},exportAll(fmt){return exportList(H.images().slice(),fmt)},
  serializePage(en){const g=en.grade;if(!g)return null;const h=g.hist?g.hist.serialize():g.histData||null;if(G.isNeutral(g.doc)&&!(h&&h.past.length))return null;const o={v:1,doc:JSON.parse(JSON.stringify(g.doc)),history:h},s=JSON.stringify(o);o.cubes=[...G.cubes.values()].filter(c=>s.includes(c.id)).map(packCube);return o},
  loadPage(en,d){if(!en||!d||d.v!==1)return;for(const c of d.cubes||[])unpackCube(c);en.grade={doc:G.sanitize(d.doc),histData:d.history||null}},
  importCubes,choose:chooseLook,renderBlob,state:()=>({doc:doc()&&JSON.parse(JSON.stringify(doc())),view:U.view,scale:U.scale,shown:U.shown,W:U.W,H:U.H,panX:U.panX,panY:U.panY}),edit}; // edit / state: UI tests
}
window.T17GradeUI={init};
})();
