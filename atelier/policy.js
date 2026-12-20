/* T17 Art Atelier — Semantic Policy Engine.
   A policy says, for one artist and one kind of region (face, eyes, text, background…), how that region
   is painted: how much detail is kept, how strong / long the brush strokes are, how far colours move to the
   artist's palette, how much texture, contour and structure protection it gets. Policies are plain JSON:
   the built-in table below can be exported, edited and loaded again (see sanitize()).
   The engine turns a policy + a region map into per-pixel fields that the artist renderers read, so one
   painting pass adapts stroke by stroke instead of pasting differently filtered pieces together.
   Safety: a region only pulls the fields away from the artist's global policy in proportion to its
   detection confidence; missing modules simply leave the global policy (= Classic) in place.
   Runs in the window, the render worker and Node tests (no DOM). */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array;
const A=G.T17Atelier=G.T17Atelier||{};

/* Region classes, lowest priority first: a higher class wins where they overlap. */
const CLASSES=['background','object','animal','person','clothes','skin','hair','joint','hand','handDetail','animalDetail','face','brows','nose','eyes','lips','text'];
const CLASS_VI={background:'Nền',object:'Vật thể',animal:'Động vật',person:'Cơ thể',clothes:'Quần áo',skin:'Da (cơ thể)',hair:'Tóc',joint:'Khớp cơ thể',hand:'Bàn tay',handDetail:'Khớp / đầu ngón tay',
  animalDetail:'Mắt / tai / mõm thú',face:'Khuôn mặt',brows:'Lông mày',nose:'Mũi',eyes:'Mắt',lips:'Môi / miệng',text:'Chữ / số'};
/* Policy keys, all 0..1:
   detail      fine brushes allowed + lower repaint threshold (1 = finest brush, every small change repainted)
   stroke      stroke strength: opacity and paint load
   length      stroke length multiplier (0 = dabs, 1 = long sweeping strokes)
   abstraction colour / shape simplification (lost edges, bigger colour masses)
   color       colour fidelity: 1 keeps the photo's colours, 0 = full artist palette
   texture     bristle marks, impasto relief, paper / canvas show-through
   edge        artist contour lines along the region's real edges
   protect     structure protection: photo luminance detail restored on top of the paint
   swirl       artist flow (Van Gogh vortices, Hokusai wave curls) instead of the photo's own structure */
const KEYS=['detail','stroke','length','abstraction','color','texture','edge','protect','swirl'];
const KEY_VI={detail:'Giữ chi tiết',stroke:'Cường độ nét cọ',length:'Độ dài nét',abstraction:'Độ trừu tượng',color:'Giữ màu gốc',texture:'Texture / chất liệu',edge:'Nét viền',protect:'Bảo vệ cấu trúc',swirl:'Nét theo phong cách'};
/* Minimum confidence of a detection before it may change the painting (weight ramps up over +0.25). */
const MIN_CONF={joint:.45,handDetail:.5,face:.5,eyes:.5,lips:.5,nose:.5,brows:.5,text:.45,hand:.5,person:.4,skin:.35,hair:.35,clothes:.35,animal:.45,animalDetail:.5,object:.45,background:0};

