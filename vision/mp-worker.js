/* T17 Semantic Vision — MediaPipe inference worker (Face, Object, Hand, Pose).
   Runs off the UI thread. Loads the runtime and model bytes only from t17m:// (verified, installed,
   enabled modules); it has no Node.js, file-system or network access. CPU (XNNPACK) by default,
   GPU delegate only when asked, with automatic CPU fallback. */
(function(){ // own scope: runtime scripts loaded with importScripts share the global lexical scope
'use strict';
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
// Orders a closed set of edges (e.g. FACE_OVAL) into a polygon loop of landmark indices.
function loopOf(list){const e=edgesOf(list);if(!e.length)return [];const nx=new Map();for(const [a,b] of e){if(!nx.has(a))nx.set(a,[]);if(!nx.has(b))nx.set(b,[]);nx.get(a).push(b);nx.get(b).push(a)}
 const start=e[0][0],out=[start];let prev=-1,cur=start;for(let i=0;i<e.length+2;i++){const n=(nx.get(cur)||[]).find(v=>v!==prev&&(v!==start||out.length>2));if(n==null||n===start)break;out.push(n);prev=cur;cur=n}return out}
const NOSE=[168,6,197,195,5,4,1,19,94,2,98,97,326,327,294,278,344,440,275,45,220,115,48,64];
function hull(points){const p=points.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);if(p.length<3)return p;const cr=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);const lo=[],up=[];for(const q of p){while(lo.length>=2&&cr(lo[lo.length-2],lo[lo.length-1],q)<=0)lo.pop();lo.push(q)}for(let i=p.length-1;i>=0;i--){const q=p[i];while(up.length>=2&&cr(up[up.length-2],up[up.length-1],q)<=0)up.pop();up.push(q)}up.pop();lo.pop();return lo.concat(up)}
function boxOf(pts){let x0=1,y0=1,x1=0,y1=0;for(const [x,y] of pts){if(x<x0)x0=x;if(y<y0)y0=y;if(x>x1)x1=x;if(y>y1)y1=y}return {x:Math.max(0,x0),y:Math.max(0,y0),w:Math.max(0,Math.min(1,x1)-Math.max(0,x0)),h:Math.max(0,Math.min(1,y1)-Math.max(0,y0))}}
function canvasOf(src,w,h,sx,sy,sw,sh){const c=new OffscreenCanvas(Math.max(1,Math.round(w)),Math.max(1,Math.round(h)));const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(src,sx||0,sy||0,sw||src.width,sh||src.height,0,0,c.width,c.height);return c}
function iou(a,b){const x0=Math.max(a.x,b.x),y0=Math.max(a.y,b.y),x1=Math.min(a.x+a.w,b.x+b.w),y1=Math.min(a.y+a.h,b.y+b.h);const i=Math.max(0,x1-x0)*Math.max(0,y1-y0);return i/(a.w*a.h+b.w*b.h-i||1)}
function nms(list,th){list.sort((a,b)=>b.score-a.score);const out=[];for(const d of list)if(!out.some(o=>iou(o.box,d.box)>th))out.push(d);return out}

