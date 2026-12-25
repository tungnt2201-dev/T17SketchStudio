/* T17 PDF Studio — UI mode (F7): open PDFs and images as one list of pages, reorder / rotate / delete / merge /
   split, write and sign on pages, number them, search, OCR, export. The files you open are never modified:
   the document is a list of page references plus edits (pdf-core.js), written to a new file on export. */
(function(){
'use strict';
const C=window.T17Pdf,V=window.T17PdfView,LS='t17.pdf.';
const $q=(r,s)=>r.querySelector(s),esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),clamp=(v,a,b)=>v<a?a:v>b?b:v,base=n=>String(n).replace(/\.[^.]+$/,'');
const ls=(k,d)=>{try{const v=localStorage.getItem(LS+k);return v==null?d:JSON.parse(v)}catch(e){return d}},lss=(k,v)=>{try{localStorage.setItem(LS+k,JSON.stringify(v))}catch(e){}};
const P={move:'<path d="M5 3l14 8-6 1.8L10 19z"/>',seltext:'<path d="M9 4h6M9 20h6M12 4v16"/>',text:'<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',img:'<path d="M3 17c3-6 5-9 6-8s-3 8-1 8 3-4 4-4 0 3 2 3 3-2 6-3"/><path d="M3 21h18"/>',pen:'<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',hl:'<path d="M9 15l-3-3 9-9 4 4-9 9z"/><path d="M6 12l-2 5 5-2M3 21h12"/>',
 box:'<rect x="4" y="5" width="16" height="14"/>',white:'<path d="M3 17l9-9 6 6-6 6H6z"/><path d="M12 20h9"/>',redact:'<rect x="3" y="8" width="18" height="8" fill="currentColor"/>',crop:'<path d="M6 2v16h16"/><path d="M2 6h16v16"/>',
 rotl:'<path d="M4 11a8 8 0 1 1 2.3 5.7"/><path d="M4 4v7h7"/>',rotr:'<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',del:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',dup:'<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V4H4v12h4"/>',fit:'<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',prev:'<path d="M15 18l-6-6 6-6"/>',next:'<path d="M9 18l6-6-6-6"/>'};
const ico=n=>'<svg class="pf-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+P[n]+'</svg>';
const TOOLS=[['move','Chọn, di chuyển chữ / hình đã thêm (V)'],['seltext','Bôi đen và sao chép chữ trên trang (S)'],['text','Viết chữ lên trang (T)'],['img','Chèn ảnh, chữ ký, con dấu (I)'],['pen','Vẽ tay (B)'],['hl','Tô sáng (H)'],['box','Khung chữ nhật (U)'],['white','Phủ trắng để viết đè (W)'],['redact','Che vĩnh viễn, xóa hẳn nội dung bên dưới (X)'],['crop','Cắt khung trang (C)']];
const HINT={text:'Bấm vào chỗ muốn viết',pen:'Giữ chuột để vẽ',hl:'Kéo qua phần muốn tô sáng',box:'Kéo để vẽ khung',white:'Kéo để phủ trắng. Chữ cũ vẫn còn trong tệp, muốn xóa hẳn hãy dùng Che vĩnh viễn (X)',redact:'Kéo qua phần cần giấu. Khi xuất, trang này thành ảnh nên nội dung bên dưới bị xóa hẳn',crop:'Kéo vùng muốn giữ lại',seltext:'Bôi đen chữ rồi Ctrl+C'};

/* ---------------- worker ---------------- */
const Eng=(()=>{let w=null,seq=0,fontsP=null;const waits=new Map();
 function start(){if(w)return;w=new Worker('pdf/pdf-worker.js');w.onmessage=e=>{const m=e.data,x=waits.get(m.job);if(!x)return;if(m.type==='progress'){x.progress&&x.progress(m);return}waits.delete(m.job);m.type==='error'?x.reject(Object.assign(new Error(m.error),{code:m.code})):x.resolve(m.value)};
  w.onerror=e=>{if(e.preventDefault)e.preventDefault();for(const [,x] of waits)x.reject(new Error('Luồng PDF gặp lỗi: '+(e.message||'')));waits.clear()}}
 function call(type,o,progress){start();const job=++seq;const p=new Promise((resolve,reject)=>waits.set(job,{resolve,reject,progress}));w.postMessage(Object.assign({type,job},o));p.job=job;return p}
 function fonts(){return fontsP||(fontsP=(async()=>{const f={};for(const [k,n] of [['arial','Arimo-Regular'],['arial-b','Arimo-Bold'],['times','Tinos-Regular'],['times-b','Tinos-Bold']])f[k]=await fileBytes('pdf/vendor/fonts/'+n+'.ttf');await call('fonts',{fonts:f})})().catch(e=>{fontsP=null;throw e}))}
 return {call,fonts,cancel(){for(const j of waits.keys())w&&w.postMessage({type:'cancel',target:j})}}})();
function fileBytes(url){return new Promise((res,rej)=>{const x=new XMLHttpRequest();x.open('GET',url);x.responseType='arraybuffer';x.onload=()=>x.response&&x.response.byteLength?res(new Uint8Array(x.response)):rej(new Error('Thiếu tệp '+url));x.onerror=()=>rej(new Error('Thiếu tệp '+url));x.send()})}

/* ---------------- state ---------------- */
let H=null,stage=null,panel=null,D=C.newDoc(),hist=null;
const SRC=new Map(),ASSET=new Map(),OCR=new Map(),TEXT=new Map();let srcSeq=0;
const U={active:false,view:'grid',sel:new Set(),anchor:null,cur:null,tool:'move',ann:null,thumb:ls('thumb',150),zoom:'fit',scale:1,panX:0,panY:0,space:false,busy:false,cancel:false,
 find:{q:'',hits:[],at:-1},exp:Object.assign({what:'all',range:'',as:'pdf',n:1,groups:'',dpi:200,compress:'keep',pw:'',name:''},ls('exp',{}),{range:'',groups:'',pw:'',name:'',what:'all'}),
 imgSize:ls('imgSize','a4'),st:Object.assign({text:{font:'times',size:14,color:'#101010',bold:false},pen:{color:'#1a3fa8',lw:2},hl:{color:'#ffe14d',op:.55},box:{color:'#d02020',lw:1.5},white:{color:'#ffffff'}},ls('style',{}))};
const msg=t=>H.setStatus(t),busy=(on,t)=>H.busy(on,t);
const pageOf=id=>D.pages.find(p=>p.id===id),indexOf=id=>D.pages.findIndex(p=>p.id===id),infoOf=p=>p.src?(SRC.get(p.src)||{infos:[]}).infos[p.i]||{view:[0,0,595,842],rotate:0}:null,geomOf=p=>C.geom(infoOf(p),p);
const selIdx=()=>D.pages.map((p,i)=>U.sel.has(p.id)?i:-1).filter(i=>i>=0),cur=()=>pageOf(U.cur)||D.pages[0]||null;
// Pages an operation works on: the selection in the grid, the shown page in the page view.
const targets=()=>U.view==='page'?(cur()?[cur().id]:[]):[...U.sel].filter(id=>pageOf(id));
const flatOf=p=>C.isFlat(p)||!!(p.src&&SRC.get(p.src)&&SRC.get(p.src).raster);
const imgOf=id=>{const a=ASSET.get(id);return a&&a.img};
const overlay=(p,i)=>C.overlays(D,i,D.pages.length,geomOf(p),V.measure);

function change(label,fn,merge){hist.commit(label,merge?{merge}:undefined);fn();refresh()}
function restore(s){D=C.sanitize(JSON.parse(s));for(const id of [...U.sel])if(!pageOf(id))U.sel.delete(id);if(!pageOf(U.cur))U.cur=D.pages[0]&&D.pages[0].id||null;U.ann=null;closeEditor(false);refresh()}
function refresh(){if(!D.pages.length&&U.view==='page')U.view='grid';if(H.onContent)H.onContent();if(!U.active)return;buildPanel();draw()}
const undo=()=>{const l=hist.undo();if(l)msg('Đã hoàn tác: '+l)},redo=()=>{const l=hist.redo();if(l)msg('Đã làm lại: '+l)};

/* ---------------- dialogs ---------------- */
let dlg=null;
function ask(o){closeDlg();return new Promise(res=>{const d=dlg=document.createElement('div');d.className='pf-dlg';d.innerHTML='<form><h3>'+esc(o.title)+'</h3><p>'+esc(o.text||'')+'</p>'+(o.input?'<input class="pf-in" type="'+(o.input)+'" name="v" autocomplete="off" spellcheck="false">':'')+'<div class="pf-row"><button type="submit" class="pf-b pri">'+esc(o.ok||'Đồng ý')+'</button><button type="button" class="pf-b" data-no>'+esc(o.no||'Hủy')+'</button></div></form>';
 d.done=v=>{if(dlg===d)dlg=null;d.remove();res(v)};$q(d,'form').onsubmit=e=>{e.preventDefault();d.done(o.input?d.querySelector('input').value:true)};$q(d,'[data-no]').onclick=()=>d.done(null);stage.append(d);($q(d,'input')||$q(d,'button')).focus({preventScroll:true})})}
function closeDlg(){if(dlg){dlg.done(null);return true}return false}

/* ---------------- opening files ---------------- */
const newPage=(src,i)=>({id:C.newId('p'),src,i,rot:0,crop:null,flat:false,ann:[],ocr:null});
async function openPdf(name,bytes){let pw,v;for(;;){try{v=await V.open(bytes,pw);break}catch(e){if(e.code!=='password')throw e;busy(false);pw=await ask({title:'Tệp có mật khẩu',text:(e.wrong?'Mật khẩu chưa đúng. ':'')+'Nhập mật khẩu để mở "'+name+'".',input:'password',ok:'Mở'});if(pw==null)return null;busy(true,'Đang mở '+name+'…')}}
 // the writer must be able to read the file too; if not, its pages are exported as pictures
 let raster=false,note='';try{const r=await Eng.call('probe',{bytes,password:pw});if(r.bytes){bytes=r.bytes;v.close();v=await V.open(bytes);note='protected'}if(r.pages!==v.infos.length)raster=true}catch(e){raster=true}
 const id='s'+Date.now().toString(36)+(++srcSeq),s={id,name,bytes,doc:v.doc,infos:v.infos,close:v.close,raster,locked:v.locked,note,signed:hasSignature(bytes)};
 if(!raster)await Eng.call('put',{id,bytes});SRC.set(id,s);return s}
function hasSignature(b){const pat=[47,66,121,116,101,82,97,110,103,101];outer:for(let i=b.indexOf(47);i>=0&&i<b.length-10;i=b.indexOf(47,i+1)){for(let k=1;k<10;k++)if(b[i+k]!==pat[k])continue outer;return true}return false}
const isPdf=f=>/\.pdf$/i.test(f.name||'')||f.type==='application/pdf',isImg=f=>/^image\/(jpeg|png|webp|bmp|gif)$/.test(f.type)||/\.(jpe?g|png|webp|bmp)$/i.test(f.name||'');
// JPEG bytes go into the PDF untouched when they are upright; everything else is redrawn once.
async function imageBytes(f){const b=new Uint8Array(await f.arrayBuffer()),bmp=await createImageBitmap(f),jpg=b[0]===0xff&&b[1]===0xd8,png=b[0]===0x89&&b[1]===0x50;
 if(jpg){const raw=await createImageBitmap(f,{imageOrientation:'none'}).catch(()=>null);const d=raw&&jpegInfo(b);if(d&&d.orient===1&&d.comps!==4)return {bytes:b,type:'image/jpeg'}}else if(png&&bmp.width*bmp.height<4e6)return {bytes:b,type:'image/png'};
 const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(bmp,0,0);return {bytes:await canvasBytes(c,'image/jpeg',.94),type:'image/jpeg'}}
function jpegInfo(b){const o={orient:1,comps:3},v=new DataView(b.buffer,b.byteOffset,b.byteLength);let p=2;while(p+4<b.length){if(b[p]!==0xff)break;const m=b[p+1],n=v.getUint16(p+2);if(m>=0xc0&&m<=0xcf&&m!==0xc4&&m!==0xc8&&m!==0xcc){o.comps=b[p+9];break}
  if(m===0xe1&&v.getUint32(p+4)===0x45786966){const t=p+10,le=v.getUint16(t)===0x4949,d=t+v.getUint32(t+4,le),k=v.getUint16(d,le);for(let i=0;i<k;i++)if(v.getUint16(d+2+i*12,le)===0x112)o.orient=v.getUint16(d+10+i*12,le)}p+=2+n}return o}
const canvasBytes=(c,type,q)=>new Promise((r,j)=>c.toBlob(b=>b?b.arrayBuffer().then(a=>r(new Uint8Array(a))):j(new Error('Trang quá lớn để dựng ảnh')),type,q));
// at: position to insert (default: the end)
async function addFiles(list,at){const files=[...list].sort((a,b)=>C.natural(a.name||'',b.name||'')),pdfs=files.filter(isPdf),imgs=files.filter(f=>!isPdf(f)&&isImg(f));if(!pdfs.length&&!imgs.length){msg('PDF Studio nhận tệp PDF và ảnh JPG, PNG, WebP');return 0}
 if(U.busy){msg('Đang bận, hãy đợi xong rồi thêm tệp');return 0}U.busy=true;const added=[],notes=[],fails=[];busy(true,'Đang mở tệp…');
 try{for(const f of pdfs){busy(true,'Đang mở '+f.name+'…');try{const s=await openPdf(f.name,new Uint8Array(await f.arrayBuffer()));if(!s){fails.push(f.name+' (đã bỏ qua)');continue}s.infos.forEach((_,i)=>added.push(newPage(s.id,i)));
    if(s.note)notes.push('bản xuất của '+f.name+' sẽ không còn mật khẩu, trừ khi bạn đặt mật khẩu mới');if(s.signed)notes.push(f.name+' có chữ ký số, chữ ký này sẽ mất hiệu lực trong bản xuất');if(s.raster)notes.push(f.name+' có cấu trúc lạ nên các trang sẽ được xuất dạng ảnh')}catch(e){fails.push(f.name+': '+e.message)}}
  if(imgs.length){const l=[];for(const [i,f] of imgs.entries()){busy(true,'Đang đọc ảnh '+(i+1)+'/'+imgs.length);try{l.push(await imageBytes(f))}catch(e){fails.push(f.name+': không đọc được ảnh')}}
   if(l.length){const r=await Eng.call('images',{list:l,size:U.imgSize}),s=await openPdf(l.length===1?imgs[0].name:l.length+' ảnh ('+imgs[0].name+'…)',r.bytes);s.infos.forEach((_,i)=>added.push(newPage(s.id,i)))}}
  if(added.length){const first=!D.pages.length;hist.commit('Thêm '+added.length+' trang');D.pages.splice(at==null?D.pages.length:at,0,...added);U.sel=new Set(first?[]:added.map(p=>p.id));U.cur=added[0].id;U.anchor=added[0].id;if(first&&!U.exp.name)U.exp.name=base((pdfs[0]||imgs[0]).name)}}
 finally{U.busy=false;busy(false)}
 refresh();msg((added.length?'Đã thêm '+added.length+' trang':'Chưa thêm được trang nào')+(notes.length?' · Lưu ý: '+notes.join('; '):'')+(fails.length?' · Lỗi: '+fails.join('; '):''));return added.length}
function pick(accept,multiple,fn){const i=document.createElement('input');i.type='file';i.accept=accept;i.multiple=multiple;i.onchange=()=>{if(i.files.length)fn(i.files)};i.click()}
const ACCEPT='.pdf,application/pdf,image/jpeg,image/png,image/webp';
const openDialog=at=>pick(ACCEPT,true,f=>addFiles(f,at));
const afterSel=()=>{const s=U.view==='page'?[indexOf(cur()&&cur().id)]:selIdx();return s.length&&s[s.length-1]>=0?s[s.length-1]+1:D.pages.length};
async function addAppImages(){const l=H.images();if(!l.length){msg('Chưa có ảnh nào đang mở ở Studio');return}const f=[];for(const en of l){const b=en.file||await (await fetch(en.url)).blob();f.push(new File([b],en.name,{type:b.type}))}return addFiles(f)}
function addBlank(){const at=afterSel(),r=D.pages[at-1],g=r?geomOf(r):{W:C.A4[0],H:C.A4[1]};change('Thêm trang trắng',()=>{const p={id:C.newId('p'),src:null,i:0,w:g.W,h:g.H,rot:0,crop:null,flat:false,ann:[],ocr:null};D.pages.splice(at,0,p);U.sel=new Set([p.id]);U.cur=p.id})}

/* ---------------- page operations ---------------- */
function op(name,arg){const ids=targets(),set=new Set(ids),n=ids.length;if(!n){msg('Hãy chọn trang trước (bấm vào trang, Ctrl hoặc Shift để chọn nhiều)');return}const lab=n===1?'trang '+(indexOf(ids[0])+1):n+' trang';
 if(name==='rotl'||name==='rotr')change('Xoay '+lab,()=>D.pages.forEach(p=>{if(set.has(p.id))p.rot=(p.rot+(name==='rotr'?90:270))%360}));
 else if(name==='delete'){const i=indexOf(ids[0]);change('Xóa '+lab,()=>{D.pages=D.pages.filter(p=>!set.has(p.id));U.sel.clear();const c=D.pages[Math.min(i,D.pages.length-1)];U.cur=c?c.id:null;U.ann=null});msg('Đã xóa '+lab+' · Ctrl+Z để lấy lại')}
 else if(name==='dup')change('Nhân bản '+lab,()=>{const out=[],s=new Set();for(const p of D.pages){out.push(p);if(set.has(p.id)){const c=JSON.parse(JSON.stringify(p));c.id=C.newId('p');c.ann.forEach(a=>a.id=C.newId('a'));out.push(c);s.add(c.id)}}D.pages=out;if(U.view==='page')U.cur=[...s][0];else U.sel=s});
 else if(name==='uncrop')change('Bỏ cắt khung '+lab,()=>D.pages.forEach(p=>{if(set.has(p.id))p.crop=null}));
 else if(name==='flat'){const on=!pageOf(ids[0]).flat;change((on?'Chuyển thành ảnh: ':'Bỏ chuyển thành ảnh: ')+lab,()=>D.pages.forEach(p=>{if(set.has(p.id))p.flat=on}))}
 else{const s=D.pages.map((p,i)=>set.has(p.id)?i:-1).filter(i=>i>=0),at={first:0,up:Math.max(0,s[0]-1),down:Math.min(D.pages.length,s[s.length-1]+2),last:D.pages.length}[name];moveTo(ids,name==='to'?toSlot(set,arg):at,lab)}}
// "Page number k" after the move -> slot in the current list
function toSlot(set,k){const rest=D.pages.filter(p=>!set.has(p.id)),t=rest[clamp(k-1,0,rest.length)];return t?indexOf(t.id):D.pages.length}
function moveTo(ids,at,lab){const next=C.movePages(D.pages,ids,at);if(next.every((p,i)=>p===D.pages[i]))return;change('Chuyển '+(lab||ids.length+' trang'),()=>{D.pages=next});const f=indexOf(D.pages.find(p=>ids.includes(p.id)).id);msg('Đã chuyển tới vị trí '+(f+1))}
function selectBy(k,arg){const n=D.pages.length;let idx=[];if(k==='all')idx=D.pages.map((_,i)=>i);else if(k==='odd')idx=D.pages.map((_,i)=>i).filter(i=>i%2===0);else if(k==='even')idx=D.pages.map((_,i)=>i).filter(i=>i%2===1);else if(k==='invert')idx=D.pages.map((_,i)=>i).filter(i=>!U.sel.has(D.pages[i].id));
 else if(k==='range'){try{idx=C.parseRanges(arg,n).flat()}catch(e){msg(e.message);return}}U.sel=new Set(idx.map(i=>D.pages[i].id));if(idx.length)U.anchor=D.pages[idx[0]].id;refresh();msg('Đang chọn '+U.sel.size+' trang')}
function reverse(){change('Đảo ngược thứ tự trang',()=>D.pages.reverse())}
async function clearAll(force){if(!D.pages.length&&!SRC.size)return true;if(!force&&!await ask({title:'Đóng tài liệu PDF?',text:'Danh sách '+D.pages.length+' trang và các chỉnh sửa trên trang sẽ bị bỏ. Tệp gốc trên máy không bị ảnh hưởng.',ok:'Đóng'}))return false;
 for(const s of SRC.values())try{s.close()}catch(e){}Eng.call('drop',{ids:[...SRC.keys()]}).catch(()=>{});SRC.clear();ASSET.clear();OCR.clear();TEXT.clear();BASE.clear();D=C.newDoc();U.sel.clear();U.cur=U.ann=null;U.view='grid';U.exp.name='';U.find={q:'',hits:[],at:-1};hist.clear();closeEditor(false);refresh();if(H.onHistory)H.onHistory();return true}

/* ---------------- pictures of pages ---------------- */
const BASE=new Map(); // small page pictures without annotations, newest last
const baseKey=(p,w)=>[p.src,p.i,p.rot,p.crop?p.crop.join():'',p.w||'',p.h||'',w].join('|');
const thumbW=()=>U.thumb<=130?200:U.thumb<=200?320:520;
async function pageCanvas(p,scale,opt){opt=opt||{};const g=geomOf(p),s=p.src&&SRC.get(p.src),c=await V.render(s?s.doc:null,p.i,g,scale),x=c.getContext('2d');if(!opt.bare)paint(x,p,g,scale,opt);return c}
function paint(x,p,g,scale,opt){for(const a of p.ann)if(!opt||opt.skip!==a.id)V.drawAnn(x,g,scale,a,imgOf);if(!opt||!opt.noOverlay)for(const a of overlay(p,indexOf(p.id)))V.drawAnn(x,g,scale,a,imgOf)}
async function thumb(p){const w=thumbW(),k=baseKey(p,w);let c=BASE.get(k);if(!c){const g=geomOf(p);c=await pageCanvas(p,w/Math.max(g.W,g.H)*1.2,{bare:true});BASE.set(k,c);while(BASE.size>260)BASE.delete(BASE.keys().next().value)}else{BASE.delete(k);BASE.set(k,c)}
 const g=geomOf(p),o=document.createElement('canvas');o.width=c.width;o.height=c.height;const x=o.getContext('2d');x.drawImage(c,0,0);paint(x,p,g,c.width/g.W);return o}
const drawn=new WeakMap(),visible=new Set();let pumping=false;
function sig(p,i){return JSON.stringify([p.src,p.i,p.rot,p.crop,p.ann,D.wm.on?D.wm:0,D.num.on?[D.num,i,D.pages.length]:0,thumbW()])}
async function pump(){if(pumping)return;pumping=true;try{for(;;){let el=null;for(const e of visible){const p=pageOf(e.dataset.id);if(p&&drawn.get(e)!==sig(p,indexOf(p.id))){el=e;break}}if(!el||!U.active||U.view!=='grid')break;
  const p=pageOf(el.dataset.id),s=sig(p,indexOf(p.id));drawn.set(el,s);try{const c=await thumb(p),old=$q(el,'.pf-th canvas');if(old)old.replaceWith(c);else $q(el,'.pf-th').replaceChildren(c)}catch(e){$q(el,'.pf-th').innerHTML='<span class="pf-bad">Không vẽ được trang</span>'}await new Promise(r=>setTimeout(r,0))}}finally{pumping=false}}

/* ---------------- stage ---------------- */
let gridEl,pageEl,sheet,mainC,ov,tl,io,hint,marker,empty;
function stageHTML(){return '<div class="pf-views"><button type="button" data-pf="view" data-v="grid">Lưới trang</button><button type="button" data-pf="view" data-v="page">Xem và sửa trang</button><span class="pf-nav"><button type="button" data-pf="prev" title="Trang trước (PageUp)">'+ico('prev')+'</button><input class="pf-in" data-pf-goto title="Tới trang" inputmode="numeric"><span data-pf-total></span><button type="button" data-pf="next" title="Trang sau (PageDown)">'+ico('next')+'</button></span></div>'+
 '<div class="pf-tools" role="toolbar" aria-label="Công cụ trên trang">'+TOOLS.map(([id,t])=>(id==='text'||id==='crop'?'<hr>':'')+'<button type="button" data-pf="tool" data-v="'+id+'" title="'+t+'">'+ico(id)+'</button>').join('')+'<hr><button type="button" data-pf="rotr" title="Xoay phải (R)">'+ico('rotr')+'</button><button type="button" data-pf="fit" title="Vừa khung (0)">'+ico('fit')+'</button></div>'+
 '<div class="pf-grid"></div><div class="pf-page"><div class="pf-sheet"><canvas class="pf-main"></canvas><div class="pf-text textLayer"></div><canvas class="pf-ov"></canvas></div></div>'+
 '<div class="pf-empty"><div><b>Mở tệp PDF hoặc ảnh để bắt đầu</b><p>Gộp nhiều PDF, sắp xếp, xoay, xóa, tách trang, viết chữ, ký tên, đánh số trang, tìm chữ, OCR, nén và đặt mật khẩu.<br>Mọi việc chạy trên máy, tệp gốc không bị thay đổi.</p><button type="button" class="pf-b pri" data-pf="open">Mở PDF hoặc ảnh…</button></div></div><div class="pf-hint"></div>'}
function draw(){if(!stage)return;const has=D.pages.length>0,pv=has&&U.view==='page';stage.classList.toggle('pf-pv',pv);empty.hidden=has;gridEl.hidden=!has||pv;pageEl.hidden=!pv;
 stage.querySelectorAll('[data-pf=view]').forEach(b=>b.classList.toggle('on',b.dataset.v===(pv?'page':'grid')));$q(stage,'.pf-views').hidden=!has;$q(stage,'.pf-tools').hidden=!pv;$q(stage,'.pf-nav').hidden=!pv;
 stage.querySelectorAll('[data-pf=tool]').forEach(b=>b.classList.toggle('on',b.dataset.v===U.tool));hint.textContent=pv?HINT[U.tool]||'':'';
 H.setInfo(has?D.pages.length+' trang'+(U.sel.size&&!pv?' · chọn '+U.sel.size:''):'');if(pv)drawPage();else if(has)drawGrid()}
function drawGrid(){gridEl.style.setProperty('--tw',U.thumb+'px');const old=new Map([...gridEl.children].map(e=>[e.dataset.id,e]));let prev=null;
 D.pages.forEach((p,i)=>{let e=old.get(p.id);if(!e){e=document.createElement('div');e.className='pf-card';e.dataset.id=p.id;e.innerHTML='<div class="pf-th"></div><div class="pf-cap"><b></b><span></span></div>';io.observe(e)}old.delete(p.id);
  const g=geomOf(p),s=p.src&&SRC.get(p.src);$q(e,'.pf-th').style.aspectRatio=g.W+' / '+g.H;$q(e,'.pf-th').classList.toggle('land',g.W>g.H);$q(e,'b').textContent=i+1;const fl=[p.ann.length?'có chỉnh sửa':'',p.ocr?'OCR':'',flatOf(p)?'xuất dạng ảnh':''].filter(Boolean).join(' · ');$q(e,'.pf-cap span').textContent=fl||(s?base(s.name)+' · '+(p.i+1):'trang trắng');e.title=(s?s.name+' · trang '+(p.i+1):'Trang trắng')+' · nhấp đúp để xem và sửa';
  e.classList.toggle('on',U.sel.has(p.id));if(prev?prev.nextSibling!==e:gridEl.firstChild!==e)prev?prev.after(e):gridEl.prepend(e);prev=e});
 for(const e of old.values()){io.unobserve(e);visible.delete(e);e.remove()}pump()}

/* page view */
let pageTok=0,cacheBase=null,pT=null;
const dpr=()=>Math.min(2,window.devicePixelRatio||1);
function layout(){const p=cur();if(!p||U.view!=='page')return;const g=geomOf(p),w=pageEl.clientWidth,h=pageEl.clientHeight;if(U.zoom==='fit'){U.scale=Math.max(.05,Math.min((w-110)/g.W,(h-86)/g.H));U.panX=(w-g.W*U.scale)/2+20;U.panY=(h-g.H*U.scale)/2+16}
 sheet.style.width=g.W*U.scale+'px';sheet.style.height=g.H*U.scale+'px';sheet.style.transform='translate('+U.panX+'px,'+U.panY+'px)';H.setZoom(U.scale*.75);placeEditor()}
const renderScale=g=>Math.min(U.scale*dpr(),4600/Math.max(g.W,g.H));
async function drawPage(){const p=cur();if(!p)return;U.cur=p.id;const i=indexOf(p.id),nav=$q(stage,'[data-pf-goto]');if(document.activeElement!==nav)nav.value=i+1;$q(stage,'[data-pf-total]').textContent='/ '+D.pages.length;layout();
 const g=geomOf(p),rs=renderScale(g),k=baseKey(p,rs.toFixed(3)),tok=++pageTok;sheet.classList.toggle('pf-seltext',U.tool==='seltext');ov.className='pf-ov pf-t-'+U.tool;
 if(!cacheBase||cacheBase.k!==k){if(cacheBase&&cacheBase.p===p.id&&cacheBase.c)blit(p,g,cacheBase.c);else mainC.width=mainC.width;try{const c=await pageCanvas(p,rs,{bare:true});if(tok!==pageTok)return;cacheBase={k,p:p.id,c}}catch(e){if(tok===pageTok)msg('Không vẽ được trang: '+e.message);return}}
 blit(p,g,cacheBase.c);drawOv();if(U.tool==='seltext'&&p.src){try{await V.textLayer(SRC.get(p.src).doc,p.i,g,U.scale,tl)}catch(e){}}else tl.replaceChildren()}
function blit(p,g,c){mainC.width=c.width;mainC.height=c.height;const x=mainC.getContext('2d');x.drawImage(c,0,0);paint(x,p,g,c.width/g.W,{skip:editor&&editor.a.id})}
// Repaint only the annotations of the shown page (while dragging or typing).
function repaint(){const p=cur();if(p&&cacheBase&&cacheBase.p===p.id)blit(p,geomOf(p),cacheBase.c);drawOv()}
let drag=null;
function drawOv(){const p=cur();if(!p)return;const g=geomOf(p),s=U.scale,d=dpr();ov.width=Math.round(g.W*s*d);ov.height=Math.round(g.H*s*d);const x=ov.getContext('2d');x.scale(d,d);const pt=q=>{const v=C.toDisp(g,q[0],q[1]);return [v[0]*s,v[1]*s]};
 const poly=a=>{x.beginPath();C.corners(a).map(pt).forEach((q,i)=>i?x.lineTo(q[0],q[1]):x.moveTo(q[0],q[1]));x.closePath()};
 for(const h of U.find.hits)if(h.page===p.id){x.fillStyle=h===U.find.hits[U.find.at]?'#ff9a1f88':'#ffe14d77';for(const f of h.frames){poly(f);x.fill()}}
 for(const a of p.ann)if(a.t==='redact'){x.strokeStyle='#ff5d6c';x.lineWidth=1;x.setLineDash([5,3]);poly(a);x.stroke();x.setLineDash([])}
 const a=selAnn();if(a&&!editor){x.strokeStyle='#4c8dff';x.lineWidth=1.5;poly(a);x.stroke();const h=pt(C.local(a,a.w,a.h));x.fillStyle='#fff';x.beginPath();x.arc(h[0],h[1],6,0,7);x.fill();x.stroke()}
 if(drag&&drag.kind==='rect'){const [ax,ay]=drag.a,[bx,by]=drag.b,r=[Math.min(ax,bx)*s,Math.min(ay,by)*s,Math.abs(ax-bx)*s,Math.abs(ay-by)*s];if(U.tool==='crop'){x.fillStyle='#0008';x.beginPath();x.rect(0,0,g.W*s,g.H*s);x.rect(...r);x.fill('evenodd')}x.strokeStyle='#4c8dff';x.lineWidth=1.5;x.setLineDash([6,4]);x.strokeRect(...r);x.setLineDash([])}
 if(drag&&drag.kind==='pen'){x.strokeStyle=U.st.pen.color;x.lineWidth=U.st.pen.lw*s;x.lineCap=x.lineJoin='round';x.beginPath();drag.pts.forEach((q,i)=>i?x.lineTo(q[0]*s,q[1]*s):x.moveTo(q[0]*s,q[1]*s));x.stroke()}}
const selAnn=()=>{const p=cur();return p&&U.ann?p.ann.find(a=>a.id===U.ann)||null:null};
function setView(v){closeEditor(true);U.view=v;U.ann=null;if(v==='page'){const s=selIdx();if(s.length&&!U.sel.has(U.cur))U.cur=D.pages[s[0]].id;U.zoom='fit'}else if(cur())U.sel=new Set([cur().id]);refresh();if(v==='grid'&&U.cur){const e=[...gridEl.children].find(q=>q.dataset.id===U.cur);if(e)e.scrollIntoView({block:'nearest'})}}
function setTool(t){closeEditor(true);if(t==='img'){pickStamp();return}U.tool=t;if(t!=='move')U.ann=null;buildPanel();draw()}
function go(d,edge){const i=indexOf(U.cur)+d;if(i<0||i>=D.pages.length)return false;closeEditor(true);U.cur=D.pages[i].id;U.ann=null;cacheBase=null;if(U.view==='grid'){U.sel=new Set([U.cur]);U.anchor=U.cur}buildPanel();draw();if(edge&&U.zoom!=='fit')U.panY=edge>0?40:pageEl.clientHeight-geomOf(cur()).H*U.scale-20,layout();
 if(U.view==='grid'){const e=[...gridEl.children].find(q=>q.dataset.id===U.cur);if(e)e.scrollIntoView({block:'nearest'})}return true}
function zoomTo(s,cx,cy){if(U.view!=='page')return;s=clamp(s,.1,8);if(cx==null){cx=pageEl.clientWidth/2;cy=pageEl.clientHeight/2}U.panX=cx-(cx-U.panX)*s/U.scale;U.panY=cy-(cy-U.panY)*s/U.scale;U.scale=s;U.zoom='manual';layout();drawOv();clearTimeout(pT);pT=setTimeout(drawPage,160)}
const zoom=d=>{if(U.view==='page')zoomTo(U.scale*(d>0?1.25:.8));else{U.thumb=clamp(U.thumb+d*30,90,360);lss('thumb',U.thumb);refresh()}};

/* text editor on the page */
let editor=null;
function openEditor(a,isNew){closeEditor(true);const t=document.createElement('textarea');t.className='pf-ta';t.spellcheck=false;t.value=a.text;editor={a,isNew,t,was:a.text};sheet.append(t);t.addEventListener('input',()=>{a.text=t.value;Object.assign(a,V.textSize(a));placeEditor()});t.addEventListener('blur',()=>setTimeout(()=>{if(editor&&editor.t===t&&!panel.contains(document.activeElement))closeEditor(true)},0));placeEditor();repaint();t.focus({preventScroll:true});t.select()}
function placeEditor(){if(!editor)return;const p=cur();if(!p)return;const {a,t}=editor,s=U.scale,q=C.toDisp(geomOf(p),a.x,a.y),f=(((geomOf(p).rot-(a.rot||0))-(a.ang||0))%360);t.style.left=q[0]*s+'px';t.style.top=q[1]*s+'px';t.style.font=V.cssFont(a,a.size*s);t.style.lineHeight=C.LINE*a.size*s+'px';t.style.color=a.color;t.style.width=Math.max(60,a.w*s+a.size*s)+'px';t.style.height=Math.max(1.3*a.size,a.h)*s+'px';t.style.transform='rotate('+f+'deg)'}
function closeEditor(keep){if(!editor)return;const {a,isNew,t,was}=editor,p=D.pages.find(q=>q.ann.includes(a)),text=t.value;editor=null;t.remove();if(!p)return;const now=keep&&text.trim()?text:isNew?'':was;
 // restore the state before typing, record the step, then apply the new text
 a.text=was;const put=()=>{if(now){a.text=now;Object.assign(a,V.textSize(a))}else p.ann=p.ann.filter(x=>x!==a)};if(isNew){p.ann=p.ann.filter(x=>x!==a);if(now)change('Viết chữ',()=>{p.ann.push(a);put();U.ann=a.id});else refresh()}else if(now!==was){Object.assign(a,V.textSize(a));change('Sửa chữ',put)}else{Object.assign(a,V.textSize(a));refresh()}}

/* stamps: signature, seal, logo */
function pickStamp(){if(!cur()){return}pick('image/png,image/jpeg,image/webp',false,f=>addStamp(f[0]))}
async function addStamp(file,clean){try{const bmp=await createImageBitmap(file),s=Math.min(1,1600/Math.max(bmp.width,bmp.height)),c=document.createElement('canvas');c.width=Math.round(bmp.width*s);c.height=Math.round(bmp.height*s);const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(bmp,0,0,c.width,c.height);const im=x.getImageData(0,0,c.width,c.height);let alpha=false;for(let i=3;i<im.data.length;i+=64)if(im.data[i]<250){alpha=true;break}
  const K=window.T17Compose;let cut=false;const bc=!alpha&&clean!==false&&K?K.borderColor(im):null; // a signature on light paper: drop the paper
  if(bc&&Math.min(...K.hexToRgb(bc))>150){const r=K.keyOut(im,Object.assign({},K.KEY_DEFAULT,{on:true,color:bc}));const o=x.createImageData(c.width,c.height);o.data.set(r.data);x.putImageData(o,0,0);cut=true}
  const id=C.newId('i'),bytes=await canvasBytes(c,'image/png');ASSET.set(id,{id,bytes,type:'image/png',w:c.width,h:c.height,img:c});await Eng.call('asset',{id,bytes,mime:'image/png'});
  const p=cur(),g=geomOf(p),w=Math.min(g.W*.32,c.width*.5),h=w*c.height/c.width;change('Chèn ảnh / chữ ký',()=>{const a=C.annAt(g,(g.W-w)/2,(g.H-h)/2,w,h,{t:'img',img:id,op:1});p.ann.push(a);U.ann=a.id;U.tool='move'});msg('Đã chèn ảnh'+(cut?', nền giấy đã được bỏ':'')+' · kéo để đặt chỗ, kéo chấm tròn để đổi cỡ');return id}
 catch(e){msg('Không chèn được ảnh: '+e.message)}}

/* ---------------- pointer ---------------- */
function bindStage(){
 stage.addEventListener('click',e=>{const b=e.target.closest('[data-pf]');if(b)act(b.dataset.pf,b.dataset.v)});
 const nav=$q(stage,'[data-pf-goto]');nav.onchange=()=>{const n=+nav.value;if(n>=1&&n<=D.pages.length)go(n-1-indexOf(U.cur));else nav.value=indexOf(U.cur)+1};
 io=new IntersectionObserver(es=>{for(const e of es)e.isIntersecting?visible.add(e.target):visible.delete(e.target);pump()},{root:gridEl,rootMargin:'300px'});
 // grid: click / ctrl / shift, drag to reorder
 let gd=null;gridEl.addEventListener('pointerdown',e=>{if(e.button!==0)return;const card=e.target.closest('.pf-card');if(!card){if(e.offsetX<gridEl.clientWidth&&!e.ctrlKey&&!e.shiftKey&&U.sel.size){U.sel.clear();refresh()}return}e.preventDefault();const id=card.dataset.id;if(document.activeElement&&document.activeElement!==document.body)document.activeElement.blur();
  if(e.shiftKey&&U.anchor&&pageOf(U.anchor)){const a=indexOf(U.anchor),b=indexOf(id);if(!e.ctrlKey)U.sel.clear();for(let i=Math.min(a,b);i<=Math.max(a,b);i++)U.sel.add(D.pages[i].id);U.cur=id;refresh();return}
  if(e.ctrlKey||e.metaKey){U.sel.has(id)?U.sel.delete(id):U.sel.add(id);U.anchor=U.cur=id;refresh();return}
  const was=U.sel.has(id)&&U.sel.size>1;if(!was)U.sel=new Set([id]);U.anchor=U.cur=id;refresh();gd={id,x:e.clientX,y:e.clientY,was,on:false}});
 gridEl.addEventListener('pointermove',e=>{if(!gd)return;if(!gd.on&&Math.hypot(e.clientX-gd.x,e.clientY-gd.y)<6)return;if(!gd.on)gridEl.setPointerCapture(e.pointerId);gd.on=true;stage.classList.add('pf-moving');const r=gridEl.getBoundingClientRect();if(e.clientY<r.top+50)gridEl.scrollTop-=14;else if(e.clientY>r.bottom-50)gridEl.scrollTop+=14;gd.at=slotAt(e.clientX,e.clientY)});
 const drop=e=>{if(!gd)return;const g=gd;gd=null;marker.hidden=true;stage.classList.remove('pf-moving');if(g.on&&g.at!=null&&e.type==='pointerup')moveTo([...U.sel],g.at);else if(!g.on&&g.was){U.sel=new Set([g.id]);refresh()}};gridEl.addEventListener('pointerup',drop);gridEl.addEventListener('pointercancel',drop);
 gridEl.addEventListener('dblclick',e=>{const c=e.target.closest('.pf-card');if(c){U.cur=c.dataset.id;U.sel=new Set([U.cur]);setView('page')}});
 // page view
 pageEl.addEventListener('wheel',e=>{e.preventDefault();const r=pageEl.getBoundingClientRect();if(e.ctrlKey){zoomTo(U.scale*Math.pow(1.0018,-e.deltaY),e.clientX-r.left,e.clientY-r.top);return}
  const h=geomOf(cur()).H*U.scale,top=U.panY,bot=U.panY+h;if(e.deltaY>0?bot<=pageEl.clientHeight-10:top>=30){const t=performance.now();if(t-(U.wheelAt||0)>350){U.wheelAt=t;go(e.deltaY>0?1:-1,e.deltaY>0?1:-1)}return}U.zoom='manual';U.wheelAt=performance.now();U.panX-=e.shiftKey?e.deltaY:e.deltaX;if(!e.shiftKey)U.panY-=e.deltaY;layout()},{passive:false});
 pageEl.addEventListener('pointerdown',e=>{if(e.target.closest('.pf-ta'))return;if(e.button!==0&&e.button!==1)return;const p=cur();if(!p)return;if(U.tool==='seltext'&&e.button===0&&!U.space)return;e.preventDefault();if(editor){closeEditor(true);return}if(document.activeElement&&document.activeElement!==document.body)document.activeElement.blur();const g=geomOf(p),d=at(e),u=C.toUser(g,d[0],d[1]);pageEl.setPointerCapture(e.pointerId);
  const pan=()=>{drag={kind:'pan',x:e.clientX,y:e.clientY,px:U.panX,py:U.panY}};if(e.button===1||U.space)return pan();
  if(U.tool==='move'){const s=selAnn();if(s){const l=C.toLocal(s,u[0],u[1]);if(Math.hypot(l[0]-s.w,l[1]-s.h)<11/U.scale){drag={kind:'size',a:s,o:JSON.parse(JSON.stringify(s)),snap:JSON.stringify(D)};return}}
   const h=[...p.ann].reverse().find(a=>C.hit(a,u[0],u[1],3/U.scale));U.ann=h?h.id:null;if(h)drag={kind:'move',a:h,u,o:{x:h.x,y:h.y},snap:JSON.stringify(D)};else pan();buildPanel();drawOv();return}
  if(U.tool==='text'){const st=U.st.text,a=C.annAt(g,d[0],d[1]-st.size*.6,1,1,Object.assign({t:'text',text:'',op:1},st));Object.assign(a,V.textSize(a));p.ann.push(a);setTimeout(()=>openEditor(a,true),0);return}
  drag=U.tool==='pen'?{kind:'pen',pts:[d]}:{kind:'rect',a:d,b:d}});
 pageEl.addEventListener('pointermove',e=>{if(!drag)return;const p=cur(),g=geomOf(p),d=at(e),u=C.toUser(g,d[0],d[1]);
  if(drag.kind==='pan'){U.panX=drag.px+e.clientX-drag.x;U.panY=drag.py+e.clientY-drag.y;U.zoom='manual';layout()}
  else if(drag.kind==='move'){drag.moved=true;drag.a.x=drag.o.x+u[0]-drag.u[0];drag.a.y=drag.o.y+u[1]-drag.u[1];repaint()}
  else if(drag.kind==='size'){drag.moved=true;const l=C.toLocal(drag.o,u[0],u[1]),a=drag.a,o=drag.o;if(a.t==='text'||a.t==='img'&&!e.shiftKey){const k=Math.max(.05,Math.max(l[0]/o.w,l[1]/o.h));if(a.t==='text'){a.size=clamp(Math.round(o.size*k*2)/2,4,400);Object.assign(a,V.textSize(a))}else{a.w=o.w*k;a.h=o.h*k}}else{a.w=Math.max(3,l[0]);a.h=Math.max(3,l[1])}repaint()}
  else{const q=[clamp(d[0],0,g.W),clamp(d[1],0,g.H)];if(drag.kind==='pen'){const l=drag.pts[drag.pts.length-1];if(Math.hypot(l[0]-q[0],l[1]-q[1])>1.2/U.scale)drag.pts.push(q)}else drag.b=q;drawOv()}});
 const up=()=>{if(!drag)return;const d=drag,p=cur();drag=null;if(!p)return;const g=geomOf(p);
  if(d.kind==='move'||d.kind==='size'){if(d.moved){hist.commit(d.kind==='move'?'Di chuyển trên trang':'Đổi cỡ trên trang',{before:d.snap});refresh()}return}
  if(d.kind==='pen'){const xs=d.pts.map(q=>q[0]),ys=d.pts.map(q=>q[1]),x=Math.min(...xs),y=Math.min(...ys),w=Math.max(1,Math.max(...xs)-x),h=Math.max(1,Math.max(...ys)-y);change('Vẽ tay',()=>p.ann.push(C.annAt(g,x,y,w,h,Object.assign({t:'pen',op:1,pts:d.pts.map(q=>[+((q[0]-x)/w).toFixed(4),+((q[1]-y)/h).toFixed(4)])},U.st.pen))));return}
  if(d.kind==='rect'){const x=Math.min(d.a[0],d.b[0]),y=Math.min(d.a[1],d.b[1]),w=Math.abs(d.a[0]-d.b[0]),h=Math.abs(d.a[1]-d.b[1]);if(w<4||h<4){drawOv();return}
   if(U.tool==='crop'){const a=C.toUser(g,x,y),b=C.toUser(g,x+w,y+h);change('Cắt khung trang',()=>{p.crop=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])]});U.tool='move';U.zoom='fit';refresh();msg('Đã cắt khung trang. Phần ngoài khung chỉ được ẩn đi, muốn xóa hẳn hãy bật "Xuất trang này dạng ảnh"');return}
   change({hl:'Tô sáng',box:'Vẽ khung',white:'Phủ trắng',redact:'Che vĩnh viễn'}[U.tool],()=>{p.ann.push(C.annAt(g,x,y,w,h,Object.assign({t:U.tool,op:1},U.st[U.tool]||{})))})}};
 pageEl.addEventListener('pointerup',up);pageEl.addEventListener('pointercancel',up);
 pageEl.addEventListener('dblclick',e=>{if(U.tool!=='move')return;const p=cur(),d=at(e),u=C.toUser(geomOf(p),d[0],d[1]),h=[...p.ann].reverse().find(a=>a.t==='text'&&C.hit(a,u[0],u[1],3));if(h){U.ann=h.id;openEditor(h,false)}});
 new ResizeObserver(()=>{if(U.active&&U.view==='page'){layout();drawOv();clearTimeout(pT);pT=setTimeout(drawPage,160)}}).observe(pageEl)}
