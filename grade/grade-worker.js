/* T17 Photo Grade — worker. Keeps grading off the UI thread; holds a few photos by key with their
   analysis caches, so a slider only recomputes what changed. */
'use strict';
importScripts('grade-core.js','grade-looks.js');
const store=new Map(),MAX=3;
self.onmessage=e=>{
 const m=e.data;
 if(m.type==='ping'){self.postMessage({type:'pong',job:m.job});return}
 if(m.type==='drop'){for(const k of [...store.keys()])if(k.startsWith(m.key))store.delete(k);return}
 if(m.type==='cube'){self.T17Grade.addCube(m.id,m.name,m.size,m.data);return}
 try{
  if(m.buffer){store.delete(m.key);store.set(m.key,{img:{width:m.width,height:m.height,data:new Uint8ClampedArray(m.buffer)},cache:self.T17Grade.createCache()});while(store.size>MAX)store.delete(store.keys().next().value)}
  const en=store.get(m.key);if(!en){self.postMessage({type:'need',job:m.job});return}
  store.delete(m.key);store.set(m.key,en);
  const t=Date.now(),r=self.T17Grade.render(en.img,m.doc,{cache:m.once?null:en.cache,lutSize:m.lutSize});if(m.once)store.delete(m.key);
  self.postMessage({type:'done',job:m.job,width:r.width,height:r.height,buffer:r.data.buffer,ms:Date.now()-t},[r.data.buffer]);
 }catch(err){self.postMessage({type:'error',job:m.job,error:String(err&&err.message||err)})}
};