const base=(o)=>Object.assign({detail:.4,stroke:.8,length:.7,abstraction:.5,color:.35,texture:.7,edge:.4,protect:0,swirl:.5},o);
/* Shared region rules; each artist below only states what differs. Values are absolute, not offsets. */
const COMMON={
  background:{},
  object:{detail:.55,abstraction:.4,edge:.55,swirl:.3},
  animal:{detail:.65,length:.5,abstraction:.35,color:.5,edge:.5,swirl:.15,protect:.15},
  animalDetail:{detail:.95,stroke:.55,length:.2,abstraction:.1,color:.7,texture:.25,edge:.75,protect:.75,swirl:0},
  person:{detail:.55,abstraction:.4,edge:.5,swirl:.2},
  clothes:{detail:.5,abstraction:.45,edge:.5,swirl:.2},
  skin:{detail:.55,stroke:.75,length:.5,abstraction:.35,color:.5,texture:.6,edge:.35,protect:.08,swirl:.05},
  hair:{detail:.6,length:.85,abstraction:.35,color:.55,edge:.3,swirl:.25,protect:.1},
  joint:{detail:.6,stroke:.7,length:.4,abstraction:.3,color:.5,texture:.55,edge:.55,protect:.2,swirl:0},
  hand:{detail:.75,stroke:.7,length:.4,abstraction:.25,color:.55,texture:.5,edge:.6,protect:.3,swirl:0},
  handDetail:{detail:.95,stroke:.6,length:.25,abstraction:.1,color:.6,texture:.35,edge:.65,protect:.6,swirl:0},
  face:{detail:.62,stroke:.75,length:.45,abstraction:.3,color:.55,texture:.6,edge:.3,protect:.15,swirl:0},
  brows:{detail:.85,stroke:.65,length:.35,abstraction:.15,color:.6,texture:.45,edge:.5,protect:.45,swirl:0},
  nose:{detail:.8,stroke:.65,length:.35,abstraction:.2,color:.6,texture:.45,edge:.4,protect:.35,swirl:0},
  eyes:{detail:1,stroke:.55,length:.2,abstraction:.05,color:.7,texture:.3,edge:.6,protect:.65,swirl:0},
  lips:{detail:.9,stroke:.6,length:.25,abstraction:.1,color:.65,texture:.35,edge:.45,protect:.5,swirl:0},
  text:{detail:1,stroke:.4,length:.15,abstraction:0,color:.85,texture:.1,edge:.6,protect:.95,swirl:0}
};
const ARTISTS={
  vangogh:{label:'Van Gogh',global:base({detail:.35,stroke:.9,length:.75,abstraction:.45,color:.3,texture:.85,edge:.5,swirl:.75}),
    classes:{background:{detail:.25,swirl:.9,length:.85},hair:{swirl:.35,length:.9},clothes:{swirl:.3}}},
  monet:{label:'Monet',global:base({detail:.3,stroke:.75,length:.25,abstraction:.6,color:.4,texture:.6,edge:.05,swirl:.1}),
    classes:{background:{detail:.2,abstraction:.7},face:{detail:.48,protect:.12,edge:.15},skin:{detail:.42},hair:{detail:.42},eyes:{detail:.92,edge:.35,protect:.6},lips:{detail:.8},nose:{detail:.68},text:{edge:.4},hand:{detail:.62,edge:.3}}},
  hokusai:{label:'Hokusai',global:base({detail:.45,stroke:.8,length:.8,abstraction:.55,color:.25,texture:.45,edge:.8,swirl:.6}),
    classes:{background:{swirl:.85,detail:.3},face:{edge:.65,abstraction:.35},hand:{edge:.8},handDetail:{edge:.85},text:{edge:.5}}},
  qibaishi:{label:'Tề Bạch Thạch',global:base({detail:.3,stroke:.85,length:.7,abstraction:.75,color:.3,texture:.6,edge:.55,swirl:.2}),
    classes:{background:{detail:.1,abstraction:.95,stroke:.15,texture:.4},object:{abstraction:.6},face:{abstraction:.45,detail:.6},animal:{abstraction:.5,detail:.55,stroke:.95},animalDetail:{abstraction:.15,stroke:.9},hair:{abstraction:.6,stroke:.95},text:{abstraction:0}}}
};

const clamp01=v=>v<0?0:v>1?1:v;
function smooth(e0,e1,x){const t=clamp01((x-e0)/(e1-e0||1e-6));return t*t*(3-2*t)}
function clone(o){return JSON.parse(JSON.stringify(o))}

