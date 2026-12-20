/* T17 OCR document: the standard record of what OCR read on one page, and the review state the user adds.
     {schema:'t17.ocr/1', engine:{id,label,module,version,languages,lexicon,pipeline,recogniser},
      sig, at, ms, lowBelow, lines:[{id,text,raw?,changes?,bbox{x,y,w,h 0..1},conf,status,words:[{text,conf,bbox,raw?}],alt?}]}
   status: 'auto' (as read) · 'edited' (changed by the user) · 'confirmed' (checked by the user, text unchanged).
   Rules: engines are never merged automatically. A second engine's reading is attached as `alt` for the user
   to pick; re-running OCR keeps every line the user edited or confirmed (matched by position).
   UMD: window.T17OcrDoc, module.exports in Node. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.T17OcrDoc=factory()})(typeof self!=='undefined'?self:this,function(){
'use strict';
const SCHEMA='t17.ocr/1';
const ENGINES={
 tesseract:{id:'tesseract',label:'Chữ in · Tesseract',module:'t17.text-vision',lowBelow:.6},
 vietocr:{id:'vietocr',label:'Chữ viết tay tiếng Việt · VietOCR',module:'t17.handwriting-vi',lowBelow:.8}
};
const nfc=s=>String(s==null?'':s).normalize('NFC');
let seq=0;const newId=()=>'L'+Date.now().toString(36)+(seq++).toString(36);
// Engine of a document: built-in ones, or 'hw:<module id>' = another installed handwriting model (e.g. fine-tuned).
function engineOf(id,label){if(ENGINES[id])return ENGINES[id];if(/^hw:/.test(id||''))return {id,label:label||'Chữ viết tay · '+id.slice(3),module:id.slice(3),lowBelow:.8};return ENGINES.tesseract}
function fromDetections(dets,info){const e=engineOf(info.engine,info.label);
 const lines=(dets||[]).filter(d=>d&&d.text).map(d=>({id:newId(),text:nfc(d.text),raw:d.raw?nfc(d.raw):undefined,changes:d.changes&&d.changes.length?d.changes:undefined,bbox:d.bbox,conf:+(d.confidence||0),status:'auto',
  words:(d.words||[]).map(w=>({text:nfc(w.text),conf:w.conf,bbox:w.bbox,raw:w.raw?nfc(w.raw):undefined}))}));
 const doc={schema:SCHEMA,engine:{id:e.id,label:e.label,module:info.module||e.module,version:info.version||null,languages:info.languages||null,lexicon:info.lexicon||null,pipeline:info.pipeline||null,recogniser:info.recogniser||null},
  sig:info.sig||null,at:info.at||Date.now(),ms:info.ms||0,lowBelow:e.lowBelow,lines};
 return stats(doc)}
function stats(doc){const L=doc.lines;doc.words=L.reduce((a,l)=>a+(l.words&&l.words.length?l.words.length:l.text.split(/\s+/).filter(Boolean).length),0);
 doc.conf=L.length?L.reduce((a,l)=>a+l.conf,0)/L.length:0;doc.edited=L.some(l=>l.status==='edited');
 doc.review={low:L.filter(l=>isLow(doc,l)).length,confirmed:L.filter(l=>l.status==='confirmed').length,edited:L.filter(l=>l.status==='edited').length,total:L.length};return doc}
// A Tesseract reading that looks like handwriting it cannot read: low mean confidence, or most lines low.
function handwritingLikely(doc){const L=doc.lines||[];if(L.length<2)return false;const low=L.filter(l=>l.conf<.6).length;return doc.conf<.7||low>=L.length*.4}
function isLow(doc,l){return l.status==='auto'&&(l.conf<(doc.lowBelow||.6)||(l.words||[]).some(w=>w.conf<(doc.lowBelow||.6)*.75))}
function area(b){return Math.max(0,b.w)*Math.max(0,b.h)}
function iou(a,b){const x0=Math.max(a.x,b.x),y0=Math.max(a.y,b.y),x1=Math.min(a.x+a.w,b.x+b.w),y1=Math.min(a.y+a.h,b.y+b.h);const i=Math.max(0,x1-x0)*Math.max(0,y1-y0);return i?i/(area(a)+area(b)-i):0}
// Same text line on the page: boxes overlap well, or one sits inside the other's band and they overlap in x.
function match(a,b){const v=iou(a,b);if(v>=.4)return v;const yo=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y),xo=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x);
 return yo>Math.min(a.h,b.h)*.6&&xo>Math.min(a.w,b.w)*.5?.35:0}
function best(l,list,used){let k=-1,s=0;list.forEach((m,i)=>{if(used&&used.has(i))return;const v=match(l.bbox,m.bbox);if(v>s){s=v;k=i}});return k}
// Re-run: user work wins. Returns {kept, orphans} (orphans = reviewed lines no longer found, kept as they were).
function carryOver(next,prev){if(!prev||!prev.lines||prev.sig!==next.sig)return {kept:0,orphans:0};let kept=0,orphans=0;const used=new Set();
 for(const o of prev.lines){if(o.status==='auto')continue;const k=best(o,next.lines,used);
  if(k>=0){used.add(k);const n=next.lines[k];n.alt=n.text!==o.text?[{engine:next.engine.id,label:next.engine.label+' (lần đọc mới)',text:n.text,conf:n.conf}]:undefined;n.text=o.text;n.status=o.status;n.id=o.id;if(o.status==='edited')n.words=o.words;kept++}
  else{next.lines.push(Object.assign({},o,{orphan:true}));orphans++}}
 next.lines.sort((a,b)=>(a.bbox.y-b.bbox.y)||(a.bbox.x-b.bbox.x));stats(next);return {kept,orphans}}
// Attach another engine's readings for comparison (never replaces text).
function attachAlt(doc,other){let n=0;const used=new Set();
 for(const l of doc.lines){const k=best(l,other.lines,used);if(k<0)continue;used.add(k);const m=other.lines[k];
  l.alt=(l.alt||[]).filter(a=>a.engine!==other.engine.id);if(m.text!==l.text){l.alt.push({engine:other.engine.id,label:other.engine.label,text:m.text,conf:m.conf});n++}if(!l.alt.length)delete l.alt}
 doc.compared=Object.assign({},doc.compared,{[other.engine.id]:{at:other.at,version:other.engine.version}});return n}
function edit(doc,i,text){const l=doc.lines[i];if(!l)return;const t=nfc(text);if(t===l.text&&l.status!=='auto')return;
 if(t!==l.text){l.text=t;l.status='edited';const ws=t.trim().split(/\s+/);if(l.words&&l.words.length===ws.length)l.words.forEach((w,k)=>{if(w.text!==ws[k]){w.text=ws[k];w.conf=1}});else l.words=null}
 stats(doc)}
function confirm(doc,i,on){const l=doc.lines[i];if(!l)return;if(on===false){if(l.status==='confirmed')l.status='auto'}else if(l.status==='auto')l.status='confirmed';stats(doc)}
function revert(doc,i){const l=doc.lines[i];if(!l||!l.raw)return;const r=l.raw;l.raw=undefined;l.changes=undefined;edit(doc,i,r)}
function useAlt(doc,i,k){const l=doc.lines[i],a=l&&l.alt&&l.alt[k];if(!a)return;edit(doc,i,a.text)}
const reviewed=l=>l.status==='edited'||l.status==='confirmed';
function linesFor(doc,opt){return (doc&&doc.lines||[]).filter(l=>!(opt&&opt.onlyReviewed)||reviewed(l))}
function toText(doc,opt){return linesFor(doc,opt).map(l=>l.text).join('\n')}
function toJSON(doc,meta){const d=JSON.parse(JSON.stringify(doc));d.exportedAt=new Date().toISOString();if(meta)d.source=meta;return JSON.stringify(d,null,1)}
return {SCHEMA,ENGINES,engineOf,fromDetections,stats,isLow,handwritingLikely,iou,carryOver,attachAlt,edit,confirm,revert,useAlt,linesFor,toText,toJSON,reviewed};
});