const LOADERS={
 async face(files,opt){
  const det=await create(V.FaceDetector,await bytes(files.detector),{minDetectionConfidence:opt.minConfidence||.5,minSuppressionThreshold:.3},opt.gpu);
  const lm=await create(V.FaceLandmarker,await bytes(files.landmarker),{numFaces:1,minFaceDetectionConfidence:.3,minFacePresenceConfidence:.3},opt.gpu);
  const F=V.FaceLandmarker,oval=loopOf(F.FACE_LANDMARKS_FACE_OVAL);
  const feats={leftEye:loopOf(F.FACE_LANDMARKS_LEFT_EYE),rightEye:loopOf(F.FACE_LANDMARKS_RIGHT_EYE),lips:loopOf(F.FACE_LANDMARKS_LIPS).slice(0,40),leftBrow:loopOf(F.FACE_LANDMARKS_LEFT_EYEBROW),rightBrow:loopOf(F.FACE_LANDMARKS_RIGHT_EYEBROW)};
  return {objs:{det:det.obj,lm:lm.obj},delegate:det.delegate,topology:{id:'mediapipe-face-478',data:{edges:edgesOf(F.FACE_LANDMARKS_CONTOURS)}},oval,feats};
 },
 async object(files,opt){const o=await create(V.ObjectDetector,await bytes(Object.values(files)[0]),{scoreThreshold:opt.minConfidence||.35,maxResults:60},opt.gpu);return {objs:{od:o.obj},delegate:o.delegate}},
 async hand(files,opt){const o=await create(V.HandLandmarker,await bytes(Object.values(files)[0]),{numHands:opt.max||4,minHandDetectionConfidence:.4},opt.gpu);return {objs:{hl:o.obj},delegate:o.delegate,topology:{id:'mediapipe-hand-21',data:{edges:edgesOf(V.HandLandmarker.HAND_CONNECTIONS)}}}},
 async pose(files,opt){const o=await create(V.PoseLandmarker,await bytes(Object.values(files)[0]),{numPoses:opt.max||4,minPoseDetectionConfidence:.4},opt.gpu);return {objs:{pl:o.obj},delegate:o.delegate,topology:{id:'mediapipe-pose-33',data:{edges:edgesOf(V.PoseLandmarker.POSE_CONNECTIONS)}}}}
};

const RUN={
 face(t,bmp,opt){
  const W=bmp.width,H=bmp.height,small=canvasOf(bmp,...fit(W,H,1280));
  let raw=t.objs.det.detect(small).detections.map(d=>({box:{x:d.boundingBox.originX/small.width,y:d.boundingBox.originY/small.height,w:d.boundingBox.width/small.width,h:d.boundingBox.height/small.height},score:d.categories[0]?d.categories[0].score:0}));
  if(opt.smallFaces!==false&&Math.max(W,H)>=900){ // overlapping 2x2 tiles find faces that are small in the full frame
   for(const [tx,ty] of [[0,0],[.45,0],[0,.45],[.45,.45]]){const tw=W*.55,th=H*.55,c=canvasOf(bmp,...fit(tw,th,1024),tx*W,ty*H,tw,th);
    for(const d of t.objs.det.detect(c).detections)raw.push({box:{x:tx+d.boundingBox.originX/c.width*.55,y:ty+d.boundingBox.originY/c.height*.55,w:d.boundingBox.width/c.width*.55,h:d.boundingBox.height/c.height*.55},score:(d.categories[0]?d.categories[0].score:0)*.98})}
  }
  raw=nms(raw,.3).filter(d=>d.score>=(opt.minConfidence||.5)).slice(0,opt.maxFaces||30);
  if(!raw.length){const r=t.objs.lm.detect(small);if(r.faceLandmarks.length)raw=[{box:boxOf(r.faceLandmarks[0].map(p=>[p.x,p.y])),score:null,pts:r.faceLandmarks[0].map(p=>[p.x,p.y])}]}
  return raw.map(d=>{
   let pts=d.pts||null;
   if(!pts&&opt.landmarks!==false){ // landmarks on an enlarged square crop around each face
    const cx=(d.box.x+d.box.w/2)*W,cy=(d.box.y+d.box.h/2)*H,s=Math.max(d.box.w*W,d.box.h*H)*1.9,x0=cx-s/2,y0=cy-s/2,size=Math.min(512,Math.max(256,s));
    const c=canvasOf(bmp,size,size,x0,y0,s,s),r=t.objs.lm.detect(c);
    if(r.faceLandmarks.length)pts=r.faceLandmarks[0].map(p=>[(x0+p.x*s)/W,(y0+p.y*s)/H]);
   }
   const o={kind:'face',label:'face',confidence:d.score,bbox:d.box,maskSource:'bbox'};
   if(pts){o.landmarks=pts;o.landmarkSet='mediapipe-face-478';o.mask={type:'polygon',points:t.oval.map(i=>pts[i])};o.maskSource='landmarks';
    o.features={leftEye:t.feats.leftEye.map(i=>pts[i]),rightEye:t.feats.rightEye.map(i=>pts[i]),lips:t.feats.lips.map(i=>pts[i]),nose:hull(NOSE.map(i=>pts[i])),leftBrow:t.feats.leftBrow.map(i=>pts[i]),rightBrow:t.feats.rightBrow.map(i=>pts[i])};
    const lb=boxOf(o.mask.points);if(d.score==null)o.bbox=lb}
   return o;
  });
 },
 object(t,bmp){const c=canvasOf(bmp,...fit(bmp.width,bmp.height,1280));return t.objs.od.detect(c).detections.map(d=>({kind:'object',label:d.categories[0]?d.categories[0].categoryName:'object',confidence:d.categories[0]?d.categories[0].score:null,bbox:{x:d.boundingBox.originX/c.width,y:d.boundingBox.originY/c.height,w:d.boundingBox.width/c.width,h:d.boundingBox.height/c.height},maskSource:'bbox'}))},
 hand(t,bmp){const c=canvasOf(bmp,...fit(bmp.width,bmp.height,1280)),r=t.objs.hl.detect(c);return r.landmarks.map((l,i)=>{const pts=l.map(p=>[p.x,p.y]),h=r.handedness[i]&&r.handedness[i][0];return {kind:'hand',label:h?(h.categoryName==='Left'?'hand-left':'hand-right'):'hand',confidence:h?h.score:null,bbox:pad(boxOf(pts),.15),landmarks:pts,landmarkSet:'mediapipe-hand-21',maskSource:'bbox'}})},
 pose(t,bmp){const c=canvasOf(bmp,...fit(bmp.width,bmp.height,1280)),r=t.objs.pl.detect(c);return r.landmarks.map(l=>{const pts=l.map(p=>[p.x,p.y]);const vis=l.reduce((s,p)=>s+(p.visibility||0),0)/l.length;return {kind:'pose',label:'person-pose',confidence:vis,bbox:pad(boxOf(pts),.06),landmarks:pts,landmarkSet:'mediapipe-pose-33',maskSource:'bbox'}})}
};
function fit(w,h,max){const s=Math.min(1,max/Math.max(w,h));return [w*s,h*s]}
function pad(b,p){const x=Math.max(0,b.x-b.w*p),y=Math.max(0,b.y-b.h*p);return {x,y,w:Math.min(1-x,b.w*(1+2*p)),h:Math.min(1-y,b.h*(1+2*p))}}

