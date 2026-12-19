/* T17 Sketch Studio — multi-step undo / redo with a step list.
   One history per editor (Studio, Sketch Focus). Call commit(label) just BEFORE a change:
   it stores the state as it was, so undo returns to it. Steps are bounded by count and by
   memory (snapshot size), oldest first, so a long session cannot eat the RAM.
   Works in the browser (window.T17History) and in Node (module.exports) for tests. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.T17History=api})(typeof self!=='undefined'?self:this,function(){
'use strict';
const now=()=>Date.now();
const sizeOf=s=>typeof s==='string'?s.length*2:0;

/* opts: {capture():string, apply(string), limit=200, maxBytes=48MB, mergeMs=1200, onChange(h)}
   commit(label,{merge,before}) */
function create(opts){
 const o=Object.assign({limit:200,maxBytes:48*1024*1024,mergeMs:1200},opts||{});
 let past=[],future=[],bytes=0,lastMerge=null,lastTime=0,silent=0;
 const total=()=>bytes;
 function trim(){while(past.length&&(past.length>o.limit||bytes>o.maxBytes)){const e=past.shift();bytes-=e.bytes}}
 function changed(){if(o.onChange)try{o.onChange(api)}catch(e){}}
 function entry(label,snap){if(snap==null)snap=o.capture();return {label:label||'Thay đổi',snap,bytes:sizeOf(snap),time:now()}}
 // merge: a key such as 'slider:strength'. Repeated commits with the same key within mergeMs
 // (one slider drag, arrow keys held down) collapse into one step.
 function commit(label,cfg){
  if(silent)return false;const merge=cfg&&cfg.merge||null,t=now();
  if(merge&&merge===lastMerge&&t-lastTime<o.mergeMs&&!future.length&&past.length){lastTime=t;return false}
  const e=entry(label,cfg&&cfg.before); // cfg.before: the state before the change, for editors that record after it
  // nothing changed since the previous step: do not add an empty step
  if(past.length&&past[past.length-1].snap===e.snap&&!future.length){lastMerge=merge;lastTime=t;return false}
  past.push(e);bytes+=e.bytes;for(const f of future)bytes-=f.bytes;future=[];lastMerge=merge;lastTime=t;trim();changed();return true;
 }
 function move(from,to){
  if(!from.length)return false;const e=from.pop(),cur=entry(e.label);bytes-=e.bytes;to.push(cur);bytes+=cur.bytes;
  lastMerge=null;silent++;try{o.apply(e.snap)}finally{silent--}trim();changed();return e.label;
 }
 const undo=()=>move(past,future),redo=()=>move(future,past);
 // n<0: undo n steps, n>0: redo n steps (one state change at the end would be nicer, but each
 // step must swap snapshots in order; apply is cheap: rendering is debounced by the editors).
 function go(n){let r=false;while(n<0&&past.length){r=undo();n++}while(n>0&&future.length){r=redo();n--}return r}
 function clear(){past=[];future=[];bytes=0;lastMerge=null;changed()}
 // labels, oldest first; the current state sits between past and future
 function list(){return {past:past.map(e=>({label:e.label,time:e.time})),future:future.slice().reverse().map(e=>({label:e.label,time:e.time}))}}
 // run fn without recording (e.g. programmatic resets inside an undo)
 function quiet(fn){silent++;try{return fn()}finally{silent--}}
 // Save / restore the whole history (project files). Bounds are applied again on load.
 function serialize(){return {v:1,past:past.map(e=>({label:e.label,snap:e.snap,time:e.time})),future:future.map(e=>({label:e.label,snap:e.snap,time:e.time}))}}
 function load(d){past=[];future=[];bytes=0;lastMerge=null;
  const ok=e=>e&&typeof e.snap==='string'?{label:String(e.label||'Thay đổi'),snap:e.snap,bytes:sizeOf(e.snap),time:+e.time||now()}:null;
  if(d&&d.v===1){for(const e of d.past||[]){const x=ok(e);if(x){past.push(x);bytes+=x.bytes}}for(const e of d.future||[]){const x=ok(e);if(x){future.push(x);bytes+=x.bytes}}}
  trim();changed()}
 const api={commit,undo,redo,go,clear,list,quiet,serialize,load,
  get canUndo(){return past.length>0},get canRedo(){return future.length>0},
  get undoLabel(){return past.length?past[past.length-1].label:''},get redoLabel(){return future.length?future[future.length-1].label:''},
  get size(){return past.length+future.length},get bytes(){return total()},limit:o.limit};
 return api;
}

