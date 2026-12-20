/* T17 Sketch Studio — app-wide keyboard shortcuts and right-click menus.
   One registry for every mode (Studio, Sketch Focus, Semantic Vision, Image Harvester):
   - commands: {id,label,group,scope,keys,run,enabled,input,repeat,override,act}
   - scopes form a tree under "global"; the deepest active scope wins, so the same key can mean
     different things in different modes but never two things at once (see conflicts()).
   - one keydown listener for the whole app, a searchable cheat sheet (?) and a Photoshop-style
     shortcut editor (Ctrl+Alt+Shift+K) whose changes are saved on this device.
   - T17Menu: one context-menu component used everywhere (right click). */
(function(G){
'use strict';

/* ---------------- key combos ---------------- */
const MOD_ORDER=['Ctrl','Alt','Shift'];
const KEY_ALIAS={esc:'Escape',escape:'Escape',del:'Delete',delete:'Delete',space:' ',spacebar:' ',enter:'Enter',return:'Enter',tab:'Tab',backspace:'Backspace',
  left:'ArrowLeft',right:'ArrowRight',up:'ArrowUp',down:'ArrowDown',arrowleft:'ArrowLeft',arrowright:'ArrowRight',arrowup:'ArrowUp',arrowdown:'ArrowDown',
  home:'Home',end:'End',pageup:'PageUp',pagedown:'PageDown',plus:'+',minus:'-',insert:'Insert'};
const SHOW={' ':'Space',ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓',Escape:'Esc','-':'−',Backspace:'Backspace',Delete:'Delete'};
// Keys whose character already includes Shift (?, +, _ …): Shift is not part of their combo.
const isLetter=k=>/^[A-Z]$/.test(k),isDigit=k=>/^[0-9]$/.test(k);
function keyName(k){
  if(k==null)return '';
  if(k.length===1)return /[a-z]/i.test(k)?k.toUpperCase():k;
  const a=KEY_ALIAS[k.toLowerCase()];if(a)return a;
  if(/^f([1-9]|1[0-2])$/i.test(k))return k.toUpperCase();
  return k;
}
function build(mods,key){
  const named=key.length>1||isLetter(key)||isDigit(key)||key===' ';
  const m=MOD_ORDER.filter(x=>mods[x]&&(x!=='Shift'||named));
  return m.concat([key]).join('+');
}
// "ctrl+shift+z" -> "Ctrl+Shift+Z"; "Ctrl++" -> "Ctrl++"
function parse(str){
  str=String(str).trim();let key;
  if(str==='+'||/\+\+$/.test(str)){key='+';str=str.slice(0,-1)}
  const parts=str.split('+').filter(p=>p!=='');if(key==null)key=parts.pop();
  const mods={};for(const p of parts){const l=p.toLowerCase();if(l==='ctrl'||l==='control'||l==='cmd'||l==='meta')mods.Ctrl=true;else if(l==='alt'||l==='option')mods.Alt=true;else if(l==='shift')mods.Shift=true;else throw new Error('Phím bổ trợ lạ: '+p)}
  key=keyName(key);if(!key)throw new Error('Thiếu phím');
  return build(mods,key);
}
// keyboard event -> combo. Letters/digits come from the physical key when the layout has no Latin
// character there (Vietnamese/Cyrillic input methods), so shortcuts keep working.
function fromEvent(e){
  let k=e.key;
  if(k==='Control'||k==='Shift'||k==='Alt'||k==='Meta'||k==='AltGraph'||k==='Dead'||k==='Process'||k==='Unidentified'||!k){
    if(e.code&&/^Key[A-Z]$/.test(e.code))k=e.code.slice(3);else return null;
  }
  if(k.length===1&&!/[\x20-\x7e]/.test(k)&&e.code){if(/^Key[A-Z]$/.test(e.code))k=e.code.slice(3);else if(/^Digit[0-9]$/.test(e.code))k=e.code.slice(5)}
  // Ctrl+Shift+digit and Ctrl+Alt combos report shifted symbols on some layouts: use the physical digit
  if((e.ctrlKey||e.metaKey)&&e.code&&/^Digit[0-9]$/.test(e.code)&&!/^[0-9]$/.test(k)&&k!=='+'&&k!=='-')k=e.code.slice(5);
  if(e.code==='NumpadAdd')k='+';else if(e.code==='NumpadSubtract')k='-';
  k=keyName(k);
  return build({Ctrl:e.ctrlKey||e.metaKey,Alt:e.altKey,Shift:e.shiftKey},k);
}
function display(combo){
  if(!combo)return '';const parts=combo==='+'?['+']:combo.endsWith('++')?combo.slice(0,-2).split('+').concat(['+']):combo.split('+');
  return parts.map(p=>SHOW[p]||p).join('+');
}

/* ---------------- registry ---------------- */
function createRegistry(){
  const scopes=new Map(),cmds=new Map(),defaults=new Map();let custom={};
  scopes.set('global',{id:'global',label:'Toàn ứng dụng',parent:null,active:()=>true,depth:0,order:0});
  function scope(id,o){o=o||{};const parent=o.parent||'global';const p=scopes.get(parent);if(!p)throw new Error('scope cha chưa có: '+parent);
    scopes.set(id,{id,label:o.label||id,parent,active:o.active||(()=>false),exclusive:!!o.exclusive,depth:p.depth+1,order:scopes.size});return id}
  function register(c){
    if(!c||!c.id)throw new Error('lệnh thiếu id');if(cmds.has(c.id))throw new Error('lệnh trùng id: '+c.id);
    const sc=[].concat(c.scope||'global');for(const s of sc)if(!scopes.has(s))throw new Error('scope chưa khai báo: '+s+' ('+c.id+')');
    const keys=[].concat(c.keys||[]).map(parse);
    const cmd=Object.assign({group:'Khác'},c,{scope:sc,keys});cmds.set(c.id,cmd);defaults.set(c.id,keys.slice());
    if(custom[c.id])cmd.keys=custom[c.id].slice();
    return cmd;
  }
  const registerAll=list=>list.map(register);
  const ancestors=id=>{const out=[];let s=scopes.get(id);while(s){out.push(s.id);s=s.parent&&scopes.get(s.parent)}return out};
  // Active scopes, deepest first. An exclusive scope (a dialog) hides everything except itself and global.
  function activeChain(){
    const on=[...scopes.values()].filter(s=>{try{return s.id==='global'||s.active()}catch(e){return false}});
    const ex=on.filter(s=>s.exclusive).sort((a,b)=>b.depth-a.depth||b.order-a.order)[0];
    const base=ex?ancestors(ex.id):[...new Set(on.sort((a,b)=>b.depth-a.depth||b.order-a.order).flatMap(s=>ancestors(s.id)))];
    return base.sort((a,b)=>scopes.get(b).depth-scopes.get(a).depth);
  }
  function lookup(combo,chain){
    for(const sid of chain){for(const c of cmds.values()){if(!c.scope.includes(sid)||!c.keys.includes(combo))continue;
      let ok=true;if(c.enabled){try{ok=!!c.enabled()}catch(e){ok=false}}if(ok)return c}}
    return null;
  }
  // Two commands clash when one key is bound in the same scope, or a mode silently shadows a
  // key of a parent scope without saying override:true.
  function conflicts(){
    const out=[];const byScope=new Map();
    for(const c of cmds.values())for(const s of c.scope)for(const k of c.keys){const key=s+'|'+k;if(!byScope.has(key))byScope.set(key,[]);byScope.get(key).push(c.id)}
    for(const [key,ids] of byScope){const [s,combo]=[key.slice(0,key.indexOf('|')),key.slice(key.indexOf('|')+1)];
      // shares: commands that split one key by context (their enabled() never overlap), e.g. Enter in Smart Scan
      const sh=ids.map(id=>cmds.get(id).shares);if(ids.length>1&&!(sh[0]&&sh.every(x=>x===sh[0])))out.push({combo,scope:s,ids,kind:'same-scope'});
      for(const anc of ancestors(s).slice(1)){const up=byScope.get(anc+'|'+combo);if(up)for(const id of ids){const c=cmds.get(id);if(!c.override)out.push({combo,scope:s,ids:[id].concat(up),kind:'shadows '+anc})}}}
    return out;
  }
  // Which commands would a new binding of `combo` for command `id` collide with?
  function clashesFor(id,combo){
    const c=cmds.get(id);if(!c)return [];const res=new Set();
    for(const o of cmds.values()){if(o.id===id||!o.keys.includes(combo))continue;
      for(const s of c.scope)for(const t of o.scope){const a=ancestors(s),b=ancestors(t);if(s===t||a.includes(t)||b.includes(s))res.add(o.id)}}
    return [...res];
  }
  function setKeys(id,keys){const c=cmds.get(id);if(!c)return;c.keys=keys.map(parse);const d=defaults.get(id);
    if(JSON.stringify(c.keys)===JSON.stringify(d))delete custom[id];else custom[id]=c.keys.slice()}
  function loadCustom(obj){custom={};for(const [id,keys] of Object.entries(obj||{})){try{const k=[].concat(keys).map(parse);custom[id]=k;const c=cmds.get(id);if(c)c.keys=k.slice()}catch(e){}}}
  function resetAll(){custom={};for(const [id,d] of defaults){const c=cmds.get(id);if(c)c.keys=d.slice()}}
  return {scope,register,registerAll,activeChain,lookup,conflicts,clashesFor,setKeys,loadCustom,resetAll,ancestors,
    get:id=>cmds.get(id),list:()=>[...cmds.values()],scopes:()=>[...scopes.values()],defaults:id=>(defaults.get(id)||[]).slice(),custom:()=>JSON.parse(JSON.stringify(custom))};
}

const core={parse,fromEvent,display,createRegistry};
if(typeof module!=='undefined'&&module.exports)module.exports=core;
if(!G||!G.document)return;

/* ================= browser side ================= */
const doc=G.document,R=createRegistry(),STORE='t17.shortcuts.v1';
const $=id=>doc.getElementById(id);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
let status=()=>{};

// Fields where plain keys are text: only commands marked input:true run there.
const TEXT_INPUT=/^(text|search|url|email|number|password|tel|date|time|datetime-local|month|week)$/i;
function fieldKind(t){
  if(!t||t.nodeType!==1)return null;
  if(t.isContentEditable||t.tagName==='TEXTAREA'||t.tagName==='SELECT')return 'text';
  if(t.tagName==='INPUT')return TEXT_INPUT.test(t.type||'text')?'text':t.type;
  if(t.tagName==='BUTTON'||t.getAttribute&&t.getAttribute('role')==='button')return 'button';
  return null;
}
// Keys a focused control needs for itself (arrow keys move a slider, Space ticks a checkbox).
function nativeFor(kind,combo){
  if(kind==='range')return /^(Shift\+)?(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Home|End|PageUp|PageDown)$/.test(combo);
  if(kind==='checkbox'||kind==='radio')return combo===' '||(kind==='radio'&&/^Arrow/.test(combo));
  if(kind==='button')return combo==='Enter';
  if(kind==='color')return combo===' '||combo==='Enter';
  return false;
}

let capture=null; // shortcut editor waiting for a key
function onKeyDown(e){
  if(e.defaultPrevented&&!capture)return;
  if(T17Menu.isOpen()&&T17Menu.key(e))return;
  const combo=fromEvent(e);if(!combo)return;
  if(capture&&!(sheet&&$('modal')&&$('modal').classList.contains('on')))capture=null;
  if(capture){e.preventDefault();e.stopPropagation();capture(combo);return}
  const kind=fieldKind(e.target);
  if(kind&&nativeFor(kind,combo))return;
  const chain=R.activeChain(),c=R.lookup(combo,chain);if(!c)return;
  if(kind==='text'&&!c.input)return;
  if(c.passive)return; // documented native key (Ctrl+V paste): the browser handles it
  e.preventDefault();e.stopPropagation();
  if(e.repeat&&!c.repeat)return;
  try{const r=c.run&&c.run(e);if(r&&r.catch)r.catch(err=>status('Lỗi: '+err.message))}catch(err){status('Lỗi: '+err.message);if(G.console)console.error(err)}
}
doc.addEventListener('keydown',onKeyDown,true);

function save(){try{G.localStorage.setItem(STORE,JSON.stringify(R.custom()))}catch(e){}}
function load(){try{R.loadCustom(JSON.parse(G.localStorage.getItem(STORE)||'{}'))}catch(e){}}
const primary=id=>{const c=R.get(id);return c&&c.keys.length?display(c.keys[0]):''};
const allKeys=id=>{const c=R.get(id);return c?c.keys.map(display):[]};

/* show current bindings in the menu bar (<kbd>) and in tooltips that name the default key */
function syncLabels(root){
  root=root||doc;
  root.querySelectorAll('[data-act]').forEach(b=>{const c=byAct.get(b.dataset.act);if(!c)return;
    const k=b.querySelector(':scope>kbd');if(k)k.textContent=primary(c.id);
    const tip=b.getAttribute('data-tip');if(tip!=null){if(!b.dataset.tip0)b.dataset.tip0=tip;const t0=b.dataset.tip0,def=display((R.defaults(c.id)[0])||'');
      const m=/\(([^()]*)\)\s*$/.exec(t0);if(m&&def&&m[1]===def)b.setAttribute('data-tip',t0.slice(0,m.index)+'('+(primary(c.id)||'chưa gán')+')')}});
}
const byAct=new Map();
function register(c){const cmd=R.register(c);if(cmd.act)byAct.set(cmd.act,cmd);return cmd}

/* ---------------- cheat sheet + editor ---------------- */
let sheet=null;
function scopeLabel(id){const s=R.scopes().find(x=>x.id===id);return s?s.label:id}
let sheetChain=['global'];
function rows(filter,editable){
  const f=(filter||'').trim().toLowerCase(),chain=sheetChain;
  const groups=new Map();
  for(const c of R.list()){if(c.hidden)continue;
    const where=c.scope.map(scopeLabel).join(' · ');
    const text=(c.label+' '+c.group+' '+where+' '+c.keys.map(display).join(' ')).toLowerCase();if(f&&!text.includes(f))continue;
    const live=c.scope.some(s=>s!=='global'&&chain.includes(s)),g=live?'Đang dùng · '+c.group:c.group;
    const key=(live?'0':'1')+'|'+(c.scope[0]==='global'?'0':'1')+'|'+g;
    if(!groups.has(key))groups.set(key,{g,list:[]});groups.get(key).list.push(c)}
  const keys=[...groups.keys()].sort();
  if(!keys.length)return '<p class="ks-empty">Không có phím tắt nào khớp “'+esc(filter)+'”.</p>';
  return keys.map(k=>{const {g,list}=groups.get(k);return '<h3>'+esc(g)+'</h3><table>'+list.map(c=>{
    const ks=c.keys.length?c.keys.map(x=>'<kbd>'+esc(display(x))+'</kbd>').join(' '):'<span class="ks-none">chưa gán</span>';
    const changed=JSON.stringify(c.keys)!==JSON.stringify(R.defaults(c.id));
    return '<tr data-id="'+esc(c.id)+'"><td>'+esc(c.label)+'<small>'+esc(c.scope.map(scopeLabel).join(' · '))+'</small></td><td class="ks-keys">'+ks+(changed?' <i class="ks-mod" title="Đã đổi so với mặc định">•</i>':'')+'</td>'+
      (editable&&!c.fixed?'<td class="ks-ed"><button data-ks="edit">Đổi</button><button data-ks="add" title="Thêm phím tắt phụ">+</button>'+(c.keys.length?'<button data-ks="clear" title="Bỏ gán">✕</button>':'')+(changed?'<button data-ks="default" title="Về mặc định">↺</button>':'')+'</td>':editable?'<td class="ks-ed"><span class="ks-none">cố định</span></td>':'')+'</tr>'}).join('')+'</table>'}).join('');
}
function openSheet(editable){
  const m=$('modal'),body=$('modalBody');if(!m||!body)return;
  if(!m.classList.contains('on'))sheetChain=R.activeChain(); // the mode behind the dialog, not the dialog itself
  body.innerHTML='<div class="ks"><h2>'+(editable?'Tùy chỉnh phím tắt':'Phím tắt')+'</h2>'+
    '<p class="ks-hint">'+(editable?'Bấm “Đổi” rồi nhấn tổ hợp phím mới. Nếu phím đang dùng cho lệnh khác trong cùng chế độ, ứng dụng sẽ hỏi trước khi thay. Thay đổi được lưu trên máy này.':'Phím tắt theo thói quen Photoshop. Phần “Đang dùng” là của chế độ hiện tại; phím tắt không chạy khi đang gõ trong ô nhập chữ (trừ F1–F3, Ctrl+Shift+L…). Nhấp chuột phải ở bất kỳ đâu để xem menu lệnh.')+'</p>'+
    '<div class="ks-bar"><input type="search" id="ksFind" placeholder="Tìm lệnh hoặc phím… (vd: zoom, Ctrl+Z)" autocomplete="off">'+(editable?'<button class="ks-btn" data-ks="resetAll">Khôi phục mặc định</button>':'<button class="ks-btn" data-ks="editor">Tùy chỉnh… ('+esc(primary('app.shortcutEditor'))+')</button>')+'</div>'+
    '<div id="ksList">'+rows('',editable)+'</div><p class="ks-msg" id="ksMsg"></p></div>';
  m.classList.add('on');sheet={editable};
  const find=$('ksFind'),list=$('ksList');
  find.addEventListener('input',()=>{list.innerHTML=rows(find.value,editable)});
  body.querySelector('.ks').addEventListener('click',ev=>{const b=ev.target.closest('[data-ks]');if(!b)return;const a=b.dataset.ks,tr=b.closest('tr'),id=tr&&tr.dataset.id;
    if(a==='editor'){openSheet(true);return}
    if(a==='resetAll'){R.resetAll();save();syncLabels();list.innerHTML=rows(find.value,true);msg('Đã khôi phục toàn bộ phím tắt mặc định');return}
    if(a==='clear'){R.setKeys(id,[]);save();syncLabels();list.innerHTML=rows(find.value,true);return}
    if(a==='default'){R.setKeys(id,R.defaults(id));save();syncLabels();list.innerHTML=rows(find.value,true);return}
    if(a==='edit'||a==='add')record(id,a==='add',tr,()=>{list.innerHTML=rows(find.value,true)})});
  if(editable)setTimeout(()=>find.focus({preventScroll:true}),0);
}
function msg(t){const e=$('ksMsg');if(e)e.textContent=t}
const RESERVED=new Set(['Escape','Tab','Enter',' ','Shift+Tab']);
function record(id,add,tr,redraw){
  const cell=tr.querySelector('.ks-keys');cell.innerHTML='<span class="ks-rec">Nhấn tổ hợp phím… (Esc để hủy)</span>';
  capture=combo=>{
    if(combo==='Escape'){capture=null;redraw();msg('Đã hủy');return}
    if(/^(Ctrl|Alt|Shift)(\+(Ctrl|Alt|Shift))*$/.test(combo))return;
    if(RESERVED.has(combo)&&!R.defaults(id).includes(combo)){msg('Phím '+display(combo)+' được giữ cho thao tác hệ thống — hãy chọn phím khác');return}
    capture=null;const c=R.get(id),clash=R.clashesFor(id,combo);
    const apply=()=>{for(const o of clash){const oc=R.get(o);R.setKeys(o,oc.keys.filter(k=>k!==combo))}
      R.setKeys(id,add?[...new Set(c.keys.concat([combo]))]:[combo].concat(c.keys.slice(1).filter(k=>k!==combo)));save();syncLabels();redraw();
      msg('Đã gán '+display(combo)+' cho “'+c.label+'”'+(clash.length?' (bỏ khỏi: '+clash.map(o=>R.get(o).label).join(', ')+')':''))};
    if(!clash.length){apply();return}
    cell.innerHTML='<span class="ks-warn">'+esc(display(combo))+' đang dùng cho “'+esc(clash.map(o=>R.get(o).label).join('”, “'))+'”.</span> <button data-ok>Thay thế</button><button data-no>Hủy</button>';
    cell.querySelector('[data-ok]').onclick=ev=>{ev.stopPropagation();apply()};cell.querySelector('[data-no]').onclick=ev=>{ev.stopPropagation();redraw()};
  };
}
function closeSheet(){capture=null;sheet=null}

/* ================= context menu ================= */
const T17Menu=(()=>{
  let el=null,items=[],idx=-1,onClose=null;
  function ensure(){if(el)return el;el=doc.createElement('div');el.className='t17-menu';el.setAttribute('role','menu');el.hidden=true;doc.body.append(el);
    el.addEventListener('pointerdown',e=>e.stopPropagation());
    el.addEventListener('click',e=>{const b=e.target.closest('button[data-i]');if(!b||b.disabled)return;choose(+b.dataset.i)});
    el.addEventListener('mousemove',e=>{const b=e.target.closest('button[data-i]');if(b&&!b.disabled)focusAt(+b.dataset.i)});
    el.addEventListener('contextmenu',e=>e.preventDefault());
    return el}
  // item: '-' | {label, cmd, run, key, disabled, checked, danger, hint}
  function norm(it){if(it==='-'||it==null)return it;const o=Object.assign({},it);const c=o.cmd&&R.get(o.cmd);if(o.cmd&&!c&&o.label==null)return null;
    if(c){if(o.label==null)o.label=c.label;if(o.key==null)o.key=primary(c.id);if(!o.run)o.run=()=>c.menuRun?c.menuRun():c.run&&c.run({type:'menu'});if(o.disabled==null&&c.enabled){try{o.disabled=!c.enabled()}catch(e){o.disabled=true}}}
    return o}
  function show(x,y,list,opts){
    list=(list||[]).map(norm).filter(Boolean);
    while(list[0]==='-')list.shift();while(list[list.length-1]==='-')list.pop();list=list.filter((it,i)=>!(it==='-'&&list[i-1]==='-'));
    if(!list.length)return;
    const m=ensure();items=list;idx=-1;onClose=opts&&opts.onClose;
    m.innerHTML=(opts&&opts.title?'<div class="t17-menu-title">'+esc(opts.title)+'</div>':'')+list.map((it,i)=>it==='-'?'<hr>':'<button type="button" role="menuitem" data-i="'+i+'"'+(it.disabled?' disabled':'')+(it.danger?' class="danger"':'')+'><b class="ck">'+(it.checked?'✓':'')+'</b><span>'+esc(it.label)+'</span>'+(it.key?'<kbd>'+esc(it.key)+'</kbd>':'')+'</button>').join('');
    m.hidden=false;m.style.left='0px';m.style.top='0px';
    const w=m.offsetWidth,h=m.offsetHeight,W=G.innerWidth,H=G.innerHeight;
    m.style.left=Math.max(4,Math.min(x,W-w-6))+'px';m.style.top=Math.max(4,y+h>H-6?Math.max(4,y-h):y)+'px';
  }
  function hide(){if(!el||el.hidden)return;el.hidden=true;items=[];const f=onClose;onClose=null;if(f)f()}
  function choose(i){const it=items[i];if(!it||it==='-'||it.disabled)return;hide();try{const r=it.run&&it.run();if(r&&r.catch)r.catch(err=>status('Lỗi: '+err.message))}catch(err){status('Lỗi: '+err.message)}}
  function focusAt(i){idx=i;el.querySelectorAll('button[data-i]').forEach(b=>b.classList.toggle('kb',+b.dataset.i===i))}
  function move(d){const n=items.length;if(!n)return;for(let s=1;s<=n;s++){const i=((idx<0&&d<0?n:idx)+d*s+n*2)%n;const it=items[i];if(it!=='-'&&!it.disabled){focusAt(i);return}}}
  function key(e){const k=e.key,stop=()=>{e.preventDefault();e.stopPropagation()};
    if(k==='Escape'){stop();hide();return true}
    if(k==='ArrowDown'){stop();move(1);return true}if(k==='ArrowUp'){stop();move(-1);return true}
    if(k==='Enter'||k===' '){stop();if(idx>=0)choose(idx);return true}
    if(k==='Tab'){stop();return true}
    hide();return false}
  const isOpen=()=>!!el&&!el.hidden;
  doc.addEventListener('pointerdown',e=>{if(isOpen()&&!e.target.closest('.t17-menu'))hide()},true);
  G.addEventListener('blur',hide);G.addEventListener('resize',hide);
  doc.addEventListener('wheel',e=>{if(isOpen()&&!e.target.closest('.t17-menu'))hide()},{capture:true,passive:true});
  return {show,hide,isOpen,key,items:()=>items.slice()};
})();

/* Right click anywhere: the deepest element that has a provider decides the menu. Text fields keep
   the desktop app's own Cut / Copy / Paste menu (electron/main.cjs). */
const providers=[];
function contextMenu(selector,build){providers.push({selector,build})}
doc.addEventListener('contextmenu',e=>{
  if(e.defaultPrevented)return;const t=e.target;if(fieldKind(t)==='text'&&!(t.tagName==='SELECT'))return;
  const hits=[];for(const p of providers){const el=t.closest&&t.closest(p.selector);if(el)hits.push({p,el})}
  hits.sort((a,b)=>a.el===b.el?0:a.el.contains(b.el)?1:-1); // deepest element first
  let list=null;for(const h of hits){try{list=h.p.build(e,h.el)}catch(err){status('Lỗi menu: '+err.message)}if(list)break}
  const sel=G.getSelection&&String(G.getSelection()||'');
  if(!list&&sel)return; // selected text: let the app show Copy
  e.preventDefault();
  if(!list)list=fallbackMenu();
  T17Menu.show(e.clientX,e.clientY,list);
});
let fallbackMenu=()=>[{cmd:'app.help'},{cmd:'app.restoreLayout'}];

const T17Keys={
  register,registerAll:l=>l.map(register),scope:R.scope,run(id,e){const c=R.get(id);if(c&&c.run)return c.run(e||{type:'call'})},get:R.get,list:R.list,
  label:primary,labels:allKeys,display,parse,fromEvent,conflicts:R.conflicts,activeChain:R.activeChain,lookup:R.lookup,clashesFor:R.clashesFor,
  setKeys(id,keys){R.setKeys(id,keys);save();syncLabels()},reset(){R.resetAll();save();syncLabels()},
  showSheet:()=>openSheet(false),openEditor:()=>openSheet(true),closeSheet,get sheetOpen(){return !!sheet&&$('modal')&&$('modal').classList.contains('on')},
  syncLabels,contextMenu,setFallbackMenu(f){fallbackMenu=f},setStatus(f){status=f||(()=>{})},load,fieldKind
};
G.T17Keys=T17Keys;G.T17Menu=T17Menu;load();
})(typeof window!=='undefined'?window:null);
