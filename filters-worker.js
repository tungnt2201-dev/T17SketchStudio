/* T17 Sketch Studio — render worker. Keeps filtering off the UI thread.
   Holds a few source images (by key) with their analysis caches, so moving a slider
   only recomputes what changed. */
'use strict';
importScripts('filters/core.js','filters/tone-engine.js','filters/edge-engine.js','filters/stroke-engine.js',
  'filters/texture-engine.js','filters/composite-engine.js','filters/scene.js',
  'filters/medium-graphite.js','filters/medium-ink.js','filters/medium-wash.js','filters/medium-loose.js','filters/medium-creative.js',
  'vision/raster-mask.js','atelier/policy.js','atelier/region-map.js','atelier/brush.js','atelier/artists.js','atelier/artists-east.js','atelier/fusion.js','filters-v2.js');
const store=new Map(),MAX=3;
self.onmessage=e=>{
  const m=e.data;
  if(m.type==='ping'){self.postMessage({type:'pong',job:m.job,version:self.T17Filters.version});return}
  if(m.type==='drop'){store.delete(m.key);return}
  try{
    if(m.buffer){store.delete(m.key);store.set(m.key,{img:{width:m.width,height:m.height,data:new Uint8ClampedArray(m.buffer)},cache:self.T17Filters.createCache()});
      while(store.size>MAX)store.delete(store.keys().next().value)}
    const entry=store.get(m.key);
    if(!entry){self.postMessage({type:'need',job:m.job});return}
    store.delete(m.key);store.set(m.key,entry); // LRU touch
    const t=Date.now(),res=self.T17Filters.renderImageData(entry.img,m.style,m.cfg,{cache:entry.cache});
    self.postMessage({type:'done',job:m.job,width:res.width,height:res.height,buffer:res.data.buffer,ms:Date.now()-t},[res.data.buffer]);
  }catch(err){self.postMessage({type:'error',job:m.job,error:String(err&&err.message||err)})}
};
