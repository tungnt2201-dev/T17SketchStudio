/* T17 Semantic Vision — MediaPipe inference worker (Face, Object, Hand, Pose).
   Runs off the UI thread. Loads the runtime and model bytes only from t17m:// (verified, installed,
   enabled modules); it has no Node.js, file-system or network access. CPU (XNNPACK) by default,
   GPU delegate only when asked, with automatic CPU fallback. */
(function(){ // own scope: runtime scripts loaded with importScripts share the global lexical scope
'use strict';
importScripts('face-detail.js','raster-mask.js','face-verify.js');const FD=self.T17FaceDetail,RM=self.T17RasterMask,FV=self.T17FaceVerify;
let V=null,fileset=null;const tasks=new Map();// task -> {moduleId,version,objs:{}}
const post=(m,t)=>self.postMessage(m,t||[]);
async function bytes(url){const r=await fetch(url,{cache:'no-store'});if(!r.ok)throw new Error('Không đọc được model ('+r.status+'): '+url.split('/').pop());return new Uint8Array(await r.arrayBuffer())}
function initRuntime(files){
 if(V)return;self.exports={};self.module={exports:self.exports};
 importScripts(files['vision_bundle.cjs']);V=self.exports;delete self.module;delete self.exports;
 fileset={wasmLoaderPath:files['vision_wasm_internal.js'],wasmBinaryPath:files['vision_wasm_internal.wasm']};
}
async function create(Cls,buf,extra,gpu){
 const mk=d=>Cls.createFromOptions(fileset,Object.assign({baseOptions:{modelAssetBuffer:buf,delegate:d},runningMode:'IMAGE'},extra));
 if(gpu){try{return {obj:await mk('GPU'),delegate:'GPU'}}catch(e){/* fall back */}}
 return {obj:await mk('CPU'),delegate:'CPU'};
}
function edgesOf(list){return (list||[]).map(c=>[c.start,c.end])}
function boxOf(pts){let x0=1,y0=1,x1=0,y1=0;for(const [x,y] of pts){if(x<x0)x0=x;if(y<y0)y0=y;if(x>x1)x1=x;if(y>y1)y1=y}return {x:Math.max(0,x0),y:Math.max(0,y0),w:Math.max(0,Math.min(1,x1)-Math.max(0,x0)),h:Math.max(0,Math.min(1,y1)-Math.max(0,y0))}}
function canvasOf(src,w,h,sx,sy,sw,sh){const c=new OffscreenCanvas(Math.max(1,Math.round(w)),Math.max(1,Math.round(h)));const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(src,sx||0,sy||0,sw||src.width,sh||src.height,0,0,c.width,c.height);return c}
const iou=FV.iou;
function nms(list,th){list.sort((a,b)=>b.score-a.score);const out=[];for(const d of list)if(!out.some(o=>iou(o.box,d.box)>th))out.push(d);return out}

const LOADERS={
 async face(files,opt){
  const det=await create(V.FaceDetector,await bytes(files.detector),{minDetectionConfidence:.3,minSuppressionThreshold:.3},opt.gpu);
  // the face_landmarker.task bundle also carries the blendshape model and the face geometry pipeline
  const lm=await create(V.FaceLandmarker,await bytes(files.landmarker),{numFaces:1,minFaceDetectionConfidence:.3,minFacePresenceConfidence:.3,outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true},opt.gpu);
  const F=V.FaceLandmarker;
  return {objs:{det:det.obj,lm:lm.obj},delegate:det.delegate,topology:{id:'mediapipe-face-478',data:{edges:edgesOf(F.FACE_LANDMARKS_CONTOURS)}}};
 },
 async object(files,opt){const o=await create(V.ObjectDetector,await bytes(Object.values(files)[0]),{scoreThreshold:opt.minConfidence||.35,maxResults:60},opt.gpu);return {objs:{od:o.obj},delegate:o.delegate}},
 async hand(files,opt){const o=await create(V.HandLandmarker,await bytes(Object.values(files)[0]),{numHands:opt.max||4,minHandDetectionConfidence:.4},opt.gpu);return {objs:{hl:o.obj},delegate:o.delegate,topology:{id:'mediapipe-hand-21',data:{edges:edgesOf(V.HandLandmarker.HAND_CONNECTIONS)}}}},
 async segment(files,opt){const o=await create(V.ImageSegmenter,await bytes(files.segmenter),{outputConfidenceMasks:true,outputCategoryMask:false},opt.gpu);
  // the selfie model labels any texture as "person"; a face detector gates it (Person Segmentation depends on Face Vision)
  const fd=files.detector?await create(V.FaceDetector,await bytes(files.detector),{minDetectionConfidence:.3,minSuppressionThreshold:.3},opt.gpu):null;
  return {objs:fd?{seg:o.obj,fd:fd.obj}:{seg:o.obj},delegate:o.delegate,labels:o.obj.getLabels()}},
 async interactive(files,opt){const o=await create(V.InteractiveSegmenter,await bytes(files.interactive),{},false);return {objs:{is:o.obj},delegate:o.delegate,imageKey:null}},
 async animal(files,opt){
  const od=await create(V.ObjectDetector,await bytes(files['efficientdet_lite0.tflite']),{scoreThreshold:opt.minConfidence||.35,maxResults:40},opt.gpu);
  const dl=await create(V.ImageSegmenter,await bytes(files.deeplab),{outputConfidenceMasks:true,outputCategoryMask:false},opt.gpu);
  return {objs:{od:od.obj,dl:dl.obj},delegate:od.delegate,labels:dl.obj.getLabels()};
 },
 async pose(files,opt){const o=await create(V.PoseLandmarker,await bytes(Object.values(files)[0]),{numPoses:opt.max||4,minPoseDetectionConfidence:.4},opt.gpu);return {objs:{pl:o.obj},delegate:o.delegate,topology:{id:'mediapipe-pose-33',data:{edges:edgesOf(V.PoseLandmarker.POSE_CONNECTIONS)}}}}
};

/* ---------- faces: first look, then a second look at every candidate (face-verify.js) ---------- */
// first look: the whole picture, plus overlapping 2x2 tiles that find faces small in the full frame
function faceCandidates(det,bmp,tiles){
 const W=bmp.width,H=bmp.height,raw=[];
 const look=(tx,ty,tw,th,max,k)=>{const c=canvasOf(bmp,...fit(W*tw,H*th,max),tx*W,ty*H,W*tw,H*th);
  for(const d of det.detect(c).detections){const b=d.boundingBox;raw.push({box:{x:tx+b.originX/c.width*tw,y:ty+b.originY/c.height*th,w:b.width/c.width*tw,h:b.height/c.height*th},score:(d.categories[0]?d.categories[0].score:0)*k})}};
 look(0,0,1,1,1280,1);
 if(tiles&&Math.max(W,H)>=900)for(const [tx,ty] of [[0,0],[.45,0],[0,.45],[.45,.45]])look(tx,ty,.55,.55,1024,.98);
 return nms(raw.filter(d=>d.score>=FV.CANDIDATE),FV.SAME_IOU);
}
// square crop of side zoom x box around the box; map() turns crop coordinates (0-1) back into image coordinates
function cropAround(bmp,box,zoom){
 const W=bmp.width,H=bmp.height,s=Math.max(box.w*W,box.h*H)*zoom,x0=(box.x+box.w/2)*W-s/2,y0=(box.y+box.h/2)*H-s/2,size=Math.min(512,Math.max(256,s));
 return {c:canvasOf(bmp,size,size,x0,y0,s,s),map:(x,y)=>[(x0+x*s)/W,(y0+y*s)/H]};
}
// best score of a detection at the same place in the enlarged crops
function lookAgain(det,crops,box){
 let best=0;
 for(const {c,map} of crops)for(const d of det.detect(c).detections){const b=d.boundingBox,[x,y]=map(b.originX/c.width,b.originY/c.height),[x1,y1]=map((b.originX+b.width)/c.width,(b.originY+b.height)/c.height);
  if(iou({x,y,w:x1-x,h:y1-y},box)>FV.SAME_IOU)best=Math.max(best,d.categories[0]?d.categories[0].score:0)}
 return best;
}
const meshIn=(lm,crop)=>{const r=lm.detect(crop.c);return r.faceLandmarks.length?{pts:r.faceLandmarks[0].map(p=>crop.map(p.x,p.y)),extra:extraOf(r)}:null};

const RUN={
 // returns the faces; meta.uncertain counts candidates that failed the second look (listed only with opt.uncertain)
 face(t,bmp,opt,meta){
  const W=bmp.width,H=bmp.height,max=opt.maxFaces||30,out=[];let unsure=0;
  const cands=faceCandidates(t.objs.det,bmp,opt.smallFaces!==false);
  const confirm=d=>{
   const crops=FV.ZOOMS.map(z=>cropAround(bmp,d.box,z)),again=d.score!=null&&d.score>=FV.SURE?0:lookAgain(t.objs.det,crops,d.box);
   // the mesh runs on the tighter crop; the wider one is a second chance for tilted faces
   let m=null,over=0;for(const c of crops){const r=meshIn(t.objs.lm,c);if(!r)continue;const f=iou(boxOf(r.pts),d.box);if(!m||f>over){m=r;over=f}if(over>FV.MESH_IOU)break}
   const v=FV.verdict({score:d.score,again,mesh:over});
   if(v==='reject')return;
   if(v==='uncertain'){unsure++;if(!opt.uncertain)return}
   const o={kind:'face',label:v==='face'?'face':'face-uncertain',confidence:d.score,bbox:d.box,maskSource:'bbox'};
   if(m&&over>FV.MESH_IOU&&opt.landmarks!==false){o.landmarks=m.pts;o.landmarkSet='mediapipe-face-478';o.raw=m.extra||{};FD.enrich(o,W,H)} // parts, oval mask, pose, gaze, expression
   out.push(o);
  };
  for(const d of cands){if(out.length>=max)break;confirm(d)}
  if(!cands.length){ // the mesh model has its own finder: a last try, confirmed like any other candidate
   const r=t.objs.lm.detect(canvasOf(bmp,...fit(W,H,1280)));if(r.faceLandmarks.length)confirm({box:boxOf(r.faceLandmarks[0].map(p=>[p.x,p.y])),score:null})}
  meta.uncertain=unsure;return out;
 },
 object(t,bmp){const c=canvasOf(bmp,...fit(bmp.width,bmp.height,1280));return t.objs.od.detect(c).detections.map(d=>({kind:'object',label:d.categories[0]?d.categories[0].categoryName:'object',confidence:d.categories[0]?d.categories[0].score:null,bbox:{x:d.boundingBox.originX/c.width,y:d.boundingBox.originY/c.height,w:d.boundingBox.width/c.width,h:d.boundingBox.height/c.height},maskSource:'bbox'}))},
 hand(t,bmp){const c=canvasOf(bmp,...fit(bmp.width,bmp.height,1280)),r=t.objs.hl.detect(c);return r.landmarks.map((l,i)=>{const pts=l.map(p=>[p.x,p.y]),h=r.handedness[i]&&r.handedness[i][0];return {kind:'hand',label:h?(h.categoryName==='Left'?'hand-left':'hand-right'):'hand',confidence:h?h.score:null,bbox:pad(boxOf(pts),.15),landmarks:pts,landmarkSet:'mediapipe-hand-21',maskSource:'bbox'}})},
 segment(t,bmp,opt){const c=canvasOf(bmp,...fit(bmp.width,bmp.height,1024));
  if(t.objs.fd&&opt.requireFace!==false&&!faceCandidates(t.objs.fd,bmp,true).some(d=>FV.isFace({score:d.score,again:d.score>=FV.SURE?0:lookAgain(t.objs.fd,FV.ZOOMS.map(z=>cropAround(bmp,d.box,z)),d.box),mesh:0})))return [];
  const r=t.objs.seg.segment(c),ms=(r.confidenceMasks||[]).map(maskData);try{r.close&&r.close()}catch(e){}
  if(!ms.length)return [];const W=ms[0].w,H=ms[0].h,labels=t.labels||[],out=[];
  const bg=labels.indexOf('background')>=0?labels.indexOf('background'):0;
  const person=new Float32Array(W*H);for(let i=0;i<person.length;i++)person[i]=1-ms[bg].d[i];
  const add=(label,d)=>{const m=RM.fromAlpha(d,W,H,{minPixels:Math.max(24,W*H*.0008)});if(!m)return;
   out.push({kind:'segment',label,name:SEG_VI[label]||label,confidence:meanIn(d,.5),bbox:Object.assign({},m.box),mask:m,maskSource:'segmentation'})};
  add('person',person);
  ms.forEach((m,i)=>{if(i===bg)return;add(labels[i]||('class-'+i),m.d)});
  return out;
 },
 interactive(t,bmp,opt){const key=opt.imageKey||null;
  if(!key||t.imageKey!==key){const c=canvasOf(bmp,...fit(bmp.width,bmp.height,1024));t.objs.is.setImage(c);t.imageKey=key}
  const {d,w,h}=strokeMask(t.objs.is,opt.strokes||[]);const m=RM.fromAlpha(d,w,h,{minPixels:16});if(!m)return [];
  return [{kind:'region',label:'magic-select',name:'Vùng chọn (Magic Select)',confidence:meanIn(d,.5),bbox:Object.assign({},m.box),mask:m,maskSource:'segmentation'}];
 },
 animal(t,bmp){const c=canvasOf(bmp,...fit(bmp.width,bmp.height,1024));const dets=t.objs.od.detect(c).detections.filter(d=>d.categories[0]&&ANIMALS[d.categories[0].categoryName]);
  if(!dets.length)return [];
  // DeepLab-v3 (Pascal VOC) gives pixel masks for bird, cat, cow, dog, horse, sheep
  const r=t.objs.dl.segment(c),ms=(r.confidenceMasks||[]).map(maskData);try{r.close&&r.close()}catch(e){}const labels=t.labels||[];
  return dets.map(d=>{const cat=d.categories[0],b={x:d.boundingBox.originX/c.width,y:d.boundingBox.originY/c.height,w:d.boundingBox.width/c.width,h:d.boundingBox.height/c.height};
   const o={kind:'animal',label:cat.categoryName,name:ANIMALS[cat.categoryName],confidence:cat.score,bbox:b,maskSource:'bbox'};
   const li=labels.indexOf(cat.categoryName),src=li>=0&&ms[li];
   if(src){const {w,h}=src,a=new Float32Array(src.d);const px0=Math.floor((b.x-b.w*.05)*w),px1=Math.ceil((b.x+b.w*1.05)*w),py0=Math.floor((b.y-b.h*.05)*h),py1=Math.ceil((b.y+b.h*1.05)*h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(x<px0||x>px1||y<py0||y>py1)a[y*w+x]=0;
    const m=RM.fromAlpha(a,w,h,{minPixels:16});if(m&&RM.area(m)>b.w*b.h*.1){o.mask=m;o.maskSource='segmentation'}}
   return o});
 },
 pose(t,bmp){const c=canvasOf(bmp,...fit(bmp.width,bmp.height,1280)),r=t.objs.pl.detect(c);return r.landmarks.map(l=>{const pts=l.map(p=>[p.x,p.y]);const vis=l.reduce((s,p)=>s+(p.visibility||0),0)/l.length;return {kind:'pose',label:'person-pose',confidence:vis,bbox:pad(boxOf(pts),.06),landmarks:pts,landmarkSet:'mediapipe-pose-33',maskSource:'bbox'}})}
};
// blendshape scores {name:score} and the 4x4 facial transformation matrix (rotation of the head)
function extraOf(r){const b=r.faceBlendshapes&&r.faceBlendshapes[0],m=r.facialTransformationMatrixes&&r.facialTransformationMatrixes[0];
 return {blendshapes:b?Object.fromEntries(b.categories.map(c=>[c.categoryName,c.score])):null,matrix:m&&m.data?Array.from(m.data):null}}
// MPMask -> Float32Array (copy) and release the mask
function maskData(m){const d=m.getAsFloat32Array().slice();const w=m.width,h=m.height;try{m.close()}catch(e){}return {d,w,h}}
const SEG_VI={hair:'Tóc','body-skin':'Da người','face-skin':'Da mặt',clothes:'Quần áo',others:'Phụ kiện',person:'Người'};
const ANIMALS={bird:'Chim',cat:'Mèo',dog:'Chó',horse:'Ngựa',sheep:'Cừu',cow:'Bò',elephant:'Voi',bear:'Gấu',zebra:'Ngựa vằn',giraffe:'Hươu cao cổ'};
function meanIn(d,th){let s=0,n=0;for(const v of d)if(v>=th){s+=v;n++}return n?s/n:null}
// positive / negative strokes (normalised points) -> one mask over the whole image
function strokeMask(is,strokes){const BM=V.BrushMode||{POSITIVE:1,NEGATIVE:2};
 const list=strokes.filter(s=>s.points&&s.points.length).map(s=>({brushMode:s.negative?BM.NEGATIVE:BM.POSITIVE,point:s.points.map(p=>({x:Math.min(1,Math.max(0,p[0])),y:Math.min(1,Math.max(0,p[1]))})),isCompleted:true}));
 if(!list.some(s=>s.brushMode===BM.POSITIVE))throw new Error('Cần ít nhất một nét chọn (+)');
 return maskData(is.segment(list))}
function fit(w,h,max){const s=Math.min(1,max/Math.max(w,h));return [w*s,h*s]}
function pad(b,p){const x=Math.max(0,b.x-b.w*p),y=Math.max(0,b.y-b.h*p);return {x,y,w:Math.min(1-x,b.w*(1+2*p)),h:Math.min(1-y,b.h*(1+2*p))}}

self.onmessage=async ev=>{const m=ev.data;try{
 if(m.type==='init'){initRuntime(m.files);post({type:'ok',job:m.job});return}
 if(m.type==='load'){const cur=tasks.get(m.task);if(cur&&cur.moduleId===m.moduleId&&cur.version===m.version){post({type:'ok',job:m.job,cached:true});return}
  if(cur)for(const o of Object.values(cur.objs))try{o.close()}catch(e){}
  const t0=performance.now(),t=await LOADERS[m.task](m.files,m.options||{});t.moduleId=m.moduleId;t.version=m.version;tasks.set(m.task,t);
  post({type:'ok',job:m.job,ms:Math.round(performance.now()-t0),delegate:t.delegate,topology:t.topology||null});return}
 if(m.type==='run'){const t=tasks.get(m.task);if(!t)throw new Error('Task chưa nạp: '+m.task);const t0=performance.now();
  const meta={},out=RUN[m.task](t,m.bitmap,m.options||{},meta);m.bitmap.close&&m.bitmap.close();post({type:'ok',job:m.job,detections:out,meta,ms:Math.round(performance.now()-t0),delegate:t.delegate});return}
 if(m.type==='unload'){const t=tasks.get(m.task);if(t){for(const o of Object.values(t.objs))try{o.close()}catch(e){}tasks.delete(m.task)}post({type:'ok',job:m.job});return}
 throw new Error('Unknown message '+m.type);
}catch(e){post({type:'error',job:m.job,error:String(e&&e.message||e)})}};
})();
