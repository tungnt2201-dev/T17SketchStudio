/* T17 Semantic Vision — Face Details: facial parts, head pose, gaze, expression and measurements
   derived from the 478-point MediaPipe face mesh (plus the landmarker's own blendshape scores and
   facial transformation matrix when available).
   This describes the GEOMETRY of a face in one picture. It does not recognise who the person is and
   does not estimate age, gender, ethnicity or emotions: "smile" or "eyes closed" are shape measurements.
   "Left"/"right" parts are the person's own left/right (a frontal photo shows their left eye on the
   image's right side). Works in the browser (window.T17FaceDetail) and in Node (tests). */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.T17FaceDetail=api})(typeof self!=='undefined'?self:this,function(){
'use strict';
const LANDMARK_SET='mediapipe-face-478';
// Landmark index loops of the MediaPipe 478-point topology (closed polygons, image order).
const OVAL=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
const LOOPS={
 rightEye:[33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246],
 leftEye:[263,249,390,373,374,380,381,382,362,398,384,385,386,387,388,466],
 rightIris:[469,470,471,472],leftIris:[474,475,476,477],
 rightBrow:[46,53,52,65,55,107,66,105,63,70],leftBrow:[276,283,282,295,285,336,296,334,293,300],
 lips:[61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185],
 mouth:[78,95,88,178,87,14,317,402,318,324,308,415,310,311,312,13,82,81,80,191],
 forehead:[162,21,54,103,67,109,10,338,297,332,284,251,389,300,293,334,296,336,107,66,105,63,70],
 rightCheek:[33,7,163,144,145,153,154,155,133,98,61,58,132,93,234,127],
 leftCheek:[263,249,390,373,374,380,381,382,362,327,291,288,361,323,454,356],
 chin:[61,146,91,181,84,17,314,405,321,375,291,365,379,378,400,377,152,148,176,149,150,136]
};
const NOSE=[168,6,197,195,5,4,1,19,94,2,98,97,326,327,294,278,344,440,275,45,220,115,48,64];
const PARTS=['leftEye','rightEye','leftIris','rightIris','leftBrow','rightBrow','nose','lips','mouth','forehead','leftCheek','rightCheek','chin'];
const PART_VI={leftEye:'Mắt trái',rightEye:'Mắt phải',leftIris:'Mống mắt trái',rightIris:'Mống mắt phải',leftBrow:'Lông mày trái',rightBrow:'Lông mày phải',
 nose:'Mũi',lips:'Môi',mouth:'Khoang miệng',forehead:'Trán',leftCheek:'Má trái',rightCheek:'Má phải',chin:'Cằm'};
// Default protection level per part. Inside a part it replaces the face's overall "Mức bảo vệ", so the
// features that make a face readable get the calmest render; null = follow the face (skin areas).
const DEFAULT_PROTECT={leftEye:1,rightEye:1,leftIris:1,rightIris:1,leftBrow:.85,rightBrow:.85,nose:.8,lips:1,mouth:.9,forehead:null,leftCheek:null,rightCheek:null,chin:null};
const GROUPS={eyes:['leftEye','rightEye','leftIris','rightIris'],brows:['leftBrow','rightBrow'],nose:['nose'],mouth:['lips','mouth'],skin:['forehead','leftCheek','rightCheek','chin']};

const r4=v=>Math.round(v*1e4)/1e4,r1=v=>Math.round(v*10)/10,clamp=(v,a,b)=>v<a?a:v>b?b:v;
const DEG=180/Math.PI;
function hull(points){const p=points.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);if(p.length<3)return p;const cr=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);const lo=[],up=[];for(const q of p){while(lo.length>=2&&cr(lo[lo.length-2],lo[lo.length-1],q)<=0)lo.pop();lo.push(q)}for(let i=p.length-1;i>=0;i--){const q=p[i];while(up.length>=2&&cr(up[up.length-2],up[up.length-1],q)<=0)up.pop();up.push(q)}up.pop();lo.pop();return lo.concat(up)}
function centroid(ps){let x=0,y=0;for(const p of ps){x+=p[0];y+=p[1]}return [x/ps.length,y/ps.length]}

