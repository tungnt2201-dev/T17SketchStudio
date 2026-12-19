/* T17 Smart Scan — minimal PDF writer (no dependencies, offline).
   Writes one page per scanned image. With OCR lines it adds an invisible text layer (text render mode 3)
   positioned on each word, so the PDF can be searched, selected and copied. The text uses Type 3 fonts with
   empty glyphs plus a ToUnicode map: works for Vietnamese (any Unicode) without embedding a font file.
   Images: JPEG (DCTDecode) for colour pages, Flate (zlib) 8-bit gray or 1-bit for gray / black & white pages. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.T17ScanPdf=factory()})(typeof self!=='undefined'?self:this,function(){
'use strict';
const PAPER={a4:[595.28,841.89],letter:[612,792],legal:[612,1008]};
// Page size in points. size: auto (A4 / Letter when the aspect matches, else by dpi) | a4 | letter | legal | fit
function pageSize(w,h,size,dpi){dpi=dpi||200;const land=w>h,r=land?w/h:h/w;let p=PAPER[size];
 if(!p&&size!=='fit'){for(const k of ['a4','letter','legal']){const q=PAPER[k],rr=q[1]/q[0];if(Math.abs(r-rr)/rr<.04){p=q;break}}}
 if(p){if(size&&PAPER[size]&&Math.abs(r-p[1]/p[0])/(p[1]/p[0])>.04){// fit the image inside the paper keeping its aspect
   const pw=land?p[1]:p[0],ph=land?p[0]:p[1],s=Math.min(pw/w,ph/h);return {w:pw,h:ph,img:[(pw-w*s)/2,(ph-h*s)/2,w*s,h*s]}}
  const pw=land?p[1]:p[0],ph=land?p[0]:p[1];return {w:pw,h:ph,img:[0,0,pw,ph]}}
 const pw=w*72/dpi,ph=h*72/dpi;return {w:pw,h:ph,img:[0,0,pw,ph]}}
const enc=s=>{const b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i)&255;return b};
const num=v=>(Math.round(v*1000)/1000).toString();
function pdfString(s){// UTF-16BE hex string with BOM (for /Info)
 let h='FEFF';for(const ch of String(s)){const c=ch.codePointAt(0);if(c>0xffff){const v=c-0x10000;h+=(0xd800+(v>>10)).toString(16).padStart(4,'0')+(0xdc00+(v&1023)).toString(16).padStart(4,'0')}else h+=c.toString(16).padStart(4,'0')}return '<'+h.toUpperCase()+'>'}
function utf16hex(ch){const c=ch.codePointAt(0);if(c>0xffff){const v=c-0x10000;return ((0xd800+(v>>10)).toString(16)+(0xdc00+(v&1023)).toString(16)).toUpperCase().padStart(8,'0')}return c.toString(16).toUpperCase().padStart(4,'0')}
function date(d){const z=n=>String(n).padStart(2,'0');return 'D:'+d.getUTCFullYear()+z(d.getUTCMonth()+1)+z(d.getUTCDate())+z(d.getUTCHours())+z(d.getUTCMinutes())+z(d.getUTCSeconds())+'Z'}

/* pages: [{image:{kind:'jpeg'|'flate', bytes:Uint8Array, width, height, colour:'rgb'|'gray', bpc:8|1}, size, dpi,
            lines:[{text, bbox:{x,y,w,h} (0..1 of the image), words:[{text,bbox}]}]}]
   opts: {title, subject, date} */
