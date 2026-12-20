/* T17 Handwriting OCR — VietOCR line recogniser (pure JS part; the network runs in onnxruntime-web).
   Model: VietOCR vgg_transformer (pbcquoc/vietocr, Apache-2.0), exported by scripts/vietocr/ to two ONNX graphs:
     encoder  img [1,3,32,W] (RGB 0..1)          -> memory [T,1,256]
     decoder  tgt [n,1] int64 + memory            -> probabilities of the next token [1,vocab]
   Greedy decoding, one call per token. Input lines come from vision/ocr-prep.js (one clean image per line).
   A line wider than the model's 512 px window is cut at blank columns into pieces and the texts joined, so
   long handwritten lines are not squeezed.
   The session object is injected:  sess.encode(Float32Array, W) -> memory,  sess.step(int[] seq, memory) -> Float32Array
   so the same code runs in the Web Worker (onnxruntime-web) and in Node tests (fake sessions).
   UMD: self.T17VietOCR in workers, module.exports in Node. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.T17VietOCR=factory()})(typeof self!=='undefined'?self:this,function(){
'use strict';
const VERSION='1.0.0';
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
// Grey value of an RGBA (or grey {gray}) image.
function grayAt(img){const n=img.width*img.height,g=new Float32Array(n),d=img.data;for(let i=0,j=0;i<n;i++,j+=4)g[i]=(d[j]*.299+d[j+1]*.587+d[j+2]*.114);return g}
// Area-average resample of a grey region [x0,x1) to W x H (exact box filter when shrinking, bilinear when growing).
function resample(g,w,h,x0,x1,W,H){const out=new Float32Array(W*H),sw=x1-x0,sx=sw/W,sy=h/H;
 if(sx<1||sy<1){for(let y=0;y<H;y++){const fy=clamp((y+.5)*sy-.5,0,h-1),ya=Math.floor(fy),yb=Math.min(h-1,ya+1),ty=fy-ya;
   for(let x=0;x<W;x++){const fx=clamp((x+.5)*sx-.5,0,sw-1),xa=Math.floor(fx),xb=Math.min(sw-1,xa+1),tx=fx-xa;
    out[y*W+x]=(g[ya*w+x0+xa]*(1-tx)+g[ya*w+x0+xb]*tx)*(1-ty)+(g[yb*w+x0+xa]*(1-tx)+g[yb*w+x0+xb]*tx)*ty}}return out}
 for(let y=0;y<H;y++){const ya=y*sy,yb=ya+sy;for(let x=0;x<W;x++){const xa=x*sx,xb=xa+sx;let s=0,a=0;
   for(let yy=Math.floor(ya);yy<Math.ceil(yb);yy++){const wy=Math.min(yb,yy+1)-Math.max(ya,yy);if(wy<=0)continue;
    for(let xx=Math.floor(xa);xx<Math.ceil(xb);xx++){const wx=Math.min(xb,xx+1)-Math.max(xa,xx);if(wx<=0)continue;const k=wx*wy;s+=g[yy*w+x0+Math.min(xx,sw-1)]*k;a+=k}}
   out[y*W+x]=a?s/a:255}}return out}
// Model input width for a source piece (VietOCR's own rule: keep aspect, round up to 10, clamp to [min_w,max_w]).
function inputWidth(sw,h,v){const H=v.height||32;let W=Math.ceil(Math.round(H*sw/h)/10)*10;return clamp(W,v.min_w||32,v.max_w||512)}
// Cut points for a line too wide for the model: blank (ink-free) columns closest to evenly spaced targets.
// Cuts a line into pieces the model can take (<= max_w after scaling), at blank columns. Blank margins at both
// ends are dropped first, and a piece with almost no ink is skipped: on an empty strip the decoder invents
// words ("Contraction", names) instead of reading nothing.
function pieces(g,w,h,v){const H=v.height||32,maxSrc=Math.floor((v.max_w||512)*h/H*.96);
 const ink=new Float32Array(w);for(let x=0;x<w;x++){let s=0;for(let y=0;y<h;y++)s+=255-g[y*w+x];ink[x]=s}
 const blank=x=>ink[x]<h*6;let L=0,R=w;while(L<w&&blank(L))L++;while(R>L&&blank(R-1))R--;if(R<=L)return [];
 const pad=Math.round(h*.25);L=Math.max(0,L-pad);R=Math.min(w,R+pad);if(R-L<=maxSrc)return [[L,R]];
 const out=[];let a=L;
 while(R-a>maxSrc){const want=a+Math.min(maxSrc,Math.ceil((R-a)/Math.ceil((R-a)/maxSrc)));let best=-1,bd=1e9;
  for(let x=a+Math.floor(maxSrc*.35);x<Math.min(R,a+maxSrc);x++){if(!blank(x))continue;const d=Math.abs(x-want)-(blank(x-1)&&blank(x+1)?h*.2:0);if(d<bd){bd=d;best=x}}
  if(best<0){let mi=1e18;for(let x=a+Math.floor(maxSrc*.5);x<Math.min(R,a+maxSrc);x++)if(ink[x]<mi){mi=ink[x];best=x}} // no blank column: least ink
  out.push([a,best]);a=best}
 out.push([a,R]);
 return out.filter(([a,b])=>{let n=0;for(let x=a;x<b;x++)if(!blank(x))n++;return n>=Math.max(2,h*.15)})}
function tensorOf(g,w,h,x0,x1,v){const H=v.height||32,W=inputWidth(x1-x0,h,v),r=resample(g,w,h,x0,x1,W,H),n=W*H,t=new Float32Array(3*n);
 for(let i=0;i<n;i++){const p=r[i]/255;t[i]=p;t[n+i]=p;t[2*n+i]=p}return {data:t,width:W}}
async function decode(sess,mem,v){const off=v.offset==null?4:v.offset,eos=v.eos==null?2:v.eos,max=v.max_steps||128,seq=[v.sos==null?1:v.sos],chars=[],probs=[];
 for(let s=0;s<max;s++){const p=await sess.step(seq,mem);let k=0,b=-1;for(let i=0;i<p.length;i++)if(p[i]>b){b=p[i];k=i}
  if(k===eos)break;seq.push(k);if(k>=off){chars.push(v.chars[k-off]||'');probs.push(b)}
  // runaway repetition guard: the same 4-gram three times in a row
  const L=chars.length;if(L>=12){const t=chars.slice(L-4).join('');if(chars.slice(L-8,L-4).join('')===t&&chars.slice(L-12,L-8).join('')===t){chars.length-=8;probs.length-=8;break}}}
 return {chars,probs}}
// Recognises one line image -> {text, conf, chars:[{c,p,x}]} (x = 0..1 position of the character along the line).
async function recognizeLine(img,sess,v,opt){const w=img.width,h=img.height,g=grayAt(img),parts=pieces(g,w,h,v),all=[];
 for(const [x0,x1] of parts){if(opt&&opt.cancelled&&opt.cancelled())break;const t=tensorOf(g,w,h,x0,x1,v),mem=await sess.encode(t.data,t.width),r=await decode(sess,mem,v);
  if(sess.release)sess.release(mem);
  if(all.length&&r.chars.length&&all[all.length-1].c!==' '&&r.chars[0]!==' ')all.push({c:' ',p:1,x:x0/w});
  r.chars.forEach((c,i)=>all.push({c,p:r.probs[i],x:(x0+(x1-x0)*(i+.5)/Math.max(1,r.chars.length))/w}))}
 const text=all.map(a=>a.c).join('').replace(/\s+/g,' ').trim(),ps=all.filter(a=>a.c!==' ').map(a=>a.p);
 return {text,conf:ps.length?ps.reduce((a,b)=>a+b,0)/ps.length:0,chars:all,pieces:parts.length}}
// Word boxes: VietOCR gives no geometry, so a word spans the positions of its characters along the line.
function wordsOf(r,w,h){const out=[];let cur=null;
 for(const a of r.chars){if(a.c===' '){if(cur){out.push(cur);cur=null}continue}
  if(!cur)cur={text:'',ps:[],x0:a.x,x1:a.x};cur.text+=a.c;cur.ps.push(a.p);cur.x1=a.x}
 if(cur)out.push(cur);
 return out.map((o,i)=>{const half=.5/Math.max(1,r.chars.length);const x0=Math.max(0,o.x0-half)*w,x1=Math.min(1,o.x1+half)*w;
  return {text:o.text,conf:o.ps.reduce((a,b)=>a+b,0)/o.ps.length,min:Math.min(...o.ps),bbox:{x0,y0:0,x1,y1:h}}})}
// Engine adapter for T17OcrPipeline.recognizePage().
function engine(sess,v,opt){return {name:'vietocr',
 async recognize(img){const r=await recognizeLine(img,sess,v,opt);if(!r.text)return {lines:[]};
  return {lines:[{text:r.text,conf:r.conf,bbox:{x0:0,y0:0,x1:img.width,y1:img.height},words:wordsOf(r,img.width,img.height)}]}}}}
return {VERSION,recognizeLine,engine,pieces,inputWidth,resample,tensorOf,decode,wordsOf};
});
