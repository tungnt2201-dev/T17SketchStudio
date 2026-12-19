// Tiny PNG codec for tests and fixture scripts (8-bit gray / RGB / RGBA, non-interlaced). Uses only node:zlib.
'use strict';
const zlib=require('node:zlib');
const CRC=new Int32Array(256).map((_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c});
function crc(buf){let c=-1;for(const b of buf)c=CRC[(c^b)&255]^(c>>>8);return (c^-1)>>>0}
function decode(buf){
  if(buf.readUInt32BE(0)!==0x89504e47)throw new Error('not a PNG');
  let p=8,w=0,h=0,depth=0,ct=0,il=0;const idat=[];let pal=null;
  while(p<buf.length){const len=buf.readUInt32BE(p),type=buf.toString('latin1',p+4,p+8),d=buf.subarray(p+8,p+8+len);p+=12+len;
    if(type==='IHDR'){w=d.readUInt32BE(0);h=d.readUInt32BE(4);depth=d[8];ct=d[9];il=d[12]}else if(type==='PLTE')pal=d;else if(type==='IDAT')idat.push(d);else if(type==='IEND')break}
  if(depth!==8||il)throw new Error('unsupported PNG (depth '+depth+', interlace '+il+')');
  const ch={0:1,2:3,3:1,4:2,6:4}[ct],raw=zlib.inflateSync(Buffer.concat(idat)),stride=w*ch,out=new Uint8ClampedArray(w*h*4),cur=new Uint8Array(stride),prev=new Uint8Array(stride);
  for(let y=0;y<h;y++){const f=raw[y*(stride+1)],row=raw.subarray(y*(stride+1)+1,(y+1)*(stride+1));
    for(let i=0;i<stride;i++){const a=i>=ch?cur[i-ch]:0,b=prev[i],c=i>=ch?prev[i-ch]:0;let v=row[i];
      if(f===1)v+=a;else if(f===2)v+=b;else if(f===3)v+=(a+b)>>1;else if(f===4){const pp=a+b-c,pa=Math.abs(pp-a),pb=Math.abs(pp-b),pc=Math.abs(pp-c);v+=pa<=pb&&pa<=pc?a:pb<=pc?b:c}cur[i]=v&255}
    for(let x=0;x<w;x++){const k=(y*w+x)*4,s=x*ch;if(ct===0){out[k]=out[k+1]=out[k+2]=cur[s];out[k+3]=255}else if(ct===4){out[k]=out[k+1]=out[k+2]=cur[s];out[k+3]=cur[s+1]}
      else if(ct===3){const q=cur[s]*3;out[k]=pal[q];out[k+1]=pal[q+1];out[k+2]=pal[q+2];out[k+3]=255}else{out[k]=cur[s];out[k+1]=cur[s+1];out[k+2]=cur[s+2];out[k+3]=ch===4?cur[s+3]:255}}
    prev.set(cur)}
  return {width:w,height:h,data:out};
}
function chunk(type,data){const b=Buffer.alloc(12+data.length);b.writeUInt32BE(data.length,0);b.write(type,4,'latin1');data.copy(b,8);b.writeUInt32BE(crc(b.subarray(4,8+data.length)),8+data.length);return b}
function encode(img,{gray=false}={}){const w=img.width,h=img.height,ch=gray?1:3,raw=Buffer.alloc((w*ch+1)*h);
  for(let y=0;y<h;y++){raw[y*(w*ch+1)]=0;for(let x=0;x<w;x++){const k=(y*w+x)*4,o=y*(w*ch+1)+1+x*ch;if(gray)raw[o]=Math.round(.299*img.data[k]+.587*img.data[k+1]+.114*img.data[k+2]);else{raw[o]=img.data[k];raw[o+1]=img.data[k+1];raw[o+2]=img.data[k+2]}}}
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w,0);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=gray?0:2;
  return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}
module.exports={decode,encode};
