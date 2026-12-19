/* T17 Semantic Vision — OCR worker (Tesseract LSTM, Vietnamese + English + digits).
   Runtime and language data are read only from t17m:// (verified, installed, enabled modules).
   Nothing is cached in IndexedDB (cacheMethod 'none'), so uninstalling really frees the disk. */
(function(){ // own scope: runtime scripts loaded with importScripts share the global lexical scope
'use strict';
let T=null,files=null,tw=null,twKey='',Vi=null,lexUrl=null;
// Vietnamese clean-up (vi-text.js, app code): only tokens that are not valid Vietnamese syllables are changed,
// the raw text is kept next to the corrected one so the UI can show and undo it.
async function cleanup(out,opt){if(!Vi){importScripts('vi-text.js');Vi=self.T17ViText}
 if(opt.lexicon&&opt.lexicon!==lexUrl){const r=await fetch(opt.lexicon);if(r.ok){Vi.setLexicon((await r.text()).split(/\r?\n/));lexUrl=opt.lexicon}}else if(!opt.lexicon&&lexUrl){Vi.setLexicon([]);lexUrl=null}
 for(const d of out){if(!d.text)continue;const raw=Vi.nfc(d.text),r=Vi.correctLine(raw);d.text=r.text;if(r.text!==raw){d.raw=raw;d.changes=r.changes;const t=r.text.split(' ');if(t.length===d.words.length)d.words.forEach((w,i)=>{if(w.text!==t[i]){w.raw=w.text;w.text=t[i];w.corrected=true}})}}
 return out}
const post=m=>self.postMessage(m);
function initRuntime(f){if(T)return;files=f;delete self.module;delete self.exports;importScripts(f['tesseract.min.js']);T=self.Tesseract;if(!T)throw new Error('Không nạp được Tesseract runtime')}
async function ensure(langs){
 const key=langs.join('+');if(tw&&twKey===key)return false;if(tw){await tw.terminate();tw=null}
 tw=await T.createWorker(langs,1,{workerPath:files['worker.min.js'],corePath:files['tesseract-core-simd-lstm.wasm.js'],langPath:'t17m://lang',gzip:false,cacheMethod:'none',logger:()=>{}});
 twKey=key;return true;
}
const MODES={
 all:{psm:'3',wl:''},numbers:{psm:'11',wl:'0123456789.,:/-+%°×xX₫đ$€ '},alnum:{psm:'11',wl:''},regions:{psm:'11',wl:''}
};
function keepWord(mode,t){
 if(!t||!/[\p{L}\p{N}]/u.test(t))return false;
 if(mode==='numbers')return /\d/.test(t);
 if(mode==='alnum')return /\d/.test(t)&&/\p{L}/u.test(t)||/^[A-Z0-9][A-Z0-9\-_.\/]{2,}$/.test(t);
 return true;
}
async function recognize(bmp,opt){
 const mode=MODES[opt.mode]?opt.mode:'all',W=bmp.width,H=bmp.height;
 const s=Math.max(W,H)<700?Math.min(2,1000/Math.max(W,H)):Math.min(1,3600/Math.max(W,H)); // only tiny images are upscaled; huge ones are capped
 const c=new OffscreenCanvas(Math.round(W*s),Math.round(H*s)),x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(bmp,0,0,c.width,c.height);bmp.close&&bmp.close();
 const blob=await c.convertToBlob({type:'image/png'});
 await tw.setParameters({tessedit_pageseg_mode:opt.psm||MODES[mode].psm,tessedit_char_whitelist:MODES[mode].wl,preserve_interword_spaces:'1'});
 const r=await tw.recognize(blob,{},{blocks:true,text:true});
 const minConf=opt.minConfidence==null?45:opt.minConfidence,out=[];
 const nb=b=>({x:b.x0/c.width,y:b.y0/c.height,w:(b.x1-b.x0)/c.width,h:(b.y1-b.y0)/c.height});
 for(const bl of r.data.blocks||[])for(const p of bl.paragraphs||[])for(const ln of p.lines||[]){
  const words=(ln.words||[]).filter(w=>w.confidence>=minConf&&keepWord(mode,w.text.trim())).map(w=>({text:w.text.trim(),conf:Math.round(w.confidence)/100,bbox:nb(w.bbox)}));
  if(!words.length)continue;
  const text=mode==='all'||mode==='regions'?ln.text.trim().replace(/\s+/g,' '):words.map(w=>w.text).join(' ');
  const bx=mode==='all'||mode==='regions'?nb(ln.bbox):union(words.map(w=>w.bbox));
  out.push({kind:'text',label:'text',text:mode==='regions'?null:text,words:mode==='regions'?words.map(w=>({text:'',conf:w.conf,bbox:w.bbox})):words,confidence:words.reduce((a,w)=>a+w.conf,0)/words.length,bbox:bx,maskSource:'bbox'});
 }
 if(mode==='all'&&opt.correct!==false&&/(^|\+)vie(\+|$)/.test(twKey))await cleanup(out,opt);
 return out;
}
function union(bs){let x0=1,y0=1,x1=0,y1=0;for(const b of bs){x0=Math.min(x0,b.x);y0=Math.min(y0,b.y);x1=Math.max(x1,b.x+b.w);y1=Math.max(y1,b.y+b.h)}return {x:x0,y:y0,w:x1-x0,h:y1-y0}}
self.onmessage=async ev=>{const m=ev.data;try{
 if(m.type==='init'){initRuntime(m.files);post({type:'ok',job:m.job});return}
 if(m.type==='load'){const t0=performance.now(),fresh=await ensure(m.languages);post({type:'ok',job:m.job,ms:Math.round(performance.now()-t0),cached:!fresh,delegate:'CPU (WASM SIMD)'});return}
 if(m.type==='run'){const t0=performance.now(),d=await recognize(m.bitmap,m.options||{});post({type:'ok',job:m.job,detections:d,ms:Math.round(performance.now()-t0),delegate:'CPU (WASM SIMD)'});return}
 if(m.type==='unload'){if(tw){await tw.terminate();tw=null;twKey=''}post({type:'ok',job:m.job});return}
 throw new Error('Unknown message '+m.type);
}catch(e){post({type:'error',job:m.job,error:String(e&&e.message||e)})}};
})();