function isMesh(pts){return Array.isArray(pts)&&pts.length>=468}
// Part polygons (normalised image coords) from the landmarks.
function partsOf(pts){
 if(!isMesh(pts))return null;const at=i=>[r4(pts[i][0]),r4(pts[i][1])],out={};
 for(const k of PARTS){if(k==='nose'){out.nose=hull(NOSE.map(at));continue}
  const loop=LOOPS[k];if(loop[0]>=pts.length)continue;out[k]=loop.map(at)}
 return out;
}
const ovalOf=pts=>isMesh(pts)?OVAL.map(i=>[r4(pts[i][0]),r4(pts[i][1])]):null;

// Rotation matrix (MediaPipe facial transformation matrix, column-major 4x4) -> yaw/pitch/roll in degrees.
// Signs are the app's convention: yaw > 0 = face turned towards the image's right, pitch > 0 = looking up,
// roll > 0 = head tilted clockwise in the image.
function poseFromMatrix(m){
 if(!Array.isArray(m)||m.length<16||!m.every(isFinite))return null;
 const R=(r,c)=>m[c*4+r];
 const pitch=Math.asin(clamp(-R(1,2),-1,1)),yaw=Math.atan2(R(0,2),R(2,2)),roll=Math.atan2(R(1,0),R(1,1));
 return {yaw:r1(yaw*DEG),pitch:r1(-pitch*DEG),roll:r1(-roll*DEG),source:'matrix'};
}
// Geometric fallback from 2D landmarks (approximate): used when no matrix is available (imported data).
function poseFromLandmarks(pts,W,H){
 if(!isMesh(pts))return null;W=W||1;H=H||1;const P=i=>[pts[i][0]*W,pts[i][1]*H];
 const eR=centroid([P(33),P(133)]),eL=centroid([P(263),P(362)]),roll=Math.atan2(eL[1]-eR[1],eL[0]-eR[0]);
 // undo roll, then compare the nose tip with the face sides (yaw) and the eye/mouth lines (pitch)
 const c=Math.cos(-roll),s=Math.sin(-roll),rot=p=>[p[0]*c-p[1]*s,p[0]*s+p[1]*c];
 const sR=rot(P(234)),sL=rot(P(454)),n=rot(P(1)),eyes=rot(centroid([eR,eL])),mo=rot(centroid([P(13),P(14)]));
 const t=clamp((n[0]-sR[0])/((sL[0]-sR[0])||1),0,1),yaw=Math.asin(clamp((t-.5)*2,-1,1));
 const v=clamp((n[1]-eyes[1])/((mo[1]-eyes[1])||1),0,1.5),pitch=Math.asin(clamp((.62-v)*2.2,-1,1));
 return {yaw:r1(yaw*DEG),pitch:r1(pitch*DEG),roll:r1(roll*DEG),source:'landmarks'};
}
function rollFromLandmarks(pts,W,H){const p=poseFromLandmarks(pts,W,H);return p?p.roll:null}

// Eye / mouth openness and iris-based gaze, measured on the landmarks (pixel aspect respected).
function measures(pts,W,H){
 if(!isMesh(pts))return null;W=W||1;H=H||1;const P=i=>[pts[i][0]*W,pts[i][1]*H],d=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 const eyeOpen=(up,lo,o,i)=>d(P(up),P(lo))/(d(P(o),P(i))||1);
 const m={eyeOpenRight:r4(eyeOpen(159,145,33,133)),eyeOpenLeft:r4(eyeOpen(386,374,263,362)),mouthOpen:r4(d(P(13),P(14))/(d(P(61),P(291))||1)),
  mouthWidth:r4(d(P(61),P(291))/(d(P(234),P(454))||1)),interocularPx:Math.round(d(centroid([P(33),P(133)]),centroid([P(263),P(362)]))),faceWidthPx:Math.round(d(P(234),P(454)))};
 // corners above the lip centre line -> positive (in units of mouth width), roll-compensated
 const eR=centroid([P(33),P(133)]),eL=centroid([P(263),P(362)]),a=Math.atan2(eL[1]-eR[1],eL[0]-eR[0]),c=Math.cos(-a),s=Math.sin(-a),ry=p=>p[0]*s+p[1]*c;
 m.mouthCurve=r4(((ry(P(13))+ry(P(14)))/2-(ry(P(61))+ry(P(291)))/2)/(d(P(61),P(291))||1));
 if(pts.length>=478){
  const g=(iris,o,i,up,lo)=>{const ax=[P(i)[0]-P(o)[0],P(i)[1]-P(o)[1]],L=Math.hypot(ax[0],ax[1])||1,ux=[ax[0]/L,ax[1]/L],mid=centroid([P(o),P(i)]),q=P(iris),
    h=((q[0]-mid[0])*ux[0]+(q[1]-mid[1])*ux[1])/(L/2),vm=centroid([P(up),P(lo)]),vh=d(P(up),P(lo))||1,v=(-(q[0]-vm[0])*ux[1]+(q[1]-vm[1])*ux[0])/(vh/2);return [h,v]};
  // horizontal: + = iris towards the image's right; vertical: + = iris lower (looking down)
  const R=g(468,33,133,159,145),Lf=g(473,362,263,386,374);
  m.gaze={x:r4(clamp((R[0]+Lf[0])/2,-1.5,1.5)),y:r4(clamp((R[1]+Lf[1])/2,-1.5,1.5))};
  m.irisRadiusPx=r1((d(P(469),P(471))+d(P(474),P(476)))/4);
 }
 return m;
}

