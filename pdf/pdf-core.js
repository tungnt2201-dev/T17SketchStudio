/* T17 PDF Studio — core (no DOM): the document model, page geometry, page ranges, page numbers / watermark
   layout and the PDF writer. The writer runs in a Web Worker (pdf-worker.js) and in Node (tests) on top of
   pdf-lib; the page (pdf-ui.js) uses the same geometry and layout for its preview, so what you see is what
   is written.
   Model (plain JSON, one undo snapshot):
     doc  {v, pages:[page], num, wm, meta}
     page {id, src, i, rot, crop, flat, ann:[], ocr}      src null = blank page (w,h in points)
     ann  {id, t, x, y, w, h, rot, ang, …}                 anchor = top-left corner in PDF user space
   Annotation frames follow the paper, not the screen: rotating a page later turns its annotations with it. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.T17Pdf=factory()})(typeof self!=='undefined'?self:this,function(){
'use strict';
const A4=[595.28,841.89],PAPER={a4:A4,letter:[612,792],a3:[841.89,1190.55],a5:[419.53,595.28]};
const FONTS={arial:'Kiểu Arial (Arimo)',times:'Kiểu Times New Roman (Tinos)'};
const ASC=.93,LINE=1.2; // first baseline and line step, in font sizes: shared by the preview and the writer
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
let seq=0;const newId=p=>(p||'p')+Date.now().toString(36)+(seq++).toString(36);

function newDoc(){return {v:1,pages:[],
 num:{on:false,pos:'bc',fmt:'n',start:1,skip:0,size:11,font:'times',bold:false,color:'#000000',margin:28},
 wm:{on:false,text:'BẢN SAO',size:72,op:.16,ang:45,color:'#cc1f1f',font:'arial',bold:true},
 meta:{title:'',author:'',subject:'',keywords:''}}}
const isNum=v=>typeof v==='number'&&isFinite(v);
// Data from a project file: keep only what the model knows.
function sanitize(d){const n=newDoc();if(!d||typeof d!=='object')return n;
 for(const k of ['num','wm','meta'])for(const f in n[k])if(d[k]&&typeof d[k][f]===typeof n[k][f])n[k][f]=d[k][f];
 n.pages=(Array.isArray(d.pages)?d.pages:[]).filter(p=>p&&(p.src||isNum(p.w)&&isNum(p.h))).map(p=>({id:String(p.id||newId()),src:p.src?String(p.src):null,i:p.i|0,w:p.w,h:p.h,rot:((p.rot|0)%360+360)%360,
  crop:Array.isArray(p.crop)&&p.crop.length===4&&p.crop.every(isNum)?p.crop:null,flat:!!p.flat,ocr:p.ocr?String(p.ocr):null,
  ann:(Array.isArray(p.ann)?p.ann:[]).filter(a=>a&&typeof a.t==='string'&&['x','y','w','h'].every(k=>isNum(a[k])))}));return n}

/* ---------------- geometry ---------------- */
// info: {view:[x0,y0,x1,y1], rotate} of the source page. box = visible area in user space, rot = clockwise turn on screen.
function geom(info,pg){const v=pg.src?info.view:[0,0,pg.w,pg.h],b=pg.crop||v,rot=(((pg.src?info.rotate||0:0)+(pg.rot||0))%360+360)%360,w=b[2]-b[0],h=b[3]-b[1];
 return {box:b,rot,W:rot%180?h:w,H:rot%180?w:h}}
