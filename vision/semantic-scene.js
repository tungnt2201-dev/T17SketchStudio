/* T17 Semantic Vision — Semantic Scene model (shared data structure for every recognition module).
   Coordinates are normalised to the original image (0..1), so one scene works at preview, export
   and Sketch Focus resolutions. Works in the browser (window.T17Semantic) and in Node (tests).
   A scene is plain JSON: it is saved per image and can be exported / imported. */
(function(root,factory){const node=typeof module==='object'&&module.exports;const FD=node?require('./face-detail.js'):root.T17FaceDetail,RM=node?require('./raster-mask.js'):root.T17RasterMask;const api=factory(FD,RM);if(typeof module==='object'&&module.exports)module.exports=api;else root.T17Semantic=api})(typeof self!=='undefined'?self:this,function(FD,RM){
'use strict';
const SCHEMA='t17.semantic-scene',VERSION=1;
const KINDS=['face','text','object','hand','pose','animal','segment','region','group'];
const clamp01=v=>v<0?0:v>1?1:v;
const r4=v=>Math.round(v*1e4)/1e4;
let counter=0;
const newId=p=>(p||'o')+'_'+Date.now().toString(36)+'_'+(++counter).toString(36)+Math.random().toString(36).slice(2,6);
const now=()=>new Date().toISOString();

function createScene(image){
 return {schema:SCHEMA,version:VERSION,image:{key:String(image&&image.key||''),name:String(image&&image.name||''),width:+(image&&image.width)||0,height:+(image&&image.height)||0},
  objects:[],analyses:[],topologies:{},createdAt:now(),updatedAt:now()};
}
function normBox(b){let x=clamp01(+b.x||0),y=clamp01(+b.y||0),w=Math.max(0,+b.w||0),h=Math.max(0,+b.h||0);w=Math.min(w,1-x);h=Math.min(h,1-y);return {x:r4(x),y:r4(y),w:r4(w),h:r4(h)}}
const DEFAULT_PROTECT={face:{enabled:true,mode:'face',amount:.7},text:{enabled:true,mode:'preserve',amount:1}};
function makeObject(o){
 const kind=KINDS.includes(o.kind)?o.kind:'region';
 const obj={id:o.id||newId(kind[0]),kind,label:String(o.label||kind),name:String(o.name||o.label||kind),confidence:o.confidence==null?null:r4(+o.confidence),
  bbox:normBox(o.bbox||{}),landmarks:o.landmarks?o.landmarks.map(p=>[r4(p[0]),r4(p[1])]):null,landmarkSet:o.landmarkSet||null,
  mask:o.mask||null,maskSource:o.maskSource||(o.mask?'model':'bbox'),features:o.features||null,
  text:o.text==null?null:String(o.text),textClass:o.textClass||null,words:o.words||null,
  faceDetail:o.faceDetail||null,partProtect:o.partProtect||null,parent:o.parent||null,partsEdited:o.partsEdited||null,
  modelId:o.modelId||null,modelVersion:o.modelVersion||null,coords:'normalized',
  userEdited:!!o.userEdited,locked:!!o.locked,hidden:!!o.hidden,
  protect:Object.assign({enabled:false,mode:'none',amount:0},DEFAULT_PROTECT[kind]||{},o.protect||{}),
  source:o.source||{type:o.modelId?'model':'manual',at:now()},members:o.members||null,
  origin:o.origin?normBox(o.origin):(o.modelId&&o.bbox?normBox(o.bbox):null)}; // where the model first found it (kept through manual edits)
 return obj;
}
function touch(s){s.updatedAt=now();return s}
function find(s,id){return s.objects.find(o=>o.id===id)||null}
function addObject(s,o){const obj=makeObject(Object.assign({source:{type:'manual',at:now()},userEdited:true},o));s.objects.push(obj);touch(s);return obj}
// Any change made through here is a manual correction: it is flagged so re-analysis never overwrites it.
const EDITABLE=['label','name','bbox','text','textClass','hidden','locked','protect','mask','landmarks','features','maskSource','partProtect','faceDetail'];
function updateObject(s,id,patch,opts){
 const o=find(s,id);if(!o)return null;if(o.locked&&!(opts&&opts.force)&&Object.keys(patch).some(k=>k!=='locked'&&k!=='hidden'))return o;
 for(const k of Object.keys(patch)){if(!EDITABLE.includes(k))continue;
  if(k==='bbox'){const nb=normBox(Object.assign({},o.bbox,patch.bbox));moveGeometry(o,o.bbox,nb);o.bbox=nb}
  else if(k==='protect')o.protect=Object.assign({},o.protect,patch.protect);
  else if(k==='partProtect')o.partProtect=Object.assign({},o.partProtect||{},patch.partProtect);
  else o[k]=patch[k]}
 const cosmetic=Object.keys(patch).every(k=>k==='hidden'||k==='locked'||k==='protect'||k==='partProtect');
 if(!cosmetic&&!(opts&&opts.silent))o.userEdited=true;
 touch(s);return o;
}
// Moving/resizing a box carries its landmarks, mask polygon and feature polygons along.
function moveGeometry(o,a,b){
 if(!a.w||!a.h)return;const sx=b.w/a.w,sy=b.h/a.h,f=p=>[r4(b.x+(p[0]-a.x)*sx),r4(b.y+(p[1]-a.y)*sy)];
 if(o.landmarks)o.landmarks=o.landmarks.map(f);
 if(o.mask&&o.mask.points)o.mask={type:o.mask.type,points:o.mask.points.map(f)};
 else if(o.mask&&o.mask.type==='raster'&&RM)o.mask=RM.translate(o.mask,a,b);
 if(o.features)for(const k in o.features)o.features[k]=o.features[k].map(f);
 if(o.words)o.words=o.words.map(w=>Object.assign({},w,{bbox:normBox({x:b.x+(w.bbox.x-a.x)*sx,y:b.y+(w.bbox.y-a.y)*sy,w:w.bbox.w*sx,h:w.bbox.h*sy})}));
}
/* ---- Face Details: individual facial parts (eyes, brows, nose, lips…) ---- */
const PART_KEYS=FD?FD.PARTS:['leftEye','rightEye','leftIris','rightIris','leftBrow','rightBrow','nose','lips','mouth','forehead','leftCheek','rightCheek','chin'];
// Replaces one part polygon (manual correction: kept through re-analysis like any edit).
function setPart(s,id,key,points){
 const o=find(s,id);if(!o||o.locked||!Array.isArray(points)||points.length<3||!/^[A-Za-z]{1,30}$/.test(key))return null;
 const f=Object.assign({},o.features||{});f[key]=points.map(p=>[r4(clamp01(p[0])),r4(clamp01(p[1]))]);o.features=f;
 o.partsEdited=[...new Set((o.partsEdited||[]).concat(key))];o.userEdited=true;touch(s);return o;
}
function movePart(s,id,key,dx,dy){const o=find(s,id);if(!o||!o.features||!o.features[key])return null;return setPart(s,id,key,o.features[key].map(p=>[p[0]+dx,p[1]+dy]))}
// Normalised part polygons of a face, e.g. for Art Atelier or exporting masks: {leftEye:[[x,y]…],…}
function faceParts(o,keys){const f=o&&o.features;if(!f)return {};const out={};for(const k of keys||Object.keys(f))if(f[k]&&f[k].length>=3)out[k]=f[k].map(p=>[p[0],p[1]]);return out}
// Copies the chosen parts into separate region objects (own mask, own protection), linked to the face.
function splitParts(s,id,keys){
 const o=find(s,id);if(!o||!o.features)return [];const parts=faceParts(o,keys),made=[];
 for(const [k,poly] of Object.entries(parts)){let x0=1,y0=1,x1=0,y1=0;for(const [x,y] of poly){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y)}
  const r=makeObject({kind:'region',label:'face-part:'+k,name:((FD&&FD.PART_VI[k])||k)+' · '+o.name,bbox:{x:x0,y:y0,w:x1-x0,h:y1-y0},mask:{type:'polygon',points:poly},maskSource:'landmarks',
   parent:o.id,userEdited:true,source:{type:'split',at:now()},protect:{enabled:true,mode:'preserve',amount:.6}});
  s.objects.push(r);made.push(r)}
 touch(s);return made;
}
function removeObject(s,id){const o=find(s,id);if(!o||o.locked)return false;s.objects=s.objects.filter(x=>x.id!==id);touch(s);return true}
const rename=(s,id,name)=>updateObject(s,id,{name});
const relabel=(s,id,label)=>updateObject(s,id,{label});
const setLocked=(s,id,v)=>updateObject(s,id,{locked:!!v});
const setHidden=(s,id,v)=>updateObject(s,id,{hidden:!!v});
function setHiddenKind(s,kind,v){for(const o of s.objects)if(o.kind===kind)o.hidden=!!v;touch(s)}

function union(boxes){let x0=1,y0=1,x1=0,y1=0;for(const b of boxes){x0=Math.min(x0,b.x);y0=Math.min(y0,b.y);x1=Math.max(x1,b.x+b.w);y1=Math.max(y1,b.y+b.h)}return {x:x0,y:y0,w:Math.max(0,x1-x0),h:Math.max(0,y1-y0)}}
// Merge: the members are kept inside the group, so Split restores them exactly.
function merge(s,ids,label){
 const list=ids.map(id=>find(s,id)).filter(Boolean);if(list.length<2)return null;
 const g=makeObject({kind:'group',label:label||'group',name:label||('Nhóm '+list.map(o=>o.name).join(' + ')).slice(0,60),bbox:union(list.map(o=>o.bbox)),
  members:JSON.parse(JSON.stringify(list)),userEdited:true,source:{type:'merge',at:now()},
  protect:list.some(o=>o.protect&&o.protect.enabled)?Object.assign({},list[0].protect):undefined,
  text:list.some(o=>o.text)?list.map(o=>o.text||'').join(' ').trim():null});
 s.objects=s.objects.filter(o=>!ids.includes(o.id));s.objects.push(g);touch(s);return g;
}
function split(s,id){
 const g=find(s,id);if(!g)return null;
 if(g.members&&g.members.length){s.objects=s.objects.filter(o=>o.id!==id);for(const m of g.members)s.objects.push(m);touch(s);return g.members}
 // text line -> one object per word
 if(g.kind==='text'&&g.words&&g.words.length>1){
  const parts=g.words.map(w=>makeObject({kind:'text',label:g.label,name:w.text,text:w.text,textClass:classifyText(w.text),confidence:w.conf,bbox:w.bbox,words:[w],modelId:g.modelId,modelVersion:g.modelVersion,protect:g.protect,userEdited:true}));
  s.objects=s.objects.filter(o=>o.id!==id);s.objects.push(...parts);touch(s);return parts}
 return null;
}
function iou(a,b){const x0=Math.max(a.x,b.x),y0=Math.max(a.y,b.y),x1=Math.min(a.x+a.w,b.x+b.w),y1=Math.min(a.y+a.h,b.y+b.h);const i=Math.max(0,x1-x0)*Math.max(0,y1-y0);const u=a.w*a.h+b.w*b.h-i;return u>0?i/u:0}

// Re-analysis: replaces the module's untouched results, keeps every edited/locked object,
// and skips new detections that duplicate an edited one (IoU > .5, same kind).
function mergeAnalysis(s,run,detections){
 const kept=[],dropped=[];
 for(const o of s.objects){if(o.modelId===run.moduleId&&!o.userEdited&&!o.locked)dropped.push(o);else kept.push(o)}
 const guard=kept.filter(o=>o.modelId===run.moduleId||o.source.type==='manual');
 const added=[];let skipped=0;
 for(const d of detections){const obj=makeObject(Object.assign({},d,{modelId:run.moduleId,modelVersion:run.version,source:{type:'model',at:now()}}));
  if(guard.some(k=>k.kind===obj.kind&&(obj.kind!=='segment'||k.label===obj.label)&&(iou(k.bbox,obj.bbox)>.5||(k.origin&&iou(k.origin,obj.bbox)>.5)))){skipped++;continue}added.push(obj)}
 s.objects=kept.concat(added);
 s.analyses=s.analyses.filter(a=>a.moduleId!==run.moduleId);
 s.analyses.push({moduleId:run.moduleId,version:run.version,at:now(),ms:run.ms||null,loadMs:run.loadMs||null,options:run.options||null,count:added.length});
 if(run.topology)s.topologies[run.topology.id]=run.topology.data;
 touch(s);return {added:added.length,kept:kept.filter(o=>o.modelId===run.moduleId).length,replaced:dropped.length,skipped};
}

function classifyText(t){t=String(t||'').trim();if(!t)return 'text';const d=/\d/.test(t),l=/[^\W\d_]/u.test(t);if(d&&!l)return 'number';if(d&&l)return 'alphanumeric';return 'text'}

// Shape for Sketch Focus / masks (T17FocusMask-compatible, normalised).
function shapeOf(o){
 if(o.mask&&o.mask.type==='raster'&&RM){const p=RM.toPolygons(o.mask,{max:1})[0];if(p)return {type:'polygon',points:p}}
 if(o.mask&&o.mask.points&&o.mask.points.length>=3)return {type:'polygon',points:o.mask.points.map(p=>[p[0],p[1]])};
 const b=o.bbox;if(o.kind==='face')return {type:'ellipse',cx:b.x+b.w/2,cy:b.y+b.h/2,rx:b.w/2,ry:b.h/2};
 return {type:'rect',x0:b.x,y0:b.y,x1:b.x+b.w,y1:b.y+b.h};
}
// Pixel masks become their outer contours (editable polygons); holes are not kept.
function shapesOf(o){if(o.kind==='group'&&o.members)return o.members.flatMap(shapesOf);
 if(o.mask&&o.mask.type==='raster'&&RM){const ps=RM.toPolygons(o.mask);if(ps.length)return ps.map(points=>({type:'polygon',points}))}
 return [shapeOf(o)]}

const MAX_OBJECTS=2000;
// Loads untrusted JSON (imported file or saved project): keeps only known fields, clamps numbers.
function sanitize(json){
 if(!json||json.schema!==SCHEMA)throw new Error('Không phải dữ liệu T17 Semantic Scene');
 if(json.version>VERSION)throw new Error('Dữ liệu được tạo bởi phiên bản mới hơn ('+json.version+')');
 const s=createScene(json.image||{});s.createdAt=String(json.createdAt||s.createdAt);
 const pts=a=>Array.isArray(a)?a.slice(0,5000).filter(p=>Array.isArray(p)&&isFinite(p[0])&&isFinite(p[1])).map(p=>[clamp01(+p[0]),clamp01(+p[1])]):null;
 const one=o=>{const m=makeObject({id:typeof o.id==='string'?o.id.slice(0,80):undefined,kind:o.kind,label:String(o.label||'').slice(0,80),name:String(o.name||'').slice(0,120),confidence:isFinite(o.confidence)?o.confidence:null,
   bbox:o.bbox||{},landmarks:pts(o.landmarks),landmarkSet:typeof o.landmarkSet==='string'?o.landmarkSet.slice(0,60):null,
   mask:o.mask&&o.mask.type==='raster'?(RM?RM.sanitize(o.mask):null):o.mask&&o.mask.points?{type:'polygon',points:pts(o.mask.points)}:null,maskSource:['landmarks','bbox','manual','model','merge','segmentation'].includes(o.maskSource)?o.maskSource:'bbox',
   features:o.features&&typeof o.features==='object'?Object.fromEntries(Object.entries(o.features).slice(0,16).map(([k,v])=>[String(k).slice(0,30),pts(v)||[]])):null,
   text:o.text==null?null:String(o.text).slice(0,5000),textClass:['text','number','alphanumeric'].includes(o.textClass)?o.textClass:null,
   words:Array.isArray(o.words)?o.words.slice(0,500).map(w=>({text:String(w.text||'').slice(0,200),conf:isFinite(w.conf)?+w.conf:null,bbox:normBox(w.bbox||{})})):null,
   faceDetail:FD&&o.faceDetail?FD.sanitize(o.faceDetail):null,partProtect:FD&&o.partProtect?FD.sanitizeWeights(o.partProtect):null,parent:typeof o.parent==='string'?o.parent.slice(0,80):null,
   modelId:typeof o.modelId==='string'?o.modelId.slice(0,64):null,modelVersion:typeof o.modelVersion==='string'?o.modelVersion.slice(0,20):null,
   userEdited:!!o.userEdited,locked:!!o.locked,hidden:!!o.hidden,origin:o.origin&&typeof o.origin==='object'?o.origin:null,
   protect:o.protect?{enabled:!!o.protect.enabled,mode:['face','preserve','stylize','hide','none'].includes(o.protect.mode)?o.protect.mode:'none',amount:clamp01(+o.protect.amount||0)}:undefined,
   source:o.source&&typeof o.source==='object'?{type:['model','manual','merge','split'].includes(o.source.type)?o.source.type:'manual',at:String(o.source.at||'')}:undefined,
   members:null});
  if(Array.isArray(o.members)&&o.kind==='group')m.members=o.members.slice(0,100).map(one);
  if(Array.isArray(o.partsEdited))m.partsEdited=o.partsEdited.filter(k=>typeof k==='string'&&/^[A-Za-z]{1,30}$/.test(k)).slice(0,16);return m};
 s.objects=(Array.isArray(json.objects)?json.objects:[]).slice(0,MAX_OBJECTS).map(one);
 s.analyses=(Array.isArray(json.analyses)?json.analyses:[]).slice(0,50).map(a=>({moduleId:String(a.moduleId||'').slice(0,64),version:String(a.version||'').slice(0,20),at:String(a.at||''),ms:isFinite(a.ms)?+a.ms:null,count:isFinite(a.count)?+a.count:null}));
 if(json.topologies&&typeof json.topologies==='object')for(const [k,v] of Object.entries(json.topologies).slice(0,8)){if(v&&Array.isArray(v.edges))s.topologies[String(k).slice(0,60)]={edges:v.edges.slice(0,4000).filter(e=>Array.isArray(e)&&Number.isInteger(e[0])&&Number.isInteger(e[1])).map(e=>[e[0],e[1]])}}
 s.updatedAt=String(json.updatedAt||s.updatedAt);return s;
}
// Lists which modules a scene came from, and whether each is currently usable.
function moduleStatus(s,installed){const ids=[...new Set(s.objects.map(o=>o.modelId).filter(Boolean))];return ids.map(id=>({id,available:!!(installed&&installed(id))}))}
function toJSON(s){return JSON.stringify(s,null,1)}
function textOf(s){return s.objects.filter(o=>o.text&&(o.kind==='text'||o.kind==='group')).sort((a,b)=>(a.bbox.y-b.bbox.y)||(a.bbox.x-b.bbox.x)).map(o=>o.text).join('\n')}

return {SCHEMA,VERSION,KINDS,PART_KEYS,setPart,movePart,faceParts,splitParts,createScene,makeObject,addObject,updateObject,removeObject,rename,relabel,setLocked,setHidden,setHiddenKind,merge,split,mergeAnalysis,iou,classifyText,shapeOf,shapesOf,sanitize,moduleStatus,toJSON,textOf,find,newId};
});