/* Step list popover (browser only). anchor: element to place it under; h: a history. */
function popover(anchor,h,opts){
 if(typeof document==='undefined')return null;
 close();
 const d=document.createElement('div');d.className='t17-hist';d.setAttribute('role','listbox');d.setAttribute('aria-label','Lịch sử thao tác');
 const L=h.list(),rows=[];
 const fmt=t=>{const x=new Date(t);return String(x.getHours()).padStart(2,'0')+':'+String(x.getMinutes()).padStart(2,'0')+':'+String(x.getSeconds()).padStart(2,'0')};
 // Photoshop-style: each row is the state right after that action (newest on top); the first row is the
 // state before any recorded action. Greyed rows are undone actions that can be redone.
 const P=L.past.length;
 rows.push({label:(opts&&opts.startLabel)||'Ban đầu',n:-P,cls:P?'past':'cur'});
 L.past.forEach((e,k)=>{const n=-(P-1-k);rows.push({label:e.label,time:e.time,n,cls:n===0?'cur':'past'})});
 L.future.forEach((e,j)=>rows.push({label:e.label,time:e.time,n:j+1,cls:'fut'}));
 rows.reverse();
 const head=document.createElement('div');head.className='hd';head.textContent='Lịch sử'+(opts&&opts.title?' '+opts.title:'')+' · '+L.past.length+' bước hoàn tác · '+L.future.length+' bước làm lại';d.append(head);
 const box=document.createElement('div');box.className='rows';d.append(box);
 for(const r of rows){const b=document.createElement('button');b.type='button';b.className='row '+r.cls;b.dataset.n=r.n;
  const s=document.createElement('span');s.textContent=r.label;b.append(s);if(r.time){const t=document.createElement('small');t.textContent=fmt(r.time);b.append(t)}
  b.title=r.n?(r.n<0?'Hoàn tác '+(-r.n)+' bước':'Làm lại '+r.n+' bước'):'Trạng thái hiện tại';b.onclick=()=>{close();if(r.n)h.go(r.n);if(opts&&opts.after)opts.after()};box.append(b)}
 if(!L.past.length&&!L.future.length){const p=document.createElement('p');p.textContent='Chưa có thao tác nào.';box.append(p)}
 const foot=document.createElement('div');foot.className='ft';foot.textContent='Giữ tối đa '+h.limit+' bước · '+(h.bytes/1048576).toFixed(1)+' MB';d.append(foot);
 document.body.append(d);
 const r=anchor.getBoundingClientRect(),W=window.innerWidth,H=window.innerHeight,w=d.offsetWidth,hh=d.offsetHeight;
 d.style.left=Math.max(6,Math.min(W-w-6,r.left))+'px';d.style.top=(r.bottom+hh+6<H?r.bottom+4:Math.max(6,r.top-hh-4))+'px';
 const cur=box.querySelector('.cur');if(cur)cur.scrollIntoView({block:'center'});
 setTimeout(()=>{document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',esc,true)},0);
 open=d;return d;
}
let open=null;
function outside(e){if(open&&!open.contains(e.target))close()}
function esc(e){if(e.key==='Escape'&&open){e.stopPropagation();e.preventDefault();close()}}
function close(){if(open){open.remove();open=null}if(typeof document!=='undefined'){document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',esc,true)}}

return {create,popover,close};
});
