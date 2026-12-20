/* T17 Sketch Studio — public filter API (window.T17Filters / self.T17Filters).
   Classical, offline image stylisation. No AI, no network, no external dependencies.
   Load order: filters/core.js, tone-engine.js, edge-engine.js, stroke-engine.js, texture-engine.js,
   composite-engine.js, scene.js, medium-*.js, then this file.

   Backwards compatible with v0.2:
     T17Filters.render(canvas, id, {strength, detail, contrast, paper, ink}) -> canvas
     T17Filters.styles -> [[id, label], ...]   (all v0.2 ids still exist)
   New in v0.3:
     renderImageData({width,height,data}, id, cfg, {cache}) -> {width,height,data}  (DOM-free, worker safe)
     groups, params, info(id), defaults(id), createCache() */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array,Uint8ClampedArray=G.Uint8ClampedArray,Int32Array=G.Int32Array; // local aliases: fast in workers and Node vm
const E=G.T17Engine;
if(!E||!E.scene)throw new Error('T17Filters: load filters/*.js before filters-v2.js');

const GROUPS=[
  {id:'graphite',label:'Graphite / Dry Media',styles:['pencil','charcoal','colorpencil']},
  {id:'ink',label:'Ink / Line',styles:['line','ink','hatch','expressive','architect']},
  {id:'wash',label:'Wash / Painterly',styles:['loose','urban','watercolor','softwater','wash','sumi','mixed']},
  {id:'creative',label:'Creative / Print',styles:['poster','halftone','cartoon']},
  {id:'artist',label:'Art Atelier · Họa sĩ',styles:['vangogh','monet','hokusai','qibaishi']}
];
/* Parameter schema shared by all styles (each style lists the ones it uses). */
const PARAMS={
  strength:{label:'Cường độ',min:0,max:1,def:.75},
  detail:{label:'Chi tiết',min:0,max:1,def:.5},
  contrast:{label:'Tương phản',min:0,max:1,def:.5},
  edge:{label:'Nhấn nét viền',min:0,max:1,def:.5},
  simplify:{label:'Gom khối tone',min:0,max:1,def:.5},
  shadow:{label:'Độ sâu bóng',min:0,max:1,def:.5},
  roughness:{label:'Độ thô nét',min:0,max:1,def:.4},
  density:{label:'Mật độ nét / hatch',min:0,max:1,def:.5},
  wash:{label:'Độ loang màu',min:0,max:1,def:.5},
  color:{label:'Giữ màu',min:0,max:1,def:.6},
  paperTexture:{label:'Vân giấy',min:0,max:1,def:.4},
  grain:{label:'Hạt chất liệu',min:0,max:1,def:.5},
  splatter:{label:'Vảy mực',min:0,max:1,def:0},
  brush:{label:'Cỡ cọ',min:0,max:1,def:.5},
  swirl:{label:'Nét xoáy / sóng',min:0,max:1,def:.5},
  impasto:{label:'Độ dày sơn',min:0,max:1,def:.5},
  ink:{label:'Màu mực',type:'select',def:'black',options:[['black','Đen'],['navy','Xanh đen'],['sepia','Nâu sepia'],['brown','Nâu đất'],['indigo','Chàm']]},
  paper:{label:'Màu giấy',type:'select',def:'ivory',options:[['ivory','Giấy ngà'],['white','Giấy trắng'],['cream','Giấy kem'],['warm','Giấy ấm'],['gray','Giấy xám nhạt']]},
  seed:{label:'Biến thể nét',type:'int',min:1,max:99,def:7}
};
const ORDER=GROUPS.flatMap(g=>g.styles);
const byId={};for(const s of E.registry)byId[s.id]=s;
const missing=ORDER.filter(id=>!byId[id]);
const STYLES=ORDER.filter(id=>byId[id]);
if(missing.length&&G.console)G.console.warn('T17Filters: missing styles',missing.join(','));

function defaults(id){
  const s=byId[id]||byId.pencil,out={};
  for(const k in PARAMS)out[k]=PARAMS[k].def;
  return Object.assign(out,s.defaults);
}
function resolve(id,cfg){
  const out=defaults(id);
  if(cfg)for(const k in cfg)if(cfg[k]!==undefined&&cfg[k]!==null)out[k]=cfg[k];
  for(const k in PARAMS){const p=PARAMS[k];if(!p.type||p.type==='int'){let v=+out[k];if(!isFinite(v))v=p.def;out[k]=Math.min(p.max,Math.max(p.min,v))}}
  out.seed=Math.round(out.seed);
  return out;
}
function renderImageData(img,id,cfg,opts){
  const s=byId[id];if(!s)throw new Error('Unknown style: '+id);
  const S=E.scene(img,opts&&opts.cache);
  const data=s.run(S,resolve(id,cfg));
  return {width:img.width,height:img.height,data};
}
/* v0.2-compatible canvas API (main thread). */
function render(src,id,cfg,opts){
  const w=src.width,h=src.height,ctx=src.getContext('2d',{willReadFrequently:true}),img=ctx.getImageData(0,0,w,h);
  const res=renderImageData({width:w,height:h,data:img.data},id,cfg,opts);
  const doc=G.document||(G.window&&G.window.document);
  const out=doc.createElement('canvas');out.width=w;out.height=h;
  const oc=out.getContext('2d'),od=oc.createImageData(w,h);od.data.set(res.data);oc.putImageData(od,0,0);
  return out;
}
function info(id){const s=byId[id];if(!s)return null;return {id:s.id,label:s.label,group:s.group,params:s.params.slice(),bestFor:s.bestFor||'',defaults:defaults(id)}}

const API={version:'0.3.0',render,renderImageData,defaults,info,resolve,createCache:E.makeCache,
  styles:STYLES.map(id=>[id,byId[id].label]),
  groups:GROUPS.map(g=>({id:g.id,label:g.label,styles:g.styles.filter(id=>byId[id])})),
  params:PARAMS};
G.T17Filters=API;
if(G.window&&G.window!==G)G.window.T17Filters=API;
})(typeof globalThis!=='undefined'?globalThis:this);