function at(e){const r=pageEl.getBoundingClientRect();return [(e.clientX-r.left-U.panX)/U.scale,(e.clientY-r.top-U.panY)/U.scale]}
// insertion slot under the pointer (0..n) and its marker
function slotAt(x,y){const cs=[...gridEl.children];let best=null,bd=1e9;for(const c of cs){const r=c.getBoundingClientRect(),dy=y<r.top?r.top-y:y>r.bottom?y-r.bottom:0,dx=Math.abs(x-(r.left+r.right)/2),d=dy*1000+dx;if(d<bd){bd=d;best={c,r}}}if(!best)return null;const i=indexOf(best.c.dataset.id),after=x>(best.r.left+best.r.right)/2,sr=stage.getBoundingClientRect();marker.hidden=false;marker.style.left=(after?best.r.right+5:best.r.left-8)-sr.left+'px';marker.style.top=best.r.top-sr.top+'px';marker.style.height=best.r.height+'px';return i+(after?1:0)}

/* ---------------- search, text, OCR ---------------- */
async function textOf(p){if(!p.src)return {str:'',runs:[]};const k=p.src+'|'+p.i;let t=TEXT.get(k);if(!t){t=await V.text(SRC.get(p.src).doc,p.i);TEXT.set(k,t)}return t}
const ocrText=p=>{const o=p.ocr&&OCR.get(p.ocr);return o?o.lines.map(l=>l.text).join('\n'):''};
async function hasText(p){return (await textOf(p)).str.replace(/\s/g,'').length>=8}
async function find(q){U.find={q,hits:[],at:-1};if(!q.trim()){renderFind();drawOv();return}const mine=U.find;
 for(const p of D.pages){const t=await textOf(p);if(U.find!==mine)return;for(const [a,b] of C.findAll(t.str,q)){const frames=[];for(const r of t.runs){const s=Math.max(a,r.from),e=Math.min(b,r.to);if(e<=s)continue;const f=r.frame,n=r.to-r.from,o=C.local(f,f.w*(s-r.from)/n,0);frames.push(Object.assign({},f,{x:o[0],y:o[1],w:f.w*(e-s)/n}))}mine.hits.push({page:p.id,frames,snip:snippet(t.str,a,b)})}
  const o=p.ocr&&OCR.get(p.ocr);if(o)for(const l of o.lines)for(const [a,b] of C.findAll(l.text,q)){const n=[...l.text].length||1,g=o.g,bb=l.bbox,u=C.toUser(g,(bb.x+bb.w*a/n)*g.W,bb.y*g.H);mine.hits.push({page:p.id,frames:[{x:u[0],y:u[1],w:bb.w*g.W*(b-a)/n,h:bb.h*g.H,rot:g.rot,ang:0}],snip:snippet(l.text,a,b)})}}
 renderFind();if(mine.hits.length)gotoHit(0);else msg('Không tìm thấy "'+q+'"'+((await noText()).length?' · có trang chỉ là ảnh, hãy chạy OCR để tìm được chữ trong đó':''))}