function toUser(g,dx,dy){const [x0,y0,x1,y1]=g.box;return g.rot===90?[x0+dy,y0+dx]:g.rot===180?[x1-dx,y0+dy]:g.rot===270?[x1-dy,y1-dx]:[x0+dx,y1-dy]}
function toDisp(g,x,y){const [x0,y0,x1,y1]=g.box;return g.rot===90?[y-y0,x-x0]:g.rot===180?[x1-x,y-y0]:g.rot===270?[y1-y,x1-x]:[x-x0,y1-y]}
// Unit vectors (user space) of an annotation's own right / down directions.
function frame(a){const t=((a.rot||0)+(a.ang||0))*Math.PI/180,c=Math.cos(t),s=Math.sin(t),z=v=>Math.abs(v)<1e-9?0:v;return {rx:z(c),ry:z(s),dx:z(s),dy:z(-c)}}
function local(a,u,v){const f=frame(a);return [a.x+u*f.rx+v*f.dx,a.y+u*f.ry+v*f.dy]}
function toLocal(a,x,y){const f=frame(a),ex=x-a.x,ey=y-a.y;return [ex*f.rx+ey*f.ry,ex*f.dx+ey*f.dy]}
function corners(a){return [local(a,0,0),local(a,a.w,0),local(a,a.w,a.h),local(a,0,a.h)]}
function bounds(a){const c=corners(a),x=c.map(p=>p[0]),y=c.map(p=>p[1]);return [Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)]}
// Turn around the centre (ang is anticlockwise, degrees).
function setAngle(a,ang){const c=local(a,a.w/2,a.h/2);a.ang=ang;const f=frame(a);a.x=c[0]-a.w/2*f.rx-a.h/2*f.dx;a.y=c[1]-a.w/2*f.ry-a.h/2*f.dy}
// A new annotation from a rectangle on screen (points, origin top-left).
function annAt(g,x,y,w,h,o){const p=toUser(g,x,y);return Object.assign({id:newId('a'),x:p[0],y:p[1],w,h,rot:g.rot,ang:0},o)}
function hit(a,x,y,pad){const p=toLocal(a,x,y);pad=pad||0;return p[0]>=-pad&&p[1]>=-pad&&p[0]<=a.w+pad&&p[1]<=a.h+pad}

/* ---------------- lists and ranges ---------------- */
const natural=(()=>{const c=new Intl.Collator('vi',{numeric:true,sensitivity:'base'});return (a,b)=>c.compare(a,b)})();
// "1-3, 5, 8-" -> [0,1,2,4,7,…]; ";" separates groups. Throws on anything outside the document.
function parseRanges(str,n){const groups=[];for(const part of String(str||'').split(/[;\n]+/)){if(!part.trim())continue;const g=[];
  for(const t of part.split(',')){const s=t.trim();if(!s)continue;const m=/^(\d+)?\s*(-|–|đến)?\s*(\d+)?$/.exec(s);if(!m||(!m[1]&&!m[3]))throw new Error('Không hiểu khoảng trang "'+s+'". Ví dụ đúng: 1-3, 5, 8-10');
   const a=m[1]?+m[1]:1,b=m[2]?(m[3]?+m[3]:n):+m[1];if(a<1||b<1||a>n||b>n)throw new Error('Khoảng "'+s+'" nằm ngoài tài liệu ('+n+' trang)');
   if(a<=b)for(let i=a;i<=b;i++)g.push(i-1);else for(let i=a;i>=b;i--)g.push(i-1)}
  if(g.length)groups.push(g)}return groups}
function formatRanges(idx){const s=[...new Set(idx)].sort((a,b)=>a-b),out=[];for(let i=0;i<s.length;){let j=i;while(j+1<s.length&&s[j+1]===s[j]+1)j++;out.push(j===i?String(s[i]+1):(s[i]+1)+'-'+(s[j]+1));i=j+1}return out.join(', ')}
function chunk(n,size){const out=[];size=Math.max(1,size|0);for(let i=0;i<n;i+=size)out.push(Array.from({length:Math.min(size,n-i)},(_,k)=>i+k));return out}
// Move the pages in `ids` so that they stand, in their current order, before position `at` (0..n of the old list).
function movePages(pages,ids,at){const S=new Set(ids),mv=pages.filter(p=>S.has(p.id)),before=pages.slice(0,at).filter(p=>!S.has(p.id)),after=pages.slice(at).filter(p=>!S.has(p.id));return before.concat(mv,after)}
const safeName=s=>(String(s||'').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]+/g,'_').replace(/^[\s.]+|[\s.]+$/g,'').slice(0,120))||'tai-lieu';

/* ---------------- page numbers & watermark: ordinary text annotations, computed per page ---------------- */
function numberText(num,idx,total){if(!num.on||idx<num.skip)return '';const n=num.start+idx-num.skip,N=num.start+total-1-num.skip;
 return ({n:''+n,'-n-':'- '+n+' -',trang:'Trang '+n,'n/N':n+'/'+N,'trang/N':'Trang '+n+' / '+N})[num.fmt]||''+n}