// Geometric expression descriptors (0..1). Prefer the landmarker's blendshape scores; fall back to measures.
const BS=n=>b=>b&&isFinite(b[n])?b[n]:null;
function expression(blend,ms){
 const avg=(a,b)=>a==null||b==null?null:(a+b)/2,mx=(a,b)=>a==null||b==null?null:Math.max(a,b);
 const e={};
 if(blend&&Object.keys(blend).length){
  e.smile=avg(BS('mouthSmileLeft')(blend),BS('mouthSmileRight')(blend));e.mouthOpen=BS('jawOpen')(blend);
  e.eyeClosedLeft=BS('eyeBlinkLeft')(blend);e.eyeClosedRight=BS('eyeBlinkRight')(blend);
  e.browRaise=mx(BS('browInnerUp')(blend),avg(BS('browOuterUpLeft')(blend),BS('browOuterUpRight')(blend)));
  e.browFrown=avg(BS('browDownLeft')(blend),BS('browDownRight')(blend));e.mouthFrown=avg(BS('mouthFrownLeft')(blend),BS('mouthFrownRight')(blend));
  e.pucker=BS('mouthPucker')(blend);e.cheekPuff=BS('cheekPuff')(blend);e.eyeWide=avg(BS('eyeWideLeft')(blend),BS('eyeWideRight')(blend));
  e.source='blendshapes';
 }else if(ms){
  e.smile=clamp((ms.mouthCurve-.02)*9,0,1);e.mouthOpen=clamp((ms.mouthOpen-.05)*2.5,0,1);
  e.eyeClosedLeft=clamp((.2-ms.eyeOpenLeft)/.14,0,1);e.eyeClosedRight=clamp((.2-ms.eyeOpenRight)/.14,0,1);e.source='landmarks';
 }else return null;
 for(const k in e)if(typeof e[k]==='number')e[k]=r4(clamp(e[k],0,1));
 return e;
}
// Short Vietnamese chips for the UI ("đang cười", "nhắm mắt trái"…). Descriptive only.
function tags(ex){
 if(!ex)return [];const t=[],v=k=>ex[k]==null?0:ex[k];
 if(v('smile')>.45)t.push('đang cười');if(v('mouthOpen')>.3)t.push('miệng mở');
 if(v('eyeClosedLeft')>.5&&v('eyeClosedRight')>.5)t.push('nhắm mắt');else{if(v('eyeClosedLeft')>.5)t.push('nhắm mắt trái');if(v('eyeClosedRight')>.5)t.push('nhắm mắt phải')}
 if(v('browRaise')>.45)t.push('nhướng mày');if(v('browFrown')>.45)t.push('nhíu mày');if(v('mouthFrown')>.45)t.push('khóe miệng trễ');
 if(v('pucker')>.5)t.push('chu môi');if(v('cheekPuff')>.5)t.push('phồng má');if(v('eyeWide')>.45)t.push('mở to mắt');
 return t;
}
function poseText(p){
 if(!p)return '';const a=[],side=v=>v>0?'phải':'trái';
 a.push(Math.abs(p.yaw)<6?'nhìn thẳng':'quay sang '+side(p.yaw)+' ảnh '+Math.round(Math.abs(p.yaw))+'°');
 if(Math.abs(p.pitch)>=6)a.push((p.pitch>0?'ngẩng ':'cúi ')+Math.round(Math.abs(p.pitch))+'°');
 if(Math.abs(p.roll)>=4)a.push('nghiêng '+(p.roll>0?'theo':'ngược')+' chiều kim đồng hồ '+Math.round(Math.abs(p.roll))+'°');
 return a.join(' · ');
}
function gazeText(g){if(!g)return '';const a=[];if(g.x>.25)a.push('sang phải ảnh');else if(g.x<-.25)a.push('sang trái ảnh');if(g.y>.35)a.push('xuống');else if(g.y<-.35)a.push('lên');return a.length?'liếc '+a.join(', '):'nhìn về phía trước'}

