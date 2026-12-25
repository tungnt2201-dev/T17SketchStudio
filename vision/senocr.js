/* T17 SenOCR-Vi recogniser (PaddleOCR-VL-1.6 architecture fine-tuned for Vietnamese by VietAlphaLabs, Apache-2.0),
   run with onnxruntime as three graphs:
     vision    pixel_values [1,P,3,14,14] + image_grid_thw [1,3] -> image_embeds [P/4,1024]
     embedding input_ids [1,S] -> [1,S,1024]
     decoder   inputs_embeds + attention_mask + past_key_values.{0..17}.{key,value} -> logits + present.*
   The image tokens replace the <|IMAGE_PLACEHOLDER|> run of the prompt; decoding is greedy with a KV cache.
   It reads one region at a time (a line or a few lines from the line finder): on a whole page with drawings
   the model invents text, on regions it reads well. Pure JS apart from the sessions, so the same code runs in
   the ONNX Web Worker and in Node (tests, benchmark). */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.T17SenOCR=factory()})(typeof self!=='undefined'?self:this,function(){
'use strict';
const VERSION='1.0.0';
// size the image so both sides are multiples of patch*merge (28) and the pixel count stays in [min,max]
function smartResize(h,w,f,mn,mx){let hb=Math.max(f,Math.round(h/f)*f),wb=Math.max(f,Math.round(w/f)*f);
 if(hb*wb>mx){const b=Math.sqrt(h*w/mx);hb=Math.max(f,Math.floor(h/b/f)*f);wb=Math.max(f,Math.floor(w/b/f)*f)}
 else if(hb*wb<mn){const b=Math.sqrt(mn/(h*w));hb=Math.ceil(h*b/f)*f;wb=Math.ceil(w*b/f)*f}
 return [hb,wb]}
// bicubic (a = -0.5, like PIL) separable resize of one RGBA image to planar float RGB
function cubic(x){x=Math.abs(x);const a=-.5;return x<=1?((a+2)*x-(a+3))*x*x+1:x<2?(((x-5)*x+8)*x-4)*a:0}
function weights(src,dst){const sc=src/dst,sup=Math.max(1,sc)*2,out=[];
 for(let i=0;i<dst;i++){const c=(i+.5)*sc,lo=Math.max(0,Math.floor(c-sup)),hi=Math.min(src-1,Math.ceil(c+sup)),k=[],f=Math.max(1,sc);let s=0;
  for(let j=lo;j<=hi;j++){const v=cubic((j+.5-c)/f);k.push(v);s+=v}out.push({lo,k:k.map(v=>v/(s||1))})}return out}
function resizeRGB(img,W,H){const sw=img.width,sh=img.height,d=img.data,wx=weights(sw,W),wy=weights(sh,H),tmp=new Float32Array(3*sh*W),out=new Float32Array(3*W*H);
 for(let y=0;y<sh;y++)for(let x=0;x<W;x++){const {lo,k}=wx[x];let r=0,g=0,b=0;for(let j=0;j<k.length;j++){const p=(y*sw+lo+j)*4;r+=d[p]*k[j];g+=d[p+1]*k[j];b+=d[p+2]*k[j]}const q=y*W+x;tmp[q]=r;tmp[sh*W+q]=g;tmp[2*sh*W+q]=b}
 for(let c=0;c<3;c++)for(let y=0;y<H;y++){const {lo,k}=wy[y];for(let x=0;x<W;x++){let v=0;for(let j=0;j<k.length;j++)v+=tmp[c*sh*W+(lo+j)*W+x]*k[j];out[c*W*H+y*W+x]=Math.min(255,Math.max(0,Math.round(v)))}}
 return out}
// patches in raster order of the 14x14 grid: [P,3,14,14], normalised with the model's mean / std
function prepare(img,meta,opt){opt=opt||{};const p=meta.patch||14,f=p*(meta.merge||2);
 const [H,W]=smartResize(img.height,img.width,f,meta.min_pixels||112896,opt.maxPixels||meta.max_pixels||1003520);
 const rgb=resizeRGB(img,W,H),gh=H/p,gw=W/p,n=gh*gw,out=new Float32Array(n*3*p*p),mean=meta.mean||[.5,.5,.5],std=meta.std||[.5,.5,.5];
 for(let gy=0;gy<gh;gy++)for(let gx=0;gx<gw;gx++){const base=(gy*gw+gx)*3*p*p;
  for(let c=0;c<3;c++)for(let y=0;y<p;y++)for(let x=0;x<p;x++)out[base+c*p*p+y*p+x]=(rgb[c*W*H+(gy*p+y)*W+gx*p+x]/255-mean[c])/std[c]}
 return {data:out,patches:n,gh,gw,width:W,height:H}}
// token ids -> text: "▁" is a space, <0xXX> pieces are UTF-8 bytes, special tokens are dropped
function detok(ids,meta){const sp=meta._special||(meta._special=new Set(meta.special||[])),P=meta.pieces,td=new TextDecoder();let out='',bytes=[];
 const flush=()=>{if(bytes.length){out+=td.decode(Uint8Array.from(bytes));bytes=[]}};
 for(const id of ids){if(sp.has(id))continue;const s=P[id]||'';const m=/^<0x([0-9A-Fa-f]{2})>$/.exec(s);if(m){bytes.push(parseInt(m[1],16));continue}flush();out+=s.replace(/\u2581/g,' ')}
 flush();return out}
// sess: {vision(pixel Float32Array, patches, gh, gw) -> {data Float32Array [n*hidden], n},
//        embed(ids int[]) -> Float32Array [ids.length*hidden],
//        step(embeds Float32Array, len, totalLen, past|null) -> {logits Float32Array (last row), past}, release(past)}
async function recognize(img,sess,meta,opt){opt=opt||{};const t0=Date.now(),pr=prepare(img,meta,opt),hid=meta.hidden||1024;
 const iv=await sess.vision(pr.data,pr.patches,pr.gh,pr.gw),n=iv.n;
 const ids=meta.pre.concat(new Array(n).fill(meta.image_token),meta.post),e=await sess.embed(ids);
 e.set(iv.data.subarray(0,n*hid),meta.pre.length*hid);
 const maxT=opt.maxTokens||160,out=[],probs=[];let past=null,x=e,len=ids.length,T=ids.length;
 for(let s=0;s<maxT;s++){if(opt.cancelled&&opt.cancelled())break;
  const r=await sess.step(x,len,T,past);if(past&&sess.release)sess.release(past);past=r.past;
  const L=r.logits;let bi=0,bv=-Infinity;for(let i=0;i<L.length;i++)if(L[i]>bv){bv=L[i];bi=i}
  let z=0;for(let i=0;i<L.length;i++)z+=Math.exp(L[i]-bv);const pb=1/z;
  if(bi===meta.eos)break;out.push(bi);probs.push(pb);
  // runaway repetition: the same 12-token tail three times
  const k=12;if(out.length>=3*k&&out.slice(-k).join()===out.slice(-2*k,-k).join()&&out.slice(-k).join()===out.slice(-3*k,-2*k).join()){out.length-=2*k;probs.length-=2*k;break}
  x=await sess.embed([bi]);len=1;T++}
 if(past&&sess.release)sess.release(past);
 const text=detok(out,meta).replace(/\\\(|\\\)/g,'').replace(/[ \t]+/g,' ');
 return {text,ids:out,probs,conf:probs.length?probs.reduce((a,b)=>a+b,0)/probs.length:0,tokens:n,ms:Date.now()-t0}}
// Recogniser interface of ocr-pipeline.js: one call per region. Several output lines share the region,
// split evenly in height; word boxes spread along the line by character position.
function engine(sess,meta,opt){return {name:'senocr',async recognize(img){const r=await recognize(img,sess,meta,opt);
 const L=r.text.split('\n').map(s=>s.trim()).filter(Boolean);if(!L.length)return {lines:[]};
 // per-line confidence from the token probabilities of that line (tokens are counted by text share)
 const W=img.width,H=img.height,tot=L.reduce((a,s)=>a+s.length,0);let k0=0;
 return {lines:L.map((s,li)=>{const y0=H*li/L.length,y1=H*(li+1)/L.length,nk=Math.max(1,Math.round(r.probs.length*s.length/tot)),ps=r.probs.slice(k0,k0+nk);k0+=nk;
  const conf=ps.length?ps.reduce((a,b)=>a+b,0)/ps.length:r.conf;let x=0;const words=[];
  for(const w of s.split(' ')){if(!w){x++;continue}const a=x/s.length*W,b=(x+w.length)/s.length*W;words.push({text:w,conf,bbox:{x0:a,y0,x1:b,y1}});x+=w.length+1}
  return {text:s,conf,bbox:{x0:0,y0,x1:W,y1},words}})}}}}
// onnxruntime adapter (onnxruntime-web in the worker, the same package in Node)
function sessions(ort,V,E,D,meta){const hid=meta.hidden||1024,Ls=meta.layers||18,kh=meta.kv_heads||2,hd=meta.head_dim||128;
 const emptyPast=()=>{const p={};for(let i=0;i<Ls;i++){p['past_key_values.'+i+'.key']=new ort.Tensor('float32',new Float32Array(0),[1,kh,0,hd]);p['past_key_values.'+i+'.value']=new ort.Tensor('float32',new Float32Array(0),[1,kh,0,hd])}return p};
 return {
  async vision(data,n,gh,gw){const r=await V.run({pixel_values:new ort.Tensor('float32',data,[1,n,3,14,14]),image_grid_thw:new ort.Tensor('int64',BigInt64Array.from([1,gh,gw],BigInt),[1,3])});const o=r[V.outputNames[0]];const d=o.data.slice();o.dispose&&o.dispose();return {data:d,n:o.dims[0]}},
  async embed(ids){const r=await E.run({input_ids:new ort.Tensor('int64',BigInt64Array.from(ids,BigInt),[1,ids.length])});const o=r[E.outputNames[0]];const d=o.data.slice();o.dispose&&o.dispose();return d},
  async step(x,len,T,past){const feeds=Object.assign({inputs_embeds:new ort.Tensor('float32',x,[1,len,hid]),attention_mask:new ort.Tensor('int64',new BigInt64Array(T).fill(1n),[1,T])},past||emptyPast());
   const r=await D.run(feeds),lg=r.logits,V0=lg.dims[2],logits=lg.data.slice((len-1)*V0,len*V0);lg.dispose&&lg.dispose();
   const np={};for(let i=0;i<Ls;i++){np['past_key_values.'+i+'.key']=r['present.'+i+'.key'];np['past_key_values.'+i+'.value']=r['present.'+i+'.value']}
   return {logits,past:np}},
  release(p){for(const k in p)p[k].dispose&&p[k].dispose()}}}
return {VERSION,smartResize,prepare,detok,recognize,engine,sessions};
});
