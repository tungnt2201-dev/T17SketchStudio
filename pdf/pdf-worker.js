/* T17 PDF Studio — worker: writes PDFs off the main thread, so a 100-page export never freezes the window. */
'use strict';
importScripts('vendor/pdf-lib.min.js');importScripts('vendor/fontkit.min.js');importScripts('pdf-core.js');
const L=self.PDFLib,FK=self.fontkit,C=self.T17Pdf,sources={},assets={};let fonts={},cache=null;
const cancelled=new Set();const pause=()=>new Promise(r=>setTimeout(r,0));
async function codec(src,o){
 let bmp;if(src.raw){const im=new ImageData(src.w,src.h),d=im.data;for(let i=0,j=0;i<src.w*src.h;i++,j+=src.ch){d[i*4]=src.raw[j];d[i*4+1]=src.raw[j+(src.ch>1?1:0)];d[i*4+2]=src.raw[j+(src.ch>1?2:0)];d[i*4+3]=255}bmp=await createImageBitmap(im)}
 // the numbers must stay what the PDF's own colour space expects: no colour conversion, no EXIF turn
 else bmp=await createImageBitmap(new Blob([src],{type:'image/jpeg'}),{colorSpaceConversion:'none',imageOrientation:'none'});
 const s=Math.min(1,o.maxSide/Math.max(bmp.width,bmp.height)),w=Math.max(1,Math.round(bmp.width*s)),h=Math.max(1,Math.round(bmp.height*s)),c=new OffscreenCanvas(w,h),x=c.getContext('2d');x.imageSmoothingQuality='high';x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(bmp,0,0,w,h);bmp.close();
 return {bytes:new Uint8Array(await (await c.convertToBlob({type:'image/jpeg',quality:o.q})).arrayBuffer()),w,h}}
const H={
 ping:async()=>true,
 async fonts(m){fonts=m.fonts;return true},
 async put(m){sources[m.id]=m.bytes;cache=null;return true},
 async drop(m){for(const id of m.ids)delete sources[id];cache=null;return true},
 async asset(m){assets[m.id]={bytes:m.bytes,type:m.mime};return true},
 async probe(m){return C.probe(L,m.bytes,m.password)},
 async images(m){return {bytes:await C.imagesToPdf(L,m.list,m.size)}},
 async build(m,progress){if(m.spec.keep)cache=null;else if(!cache)cache=new Map();let last=0;
  return C.build(L,FK,Object.assign(m.spec,{sources,assets,fonts,cache:m.spec.keep?null:cache,codec,onProgress:async(a,b,t)=>{if(cancelled.delete(m.job))throw Object.assign(new Error('Đã hủy'),{code:'cancelled'});if(performance.now()-last>60){last=performance.now();progress(a,b,t);await pause()}}}))},
 async endBuild(){cache=null;return true}
};
self.onmessage=async ev=>{const m=ev.data;if(m.type==='cancel'){cancelled.add(m.target);return}
 try{const r=await H[m.type](m,(a,b,t)=>self.postMessage({job:m.job,type:'progress',a,b,t}));const tr=r&&r.bytes instanceof Uint8Array?[r.bytes.buffer]:[];self.postMessage({job:m.job,type:'done',value:r},tr)}
 catch(e){self.postMessage({job:m.job,type:'error',error:String(e&&e.message||e),code:e&&e.code||null})}};
