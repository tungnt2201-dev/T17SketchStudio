/* T17 Sketch Focus — render worker. Runs the region-layer compositor (Sketch Focus styles,
   Studio filters per layer, transitions, paper) off the UI thread, so the window keeps
   answering clicks while a picture is being drawn.
   Messages: {type:'source',key,width,height,buffer} -> stores a picture
             {type:'render',job,key,doc,settings,over,crop} -> {type:'done',job,width,height,buffer,ms,pending}
             {type:'drop',key} | {type:'ping'} */
'use strict';
importScripts('filters/core.js','filters/tone-engine.js','filters/edge-engine.js','filters/stroke-engine.js',
  'filters/texture-engine.js','filters/composite-engine.js','filters/scene.js',
  'filters/medium-graphite.js','filters/medium-ink.js','filters/medium-wash.js','filters/medium-loose.js','filters/medium-creative.js',
  'vision/raster-mask.js','atelier/policy.js','atelier/region-map.js','atelier/brush.js','atelier/artists.js','atelier/artists-east.js','atelier/fusion.js','filters-v2.js',
  'focus-mask.js','focus-render.js','focus-layers.js');
const FL=self.T17FocusLayers;FL.studio=self.T17Filters;
const store=new Map(),MAX=2;
self.onmessage=e=>{
  const m=e.data;
  if(m.type==='ping'){self.postMessage({type:'pong',job:m.job});return}
  if(m.type==='drop'){store.delete(m.key);return}
  if(m.type==='source'){store.delete(m.key);store.set(m.key,{img:{width:m.width,height:m.height,data:new Uint8ClampedArray(m.buffer)},comp:null,crop:null});
    while(store.size>MAX)store.delete(store.keys().next().value);return}
  if(m.type!=='render')return;
  try{
    const en=store.get(m.key);if(!en){self.postMessage({type:'need',job:m.job});return}
    store.delete(m.key);store.set(m.key,en);
    const crop=!!m.crop;if(!en.comp||en.crop!==crop){en.comp=FL.createCompositor({crop});en.crop=crop}
    const t=Date.now(),r=en.comp.render(en.img,m.doc,m.settings,m.over||undefined),img=r.image;
    self.postMessage({type:'done',job:m.job,width:img.width,height:img.height,buffer:img.data.buffer,ms:Date.now()-t,pending:r.pending||0},[img.data.buffer]);
  }catch(err){self.postMessage({type:'error',job:m.job,error:String(err&&err.message||err)})}
};
