/* T17 Sketch Studio — project file (.t17proj): the work itself, not an exported picture.
   A .t17proj is a ZIP archive (stored, no compression: photos are already compressed) with
     project.json          — format, app version, mode, every editor's state and undo history
     images/<n>-<name>     — the original photos, byte for byte (the project opens anywhere,
                             even after the photos were moved or deleted)
   Saving never changes the original photos. Works in the browser (window.T17Project) and in Node (tests). */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.T17Project=api})(typeof self!=='undefined'?self:this,function(){
'use strict';
const FORMAT='t17-sketch-studio-project',VERSION=1,EXT='t17proj';
const MAX_ENTRIES=4096,MAX_TOTAL=2*1024*1024*1024;

const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc32(u8){let c=-1;for(let i=0;i<u8.length;i++)c=CRC[(c^u8[i])&255]^(c>>>8);return (c^-1)>>>0}
const enc=s=>new TextEncoder().encode(s),dec=u=>new TextDecoder().decode(u);
function u8(x){return x instanceof Uint8Array?x:x instanceof ArrayBuffer?new Uint8Array(x):ArrayBuffer.isView(x)?new Uint8Array(x.buffer,x.byteOffset,x.byteLength):enc(String(x))}

/* files: [{name, data(Uint8Array|ArrayBuffer|string)}] -> Uint8Array (ZIP, method 0 = stored) */
function zip(files){
 const parts=[],central=[];let off=0;
 for(const f of files){
  const name=enc(f.name),data=u8(f.data),crc=crc32(data),h=new DataView(new ArrayBuffer(30));
  h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(8,0,true);h.setUint32(14,crc,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,name.length,true);
  parts.push(new Uint8Array(h.buffer),name,data);
  const c=new DataView(new ArrayBuffer(46));c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,name.length,true);c.setUint32(42,off,true);
  central.push(new Uint8Array(c.buffer),name);off+=30+name.length+data.length;
 }
 const cs=central.reduce((n,p)=>n+p.length,0),e=new DataView(new ArrayBuffer(22));
 e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,cs,true);e.setUint32(16,off,true);
 const all=parts.concat(central,[new Uint8Array(e.buffer)]),out=new Uint8Array(all.reduce((n,p)=>n+p.length,0));let p=0;for(const x of all){out.set(x,p);p+=x.length}return out;
}
/* Uint8Array -> Map(name -> Uint8Array). Only what zip() writes (stored entries); checks CRCs. */
function unzip(buf){
 const b=u8(buf),v=new DataView(b.buffer,b.byteOffset,b.byteLength);let e=-1;
 for(let i=b.length-22;i>=Math.max(0,b.length-22-65535);i--)if(v.getUint32(i,true)===0x06054b50){e=i;break}
 if(e<0)throw new Error('Không phải tệp dự án T17 (.'+EXT+')');
 const n=v.getUint16(e+10,true),cOff=v.getUint32(e+16,true);if(n>MAX_ENTRIES)throw new Error('Tệp dự án có quá nhiều mục');
 const out=new Map();let p=cOff,total=0;
 for(let k=0;k<n;k++){
  if(v.getUint32(p,true)!==0x02014b50)throw new Error('Tệp dự án bị hỏng (mục lục)');
  const method=v.getUint16(p+10,true),crc=v.getUint32(p+16,true),size=v.getUint32(p+20,true),nl=v.getUint16(p+28,true),xl=v.getUint16(p+30,true),cl=v.getUint16(p+32,true),lo=v.getUint32(p+42,true);
  const name=dec(b.subarray(p+46,p+46+nl));p+=46+nl+xl+cl;
  if(method!==0)throw new Error('Tệp dự án dùng kiểu nén không hỗ trợ: '+name);
  if(v.getUint32(lo,true)!==0x04034b50)throw new Error('Tệp dự án bị hỏng: '+name);
  const start=lo+30+v.getUint16(lo+26,true)+v.getUint16(lo+28,true),data=b.subarray(start,start+size);
  if(data.length!==size||(total+=size)>MAX_TOTAL)throw new Error('Tệp dự án bị cắt cụt: '+name);
  if(crc32(data)!==crc)throw new Error('Tệp dự án bị hỏng (sai CRC): '+name);
  out.set(name,data);
 }
 return out;
}

const safe=s=>String(s||'image').replace(/[\\/:*?"<>|\x00-\x1f]+/g,'_').slice(-80);
/* state: the JSON state (images without bytes); images: [{name,type,data}] in the same order as state.images */
// extra: more files kept as they are, e.g. the source PDFs [{name:'pdf/…',data}]
function pack(state,images,extra){
 const files=[...(extra||[])],list=[];
 images.forEach((im,i)=>{const path='images/'+String(i+1).padStart(3,'0')+'-'+safe(im.name);list.push(path);files.push({name:path,data:im.data})});
 const doc=Object.assign({format:FORMAT,version:VERSION,savedAt:new Date().toISOString()},state);
 doc.images=(state.images||[]).map((x,i)=>Object.assign({},x,{file:list[i]}));
 files.unshift({name:'project.json',data:JSON.stringify(doc)});
 return zip(files);
}
function unpack(buf){
 const m=unzip(buf),j=m.get('project.json');if(!j)throw new Error('Thiếu project.json — không phải tệp dự án T17');
 let doc;try{doc=JSON.parse(dec(j))}catch(e){throw new Error('project.json không đọc được')}
 if(!doc||doc.format!==FORMAT)throw new Error('Không phải tệp dự án T17 Sketch Studio');
 if(doc.version>VERSION)throw new Error('Tệp dự án được tạo bởi bản mới hơn (định dạng '+doc.version+'). Hãy cập nhật app.');
 const images=(doc.images||[]).map(x=>{const d=m.get(x.file);if(!d)throw new Error('Tệp dự án thiếu ảnh gốc: '+x.name);return Object.assign({},x,{data:d})});
 return {state:doc,images,file:n=>typeof n==='string'?m.get(n):undefined};
}
function baseName(p){return String(p||'').split(/[\\/]/).pop().replace(new RegExp('\\.'+EXT+'$','i'),'')}
return {FORMAT,VERSION,EXT,zip,unzip,pack,unpack,crc32,baseName};
});