// measure(text,{font,bold,size}) -> width in points
function overlays(doc,idx,total,g,measure){const out=[];const w=doc.wm;
 if(w.on&&w.text.trim()){const o={font:w.font,bold:w.bold,size:w.size},lines=w.text.split('\n');let tw=Math.max(...lines.map(t=>measure(t,o)));let th=lines.length*LINE*o.size;
  const r=w.ang*Math.PI/180,c=Math.abs(Math.cos(r)),n=Math.abs(Math.sin(r)),k=Math.min(1,g.W*.94/(tw*c+th*n),g.H*.94/(tw*n+th*c));o.size*=k;tw*=k;th*=k; // turned text stays on the page
  const a=annAt(g,(g.W-tw)/2,(g.H-th)/2,tw,th,{id:'wm',t:'text',text:w.text,color:w.color,op:w.op,align:'c',...o});setAngle(a,w.ang);out.push(a)}
 const t=numberText(doc.num,idx,total),n=doc.num;
 if(t){const o={font:n.font,bold:n.bold,size:n.size},tw=measure(t,o),th=LINE*n.size,m=n.margin,x=n.pos[1]==='l'?m:n.pos[1]==='r'?g.W-m-tw:(g.W-tw)/2,y=n.pos[0]==='t'?m:g.H-m-th;
  out.push(annAt(g,x,y,tw,th,{id:'num',t:'text',text:t,color:n.color,op:1,...o}))}
 return out}

/* ---------------- OCR text of a page: words in user space ---------------- */
// ocr {g:{box,rot,W,H}, lines:[{text,bbox 0..1 of the screen view,words:[{text,bbox}]}]}; drops what a redaction covers.
function ocrWords(ocr,ann){if(!ocr)return [];const red=(ann||[]).filter(a=>a.t==='redact').map(bounds),out=[];
 const box=b=>{const g=ocr.g,p=toUser(g,b.x*g.W,b.y*g.H);return {x:p[0],y:p[1],w:b.w*g.W,h:b.h*g.H,rot:g.rot,ang:0}};
 const covered=a=>{const b=bounds(a);return red.some(r=>b[0]<r[2]&&b[2]>r[0]&&b[1]<r[3]&&b[3]>r[1])};
 for(const l of ocr.lines||[]){const ws=l.words&&l.words.length&&l.words.every(w=>w.text&&w.bbox)?l.words:[{text:l.text,bbox:l.bbox}];
  for(const w of ws){const text=String(w.text||'').normalize('NFC').trim();if(!text||!w.bbox)continue;const a=box(w.bbox);if(!covered(a))out.push(Object.assign(a,{text}))}}
 return out}
const isFlat=p=>!!p.flat||p.ann.some(a=>a.t==='redact');