const noText=async()=>{const r=[];for(const p of D.pages)if(p.src&&!p.ocr&&!await hasText(p))r.push(p);return r};
function snippet(s,a,b){const c=[...s.normalize('NFC')],z=x=>esc(x.join('').replace(/\s+/g,' '));return (a>24?'…':'')+z(c.slice(Math.max(0,a-24),a))+'<mark>'+z(c.slice(a,b))+'</mark>'+z(c.slice(b,b+30))}
function gotoHit(i){const F=U.find,n=F.hits.length;if(!n)return;F.at=(i+n)%n;const h=F.hits[F.at];if(!pageOf(h.page)){find(F.q);return}if(U.view!=='page'){U.view='page';U.zoom='fit'}if(U.cur!==h.page){U.cur=h.page;U.ann=null}draw();renderFind();msg('Kết quả '+(F.at+1)+'/'+n+' · trang '+(indexOf(h.page)+1))}
function renderFind(){const el=$q(panel,'[data-find]');if(!el)return;const F=U.find;el.innerHTML=F.q&&!F.hits.length?'<p class="pf-desc">Không có kết quả.</p>':F.hits.slice(0,200).map((h,i)=>'<button type="button" data-hit="'+i+'"'+(i===F.at?' class="on"':'')+'><b>'+(indexOf(h.page)+1)+'</b> '+h.snip+'</button>').join('')+(F.hits.length>200?'<p class="pf-desc">và '+(F.hits.length-200)+' kết quả nữa</p>':'')}
async function runOcr(which){if(U.busy)return;let list=which==='sel'?targets().map(pageOf):await noText();if(which==='sel')list=list.filter(p=>p.src);if(!list.length){msg(which==='sel'?'Hãy chọn trang cần OCR':'Mọi trang đã có chữ, không cần OCR');return}
 U.busy=true;U.cancel=false;const done={};let words=0,err=null;buildPanel();
 try{for(const [k,p] of list.entries()){if(U.cancel)break;const t='OCR trang '+(indexOf(p.id)+1)+' ('+(k+1)+'/'+list.length+')';busy(true,t+'…');msg(t);const g=geomOf(p),scale=Math.min(300/72,3400/Math.max(g.W,g.H)),c=await V.render(SRC.get(p.src).doc,p.i,g,scale);const d=await H.ocr(c,'pdf:'+p.src+':'+baseKey(p,'ocr'));
   if(!d.lines.length){continue}const id=C.newId('o');OCR.set(id,{g:{box:g.box,rot:g.rot,W:g.W,H:g.H},lines:d.lines.map(l=>({text:l.text,bbox:l.bbox,words:l.words}))});done[p.id]=id;words+=d.words}}
 catch(e){err=e.cancelled||U.cancel?null:e.message}finally{U.busy=false;busy(false)}
 const n=Object.keys(done).length;if(n)change('OCR '+n+' trang',()=>D.pages.forEach(p=>{if(done[p.id])p.ocr=done[p.id]}));else refresh();
 msg(err?'OCR: '+err+(n?' · đã xong '+n+' trang':''):n?'OCR xong '+n+' trang, '+words+' từ'+(U.cancel?' · đã dừng giữa chừng':'')+'. Bản PDF xuất ra sẽ tìm được chữ trên các trang này':'OCR không tìm thấy chữ')}
