/* T17 Smart Scan — worker: keeps page processing off the UI thread. Holds a few source photos by key
   (plus per-resolution stage caches), so moving a slider only recomputes the stages that changed. */
'use strict';
importScripts('scan-core.js');
const S=self.T17Scan,store=new Map(),MAX=4;
function touch(k){const e=store.get(k);if(e){store.delete(k);store.set(k,e)}return e}
self.onmessage=ev=>{const m=ev.data;
 if(m.type==='ping'){self.postMessage({type:'pong',job:m.job,version:S.VERSION});return}
 if(m.type==='drop'){store.delete(m.key);return}
 try{
  if(m.buffer){store.delete(m.key);store.set(m.key,{img:{width:m.width,height:m.height,data:new Uint8ClampedArray(m.buffer)},caches:{}});while(store.size>MAX)store.delete(store.keys().next().value)}
  const e=touch(m.key);if(!e){self.postMessage({type:'need',job:m.job});return}
  if(m.type==='detect'){const t=Date.now(),d=S.detectPage(e.img);self.postMessage({type:'done',job:m.job,detected:d,ms:Date.now()-t});return}
  if(m.type==='process'){const c=e.caches[m.limit]||(e.caches[m.limit]={});const r=S.processPage(e.img,m.scanJob,{limit:m.limit,cache:m.noCache?null:c});
   const out={type:'done',job:m.job,width:r.image.width,height:r.image.height,buffer:r.image.data.buffer,meta:r.meta},tr=[r.image.data.buffer];
   if(m.before){const b=S.geometryOnly(e.img,Object.assign({},m.scanJob,{quad:r.meta.quad,skew:r.meta.skew}),{limit:m.limit});out.before={width:b.width,height:b.height,buffer:b.data.buffer};tr.push(b.data.buffer)}
   self.postMessage(out,tr);return}
  throw new Error('unknown message '+m.type);
 }catch(err){self.postMessage({type:'error',job:m.job,error:String(err&&err.message||err)})}
};