/* The full policy of one artist: {artist, global:{…}, classes:{cls:{…every key…}}, minConfidence:{…}}. */
function policyOf(artist,overrides){
  const a=ARTISTS[artist]||ARTISTS.vangogh,g=Object.assign({},a.global),out={schema:'t17.atelier-policy',version:1,artist:ARTISTS[artist]?artist:'vangogh',global:g,classes:{},minConfidence:Object.assign({},MIN_CONF)};
  for(const c of CLASSES)out.classes[c]=Object.assign({},g,COMMON[c]||{},(a.classes||{})[c]||{});
  if(overrides)apply(out,overrides);
  return out;
}
/* Merge user overrides ({global?, classes?:{cls:{key:v}}, minConfidence?}) into a policy, clamped. */
function apply(p,o){
  if(!o||typeof o!=='object')return p;
  if(o.global)for(const k of KEYS)if(isFinite(o.global[k])){const v=clamp01(+o.global[k]);
    for(const c of CLASSES)if(p.classes[c][k]===p.global[k])p.classes[c][k]=v; // classes that followed the global value keep following it
    p.global[k]=v}
  if(o.classes)for(const c of CLASSES){const r=o.classes[c];if(r&&typeof r==='object')for(const k of KEYS)if(isFinite(r[k]))p.classes[c][k]=clamp01(+r[k])}
  if(o.minConfidence)for(const c of CLASSES)if(isFinite(o.minConfidence[c]))p.minConfidence[c]=clamp01(+o.minConfidence[c]);
  return p;
}
/* Untrusted JSON (a policy file the user loads) -> overrides object with only known keys. */
function sanitize(json){
  if(typeof json==='string')json=JSON.parse(json);
  if(!json||typeof json!=='object')throw new Error('Không phải tệp chính sách Art Atelier');
  if(json.schema&&json.schema!=='t17.atelier-policy')throw new Error('Không phải tệp chính sách Art Atelier ('+json.schema+')');
  const out={};const pick=r=>{const o={};for(const k of KEYS)if(r&&isFinite(r[k]))o[k]=clamp01(+r[k]);return o};
  if(json.global)out.global=pick(json.global);
  if(json.classes&&typeof json.classes==='object'){out.classes={};for(const c of CLASSES)if(json.classes[c])out.classes[c]=pick(json.classes[c])}
  if(json.minConfidence&&typeof json.minConfidence==='object'){out.minConfidence={};for(const c of CLASSES)if(isFinite(json.minConfidence[c]))out.minConfidence[c]=clamp01(+json.minConfidence[c])}
  if(typeof json.artist==='string'&&ARTISTS[json.artist])out.artist=json.artist;
  return out;
}
/* Only what differs from the built-in policy (what a project / export needs to store). */
function diff(artist,p){
  const ref=policyOf(artist),o={};
  for(const k of KEYS)if(Math.abs(p.global[k]-ref.global[k])>1e-4)(o.global=o.global||{})[k]=p.global[k];
  for(const c of CLASSES)for(const k of KEYS)if(Math.abs(p.classes[c][k]-ref.classes[c][k])>1e-4){o.classes=o.classes||{};(o.classes[c]=o.classes[c]||{})[k]=p.classes[c][k]}
  for(const c of CLASSES)if(Math.abs(p.minConfidence[c]-ref.minConfidence[c])>1e-4)(o.minConfidence=o.minConfidence||{})[c]=p.minConfidence[c];
  return o;
}
/* Confidence -> weight. Manual regions (confidence null) count as fully trusted. */
function trust(cls,conf,p){if(conf==null)return 1;const m=(p&&p.minConfidence&&p.minConfidence[cls]!=null)?p.minConfidence[cls]:(MIN_CONF[cls]||0);return smooth(m,m+.25,conf)}

/* Per-pixel fields from a region map ({w,h,layers:[{cls,alpha,weight,policy?}]}, see region-map.js).
   mode 'classic' -> every field is the global value (one uniform filter, the comparison baseline).
   strength (0..1) scales how far regions may move away from the global policy.
   A layer may carry its own policy (Region Directed: the user changed this region); it then replaces the
   class rule inside that layer. Returns {w,h,N,detail,…,label (Uint8 dominant class), regionWeight}. */
function fields(policy,map,mode,strength,W,H){
  const w=map?map.w:W,h=map?map.h:H,N=w*h,out={w,h,N,mode:mode||'assisted'};
  for(const k of KEYS){const a=new Float32Array(N);a.fill(policy.global[k]);out[k]=a}
  out.label=new Uint8Array(N);out.regionWeight=new Float32Array(N);
  if(mode==='classic'||!map||!map.layers||!map.layers.length)return out;
  const s=strength==null?1:clamp01(strength),layers=map.layers.slice().sort((a,b)=>CLASSES.indexOf(a.cls)-CLASSES.indexOf(b.cls)||(a.order||0)-(b.order||0));
  const best=new Float32Array(N);
  for(const L of layers){
    const ci=CLASSES.indexOf(L.cls);if(ci<0)continue;
    const rule=L.policy?Object.assign({},policy.classes[L.cls],L.policy):policy.classes[L.cls],wt=clamp01(L.weight==null?1:L.weight)*(L.policy?1:s),al=L.alpha;
    if(wt<=0)continue;
    const vals=KEYS.map(k=>rule[k]),arrs=KEYS.map(k=>out[k]);
    for(let i=0;i<N;i++){const a=al[i]*wt;if(a<=.002)continue;
      for(let j=0;j<vals.length;j++){const f=arrs[j];f[i]+=(vals[j]-f[i])*a}
      if(a>out.regionWeight[i])out.regionWeight[i]=a;
      if(a>=.35&&a>=best[i]*.6){out.label[i]=ci;best[i]=a}}
  }
  return out;
}
/* Simple statistics of a field inside a mask (reports / UI). */
function meanIn(f,mask){let s=0,n=0;for(let i=0;i<f.length;i++){const m=mask?mask[i]:1;s+=f[i]*m;n+=m}return n>0?s/n:0}

Object.assign(A,{CLASSES,CLASS_VI,KEYS,KEY_VI,MIN_CONF,ARTISTS,policyOf,applyPolicy:apply,sanitizePolicy:sanitize,diffPolicy:diff,trust,fields,meanIn,clone});
if(typeof module==='object'&&module.exports)module.exports=A;
})(typeof globalThis!=='undefined'?globalThis:this);