async function pageText(p){const a=(await textOf(p)).str.trim(),b=ocrText(p);return [a,b].filter(Boolean).join('\n')}

/* ---------------- export ---------------- */
const HOST=()=>window.T17PdfHost||null;
const MIME={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',txt:'text/plain'};
function download(name,bytes){const a=document.createElement('a'),u=URL.createObjectURL(new Blob([bytes],{type:MIME[name.split('.').pop()]}));a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),8000)}
const unwrap=r=>{if(!r.ok)throw new Error(r.error);return r.value};
function expIdx(){const X=U.exp,n=D.pages.length;if(X.what==='sel'){const s=selIdx();if(U.view==='page'&&!s.length&&cur())return [indexOf(U.cur)];if(!s.length)throw new Error('Chưa chọn trang nào');return s}if(X.what==='range'){const r=C.parseRanges(X.range,n).flat();if(!r.length)throw new Error('Hãy nhập khoảng trang, ví dụ 1-3, 5');return r}return D.pages.map((_,i)=>i)}
const COMPRESS={keep:null,mid:{maxDpi:150,q:.72},small:{maxDpi:110,q:.55}};
async function buildPdf(idx,o){await Eng.fonts();const flats={},doc=JSON.parse(JSON.stringify(D));o=o||{};
 for(const [k,i] of idx.entries()){const p=D.pages[i];if(!flatOf(p)||!p.src)continue;if(U.cancel)throw Object.assign(new Error('Đã hủy'),{code:'cancelled'});busy(true,'Đang dựng ảnh trang '+(i+1)+'…');doc.pages[i].flat=true;const g=geomOf(p),c=await pageCanvas(p,Math.min(200/72,5000/Math.max(g.W,g.H)),{noOverlay:true});flats[p.id]={bytes:await canvasBytes(c,'image/jpeg',.9),type:'image/jpeg'}}
 const infos={},ocrs={};for(const i of idx){const p=D.pages[i];if(p.src)infos[p.src]=SRC.get(p.src).infos;if(p.ocr&&OCR.has(p.ocr))ocrs[p.ocr]=OCR.get(p.ocr)}
 return Eng.call('build',{spec:{doc,idx,infos,ocrs,flats,keep:o.keep!==false,compress:COMPRESS[U.exp.compress]||null,password:U.exp.pw||'',title:o.title||''}},m=>busy(true,m.t+' '+Math.min(m.b,m.a+1)+'/'+m.b+(o.label||'')))}
