/* T17 Semantic Vision — unified inference engine (renderer side).
   One lazily created Web Worker per MediaPipe task, one for Tesseract and one for ONNX. MediaPipe tasks must not
   share a worker: each model instance holds a WebGL context, Chromium keeps only 4 per worker and silently drops
   the oldest, after which that model returns empty results without an error.
   Workers are terminated after an idle period, on Cancel, and when a module is disabled/uninstalled,
   which releases the model and WASM memory. Results are cached per image + module + version + options. */
(function(){
'use strict';
const host=window.T17VisionHost||null;
const IDLE_MS=90000,CACHE_MAX=24;
const WORKER={mediapipe:'vision/mp-worker.js',tesseract:'vision/ocr-worker.js',onnx:'vision/onnx-worker.js'};
const RT_OF={face:'mediapipe',object:'mediapipe',hand:'mediapipe',pose:'mediapipe',segment:'mediapipe',interactive:'mediapipe',animal:'mediapipe',ocr:'tesseract',handwriting:'onnx'};
// worker key: 'mediapipe:face', 'tesseract', …
const keyOf=task=>RT_OF[task]==='mediapipe'?'mediapipe:'+task:RT_OF[task];
const rts={};// worker key -> {w,job,waits,loaded:Map(task->key),runtimeKey,idle,busy}
const cache=new Map();const listeners=new Set();let lastStats={};
function emit(ev){for(const f of listeners)try{f(ev)}catch(e){}}
function kill(rt,why){const r=rts[rt];if(!r)return;clearTimeout(r.idle);r.w.terminate();for(const [,w] of r.waits)w.reject(Object.assign(new Error(why==='cancel'?'Đã hủy':'Runtime đã dừng'),{cancelled:why==='cancel'}));delete rts[rt];emit({type:'unloaded',runtime:rt,why})}
function worker(rt){
 if(rts[rt])return rts[rt];
 const w=new Worker(WORKER[rt.split(':')[0]]);const r={w,job:0,waits:new Map(),loaded:new Map(),runtimeKey:null,busy:0,idle:null};
 w.onmessage=ev=>{const m=ev.data,p=r.waits.get(m.job);if(!p)return;if(m.type==='progress'){if(p.progress)try{p.progress(m)}catch(e){}return}r.waits.delete(m.job);if(m.type==='error')p.reject(new Error(m.error));else p.resolve(m)};
 w.onerror=ev=>{ev.preventDefault&&ev.preventDefault();for(const [,p] of r.waits)p.reject(new Error('Worker lỗi: '+(ev.message||'không rõ')));r.waits.clear();kill(rt,'error')};
 rts[rt]=r;emit({type:'started',runtime:rt});return r;
}
function call(r,msg,transfer,progress){return new Promise((resolve,reject)=>{const job=++r.job;r.waits.set(job,{resolve,reject,progress});msg.job=job;r.w.postMessage(msg,transfer||[])})}
function armIdle(rt){const r=rts[rt];if(!r)return;clearTimeout(r.idle);r.idle=setTimeout(()=>{if(rts[rt]&&!rts[rt].busy)kill(rt,'idle')},IDLE_MS)}

async function bitmapOf(img,max){const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height,s=Math.min(1,max/Math.max(w,h));
 return createImageBitmap(img,{resizeWidth:Math.max(1,Math.round(w*s)),resizeHeight:Math.max(1,Math.round(h*s)),resizeQuality:'high'})}

// Runs one module on an image. Returns {moduleId,version,detections,ms,loadMs,delegate,topology,cached}.
async function run(moduleId,img,opts){
 if(!host)throw new Error('Semantic Vision chỉ có trong bản desktop');
 const pr=await host.plan(moduleId);if(!pr.ok)throw Object.assign(new Error(pr.error),{code:pr.code,missing:pr.missing});
 const plan=pr.value,task=plan.task;if(task==='handwriting-vl')return runNative(plan,img,opts);const rt=keyOf(task);if(!rt)throw new Error('Module chưa có bộ phân tích: '+moduleId);
 const key=[opts.imageKey,moduleId,plan.version,JSON.stringify(opts.options||{}),plan.lexicon?plan.lexicon.version:''].join('|');
 if(opts.imageKey&&cache.has(key)){const c=cache.get(key);cache.delete(key);cache.set(key,c);return Object.assign({},c,{cached:true})}
 const r=worker(rt);r.busy++;clearTimeout(r.idle);
 try{
  const rtKey=plan.runtime.id+'@'+plan.runtime.version;
  if(r.runtimeKey&&r.runtimeKey!==rtKey){kill(rt,'update');return run(moduleId,img,opts)}
  if(!r.runtimeKey){await call(r,{type:'init',files:plan.runtime.files});r.runtimeKey=rtKey}
  let loadMs=0,topology=null,delegate=null;const langs=task==='ocr'?pickLangs(plan,opts.options):null;
  const lkey=plan.id+'@'+plan.version+(langs?':'+langs.join('+'):'')+(opts.options&&opts.options.gpu?':gpu':'');
  if(r.loaded.get(task)!==lkey){const t0=performance.now();
   const res=await call(r,{type:'load',task,moduleId:plan.id,version:plan.version,files:Object.assign({},...Object.values(plan.deps||{}),plan.files),languages:langs,options:opts.options||{}});
   loadMs=Math.round(performance.now()-t0);topology=res.topology;delegate=res.delegate;r.loaded.set(task,lkey);r.topology=r.topology||{};if(topology)r.topology[task]=topology}
  else topology=r.topology&&r.topology[task]||null;
  const bmp=await bitmapOf(img,task==='ocr'||task==='handwriting'?4000:4096);
  const ro=Object.assign({},opts.options||{});if(plan.lexicon&&ro.correct!==false)ro.lexicon=plan.lexicon.url;
  const t1=performance.now(),res=await call(r,{type:'run',task,bitmap:bmp,options:ro},[bmp],opts.onProgress);
  const out={moduleId:plan.id,version:plan.version,task,meta:res.meta||null,lexicon:plan.lexicon?plan.lexicon.module+'@'+plan.lexicon.version:null,detections:res.detections,ms:res.ms,wallMs:Math.round(performance.now()-t1),loadMs,delegate:res.delegate||delegate,topology,languages:langs};
  lastStats[moduleId]={loadMs,ms:res.ms,at:Date.now(),delegate:out.delegate,w:bmp.width,h:bmp.height};
  if(opts.imageKey){cache.set(key,out);while(cache.size>CACHE_MAX)cache.delete(cache.keys().next().value)}
  return out;
 }finally{if(rts[rt]){rts[rt].busy--;armIdle(rt)}}
}
// Native host (SenOCR-Vi): the main process runs it in its own utility process; the page only sends pixels.
let nativeBusy=0;
async function runNative(plan,img,opts){
 const key=[opts.imageKey,plan.id,plan.version,JSON.stringify(opts.options||{})].join('|');
 if(opts.imageKey&&cache.has(key)){const c=cache.get(key);cache.delete(key);cache.set(key,c);return Object.assign({},c,{cached:true})}
 const bmp=await bitmapOf(img,3000);const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
 const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(bmp,0,0);bmp.close&&bmp.close();const im=x.getImageData(0,0,c.width,c.height);
 const off=opts.onProgress?host.onEvent(ev=>{if(ev.type==='native-progress'&&ev.id===plan.id)try{opts.onProgress(ev)}catch(e){}}):null;
 nativeBusy++;emit({type:'started',runtime:'onnx-native'});const t1=performance.now();
 try{const r=await host.nativeOcr({moduleId:plan.id,width:im.width,height:im.height,data:im.data,options:opts.options||{}});
  if(!r.ok)throw Object.assign(new Error(r.error),{code:r.code,missing:r.missing,cancelled:r.code==='cancelled'||/Đã hủy/.test(r.error||'')});
  const v=r.value,out={moduleId:plan.id,version:plan.version,task:plan.task,meta:v.meta||null,lexicon:null,detections:v.detections,ms:v.ms,wallMs:Math.round(performance.now()-t1),loadMs:v.loadMs||0,delegate:v.delegate,topology:null,languages:['vie']};
  lastStats[plan.id]={loadMs:out.loadMs,ms:v.ms,at:Date.now(),delegate:v.delegate,w:im.width,h:im.height};
  if(opts.imageKey){cache.set(key,out);while(cache.size>CACHE_MAX)cache.delete(cache.keys().next().value)}
  return out}
 finally{nativeBusy--;off&&off()}}
function pickLangs(plan,o){const avail=plan.languages.map(l=>l.code);let want=o&&o.languages&&o.languages.length?o.languages.filter(c=>avail.includes(c)):avail.filter(c=>c==='vie'||c==='eng');if(!want.length)want=avail.slice(0,2);if(!want.length)throw new Error('Chưa có gói ngôn ngữ OCR nào được bật');return want}

function cancel(){for(const rt of Object.keys(rts))if(rts[rt].busy)kill(rt,'cancel');if(nativeBusy&&host)host.nativeCancel()}
function unloadAll(why){for(const rt of Object.keys(rts))kill(rt,why||'manual')}
function clearCache(){cache.clear()}
// workers of one runtime are reported together
function runtimeStatus(){const o={};for(const [k,r] of Object.entries(rts)){const n=k.split(':')[0],s=o[n]=o[n]||{busy:0,tasks:[]};s.busy+=r.busy;s.tasks.push(...r.loaded.keys())}return o}
function status(){return {runtimes:Object.assign(runtimeStatus(),nativeBusy?{'onnx-native':{busy:nativeBusy,tasks:['handwriting-vl']}}:{}),cache:cache.size,last:lastStats}}
// Module lifecycle: anything that changes a module releases the runtime that may hold it.
if(host)host.onEvent(ev=>{if(['disabled','uninstalled','unloading','installed','broken'].includes(ev.type)){unloadAll(ev.type);clearCache()}emit({type:'host',event:ev})});

// SHA-256 of the original file (stable key for saved scenes and the result cache).
async function imageKey(entry){if(entry.key)return entry.key;let buf;
 if(entry.file&&entry.file.arrayBuffer)buf=await entry.file.arrayBuffer();
 else{const c=document.createElement('canvas');c.width=entry.img.naturalWidth;c.height=entry.img.naturalHeight;c.getContext('2d').drawImage(entry.img,0,0);buf=c.getContext('2d').getImageData(0,0,c.width,c.height).data.buffer}
 const h=await crypto.subtle.digest('SHA-256',buf);entry.key=[...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join('');return entry.key}

window.T17VisionEngine={available:!!host,host,run,cancel,unloadAll,clearCache,status,imageKey,on:f=>{listeners.add(f);return ()=>listeners.delete(f)}};
})();