function build(pages,opts){opts=opts||{};
 // ---- fonts: every distinct character gets a code in one of the Type 3 fonts (255 per font)
 const charMap=new Map(),fonts=[];
 const codeOf=ch=>{let m=charMap.get(ch);if(m)return m;let f=fonts[fonts.length-1];if(!f||f.chars.length>=255){f={chars:[]};fonts.push(f)}f.chars.push(ch);m={font:fonts.length-1,code:f.chars.length};charMap.set(ch,m);return m};
 const pageText=pages.map(pg=>{const runs=[];for(const ln of pg.lines||[]){const words=ln.words&&ln.words.length&&ln.words.every(w=>w.text)?ln.words:[{text:ln.text,bbox:ln.bbox}];
   for(const w of words){const t=String(w.text||'').normalize('NFC').trim();if(!t||!w.bbox)continue;const chars=[...t];chars.forEach(codeOf);runs.push({chars,bbox:w.bbox})}}return runs});
 // ---- objects
 const objs=[];const add=o=>{objs.push(o);return objs.length};// 1-based ids
 const catalog=add(null),pagesId=add(null),info=add(null);
 const glyph=add({stream:'500 0 0 0 0 0 d1'});
 const fontIds=fonts.map(f=>{const cm=['/CIDInit /ProcSet findresource begin','12 dict begin','begincmap','/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def','/CMapName /T17-UCS def','/CMapType 2 def','1 begincodespacerange','<00> <FF>','endcodespacerange'];
  for(let i=0;i<f.chars.length;i+=100){const part=f.chars.slice(i,i+100);cm.push(part.length+' beginbfchar');part.forEach((ch,k)=>cm.push('<'+(i+k+1).toString(16).toUpperCase().padStart(2,'0')+'> <'+utf16hex(ch)+'>'));cm.push('endbfchar')}
  cm.push('endcmap','CMapName currentdict /CMap defineresource pop','end','end');
  const tu=add({stream:cm.join('\n')});const n=f.chars.length;
  return add({dict:'<< /Type /Font /Subtype /Type3 /FontBBox [0 0 500 800] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /g '+glyph+' 0 R >> /Encoding << /Type /Encoding /Differences [1'+' /g'.repeat(n)+'] >> /FirstChar 1 /LastChar '+n+' /Widths ['+Array(n).fill(500).join(' ')+'] /ToUnicode '+tu+' 0 R /Resources << >> >>'})});
 const fontRes=fontIds.length?'/Font << '+fontIds.map((id,i)=>'/F'+(i+1)+' '+id+' 0 R').join(' ')+' >>':'';
 const kids=[];
 pages.forEach((pg,pi)=>{const im=pg.image,sz=pageSize(im.width,im.height,pg.size,pg.dpi),[ix,iy,iw,ih]=sz.img;
  const imgDict='<< /Type /XObject /Subtype /Image /Width '+im.width+' /Height '+im.height+' /ColorSpace '+(im.colour==='gray'?'/DeviceGray':'/DeviceRGB')+' /BitsPerComponent '+(im.bpc||8)+' /Filter '+(im.kind==='jpeg'?'/DCTDecode':'/FlateDecode')+' /Length ';
  const imgId=add({bin:im.bytes,head:imgDict});
  let c='q '+num(iw)+' 0 0 '+num(ih)+' '+num(ix)+' '+num(iy)+' cm /Im0 Do Q\n';
  const runs=pageText[pi];
  if(runs.length){c+='BT 3 Tr\n';for(const r of runs){const b=r.bbox,hPt=b.h*ih,fs=Math.max(1,hPt*.82),x=ix+b.x*iw,y=iy+ih-(b.y+b.h)*ih+hPt*.18,wPt=b.w*iw;
    const tz=Math.max(1,Math.min(1000,100*wPt/(r.chars.length*.5*fs)));
    // split into runs of one font
    let cur=-1,hex='',first=true;const flush=()=>{if(hex){c+='<'+hex+'> Tj\n';hex=''}};
    for(const ch of r.chars){const m=charMap.get(ch);if(m.font!==cur){flush();cur=m.font;c+='/F'+(cur+1)+' '+num(fs)+' Tf '+num(tz)+' Tz\n';if(first){c+='1 0 0 1 '+num(x)+' '+num(y)+' Tm\n';first=false}}hex+=m.code.toString(16).toUpperCase().padStart(2,'0')}
    flush()}
   c+='ET\n'}
  const contId=add({stream:c});
  kids.push(add({dict:'<< /Type /Page /Parent '+pagesId+' 0 R /MediaBox [0 0 '+num(sz.w)+' '+num(sz.h)+'] /Resources << /XObject << /Im0 '+imgId+' 0 R >> '+fontRes+' /ProcSet [/PDF /Text /ImageB /ImageC] >> /Contents '+contId+' 0 R >>'}));
 });
 objs[catalog-1]={dict:'<< /Type /Catalog /Pages '+pagesId+' 0 R >>'};
 objs[pagesId-1]={dict:'<< /Type /Pages /Kids ['+kids.map(k=>k+' 0 R').join(' ')+'] /Count '+kids.length+' >>'};
 objs[info-1]={dict:'<< /Title '+pdfString(opts.title||'T17 Smart Scan')+' /Producer '+pdfString('T17 Sketch Studio · Smart Scan (offline)')+(opts.subject?' /Subject '+pdfString(opts.subject):'')+' /CreationDate ('+date(opts.date||new Date())+') >>'};
 // ---- serialise
 const parts=[],offsets=[];let len=0;const push=b=>{parts.push(b);len+=b.length};
 push(enc('%PDF-1.5\n%\xE2\xE3\xCF\xD3\n'));
 objs.forEach((o,i)=>{offsets.push(len);push(enc((i+1)+' 0 obj\n'));
  if(o.dict)push(enc(o.dict+'\n'));
  else if(o.stream!=null){const b=enc(o.stream);push(enc('<< /Length '+b.length+' >>\nstream\n'));push(b);push(enc('\nendstream\n'))}
  else{push(enc(o.head+o.bin.length+' >>\nstream\n'));push(o.bin);push(enc('\nendstream\n'))}
  push(enc('endobj\n'))});
 const xref=len;let x='xref\n0 '+(objs.length+1)+'\n0000000000 65535 f \n';for(const off of offsets)x+=String(off).padStart(10,'0')+' 00000 n \n';
 x+='trailer\n<< /Size '+(objs.length+1)+' /Root '+catalog+' 0 R /Info '+info+' 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';push(enc(x));
 const out=new Uint8Array(len);let p=0;for(const b of parts){out.set(b,p);p+=b.length}return out}
// Raw pixel rows for a Flate image: 8-bit gray, or 1-bit (1 = white) for black & white pages.
function grayRows(img,bits){const w=img.width,h=img.height,d=img.data;if(bits===1){const stride=Math.ceil(w/8),o=new Uint8Array(stride*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const k=(y*w+x)*4;if(d[k]>127)o[y*stride+(x>>3)]|=128>>(x&7)}return o}
 const o=new Uint8Array(w*h);for(let i=0;i<w*h;i++)o[i]=Math.round(.299*d[i*4]+.587*d[i*4+1]+.114*d[i*4+2]);return o}
return {build,pageSize,grayRows};
});