const mb=n=>n<104858?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB';
async function exportNow(){if(U.busy)return;if(!D.pages.length){msg('Hãy mở tệp PDF hoặc ảnh trước');return}closeEditor(true);const X=U.exp;let idx,groups=null;const name=C.safeName(X.name||(D.pages[0].src&&SRC.get(D.pages[0].src)?base(SRC.get(D.pages[0].src).name):'tai-lieu'));
 try{idx=expIdx();if(X.as==='each')groups=idx.map(i=>[i]);else if(X.as==='chunk')groups=C.chunk(idx.length,Math.max(1,+X.n||1)).map(g=>g.map(k=>idx[k]));else if(X.as==='groups'){groups=C.parseRanges(X.groups,D.pages.length);if(!groups.length)throw new Error('Hãy nhập các khoảng để tách, ví dụ 1-3; 4-6; 7-10')}}catch(e){msg(e.message);return}
 U.busy=true;U.cancel=false;buildPanel();busy(true,'Đang xuất…');const host=HOST();let last=null;
 try{
  if(X.as==='pdf'){const r=await buildPdf(idx,{title:name});const f=name+'.pdf';let where=f;if(host){const s=unwrap(await host.save({name:f,bytes:r.bytes}));if(!s){msg('Đã hủy xuất');return}where=last=s.path}else download(f,r.bytes);
   msg('Đã xuất '+r.pages+' trang · '+mb(r.bytes.length)+(r.images?' · đã nén '+r.images+' ảnh, giảm '+mb(r.saved):X.compress!=='keep'?' · không có ảnh nào cần nén':'')+(X.pw?' · có mật khẩu':'')+' · '+where)}
  else if(X.as==='txt'){let s='',none=0;for(const i of idx){const t=await pageText(D.pages[i]);if(!t)none++;s+=(s?'\n\n':'')+'--- Trang '+(i+1)+' ---\n'+t}const b=new TextEncoder().encode('\ufeff'+s.replace(/\n/g,'\r\n'));let where=name+'.txt';if(host){const r=unwrap(await host.save({name:where,bytes:b}));if(!r){msg('Đã hủy xuất');return}where=last=r.path}else download(where,b);msg('Đã xuất chữ của '+idx.length+' trang'+(none?' · '+none+' trang không có chữ (chạy OCR nếu là ảnh chụp)':'')+' · '+where)}
  else{const items=groups||idx.map(i=>[i]),pic=X.as==='png'||X.as==='jpg';let dir=null;if(host){dir=unwrap(await host.pickDir());if(!dir){msg('Đã hủy xuất');return}}const wd=String(D.pages.length).length;let done=0,size=0;
   for(const g of items){if(U.cancel)break;const z=i=>String(i+1).padStart(wd,'0'),label=' · tệp '+(done+1)+'/'+items.length;busy(true,'Đang xuất'+label);let bytes,f;
    if(pic){const p=D.pages[g[0]],gm=geomOf(p),c=await pageCanvas(p,Math.min(X.dpi/72,12000/Math.max(gm.W,gm.H)));bytes=await canvasBytes(c,X.as==='png'?'image/png':'image/jpeg',.92);f=name+'-trang-'+z(g[0])+'.'+X.as}
    else{const seq=g.every((v,k)=>!k||v===g[k-1]+1);f=name+(g.length===1?'-trang-'+z(g[0]):seq?'-trang-'+z(g[0])+'-'+z(g[g.length-1]):'-phan-'+(done+1))+'.pdf';bytes=(await buildPdf(g,{keep:false,label,title:f.replace(/\.pdf$/,'')})).bytes}
    size+=bytes.length;if(dir)last=unwrap(await host.write({dir,name:f,bytes})).path;else download(f,bytes);done++}
   msg('Đã xuất '+done+' tệp · '+mb(size)+(U.cancel?' · đã dừng giữa chừng':'')+(dir?' · '+dir:''))}
  U.lastFile=last}
 catch(e){msg(e.code==='cancelled'?'Đã dừng xuất':'Lỗi khi xuất: '+e.message)}finally{Eng.call('endBuild',{}).catch(()=>{});U.busy=false;busy(false);buildPanel()}}
