/* T17 OCR pipeline (engine-agnostic): page preparation -> line images -> recogniser -> Vietnamese clean-up.
   The recogniser is passed in, so the same code runs in the OCR Web Worker (tesseract.js + OffscreenCanvas)
   and in Node (benchmark / tests).
     engine.recognize(rgbaImage, {psm}) -> Promise<{lines:[{text,conf(0..1),bbox:{x0,y0,x1,y1} px,
                                                    words:[{text,conf,bbox}]}]}>
   layout: 'lines' (own line finder, one call per line, PSM 7; best for notes, handwriting, sketches mixed with text)
           'page'  (Tesseract page layout, PSM 3, on the normalised page; good for printed multi-column pages)
   Output detections use the same shape as before (bbox normalised 0..1), plus raw text, per-word
   confidence and the corrections made, so the UI can show and undo them. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./ocr-prep.js'),require('./vi-text.js'));else root.T17OcrPipeline=factory(root.T17OcrPrep,root.T17ViText)})(typeof self!=='undefined'?self:this,function(Prep,Vi){
'use strict';
const VERSION='1.1.0';
function keepWord(t,conf){return !!t&&(/[\p{L}\p{N}]/u.test(t)||/^[=+\-–—:\/()%.,;×#&*°<>"']{1,3}$/.test(t)&&conf>=.5)}
async function recognizePage(img,engine,opt){opt=opt||{};const t0=Date.now();
 const layout=opt.layout||'lines',minConf=opt.minConfidence==null?.2:opt.minConfidence,correct=opt.correct!==false&&opt.languages&&opt.languages.includes('vie')||opt.correct===true;
 // an image that is already one line of writing (a cropped line, an address strip): the line finder would cut it
 // into pieces, so the whole cleaned image goes to the recogniser as one line
 if(layout!=='page'&&opt.strip!==false&&img.width>=img.height*6&&img.height<=400){const N=Prep.normalise(img),W=N.w,H=N.h,d=new Uint8ClampedArray(W*H*4);
  for(let i=0;i<W*H;i++){d[i*4]=d[i*4+1]=d[i*4+2]=N.gray[i];d[i*4+3]=255}
  if(opt.onLine)opt.onLine(0,1);const r=await engine.recognize({width:W,height:H,data:d},{psm:'7'}),nb=b=>b?{x:b.x0/W,y:b.y0/H,w:(b.x1-b.x0)/W,h:(b.y1-b.y0)/H}:{x:0,y:0,w:1,h:1},out=[];
  for(const ln of r.lines){const words=ln.words.filter(w=>keepWord(w.text,w.conf)&&w.conf>=minConf).map(w=>({text:Vi.nfc(w.text),conf:w.conf,bbox:nb(w.bbox)}));if(!words.length)continue;
   const dd=finish(words,nb(ln.bbox),correct);if(dd.confidence>=(opt.minLineConf||0))out.push(dd)}
  return {detections:out,ms:Date.now()-t0,lines:1,graphics:0,size:H,layout:'strip'}}
 const seg=Prep.segment(img),W=seg.w,H=seg.h,out=[];
 const nb=(b,s,ox,oy)=>({x:(b.x0/s+ox)/W,y:(b.y0/s+oy)/H,w:(b.x1-b.x0)/s/W,h:(b.y1-b.y0)/s/H});
 if(layout==='page'||!seg.lines.length){
  const pim=Prep.pageImage(seg,{target:opt.target||30,scale:opt.scale,dropGraphics:opt.dropGraphics!==false});const r=await engine.recognize(pim,{psm:opt.psm||'3'});
  for(const ln of r.lines){const words=ln.words.filter(w=>w.conf>=minConf&&keepWord(w.text,w.conf)).map(w=>({text:Vi.nfc(w.text),conf:w.conf,bbox:nb(w.bbox,pim.scale,0,0)}));if(!words.length)continue;
   out.push(finish(words,nb(ln.bbox,pim.scale,0,0),correct))}
 }else{
  for(const [li0,line] of seg.lines.entries()){if(opt.cancelled&&opt.cancelled())break;if(opt.onLine)opt.onLine(li0,seg.lines.length);
   const li=Prep.lineImage(seg,line,{target:opt.target||34,mask:opt.mask});const lb={x:line.x0/W,y:line.y0/H,w:(line.x1-line.x0+1)/W,h:(line.y1-line.y0+1)/H};let r;
   if(line.rot){ // vertical label: read both ways, keep the more confident; word boxes = the line box
    const a=await engine.recognize(Prep.rotate90(li,-1),{psm:'7'}),b=await engine.recognize(Prep.rotate90(li,1),{psm:'7'}),cf=x=>x.lines.length?x.lines[0].conf:0;
    r=cf(a)>=cf(b)?a:b;if(cf(r)<(opt.rotMinConf==null?.6:opt.rotMinConf))continue;
    for(const ln of r.lines)for(const w of ln.words)w.bbox=null}
   else r=await engine.recognize(li,{psm:'7'});
   const words=[];for(const ln of r.lines)for(const w of ln.words)if(keepWord(w.text,w.conf)&&w.conf>=minConf)words.push({text:Vi.nfc(w.text),conf:w.conf,bbox:w.bbox&&!li.leveled?nb(w.bbox,li.scale,li.x0,li.y0):w.bbox?{x:(w.bbox.x0/li.scale+li.x0)/W,y:lb.y,w:(w.bbox.x1-w.bbox.x0)/li.scale/W,h:lb.h}:lb});
   if(!words.length)continue;
   // a whole line read with low confidence is almost always a drawing read as words (VietOCR then invents text)
   const d=finish(words,lb,correct);if(d.confidence<(opt.minLineConf||0))continue;if(line.rot)d.rot=90;out.push(d)}
 }
 return {detections:out,ms:Date.now()-t0,lines:seg.lines.length,graphics:seg.graphics,size:seg.size,layout:layout==='page'||!seg.lines.length?'page':'lines'};
}
function finish(words,bbox,correct){const raw=words.map(w=>w.text).join(' ');let text=raw,changes=[];
 if(correct){const r=Vi.correctLine(raw);text=r.text;changes=r.changes;const toks=text.split(' ');if(toks.length===words.length)words.forEach((w,i)=>{if(w.text!==toks[i]){w.raw=w.text;w.text=toks[i];w.corrected=true}})}
 const conf=words.reduce((a,w)=>a+w.conf,0)/words.length;
 return {kind:'text',label:'text',text,raw:raw!==text?raw:undefined,changes,words,confidence:conf,bbox,maskSource:'bbox'}}
return {VERSION,recognizePage};
});