self.onmessage=async ev=>{const m=ev.data;try{
 if(m.type==='init'){initRuntime(m.files);post({type:'ok',job:m.job});return}
 if(m.type==='load'){const cur=tasks.get(m.task);if(cur&&cur.moduleId===m.moduleId&&cur.version===m.version){post({type:'ok',job:m.job,cached:true});return}
  if(cur)for(const o of Object.values(cur.objs))try{o.close()}catch(e){}
  const t0=performance.now(),t=await LOADERS[m.task](m.files,m.options||{});t.moduleId=m.moduleId;t.version=m.version;tasks.set(m.task,t);
  post({type:'ok',job:m.job,ms:Math.round(performance.now()-t0),delegate:t.delegate,topology:t.topology||null});return}
 if(m.type==='run'){const t=tasks.get(m.task);if(!t)throw new Error('Task chưa nạp: '+m.task);const t0=performance.now();
  const out=RUN[m.task](t,m.bitmap,m.options||{});m.bitmap.close&&m.bitmap.close();post({type:'ok',job:m.job,detections:out,ms:Math.round(performance.now()-t0),delegate:t.delegate});return}
 if(m.type==='unload'){const t=tasks.get(m.task);if(t){for(const o of Object.values(t.objs))try{o.close()}catch(e){}tasks.delete(m.task)}post({type:'ok',job:m.job});return}
 throw new Error('Unknown message '+m.type);
}catch(e){post({type:'error',job:m.job,error:String(e&&e.message||e)})}};
})();