// Builds the "Face Details" block for one face detection. raw.blendshapes: {name:score}; raw.matrix: 16 numbers.
function build(det,W,H){
 const pts=det.landmarks;if(!isMesh(pts))return null;
 const raw=det.raw||{},ms=measures(pts,W,H);
 const pose=poseFromMatrix(raw.matrix)||poseFromLandmarks(pts,W,H);
 if(pose&&pose.source==='matrix'){const geo=poseFromLandmarks(pts,W,H);pose.rollImage=geo?geo.roll:null}
 const blend=raw.blendshapes&&typeof raw.blendshapes==='object'?Object.fromEntries(Object.entries(raw.blendshapes).filter(([k,v])=>k!=='_neutral'&&isFinite(v)).map(([k,v])=>[k,r4(v)])):null;
 const ex=expression(blend,ms);
 return {version:1,landmarkSet:LANDMARK_SET,pose,measures:ms,expression:ex,tags:tags(ex),blendshapes:blend,hasIris:pts.length>=478};
}
// Applies the detail block + parts to a face detection (used right after the model returns).
function enrich(det,W,H){
 if(!det||det.kind!=='face'||!isMesh(det.landmarks))return det;
 det.features=partsOf(det.landmarks);const ov=ovalOf(det.landmarks);if(ov){det.mask={type:'polygon',points:ov};det.maskSource='landmarks'}
 det.faceDetail=build(det,W,H);delete det.raw;
 return det;
}
const weightOf=(o,k)=>{const p=o&&o.partProtect;return p&&p[k]!=null&&isFinite(p[k])?clamp(+p[k],0,1):(k in DEFAULT_PROTECT?DEFAULT_PROTECT[k]:null)};

// Untrusted JSON -> clean detail block.
function sanitize(d){
 if(!d||typeof d!=='object')return null;const num=(v,a,b)=>isFinite(v)?clamp(+v,a,b):null;const out={version:1,landmarkSet:LANDMARK_SET,hasIris:!!d.hasIris};
 if(d.pose&&typeof d.pose==='object')out.pose={yaw:num(d.pose.yaw,-180,180),pitch:num(d.pose.pitch,-180,180),roll:num(d.pose.roll,-180,180),source:d.pose.source==='matrix'?'matrix':'landmarks',rollImage:num(d.pose.rollImage,-180,180)};
 else out.pose=null;
 if(d.measures&&typeof d.measures==='object'){out.measures={};for(const k of ['eyeOpenRight','eyeOpenLeft','mouthOpen','mouthWidth','mouthCurve','interocularPx','faceWidthPx','irisRadiusPx'])if(isFinite(d.measures[k]))out.measures[k]=+d.measures[k];
  if(d.measures.gaze)out.measures.gaze={x:num(d.measures.gaze.x,-2,2),y:num(d.measures.gaze.y,-2,2)}}else out.measures=null;
 const map=(o,n)=>o&&typeof o==='object'?Object.fromEntries(Object.entries(o).slice(0,n).filter(([k,v])=>/^[A-Za-z_]{1,40}$/.test(k)&&isFinite(v)).map(([k,v])=>[k,clamp(+v,0,1)])):null;
 out.expression=map(d.expression,16);if(out.expression)out.expression.source=d.expression.source==='blendshapes'?'blendshapes':'landmarks';
 out.blendshapes=map(d.blendshapes,64);out.tags=tags(out.expression);
 return out;
}
function sanitizeWeights(p){if(!p||typeof p!=='object')return null;const o={};for(const k of PARTS)if(p[k]!=null&&isFinite(p[k]))o[k]=clamp(+p[k],0,1);return o}

return {LANDMARK_SET,PARTS,PART_VI,GROUPS,DEFAULT_PROTECT,LOOPS,OVAL,NOSE,partsOf,ovalOf,poseFromMatrix,poseFromLandmarks,rollFromLandmarks,measures,expression,tags,poseText,gazeText,build,enrich,weightOf,sanitize,sanitizeWeights,centroid,hull};
});