/* ---------------- writer (pdf-lib) ---------------- */
const NM=(L,s)=>L.PDFName.of(s);
function rgb(L,hex){const m=/^#?([0-9a-f]{6})$/i.exec(hex||'')||[0,'000000'],v=parseInt(m[1],16);return L.rgb((v>>16)/255,(v>>8&255)/255,(v&255)/255)}
async function open(L,bytes,password){const o={updateMetadata:false,preserveXFA:false};if(password!=null)o.password=password;return L.PDFDocument.load(bytes,o)}

// Pages copied into another document lose the document around them: drop links to other pages, form-field parents
// and structure keys, or the copier would drag unrelated pages (and their text) along through those references.
function detachPages(L,doc){const N=s=>NM(L,s),ctx=doc.context;
 for(const p of doc.getPages()){const node=p.node;for(const k of ['StructParents','B','Tabs','PieceInfo','Thumb'])node.delete(N(k));
  const an=node.lookup(N('Annots'));if(!(an instanceof L.PDFArray))continue;
  for(let i=0;i<an.size();i++){const a=an.lookup(i);if(!(a instanceof L.PDFDict))continue;
   let par=a.lookup(N('Parent'));if(par instanceof L.PDFDict&&String(a.get(N('Subtype')))==='/Widget'){for(let d=0;par instanceof L.PDFDict&&d<12;d++){for(const k of ['FT','V','Ff','DA','Q','MaxLen','Opt'])if(!a.get(N(k))&&par.get(N(k)))a.set(N(k),par.get(N(k)));par=par.lookup(N('Parent'))}}
   for(const k of ['P','Parent','StructParent','Popup','IRT','AA'])a.delete(N(k));
   const isRef=d=>{const x=d instanceof L.PDFRef?ctx.lookup(d):d;return x instanceof L.PDFArray&&x.size()>0&&x.get(0) instanceof L.PDFRef};
   if(isRef(a.get(N('Dest'))))a.delete(N('Dest'));
   const act=a.lookup(N('A'));if(act instanceof L.PDFDict&&(act.get(N('Next'))||isRef(act.get(N('D')))))a.delete(N('A'))}}
 return doc}

// Pages leave the document for good: their form fields go too, and so does anything that may still quote their text.
function forgetPages(L,doc,removed){const N=s=>NM(L,s),ctx=doc.context,cat=doc.catalog,dead=new Set();
 for(const p of removed){dead.add(p.ref);const an=p.node.lookup(N('Annots'));if(an instanceof L.PDFArray)for(let i=0;i<an.size();i++){const r=an.get(i);if(r instanceof L.PDFRef)dead.add(r)}}
 const af=cat.lookup(N('AcroForm'));
 const prune=arr=>{for(let i=arr.size()-1;i>=0;i--){const r=arr.get(i),d=arr.lookup(i);if(dead.has(r)||d instanceof L.PDFDict&&dead.has(d.get(N('P')))){arr.remove(i);if(r instanceof L.PDFRef)dead.add(r);continue}
   if(d instanceof L.PDFDict){const k=d.lookup(N('Kids'));if(k instanceof L.PDFArray&&k.size()){prune(k);if(!k.size())arr.remove(i)}}}};
 if(af instanceof L.PDFDict){const f=af.lookup(N('Fields'));if(f instanceof L.PDFArray)prune(f);af.delete(N('XFA'));af.delete(N('CO'))}
 for(const k of ['StructTreeRoot','MarkInfo','Threads','PieceInfo','SpiderInfo'])cat.delete(N(k));
 for(const r of dead)ctx.delete(r)}

// pdf-lib writes every object it knows. Delete what nothing refers to any more (removed pages, replaced images).
function collectGarbage(L,doc){const ctx=doc.context,seen=new Set(),stack=[];const t=ctx.trailerInfo;for(const k of ['Root','Info'])if(t[k])stack.push(t[k]);
 while(stack.length){const o=stack.pop();if(o instanceof L.PDFRef){if(seen.has(o))continue;seen.add(o);const v=ctx.lookup(o);if(v)stack.push(v)}
  else if(o instanceof L.PDFArray)for(let i=0;i<o.size();i++)stack.push(o.get(i));
  else if(o instanceof L.PDFDict)for(const [,v] of o.entries())stack.push(v);
  else if(o&&o.dict instanceof L.PDFDict)stack.push(o.dict)}
 let n=0;for(const [ref] of ctx.enumerateIndirectObjects())if(!seen.has(ref)){ctx.delete(ref);n++}return n}

// Two copies of a page may share one Contents array or Resources dictionary: give each page its own before drawing.
function ownPage(L,page){const N=s=>NM(L,s),node=page.node;const c=node.lookup(N('Contents'));if(c instanceof L.PDFArray)node.set(N('Contents'),c.clone(page.doc.context));
 const an=node.lookup(N('Annots'));if(an instanceof L.PDFArray)node.set(N('Annots'),an.clone(page.doc.context));
 const r=node.getInheritableAttribute(N('Resources')),d=r instanceof L.PDFRef?page.doc.context.lookup(r):r;if(!(d instanceof L.PDFDict))return;const own=d.clone(page.doc.context);
 for(const k of ['Font','XObject','ExtGState']){const x=own.lookup(N(k));if(x instanceof L.PDFDict)own.set(N(k),x.clone(page.doc.context))}node.set(N('Resources'),own)}

// Type 3 fonts with empty glyphs + ToUnicode: invisible, searchable text in any language without a font file.
function hiddenFonts(L,doc){const ctx=doc.context,map=new Map(),fonts=[];let glyph=null;
 const hex=(ch)=>{let h='';for(let i=0;i<ch.length;i++)h+=ch.charCodeAt(i).toString(16).toUpperCase().padStart(4,'0');return h};
 return {code(ch){let m=map.get(ch);if(m)return m;let f=fonts[fonts.length-1];if(!f||f.chars.length>=255){f={chars:[],ref:ctx.nextRef(),name:'T17H'+fonts.length};fonts.push(f)}f.chars.push(ch);m={font:f,code:f.chars.length.toString(16).toUpperCase().padStart(2,'0')};map.set(ch,m);return m},
  finish(){for(const f of fonts){if(!glyph)glyph=ctx.register(ctx.stream('500 0 0 0 0 0 d1'));const cm=['/CIDInit /ProcSet findresource begin','12 dict begin','begincmap','/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def','/CMapName /T17-UCS def','/CMapType 2 def','1 begincodespacerange','<00> <FF>','endcodespacerange'];
    for(let i=0;i<f.chars.length;i+=100){const part=f.chars.slice(i,i+100);cm.push(part.length+' beginbfchar');part.forEach((ch,k)=>cm.push('<'+(i+k+1).toString(16).toUpperCase().padStart(2,'0')+'> <'+hex(ch)+'>'));cm.push('endbfchar')}
    cm.push('endcmap','CMapName currentdict /CMap defineresource pop','end','end');const n=f.chars.length;
    ctx.assign(f.ref,ctx.obj({Type:'Font',Subtype:'Type3',FontBBox:[0,0,500,800],FontMatrix:[.001,0,0,.001,0,0],CharProcs:{g:glyph},Encoding:{Type:'Encoding',Differences:[1,...f.chars.map(()=>'g')]},FirstChar:1,LastChar:n,Widths:f.chars.map(()=>500),ToUnicode:ctx.register(ctx.flateStream(cm.join('\n'))),Resources:{}}))}}}}
function drawHidden(L,page,words,H){if(!words.length)return;const op=(n,...a)=>L.PDFOperator.of(n,a),num=v=>L.PDFNumber.of(Math.round(v*1000)/1000),ops=[L.pushGraphicsState(),op('BT'),op('Tr',num(3))],used=new Set();
 for(const w of words){const f=frame(w),chars=[...w.text],fs=Math.max(1,w.h*.82),p=local(w,0,w.h*.82),tz=clamp(100*w.w/(chars.length*.5*fs),1,1000);
  ops.push(op('Tz',num(tz)),op('Tm',num(f.rx),num(f.ry),num(-f.dx),num(-f.dy),num(p[0]),num(p[1])));let cur=null,h='';const flush=()=>{if(h)ops.push(op('Tj',L.PDFHexString.of(h)));h=''};
  for(const ch of chars){const m=H.code(ch);if(m.font!==cur){flush();cur=m.font;used.add(cur);ops.push(op('Tf',NM(L,cur.name),num(fs)))}h+=m.code}flush()}
 ops.push(op('ET'),L.popGraphicsState());for(const f of used)page.node.setFontDictionary(NM(L,f.name),f.ref);page.pushOperators(...ops)}

function penPath(a){const p=a.pts.map(q=>[q[0]*a.w,q[1]*a.h]);if(p.length===1)p.push([p[0][0]+.01,p[0][1]]);let d='M '+p[0][0].toFixed(2)+' '+p[0][1].toFixed(2);
 for(let i=1;i<p.length-1;i++)d+=' Q '+p[i][0].toFixed(2)+' '+p[i][1].toFixed(2)+' '+((p[i][0]+p[i+1][0])/2).toFixed(2)+' '+((p[i][1]+p[i+1][1])/2).toFixed(2);const l=p[p.length-1];return d+' L '+l[0].toFixed(2)+' '+l[1].toFixed(2)}
async function drawAnn(L,page,a,env){const f=frame(a),op=a.op==null?1:a.op;
 page.pushOperators(L.pushGraphicsState(),L.concatTransformationMatrix(f.rx,f.ry,-f.dx,-f.dy,a.x,a.y)); // x right, y up from the top-left corner
 try{
  if(a.t==='text'){const font=await env.font(a.font,a.bold),lines=String(a.text).normalize('NFC').split('\n');lines.forEach((t,i)=>{if(!t)return;const w=font.widthOfTextAtSize(t,a.size),x=a.align==='c'?(a.w-w)/2:a.align==='r'?a.w-w:0;
    page.drawText(t,{x,y:-(ASC+i*LINE)*a.size,size:a.size,font,color:rgb(L,a.color),opacity:op})})}
  else if(a.t==='img'){const im=await env.image(a.img);if(im)page.drawImage(im,{x:0,y:-a.h,width:a.w,height:a.h,opacity:op})}
  else if(a.t==='hl')page.drawRectangle({x:0,y:-a.h,width:a.w,height:a.h,color:rgb(L,a.color),opacity:op,blendMode:L.BlendMode.Multiply});
  else if(a.t==='white')page.drawRectangle({x:0,y:-a.h,width:a.w,height:a.h,color:rgb(L,a.color||'#ffffff')});
  else if(a.t==='redact')page.drawRectangle({x:0,y:-a.h,width:a.w,height:a.h,color:rgb(L,'#000000')});
  else if(a.t==='box')page.drawRectangle({x:0,y:-a.h,width:a.w,height:a.h,borderColor:rgb(L,a.color),borderWidth:a.lw||1.5,borderOpacity:op});
  else if(a.t==='pen')page.drawSvgPath(penPath(a),{x:0,y:0,borderColor:rgb(L,a.color),borderWidth:a.lw||1.5,borderOpacity:op,borderLineCap:L.LineCapStyle.Round});
 }finally{page.pushOperators(L.popGraphicsState())}}

// Re-encode large images. codec(bytes|{raw,w,h,ch},{maxSide,q}) -> {bytes,w,h,gray}|null (browser only: canvas).
async function shrinkImages(L,doc,opt,codec,tick){const N=s=>NM(L,s),ctx=doc.context;let n=0,saved=0;const list=ctx.enumerateIndirectObjects().filter(([,o])=>o&&o.dict instanceof L.PDFDict&&String(o.dict.get(N('Subtype')))==='/Image');
 for(const [k,[ref,o]] of list.entries()){if(tick)await tick(k,list.length);const d=o.dict,g=s=>d.lookup(N(s));if(!o.contents||g('Decode')||g('ImageMask')&&String(g('ImageMask'))==='true'||String(g('Mask')||'').startsWith('['))continue;
  let filt=g('Filter');if(filt instanceof L.PDFArray)filt=filt.size()===1?filt.lookup(0):null;filt=String(filt||'');
  const w=+String(g('Width')),h=+String(g('Height')),bpc=+String(g('BitsPerComponent')||8);let cs=g('ColorSpace'),ch=0;
  if(cs instanceof L.PDFArray&&String(cs.lookup(0))==='/ICCBased'){const p=cs.lookup(1);ch=p&&p.dict?+String(p.dict.lookup(N('N'))):0}else ch=({'/DeviceRGB':3,'/DeviceGray':1})[String(cs)]||0;
  if(!(w>32&&h>32)||bpc!==8||(ch!==1&&ch!==3))continue;let r=null;
  try{if(filt==='/DCTDecode')r=await codec(o.contents,opt);
   else if(filt==='/FlateDecode'){const dp=g('DecodeParms');const pr=dp instanceof L.PDFDict?+String(dp.lookup(N('Predictor'))||1):dp?2:1;if(pr>1||w*h>6e7)continue;const raw=L.decodePDFRawStream(o).decode();if(raw.length<w*h*ch)continue;r=await codec({raw,w,h,ch},opt)}}catch(e){r=null}
  if(!r||r.bytes.length>o.contents.length*.9)continue;
  const nd=d.clone(ctx);nd.set(N('Filter'),N('DCTDecode'));nd.delete(N('DecodeParms'));nd.set(N('Width'),L.PDFNumber.of(r.w));nd.set(N('Height'),L.PDFNumber.of(r.h));nd.set(N('BitsPerComponent'),L.PDFNumber.of(8));nd.delete(N('Intent'));if(ch===1)nd.set(N('ColorSpace'),N('DeviceRGB'));
  saved+=o.contents.length-r.bytes.length;ctx.assign(ref,L.PDFRawStream.of(nd,r.bytes));n++}
 return {images:n,saved}}

/* spec: {doc, idx:[page positions to write], keep:bool, sources:{id:bytes}, infos:{id:[{view,rotate}]}, assets:{id:{bytes,type}},
          ocrs:{id:ocr}, flats:{pageId:{bytes,type}}, fonts:{'arial':bytes,'arial-b':…}, title, compress:{maxDpi,q}|null, codec,
          password, owner, perms, onProgress(done,total,text)}
   keep: start from the source that gives the most pages and edit it in place, so its bookmarks, links, form fields
   and metadata survive; pages from other files are copied in. Otherwise (split files) every page is copied.
   -> {bytes, pages, images, saved, text} */
async function build(L,fontkit,spec){const {doc,idx}=spec,N=s=>NM(L,s),total=doc.pages.length,tick=async(a,b,t)=>{if(spec.onProgress)await spec.onProgress(a,b,t)};
 if(!idx.length)throw new Error('Chưa có trang nào để xuất');
 const list=idx.map(i=>({i,p:doc.pages[i]})),live=list.filter(e=>e.p.src&&!isFlat(e.p));
 const count={};for(const e of live)count[e.p.src]=(count[e.p.src]||0)+1;
 const base=spec.keep?Object.keys(count).sort((a,b)=>count[b]-count[a])[0]:null;
 const cache=spec.cache||new Map(); // detached source documents, reused between the files of a split
 const out=base?await open(L,spec.sources[base]):await L.PDFDocument.create({updateMetadata:false});out.registerFontkit(fontkit);
 const fonts={},images={},H=hiddenFonts(L,out);
 const env={font:async(f,b)=>{const k=(FONTS[f]?f:'arial')+(b?'-b':'');return fonts[k]||(fonts[k]=await out.embedFont(spec.fonts[k],{subset:false}))},
  image:async id=>{if(images[id]!==undefined)return images[id];const s=spec.assets&&spec.assets[id];return images[id]=s?(s.type==='image/jpeg'?await out.embedJpg(s.bytes):await out.embedPng(s.bytes)):null}};
 const slots=new Array(list.length),olds=base?out.getPages():[],used=new Set();
 if(base)list.forEach((e,k)=>{if(e.p.src===base&&!isFlat(e.p)&&!used.has(e.p.i)&&olds[e.p.i]){used.add(e.p.i);const pg=slots[k]=olds[e.p.i];
   for(const key of ['Resources','MediaBox','CropBox','Rotate']){const v=pg.node.getInheritableAttribute(N(key));if(v&&!pg.node.get(N(key)))pg.node.set(N(key),v)}}});
 const need={};list.forEach((e,k)=>{if(!slots[k]&&e.p.src&&!isFlat(e.p))(need[e.p.src]=need[e.p.src]||[]).push(k)});
 for(const id in need){let src=cache.get(id);if(!src){src=detachPages(L,await open(L,spec.sources[id]));cache.set(id,src)}const n=src.getPageCount();
  const ks=need[id].filter(k=>list[k].p.i<n),got=await out.copyPages(src,ks.map(k=>list[k].p.i));ks.forEach((k,j)=>{slots[k]=got[j]})}
 if(base){const removed=olds.filter((_,i)=>!used.has(i));if(removed.length)forgetPages(L,out,removed)}
 for(const s of slots)if(s)ownPage(L,s);
 const secret=list.some(e=>e.p.ann.some(a=>a.t==='redact'));
 const measureFonts={};for(const k in spec.fonts)measureFonts[k]=null;
 const widths=async()=>{for(const o of [doc.num,doc.wm])if(o.on){const k=o.font+(o.bold?'-b':'');measureFonts[k]=await env.font(o.font,o.bold)}};await widths();
 const measure=(t,o)=>measureFonts[o.font+(o.bold?'-b':'')].widthOfTextAtSize(t.normalize('NFC'),o.size);
 let textPages=0;
 for(let k=0;k<list.length;k++){const {i,p}=list[k];await tick(k,list.length,'Đang ghi trang');const info=p.src?spec.infos[p.src][p.i]:null;let g=geom(info,p),pg=slots[k],words=p.ocr&&spec.ocrs?ocrWords(spec.ocrs[p.ocr],p.ann):[];
  if(p.src&&isFlat(p)){const fl=spec.flats&&spec.flats[p.id];if(!fl)throw new Error('Thiếu ảnh của trang '+(i+1));pg=L.PDFPage.create(out);pg.setSize(g.W,g.H);const im=fl.type==='image/png'?await out.embedPng(fl.bytes):await out.embedJpg(fl.bytes);pg.drawImage(im,{x:0,y:0,width:g.W,height:g.H});
   const G=g;g={box:[0,0,G.W,G.H],rot:0,W:G.W,H:G.H};words=words.map(w=>{const o=local(w,0,0),d=toDisp(G,o[0],o[1]),q=toUser(g,d[0],d[1]);return Object.assign({},w,{x:q[0],y:q[1],rot:((w.rot-G.rot)%360+360)%360})})}
  else{if(!pg){if(p.src)throw new Error('Không đọc được trang '+(p.i+1)+' của tệp nguồn');pg=L.PDFPage.create(out);pg.setSize(p.w,p.h)}
   pg.node.set(N('Rotate'),L.PDFNumber.of(g.rot));if(p.crop){const c=p.crop;pg.setCropBox(c[0],c[1],c[2]-c[0],c[3]-c[1]);for(const b of ['TrimBox','BleedBox','ArtBox'])pg.node.delete(N(b))}
   for(const a of p.ann)await drawAnn(L,pg,a,env)}
  if(words.length){drawHidden(L,pg,words,H);textPages++}
  for(const a of overlays(doc,i,total,g,measure))await drawAnn(L,pg,a,env);
  slots[k]=pg}
 H.finish();
 // one flat page tree in the new order
 const kids=L.PDFArray.withContext(out.context),tree=out.context.obj({Type:'Pages',Count:slots.length}),treeRef=out.context.register(tree);tree.set(N('Kids'),kids);
 for(const s of slots){kids.push(s.ref);s.node.set(N('Parent'),treeRef)}out.catalog.set(N('Pages'),treeRef);
 const m=doc.meta;const title=m.title||spec.title||'';if(title)out.setTitle(title);if(m.author)out.setAuthor(m.author);if(m.subject)out.setSubject(m.subject);if(m.keywords)out.setKeywords(m.keywords.split(/\s*,\s*/).filter(Boolean));
 out.setModificationDate(new Date());if(!base){out.setCreationDate(new Date());out.setCreator('T17 Sketch Studio · PDF')}out.setProducer('T17 Sketch Studio · PDF Studio (offline)');
 if(title||m.author||m.subject||m.keywords||secret||spec.password||spec.owner)out.catalog.delete(N('Metadata')); // the old XMP copy would contradict (or quote) the new data
 await out.flush();collectGarbage(L,out);
 let sh={images:0,saved:0};if(spec.compress&&spec.codec){const side=Math.max(...list.map(e=>{const g=geom(e.p.src?spec.infos[e.p.src][e.p.i]:null,e.p);return Math.max(g.W,g.H)}));
  sh=await shrinkImages(L,out,{maxSide:Math.round(side/72*spec.compress.maxDpi),q:spec.compress.q},spec.codec,(a,b)=>tick(a,b,'Đang nén ảnh'));collectGarbage(L,out)}
 if(spec.password||spec.owner)out.encrypt({userPassword:spec.password||'',ownerPassword:spec.owner||spec.password,permissions:spec.perms||{printing:'highResolution',modifying:true,copying:true,annotating:true,fillingForms:true,contentAccessibility:true,documentAssembly:true}});
 await tick(list.length,list.length,'Đang lưu');
 const bytes=await out.save({addDefaultPage:false,updateFieldAppearances:false,useObjectStreams:true,rewrite:true});
 return {bytes,pages:slots.length,images:sh.images,saved:sh.saved,ocrPages:textPages}}

// Images -> one PDF, one page each. size: 'a4' (fitted on A4, turned to match) | 'image' (page = image at 150 dpi, at most A3-sized side)
async function imagesToPdf(L,list,size){const d=await L.PDFDocument.create({updateMetadata:false});for(const f of list){const im=f.type==='image/jpeg'?await d.embedJpg(f.bytes):await d.embedPng(f.bytes);const {width:w,height:h}=im;
  if(size==='image'){const s=Math.min(72/150,1190.55/Math.max(w,h)),pg=d.addPage([w*s,h*s]);pg.drawImage(im,{x:0,y:0,width:w*s,height:h*s})}
  else{const [pw,ph]=w>h?[A4[1],A4[0]]:A4,near=Math.abs((w/h)/(pw/ph)-1)<.03,s=Math.min(pw/w,ph/h),iw=near?pw:w*s,ih=near?ph:h*s;d.addPage([pw,ph]).drawImage(im,{x:(pw-iw)/2,y:(ph-ih)/2,width:iw,height:ih})}}
 return d.save()}
// Read a file with pdf-lib: page count, and decrypted bytes when it was protected.
async function probe(L,bytes,password){const plain=await (async()=>{try{return await open(L,bytes)}catch(e){return null}})();
 if(plain&&!plain.isEncrypted)return {pages:plain.getPageCount(),bytes:null};
 const d=await open(L,bytes,password||''),ctx=d.context;const e=ctx.trailerInfo.Encrypt;delete ctx.trailerInfo.Encrypt;if(e instanceof L.PDFRef)ctx.delete(e);collectGarbage(L,d);const out=await d.save({addDefaultPage:false,updateFieldAppearances:false,rewrite:true});return {pages:d.getPageCount(),bytes:out}}

/* ---------------- search ---------------- */
const fold=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase();
// Positions of q in s; accents ignored unless the query itself carries some.
function findAll(s,q){s=s.normalize('NFC');q=q.normalize('NFC').trim();if(!q)return [];const strict=fold(q)!==q.toLowerCase(),f=strict?x=>x.toLowerCase():fold,chars=[...s];let t='';const at=[];
 chars.forEach((c,i)=>{const z=f(c);for(let k=0;k<z.length;k++)at.push(i);t+=z});const Q=f(q),out=[];if(!Q)return out;for(let i=t.indexOf(Q);i>=0;i=t.indexOf(Q,i+Q.length))out.push([at[i],at[i+Q.length-1]+1]);return out}

return {A4,PAPER,FONTS,ASC,LINE,newId,newDoc,sanitize,geom,toUser,toDisp,frame,local,toLocal,corners,bounds,setAngle,annAt,hit,natural,parseRanges,formatRanges,chunk,movePages,safeName,numberText,overlays,ocrWords,isFlat,penPath,build,imagesToPdf,probe,findAll,fold,collectGarbage};
});
