/* T17 Semantic Vision — ONNX worker (onnxruntime-web, WebAssembly SIMD on the CPU).
   Task 'handwriting': page -> line finder (ocr-prep.js) -> VietOCR per line (vietocr.js) -> Vietnamese clean-up
   (vi-text.js), all inside this worker so the window never blocks. Runtime and model files come only from
   t17m:// (installed, enabled, hash-verified modules); app scripts come from the app itself. */
(function(){ // own scope: scripts loaded with importScripts share the global lexical scope
'use strict';
importScripts('ocr-prep.js','vi-text.js','ocr-pipeline.js','vietocr.js');
let ort=null,threads=1;const models={};let lexUrl=null;
const post=m=>self.postMessage(m);
function initRuntime(f){if(ort)return;delete self.module;delete self.exports;importScripts(f['ort.wasm.min.js']);ort=self.ort;if(!ort)throw new Error('Không nạp được ONNX Runtime');
 // threads need SharedArrayBuffer (cross-origin isolation); otherwise one thread
 const mt=typeof SharedArrayBuffer!=='undefined'&&!self.T17_ONNX_SINGLE;threads=mt?Math.max(1,Math.min(4,(navigator.hardwareConcurrency||2)-1)):1;
 ort.env.wasm.numThreads=threads;ort.env.wasm.proxy=false;ort.env.logLevel='error';
 ort.env.wasm.wasmPaths={mjs:f['ort-wasm-simd-threaded.mjs'],wasm:f['ort-wasm-simd-threaded.wasm']}}
async function bytes(u){const r=await fetch(u);if(!r.ok)throw new Error('Không đọc được '+u+' ('+r.status+')');return new Uint8Array(await r.arrayBuffer())}
async function load(m){const key=m.moduleId+'@'+m.version;if(models[m.task]&&models[m.task].key===key)return false;
 if(models[m.task]){await models[m.task].close();delete models[m.task]}
 const f=m.files,so={executionProviders:['wasm'],graphOptimizationLevel:'all'};
 const vocab=JSON.parse(new TextDecoder().decode(await bytes(f.vocab)));
 const E=await ort.InferenceSession.create(await bytes(f.encoder),so),D=await ort.InferenceSession.create(await bytes(f.decoder),so);
 const sess={async encode(data,W){const r=await E.run({img:new ort.Tensor('float32',data,[1,3,vocab.height||32,W])});return r[E.outputNames[0]]},
  async step(seq,mem){const r=await D.run({tgt:new ort.Tensor('int64',BigInt64Array.from(seq,BigInt),[seq.length,1]),memory:mem});const o=r[D.outputNames[0]];const d=o.data;o.dispose&&o.dispose();return d},
  release(t){t&&t.dispose&&t.dispose()}};
 models[m.task]={key,sess,vocab,close:async()=>{await E.release();await D.release()}};return true}
async function lexicon(u){if(!u||u===lexUrl)return;const t=new TextDecoder().decode(await bytes(u));T17ViText.setLexicon(t.split(/\r?\n/));lexUrl=u}
async function run(m){const md=models[m.task];if(!md)throw new Error('Model chưa được nạp');const o=m.options||{},bmp=m.bitmap;
 const c=new OffscreenCanvas(bmp.width,bmp.height),x=c.getContext('2d',{willReadFrequently:true});x.drawImage(bmp,0,0);bmp.close&&bmp.close();
 const im=x.getImageData(0,0,c.width,c.height);if(o.lexicon)await lexicon(o.lexicon);else if(lexUrl){T17ViText.setLexicon([]);lexUrl=null}
 const eng=T17VietOCR.engine(md.sess,md.vocab);
 const r=await T17OcrPipeline.recognizePage({width:im.width,height:im.height,data:im.data},eng,{layout:'lines',target:40,languages:['vie'],correct:o.correct!==false,minConfidence:o.minConfidence==null?.05:o.minConfidence,minLineConf:o.minLineConf==null?.4:o.minLineConf,
  onLine:(i,n)=>post({type:'progress',job:m.job,done:i,total:n})});
 return {detections:r.detections,meta:{lines:r.lines,layout:r.layout,size:r.size,threads,engine:'vietocr',pipeline:T17OcrPipeline.VERSION,recogniser:T17VietOCR.VERSION}}}
self.onmessage=async ev=>{const m=ev.data;try{
 if(m.type==='init'){initRuntime(m.files);post({type:'ok',job:m.job});return}
 if(m.type==='load'){const t0=performance.now(),fresh=await load(m);post({type:'ok',job:m.job,ms:Math.round(performance.now()-t0),cached:!fresh,delegate:'CPU (WASM SIMD, '+threads+' luồng)'});return}
 if(m.type==='run'){const t0=performance.now(),r=await run(m);post({type:'ok',job:m.job,detections:r.detections,meta:r.meta,ms:Math.round(performance.now()-t0),delegate:'CPU (WASM SIMD, '+threads+' luồng)'});return}
 if(m.type==='unload'){for(const k of Object.keys(models)){await models[k].close();delete models[k]}post({type:'ok',job:m.job});return}
 throw new Error('Unknown message '+m.type);
}catch(e){post({type:'error',job:m.job,error:String(e&&e.message||e)})}};
})();
