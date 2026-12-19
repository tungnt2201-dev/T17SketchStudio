#!/usr/bin/env node
// Quality report: renders every style on the synthetic test scenes and prints statistics
// (mean tone, tonal variance, 5–95% spread, darkness ratio, ink coverage, edge density,
// dark-region darkness, bright-region marks). Optional: --png <dir> writes the renders as PNG.
//   node scripts/quality-report.cjs [--png out/]
'use strict';
const fs=require('node:fs');const path=require('node:path');const zlib=require('node:zlib');
const H=require('../tests/helpers.cjs');const {F}=H.load();
const args=process.argv.slice(2),pngDir=args.includes('--png')?args[args.indexOf('--png')+1]:null;

function crc32(buf){let c,crc=0xffffffff;for(let n=0;n<buf.length;n++){c=(crc^buf[n])&0xff;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;crc=(crc>>>8)^c}return (crc^0xffffffff)>>>0}
function chunk(type,data){const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const td=Buffer.concat([Buffer.from(type),data]);const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(td));return Buffer.concat([len,td,crc])}
function png(img){const {width:w,height:h,data}=img,raw=Buffer.alloc((w*4+1)*h);
  for(let y=0;y<h;y++){raw[y*(w*4+1)]=0;Buffer.from(data.buffer,data.byteOffset+y*w*4,w*4).copy(raw,y*(w*4+1)+1)}
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w,0);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])}

const scenes={portrait:H.portrait(),architecture:H.architecture(),lowkey:H.lowKey()};
if(pngDir)fs.mkdirSync(pngDir,{recursive:true});
const rows=[];
for(const [name,sc] of Object.entries(scenes)){
  if(pngDir)fs.writeFileSync(path.join(pngDir,name+'_source.png'),png(sc.img));
  for(const [id] of F.styles){
    const t=Date.now(),r=F.renderImageData(sc.img,id,{}),ms=Date.now()-t,s=H.stats(r);
    const row={scene:name,style:id,ms,mean:s.mean.toFixed(0),std:s.std.toFixed(0),spread:(s.p95-s.p05).toFixed(0),dark:(s.darkRatio*100).toFixed(1)+'%',ink:(s.inkRatio*100).toFixed(1)+'%',edges:(s.edgeDensity*100).toFixed(1)+'%'};
    if(sc.regions.shirt)row.shirt=H.region(r,sc.regions.shirt).darkness.toFixed(2);
    if(sc.regions.sky)row.skyMarks=(H.region(r,sc.regions.sky).ink*100).toFixed(1)+'%';
    rows.push(row);
    if(pngDir)fs.writeFileSync(path.join(pngDir,name+'_'+id+'.png'),png(r));
  }
}
console.table(rows);
if(pngDir)console.log('PNG renders written to',pngDir);
