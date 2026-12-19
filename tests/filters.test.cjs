// Smoke tests with a minimal in-memory Canvas adapter; no browser or native addons.
const fs=require('node:fs');const vm=require('node:vm');const assert=require('node:assert/strict');
const W=64,H=64,bytes=new Uint8ClampedArray(W*H*4);
for(let y=0;y<H;y++)for(let x=0;x<W;x++){let i=(y*W+x)*4,v=x<W/2?45:200;if(x>15&&x<45&&y>15&&y<45)v=110;bytes[i]=v;bytes[i+1]=Math.min(255,v+25);bytes[i+2]=Math.max(0,v-20);bytes[i+3]=255;}
class Canvas{
 constructor(){this.width=0;this.height=0;this.raw=null}
 getContext(){const self=this;return {getImageData(){return {data:self.raw||bytes}},createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},putImageData(obj){self.raw=obj.data}}}
}
const ctx={window:{},document:{createElement(tag){assert.equal(tag,'canvas');return new Canvas()}},Math,Float32Array,Uint8ClampedArray};vm.createContext(ctx);vm.runInContext(fs.readFileSync('filters-v2.js','utf8'),ctx);
assert.equal(ctx.window.T17Filters.styles.length,10);
const src=new Canvas();src.width=W;src.height=H;src.raw=bytes;
const config={paper:'white',ink:'black',detail:.55,strength:.8,contrast:.55};
const distinct=new Set();
for(const [id] of ctx.window.T17Filters.styles){
 const result=ctx.window.T17Filters.render(src,id,config);assert.equal(result.raw.length,bytes.length);
 let min=255,max=0,sum=0;for(let i=0;i<result.raw.length;i+=4){let v=result.raw[i];min=Math.min(min,v);max=Math.max(max,v);sum+=v}
 assert(max>min,'Filter '+id+' must preserve image tonal variation');
 distinct.add(Math.round(sum/1024));
}
assert(distinct.size>=5,'Filters should not all produce the same output');
console.log('PASS: 10 offline filters render valid, non-flat images; '+distinct.size+' distinct average tones.');