function stop(){U.cancel=true;Eng.cancel();if(window.T17VisionEngine&&window.T17VisionEngine.cancel)window.T17VisionEngine.cancel()}
// Pages as pictures for the other modes (sketch filters, Smart Scan, …)
async function toApp(mode){const ids=targets();if(!ids.length){msg('Hãy chọn trang trước');return}if(ids.length>20&&!await ask({title:'Mở '+ids.length+' trang thành ảnh?',text:'Nhiều ảnh lớn cùng lúc sẽ tốn bộ nhớ.',ok:'Mở'}))return;const files=[];U.busy=true;
 try{for(const id of ids){const p=pageOf(id),g=geomOf(p),i=indexOf(id);busy(true,'Đang dựng trang '+(i+1)+'…');const c=await pageCanvas(p,Math.min(200/72,4000/Math.max(g.W,g.H)));files.push(new File([await canvasBytes(c,'image/png')],C.safeName(U.exp.name||'pdf')+'-trang-'+(i+1)+'.png',{type:'image/png'}))}}finally{U.busy=false;busy(false)}
 H.toApp(mode,files)}

/* ---------------- panel ---------------- */
const chk=(k,l,on)=>'<label class="pf-chk"><input type="checkbox" data-set="'+k+'"'+(on?' checked':'')+'><span>'+l+'</span></label>',opt=(l,v)=>l.map(([a,b])=>'<option value="'+a+'"'+(String(a)===String(v)?' selected':'')+'>'+b+'</option>').join('');
const sel=(k,l,v,lab)=>'<label class="pf-f"><span>'+lab+'</span><select class="pf-in" data-set="'+k+'">'+opt(l,v)+'</select></label>',inp=(k,v,lab,ph,type)=>'<label class="pf-f"><span>'+lab+'</span><input class="pf-in" data-set="'+k+'" type="'+(type||'text')+'" value="'+esc(v)+'" placeholder="'+esc(ph||'')+'" autocomplete="off" spellcheck="false"'+(type==='number'?' min="1"':'')+'></label>',rng=(k,v,lab,a,b,s)=>'<label class="pf-f pf-rg"><span>'+lab+'</span><input type="range" data-set="'+k+'" min="'+a+'" max="'+b+'" step="'+(s||1)+'" value="'+v+'"><output>'+v+'</output></label>',col=(k,v,lab)=>'<label class="pf-f"><span>'+lab+'</span><input type="color" data-set="'+k+'" value="'+v+'"></label>',btn=(a,l,v,c,off)=>'<button type="button" class="pf-b'+(c?' '+c:'')+'" data-pf="'+a+'"'+(v!=null?' data-v="'+v+'"':'')+(off?' disabled':'')+'>'+l+'</button>';
const closed=new Set(ls('closed',['meta','wm','num']));
const sec=(id,t,b)=>'<section class="pf-sec'+(closed.has(id)?' closed':'')+'" data-sec="'+id+'"><h3>'+t+'</h3><div>'+b+'</div></section>';
const FL=Object.entries(C.FONTS);
function propsHTML(){const a=selAnn(),k=a?a.t:U.tool,s=a||U.st[k],pre=a?'ann.':'st.'+k+'.';if(!a&&!U.st[k])return '<p class="pf-desc">Chọn một công cụ bên trái để viết chữ, ký tên, tô sáng, che thông tin hoặc cắt khung. Bấm vào chữ hoặc hình đã thêm để sửa.</p>';
 let h='';if(k==='text')h+=sel(pre+'font',FL,s.font,'Phông chữ')+inp(pre+'size',s.size,'Cỡ chữ (pt)','','number')+chk(pre+'bold','Chữ đậm',s.bold);if(k!=='img'&&k!=='redact')h+=col(pre+'color',s.color||'#000000','Màu');if(k==='pen'||k==='box')h+=rng(pre+'lw',s.lw,'Độ dày nét',.5,12,.5);
 if(a&&k!=='white'&&k!=='redact')h+=rng(pre+'op',Math.round((a.op==null?1:a.op)*100),'Độ rõ (%)',5,100);if(a&&(k==='text'||k==='img'||k==='box'||k==='pen'))h+=rng('ann.ang',Math.round(a.ang||0),'Góc xoay',-180,180);
 if(a)h+='<div class="pf-g2">'+(k==='text'?btn('annEdit','Sửa chữ'):'')+btn('annDel','Xóa')+btn('annAll','Chép sang mọi trang')+'</div>';return h}
function buildPanel(){if(!panel||!U.active)return;const f=document.activeElement,keep=f&&panel.contains(f)&&(f.dataset.set||f.dataset.key)?{k:f.dataset.set||f.dataset.key,a:f.selectionStart,b:f.selectionEnd}:null,top=panel.scrollTop;const n=D.pages.length,X=U.exp,pv=U.view==='page',t=targets().length,tp=t?pageOf(targets()[0]):null,m=D.num,w=D.wm;
 const srcs=[...new Set(D.pages.map(p=>p.src).filter(Boolean))].map(id=>SRC.get(id)).filter(Boolean);
 let h=sec('doc','Tài liệu','<div class="pf-g2">'+btn('open','Thêm PDF, ảnh…',null,'pri')+btn('insert','Chèn sau trang chọn…',null,'',!n)+btn('blank','Thêm trang trắng')+btn('images','Lấy ảnh đang mở')+'</div>'+sel('imgSize',[['a4','Đặt vừa khổ A4'],['image','Trang bằng cỡ ảnh']],U.imgSize,'Khi thêm ảnh')+
  (srcs.length?'<ul class="pf-src">'+srcs.map(s=>'<li title="'+esc(s.name)+'"><span>'+esc(s.name)+'</span><small>'+s.infos.length+' trang · '+mb(s.bytes.length)+(s.locked?' · tác giả hạn chế chỉnh sửa':'')+'</small></li>').join('')+'</ul>'+btn('close','Đóng tài liệu',null,'wide'):''));
 if(n){h+=sec('pages',pv?'Trang '+(indexOf(U.cur)+1):'Trang đã chọn: '+t,(pv?'':'<div class="pf-g3">'+btn('select','Chọn hết','all')+btn('select','Trang lẻ','odd')+btn('select','Trang chẵn','even')+btn('select','Đảo chọn','invert')+btn('select','Bỏ chọn','none')+btn('reverse','Đảo thứ tự')+'</div><div class="pf-line"><input class="pf-in" data-key="range" placeholder="Chọn theo số: 1-3, 5, 8-10">'+btn('selRange','Chọn')+'</div>')+
   '<div class="pf-g3">'+btn('rotl','Xoay trái',null,'',!t)+btn('rotr','Xoay phải',null,'',!t)+btn('delete','Xóa',null,'',!t)+btn('dup','Nhân bản',null,'',!t)+btn('up','Lên trước',null,'',!t)+btn('down','Ra sau',null,'',!t)+btn('first','Về đầu',null,'',!t)+btn('last','Về cuối',null,'',!t)+(tp&&tp.crop?btn('uncrop','Bỏ cắt khung'):'')+'</div><div class="pf-line"><input class="pf-in" data-key="to" inputmode="numeric" placeholder="Chuyển tới vị trí số…">'+btn('moveTo','Chuyển',null,'',!t)+'</div>'+
   (tp?'<label class="pf-chk"><input type="checkbox" data-pf="flat"'+(tp.flat?' checked':'')+'><span>Xuất trang này dạng ảnh (không sao chép, sửa được chữ)</span></label>':'')+'<div class="pf-g2">'+btn('toApp','Mở ở Studio (vẽ, lọc)','studio','',!t)+btn('toApp','Mở ở Smart Scan','scan','',!t)+'</div>');
  if(pv)h+=sec('edit','Viết và ký lên trang',propsHTML());
  h+=sec('find','Tìm chữ và OCR','<div class="pf-line"><input class="pf-in" type="search" data-key="find" placeholder="Tìm trong tài liệu (gõ không dấu cũng được)" value="'+esc(U.find.q)+'">'+btn('find','Tìm')+'</div><div class="pf-find" data-find></div><div class="pf-g2">'+btn('ocr','OCR trang chưa có chữ','auto','',U.busy)+btn('ocr','OCR trang đã chọn','sel','',U.busy||!t)+'</div><p class="pf-desc">OCR dùng module Text Vision (Tesseract) trong AI Module Manager và chạy trên máy.</p>');
  h+=sec('num','Đánh số trang'+(m.on?' · bật':''),chk('num.on','Ghi số trang khi xuất',m.on)+(m.on?sel('num.fmt',[['n','1'],['-n-','- 1 -'],['trang','Trang 1'],['n/N','1/10'],['trang/N','Trang 1 / 10']],m.fmt,'Kiểu')+sel('num.pos',[['bc','Dưới, giữa'],['br','Dưới, phải'],['bl','Dưới, trái'],['tc','Trên, giữa'],['tr','Trên, phải'],['tl','Trên, trái']],m.pos,'Vị trí')+inp('num.start',m.start,'Bắt đầu từ số','','number')+'<label class="pf-f"><span>Bỏ qua số trang đầu</span><input class="pf-in" type="number" min="0" data-set="num.skip" value="'+m.skip+'"></label>'+sel('num.font',FL,m.font,'Phông chữ')+inp('num.size',m.size,'Cỡ chữ (pt)','','number'):''));
  h+=sec('wm','Dấu chìm'+(w.on?' · bật':''),chk('wm.on','Ghi dấu chìm lên mọi trang',w.on)+(w.on?inp('wm.text',w.text,'Nội dung','BẢN SAO')+rng('wm.size',w.size,'Cỡ chữ',12,200)+rng('wm.op',Math.round(w.op*100),'Độ rõ (%)',3,100)+rng('wm.ang',w.ang,'Góc xoay',-90,90)+col('wm.color',w.color,'Màu'):''));
  h+=sec('meta','Thông tin tệp',inp('meta.title',D.meta.title,'Tiêu đề')+inp('meta.author',D.meta.author,'Tác giả')+inp('meta.subject',D.meta.subject,'Chủ đề')+inp('meta.keywords',D.meta.keywords,'Từ khóa','cách nhau bằng dấu phẩy'));
  const pdf=['pdf','each','chunk','groups'].includes(X.as);
  h+=sec('export','Xuất',(X.as==='groups'?'':sel('exp.what',[['all','Tất cả '+n+' trang'],['sel','Trang đã chọn'+(U.sel.size?' ('+U.sel.size+')':'')],['range','Theo số trang…']],X.what,'Trang nào')+(X.what==='range'?inp('exp.range',X.range,'Số trang','1-3, 5, 8-10'):''))+
   sel('exp.as',[['pdf','Một tệp PDF'],['each','Tách: mỗi trang một PDF'],['chunk','Tách: vài trang một PDF'],['groups','Tách theo khoảng'],['jpg','Ảnh JPG từng trang'],['png','Ảnh PNG từng trang'],['txt','Chữ (.txt)']],X.as,'Dạng')+(X.as==='chunk'?inp('exp.n',X.n,'Số trang mỗi tệp','','number'):'')+(X.as==='groups'?inp('exp.groups',X.groups,'Các khoảng','1-3; 4-6; 7-10'):'')+(X.as==='png'||X.as==='jpg'?sel('exp.dpi',[[100,'100 dpi (nhẹ)'],[150,'150 dpi'],[200,'200 dpi'],[300,'300 dpi (để in)']],X.dpi,'Độ nét'):'')+
   (pdf?sel('exp.compress',[['keep','Giữ nguyên chất lượng'],['mid','Nén vừa (ảnh 150 dpi)'],['small','Nén mạnh (ảnh 110 dpi)']],X.compress,'Dung lượng')+inp('exp.pw',X.pw,'Mật khẩu mở tệp','để trống nếu không cần','password'):'')+inp('exp.name',X.name,'Tên tệp','tai-lieu')+
   (U.busy?btn('stop','Dừng',null,'wide'):btn('export','Xuất '+(X.as==='txt'?'chữ':X.as==='png'||X.as==='jpg'?'ảnh':'PDF')+' (Ctrl+E)',null,'pri wide'))+(U.lastFile&&HOST()?btn('show','Mở thư mục chứa tệp vừa xuất',null,'wide'):''))}
 panel.innerHTML=h;panel.scrollTop=top;renderFind();if(keep){const e=$q(panel,'[data-set="'+keep.k+'"],[data-key="'+keep.k+'"]');if(e){e.focus({preventScroll:true});try{if(keep.a!=null)e.setSelectionRange(keep.a,keep.b)}catch(_){}}}}
const NUMERIC=/\.(size|lw|op|ang|start|skip|n|dpi)$/;
function setValue(key,el,live){let v=el.type==='checkbox'?el.checked:el.value;if(NUMERIC.test(key)){v=parseFloat(v);if(!isFinite(v))return;if(/\.op$/.test(key))v/=100;if(/size$/.test(key))v=clamp(v,4,400);if(/start$/.test(key))v=Math.round(v);if(/(skip)$/.test(key))v=Math.max(0,Math.round(v))}
 const [g,a,b]=key.split('.');if(key==='imgSize'){U.imgSize=v;lss('imgSize',v);return}
 if(g==='exp'){U.exp[a]=v;const {what,as,n,dpi,compress}=U.exp;lss('exp',{as,n,dpi,compress});if(!live)buildPanel();return}
 if(g==='st'){U.st[a][b]=v;lss('style',U.st);return}
 const upd=()=>{if(g==='ann'){const x=editor?editor.a:selAnn();if(!x)return;if(a==='ang')C.setAngle(x,v);else x[a]=v;if(x.t==='text'){const c=V.textSize(x);if(x.ang&&a!=='ang'){const o=C.local(x,x.w/2,x.h/2);Object.assign(x,c);const q=C.local(x,x.w/2,x.h/2);x.x+=o[0]-q[0];x.y+=o[1]-q[1]}else Object.assign(x,c);if(U.st.text&&a in U.st.text){U.st.text[a]=v;lss('style',U.st)}}else if(U.st[x.t]&&a in U.st[x.t]){U.st[x.t][a]=v;lss('style',U.st)}}else D[g][a]=v};
 const lab=g==='ann'?'Sửa trên trang':g==='num'?'Đánh số trang':g==='wm'?'Dấu chìm':'Thông tin tệp';if(editor&&g==='ann'){upd();placeEditor();return}
 hist.commit(lab,{merge:key});upd();if(live){const o=el.parentElement.querySelector('output');if(o)o.textContent=el.value;if(U.view==='page')repaint();else pump()}else refresh()}
function bindPanel(){
 panel.addEventListener('click',e=>{const h=e.target.closest('.pf-sec>h3');if(h){const s=h.parentElement,id=s.dataset.sec;closed[s.classList.toggle('closed')?'add':'delete'](id);lss('closed',[...closed]);return}const k=e.target.closest('[data-hit]');if(k){gotoHit(+k.dataset.hit);return}const b=e.target.closest('[data-pf]');if(b)act(b.dataset.pf,b.dataset.v)});
 panel.addEventListener('input',e=>{const k=e.target.dataset.set;if(k&&(e.target.type==='range'||e.target.type==='color'||e.target.type==='text'||e.target.type==='password'))setValue(k,e.target,true)});
 panel.addEventListener('change',e=>{const k=e.target.dataset.set;if(k)setValue(k,e.target,e.target.type==='text'||e.target.type==='password')});
 panel.addEventListener('search',e=>{if(e.target.dataset.key==='find')find(e.target.value)});}
const val=k=>{const e=$q(panel,'[data-key="'+k+'"]');return e?e.value.trim():''};
function annDel(){const p=cur(),a=selAnn();if(!a)return false;change('Xóa trên trang',()=>{p.ann=p.ann.filter(x=>x!==a);U.ann=null});return true}
// Same place on every other page, measured on screen from the top-left corner.
function annAll(){const p=cur(),a=selAnn();if(!a)return;const g=geomOf(p),d=C.toDisp(g,a.x,a.y),turn=((a.rot-g.rot)%360+360)%360;change('Chép sang mọi trang',()=>{for(const q of D.pages){if(q===p)continue;const h=geomOf(q),u=C.toUser(h,d[0]*(h.W/g.W),d[1]*(h.H/g.H));q.ann.push(Object.assign({},a,{id:C.newId('a'),x:u[0],y:u[1],rot:(h.rot+turn)%360}))}});msg('Đã chép sang '+(D.pages.length-1)+' trang khác')}
function act(a,v){if(['rotl','rotr','delete','dup','first','up','down','last','uncrop','flat'].includes(a))return op(a);
 const F={open:()=>openDialog(),insert:()=>openDialog(afterSel()),blank:addBlank,images:addAppImages,close:()=>clearAll(),view:()=>setView(v),prev:()=>go(-1),next:()=>go(1),tool:()=>setTool(v),fit:()=>{U.zoom='fit';draw()},select:()=>selectBy(v),selRange:()=>selectBy('range',val('range')),reverse,moveTo:()=>{const k=parseInt(val('to'),10);if(k>=1)op('to',k);else msg('Nhập số thứ tự muốn chuyển tới')},
  toApp:()=>toApp(v),find:()=>find(val('find')),ocr:()=>runOcr(v),export:exportNow,stop,show:()=>HOST()&&HOST().show(U.lastFile),annDel,annAll,annEdit:()=>{const x=selAnn();if(x&&x.t==='text')openEditor(x,false)}};if(F[a])return F[a]()}

/* ---------------- keys & menus ---------------- */
function registerKeys(K){const G='PDF Studio',has=()=>D.pages.length>0,pv=()=>has()&&U.view==='page',gv=()=>has()&&U.view==='grid',any=()=>targets().length>0,c=(id,label,keys,run,o)=>Object.assign({id:'pdf.'+id,label,group:G,scope:'pdf',keys:[].concat(keys),run,enabled:has},o);
 K.registerAll([c('undo','Hoàn tác','Ctrl+Z',undo,{act:null,repeat:true,enabled:()=>hist.canUndo}),c('redo','Làm lại',['Ctrl+Y','Ctrl+Shift+Z'],redo,{repeat:true,enabled:()=>hist.canRedo}),
  c('view','Đổi giữa lưới trang và xem trang','G',()=>setView(U.view==='page'?'grid':'page')),
  c('enter','Mở trang đang chọn · sửa chữ đang chọn · tìm / chuyển trang','Enter',()=>{const k=document.activeElement&&document.activeElement.dataset&&document.activeElement.dataset.key;if(k==='find'){const q=val('find');if(q===U.find.q&&U.find.hits.length)gotoHit(U.find.at+1);else find(q)}else if(k==='to')act('moveTo');else if(k==='range')act('selRange');else if(document.activeElement===$q(stage,'[data-pf-goto]'))document.activeElement.blur();else if(U.view==='grid')setView('page');else act('annEdit')},{input:true,enabled:()=>has()&&!dlg&&!editor}),
  c('escape','Thoát công cụ · bỏ chọn · về lưới trang','Escape',()=>{if(closeDlg())return;if(editor){closeEditor(true);return}if(drag){drag=null;drawOv();return}const f=document.activeElement;if(f&&panel.contains(f)){f.blur();return}if(U.view==='page'){if(U.tool!=='move')setTool('move');else if(U.ann){U.ann=null;refresh()}else setView('grid')}else if(U.sel.size){U.sel.clear();refresh()}},{input:true,override:true,enabled:()=>U.active}),
  c('delete','Xóa trang đã chọn (hoặc chữ / hình đang chọn)','Delete',()=>{if(U.view==='page'&&annDel())return;op('delete')},{enabled:any}),
  c('selectAll','Chọn tất cả trang','Ctrl+A',()=>selectBy('all'),{enabled:gv}),c('dup','Nhân bản trang','Ctrl+D',()=>op('dup'),{enabled:any}),c('rotr','Xoay phải','R',()=>op('rotr'),{enabled:any}),c('rotl','Xoay trái','Shift+R',()=>op('rotl'),{enabled:any}),
  c('up','Chuyển trang lên trước','Alt+ArrowLeft',()=>op('up'),{enabled:any,repeat:true}),c('down','Chuyển trang ra sau','Alt+ArrowRight',()=>op('down'),{enabled:any,repeat:true}),c('first','Chuyển trang về đầu','Alt+Home',()=>op('first'),{enabled:any}),c('last','Chuyển trang về cuối','Alt+End',()=>op('last'),{enabled:any}),
  c('prev','Trang trước',['PageUp','ArrowLeft'],()=>go(-1),{repeat:true}),c('next','Trang sau',['PageDown','ArrowRight'],()=>go(1),{repeat:true}),c('home','Trang đầu','Home',()=>go(-indexOf(U.cur))),c('end','Trang cuối','End',()=>go(D.pages.length-1-indexOf(U.cur))),
  c('find','Tìm chữ','Ctrl+F',()=>{closed.delete('find');buildPanel();const e=$q(panel,'[data-key=find]');if(e){e.scrollIntoView({block:'center'});e.focus({preventScroll:true});e.select()}},{input:true}),c('findNext','Kết quả tiếp theo','F6',()=>gotoHit(U.find.at+1),{input:true,enabled:()=>U.find.hits.length>0,override:true}),
  c('fit','Vừa khung',['0','Ctrl+0'],()=>act('fit'),{enabled:pv}),c('zoomIn','Phóng to',['+','=','Ctrl+=','Ctrl++'],()=>zoom(1),{repeat:true}),c('zoomOut','Thu nhỏ',['-','_','Ctrl+-'],()=>zoom(-1),{repeat:true}),c('pan','Giữ để kéo trang','Space',()=>{U.space=true;pageEl.classList.add('pf-hand')},{fixed:true,enabled:pv}),
  ...[['move','V'],['seltext','S'],['text','T'],['img','I'],['pen','B'],['hl','H'],['box','U'],['white','W'],['redact','X'],['crop','C']].map(([t,k])=>c('tool.'+t,TOOLS.find(x=>x[0]===t)[1].replace(/ \(\w\)$/,''),k,()=>setTool(t),{enabled:pv}))]);
 K.contextMenu('#pdfStage',e=>{if(!U.active)return null;const card=e.target.closest('.pf-card');if(card&&!U.sel.has(card.dataset.id)){U.sel=new Set([card.dataset.id]);U.cur=U.anchor=card.dataset.id;refresh()}
  if(!has())return [{label:'Mở PDF hoặc ảnh…',run:()=>openDialog()}];if(U.view==='page'){const a=selAnn();return [a&&{label:'Xóa phần đang chọn',run:annDel},a&&{label:'Chép sang mọi trang',run:annAll},a&&'-',{cmd:'pdf.tool.text'},{cmd:'pdf.tool.img'},{cmd:'pdf.tool.hl'},{cmd:'pdf.tool.redact'},'-',{cmd:'pdf.rotl'},{cmd:'pdf.rotr'},{cmd:'pdf.view'},{cmd:'file.export'}].filter(Boolean)}
  return [{label:'Xem và sửa trang',key:'Enter',disabled:!any(),run:()=>setView('page')},'-',{cmd:'pdf.rotl'},{cmd:'pdf.rotr'},{cmd:'pdf.dup'},{cmd:'pdf.delete'},'-',{cmd:'pdf.first'},{cmd:'pdf.last'},{label:'Chèn PDF, ảnh sau trang này…',run:()=>openDialog(afterSel())},{label:'Thêm trang trắng',run:addBlank},'-',{label:'Xuất các trang đã chọn thành PDF',disabled:!any(),run:()=>{U.exp.what='sel';U.exp.as='pdf';return exportNow()}},{label:'Mở ở Studio',disabled:!any(),run:()=>toApp('studio')},{label:'Mở ở Smart Scan',disabled:!any(),run:()=>toApp('scan')},'-',{cmd:'pdf.selectAll'},{cmd:'pdf.undo'},{cmd:'pdf.redo'}]})}

/* ---------------- project file ---------------- */
function serialize(){if(!D.pages.length)return null;const files=[],put=(name,data)=>{files.push({name:'pdf/'+name,data});return 'pdf/'+name};
 return {state:{v:1,doc:D,history:hist.serialize(),name:U.exp.name,srcs:[...SRC.values()].map(s=>({id:s.id,name:s.name,file:put(s.id+'.pdf',s.bytes)})),assets:[...ASSET.values()].map(a=>({id:a.id,type:a.type,file:put(a.id+'.png',a.bytes)})),ocrs:Object.fromEntries(OCR)},files}}
async function load(st,file){await clearAll(true);if(!st||st.v!==1)return false;
 for(const s of st.srcs||[]){const b=file(s.file);if(!b)throw new Error('Dự án thiếu tệp PDF: '+s.name);const r=await openPdf(s.name,b.slice());if(!r)continue;SRC.delete(r.id);if(!r.raster){await Eng.call('drop',{ids:[r.id]});await Eng.call('put',{id:s.id,bytes:r.bytes})}r.id=s.id;SRC.set(s.id,r)}
 for(const a of st.assets||[]){const b=file(a.file);if(!b)continue;const bytes=b.slice(),bmp=await createImageBitmap(new Blob([bytes],{type:a.type}));ASSET.set(a.id,{id:a.id,bytes,type:a.type,w:bmp.width,h:bmp.height,img:bmp});await Eng.call('asset',{id:a.id,bytes,mime:a.type})}
 for(const k in st.ocrs||{})OCR.set(k,st.ocrs[k]);D=C.sanitize(st.doc);D.pages=D.pages.filter(p=>!p.src||SRC.has(p.src));U.exp.name=String(st.name||'');if(st.history)hist.load(st.history);U.cur=D.pages[0]?D.pages[0].id:null;refresh();return true}

function init(host){H=host;stage=host.stage;panel=host.panel;stage.innerHTML=stageHTML();panel.classList.add('pf-panel');gridEl=$q(stage,'.pf-grid');pageEl=$q(stage,'.pf-page');sheet=$q(stage,'.pf-sheet');mainC=$q(stage,'.pf-main');ov=$q(stage,'.pf-ov');tl=$q(stage,'.pf-text');hint=$q(stage,'.pf-hint');empty=$q(stage,'.pf-empty');marker=document.createElement('div');marker.className='pf-marker';marker.hidden=true;stage.append(marker);
 hist=window.T17History.create({capture:()=>JSON.stringify(D),apply:restore,limit:200,onChange:()=>{if(H.onHistory)H.onHistory()}});bindStage();bindPanel();registerKeys(window.T17Keys);
 return {setActive(on){U.active=!!on;if(on){V.ready().catch(e=>msg('Không tải được PDF.js: '+e.message));refresh()}else{closeEditor(true);closeDlg()}},addFiles,openDialog,exportNow,undo,redo,clearAll,serialize,load,act,op,setView,setTool,find,runOcr,buildPdf,addStamp,moveTo,selectBy,stop,
  onKeyUp(e){if(e.key===' '){U.space=false;pageEl.classList.remove('pf-hand')}},get history(){return hist},get hasContent(){return D.pages.length>0},get doc(){return D},state:U,sources:SRC,ocrs:OCR,assets:ASSET,change,geomOf,
  setDoc(k,v){change('Thiết lập',()=>Object.assign(D[k],v))}}}
window.T17PdfUI={init};
})();
