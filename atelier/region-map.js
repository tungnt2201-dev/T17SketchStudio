/* T17 Art Atelier — Region Map.
   Turns the image's Semantic Scene (Semantic Vision results, normalised 0..1 coordinates) and the user's
   own Atelier regions into soft per-class layers at render resolution:
     face, eyes, brows, nose, lips   from Face Landmarks / Face Details (478 points, 13 parts)
     hair, skin, clothes, person     from Person Segmentation (pixel masks)
     hand                            from Hand Vision (21 points: palm polygon + finger capsules)
     person                          from Human Pose (33 points: torso + limb capsules)
     animal                          from Animal Vision (pixel mask, or a softened box when there is none)
     object                          from Object Vision (box only, so it gets a lower weight)
     text                            from OCR (word boxes)
   It also returns structure hints (limb / finger / text-line directions) that renderers can use to orient
   strokes. Only results that exist are used: a module that is not installed simply contributes nothing.
   Masks are rasterised at a working resolution (≤ 640 px) and interpolated: they are soft by design. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array;
const A=G.T17Atelier=G.T17Atelier||{},E=G.T17Engine;
const clamp01=v=>v<0?0:v>1?1:v;
const WORK=640;

const PART_CLASS={leftEye:'eyes',rightEye:'eyes',leftIris:'eyes',rightIris:'eyes',leftBrow:'brows',rightBrow:'brows',nose:'nose',lips:'lips',mouth:'lips'};
const PART_GROW={eyes:1.45,brows:1.3,nose:1.12,lips:1.2};
const ANIMAL_LABELS=new Set(['bird','cat','dog','horse','sheep','cow','elephant','bear','zebra','giraffe']);
const SEG_CLASS={hair:'hair','body-skin':'skin','face-skin':'face',clothes:'clothes',others:'object',person:'person'};
const HAND_BONES=[[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[9,10],[10,11],[11,12],[13,14],[14,15],[15,16],[0,17],[17,18],[18,19],[19,20],[5,9],[9,13],[13,17]];
const HAND_PALM=[0,1,5,9,13,17];
const HAND_JOINTS=[2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20]; // knuckles + finger tips
const POSE_JOINTS=[13,14,15,16,25,26,27,28]; // elbows, wrists, knees, ankles
const POSE_LIMBS=[[11,13],[13,15],[12,14],[14,16],[23,25],[25,27],[24,26],[26,28],[27,31],[28,32],[11,12],[23,24]];
const POSE_TORSO=[11,12,24,23];

/* ---------- rasterisers (working resolution, binary at pixel centres; feathered afterwards) ---------- */
function fillPoly(a,W,H,pts){
  if(!pts||pts.length<3)return;const P=pts.map(p=>[p[0]*W,p[1]*H]);let y0=H,y1=0;for(const p of P){if(p[1]<y0)y0=p[1];if(p[1]>y1)y1=p[1]}
  const xs=[];for(let y=Math.max(0,Math.floor(y0));y<=Math.min(H-1,Math.ceil(y1));y++){const yc=y+.5;xs.length=0;
    for(let i=0,j=P.length-1;i<P.length;j=i++){const a0=P[i],b0=P[j];if((a0[1]>yc)!==(b0[1]>yc))xs.push(a0[0]+(yc-a0[1])/(b0[1]-a0[1])*(b0[0]-a0[0]))}
    xs.sort((p,q)=>p-q);for(let k=0;k+1<xs.length;k+=2){const xa=Math.max(0,Math.ceil(xs[k]-.5)),xb=Math.min(W-1,Math.floor(xs[k+1]-.5));for(let x=xa;x<=xb;x++)a[y*W+x]=1}}
}
function fillEllipse(a,W,H,cx,cy,rx,ry){cx*=W;cy*=H;rx*=W;ry*=H;if(rx<.5||ry<.5)return;
  for(let y=Math.max(0,Math.floor(cy-ry));y<=Math.min(H-1,Math.ceil(cy+ry));y++)for(let x=Math.max(0,Math.floor(cx-rx));x<=Math.min(W-1,Math.ceil(cx+rx));x++){const dx=(x+.5-cx)/rx,dy=(y+.5-cy)/ry;if(dx*dx+dy*dy<=1)a[y*W+x]=1}}
function fillRect(a,W,H,x0,y0,x1,y1){const xa=Math.max(0,Math.floor(x0*W)),xb=Math.min(W,Math.ceil(x1*W)),ya=Math.max(0,Math.floor(y0*H)),yb=Math.min(H,Math.ceil(y1*H));for(let y=ya;y<yb;y++)for(let x=xa;x<xb;x++)a[y*W+x]=1}
/* Capsule between two normalised points with radius r in pixels of the working grid. */
function fillCapsule(a,W,H,p,q,r,val){
  const ax=p[0]*W,ay=p[1]*H,bx=q[0]*W,by=q[1]*H,dx=bx-ax,dy=by-ay,L2=dx*dx+dy*dy||1e-6,v=val==null?1:val;
  for(let y=Math.max(0,Math.floor(Math.min(ay,by)-r));y<=Math.min(H-1,Math.ceil(Math.max(ay,by)+r));y++)
    for(let x=Math.max(0,Math.floor(Math.min(ax,bx)-r));x<=Math.min(W-1,Math.ceil(Math.max(ax,bx)+r));x++){
      const px=x+.5-ax,py=y+.5-ay,t=clamp01((px*dx+py*dy)/L2),ex=px-t*dx,ey=py-t*dy;if(ex*ex+ey*ey<=r*r){const k=y*W+x;if(v>a[k])a[k]=v}}
}
function fillShape(a,W,H,s){
  if(!s)return;
  if(s.type==='stroke'){paintBrush(a,W,H,[s]);return} // brush / eraser stroke, applied in drawing order
  if(s.erase){const t=new Float32Array(a.length);fillShape(t,W,H,Object.assign({},s,{erase:false}));for(let i=0;i<a.length;i++)if(t[i]>0)a[i]*=1-t[i];return} // lasso eraser
  if(s.type==='polygon'||s.type==='lasso')fillPoly(a,W,H,s.points);
  else if(s.type==='ellipse')fillEllipse(a,W,H,s.cx,s.cy,s.rx,s.ry);
  else if(s.type==='rect')fillRect(a,W,H,s.x0,s.y0,s.x1,s.y1);
}
/* Brush strokes {points:[[x,y]…], r (fraction of the image's long side), erase} painted on top of a mask. */
function paintBrush(a,W,H,strokes){
  const L=Math.max(W,H);
  for(const st of strokes||[]){const pts=st.points||[],r=Math.max(.75,(+st.r||.01)*L),v=st.erase?0:1;if(!pts.length)continue;
    if(st.erase){const tmp=new Float32Array(a.length);for(let i=0;i<pts.length;i++)fillCapsule(tmp,W,H,pts[i],pts[Math.min(pts.length-1,i+1)],r);for(let i=0;i<a.length;i++)if(tmp[i]>0)a[i]=0}
    else for(let i=0;i<pts.length;i++)fillCapsule(a,W,H,pts[i],pts[Math.min(pts.length-1,i+1)],r,v)}
}
function grow(pts,f){let cx=0,cy=0;for(const p of pts){cx+=p[0];cy+=p[1]}cx/=pts.length;cy/=pts.length;return pts.map(p=>[cx+(p[0]-cx)*f,cy+(p[1]-cy)*f])}
function hullBox(pts){let x0=1,y0=1,x1=0,y1=0;for(const p of pts){x0=Math.min(x0,p[0]);y0=Math.min(y0,p[1]);x1=Math.max(x1,p[0]);y1=Math.max(y1,p[1])}return {x:x0,y:y0,w:Math.max(0,x1-x0),h:Math.max(0,y1-y0)}}
const dist=(p,q,W,H)=>Math.hypot((p[0]-q[0])*W,(p[1]-q[1])*H);

/* Evidence that a pose belongs to a real person: a face, a person segment or an Object Vision "person" box overlapping it. */
function overlap(a,b){const x0=Math.max(a.x,b.x),y0=Math.max(a.y,b.y),x1=Math.min(a.x+a.w,b.x+b.w),y1=Math.min(a.y+a.h,b.y+b.h);const i=Math.max(0,x1-x0)*Math.max(0,y1-y0);return i/Math.max(1e-6,Math.min(a.w*a.h,b.w*b.h))}
function poseEvidence(objs,pose){
  for(const o of objs){if(o===pose||!o.bbox)continue;
    const ok=o.kind==='face'||(o.kind==='segment'&&(o.label==='person'||o.label==='face-skin'))||(o.kind==='object'&&o.label==='person')||o.kind==='hand';
    if(ok&&overlap(o.bbox,pose.bbox)>.3)return 1}
  return .3;
}
/* Shapes of a scene object, as in vision/semantic-scene.js (without depending on it). */
function objectShapes(o){
  if(o.kind==='group'&&o.members)return o.members.flatMap(objectShapes);
  if(o.mask&&o.mask.points&&o.mask.points.length>=3)return [{type:'polygon',points:o.mask.points}];
  const b=o.bbox||{x:0,y:0,w:0,h:0};
  if(o.kind==='face'||o.kind==='animal')return [{type:'ellipse',cx:b.x+b.w/2,cy:b.y+b.h/2,rx:b.w/2,ry:b.h/2}];
  return [{type:'rect',x0:b.x,y0:b.y,x1:b.x+b.w,y1:b.y+b.h}];
}

/* scene: Semantic Scene (or a slim copy {objects}); regions: Atelier regions [{id,cls,name,shapes,brush,policy,artist,hidden}].
   policy: for confidence thresholds (optional). Returns {w,h,layers:[{cls,alpha,weight,conf,source,id,order,policy,artist}],hints,present}. */
function build(scene,regions,w,h,policy){
  const s=Math.min(1,WORK/Math.max(w,h)),W=Math.max(8,Math.round(w*s)),H=Math.max(8,Math.round(h*s)),N=W*H;
  const RM=G.T17RasterMask,trust=A.trust,layers=[],hints=[];let order=0;
  const add=(cls,a,conf,o,extra)=>{let any=false;for(let i=0;i<N;i++)if(a[i]>0){any=true;break}if(!any)return null;
    const L=Object.assign({cls,alpha:a,conf:conf==null?null:conf,weight:trust?trust(cls,conf,policy):1,source:o&&(o.modelId||o.source&&o.source.type)||'manual',id:o&&o.id||null,order:order++},extra||{});layers.push(L);return L};
  const feather=(a,px)=>px>.6&&E?E.gaussian(a,W,H,px):a;
  const objs=(scene&&scene.objects||[]).filter(o=>o&&!o.hidden);
  for(const o of objs){
    const conf=o.confidence==null?(o.userEdited?null:.6):+o.confidence,bb=o.bbox||{w:0,h:0},size=Math.max(2,Math.min(bb.w*W,bb.h*H));
    const kind=o.kind==='group'&&o.members&&o.members[0]?o.members[0].kind:o.kind;
    if(kind==='face'){
      const a=new Float32Array(N);for(const sh of objectShapes(o))fillShape(a,W,H,sh);
      add('face',feather(a,size*.06),conf,o,{maskSource:o.maskSource});
      const f=o.features||(o.members&&o.members[0]&&o.members[0].features);
      if(f){const by={};for(const [k,poly] of Object.entries(f)){const c=PART_CLASS[k];if(!c||!poly||poly.length<3)continue;(by[c]=by[c]||[]).push(poly)}
        for(const [c,polys] of Object.entries(by)){const b=new Float32Array(N);let ps=1;for(const poly of polys){fillPoly(b,W,H,grow(poly,PART_GROW[c]||1.1));const hb=hullBox(poly);ps=Math.max(ps,Math.min(hb.w*W,hb.h*H))}
          add(c,feather(b,Math.max(.8,ps*.35)),conf,o,{part:true})}}
    }else if(kind==='segment'){
      const c=SEG_CLASS[o.label];if(!c)continue;let a=null;
      if(o.mask&&o.mask.type==='raster'&&RM)a=RM.sample(o.mask,W,H);else{a=new Float32Array(N);for(const sh of objectShapes(o))fillShape(a,W,H,sh)}
      add(c,feather(a,1.2),conf,o,{weightScale:c==='face'?.6:1});
    }else if(kind==='hand'&&o.landmarks&&o.landmarks.length>=21){
      const P=o.landmarks,palmW=Math.max(2,dist(P[5],P[17],W,H)),a=new Float32Array(N);
      fillPoly(a,W,H,HAND_PALM.map(i=>P[i]));for(const [i,j] of HAND_BONES)fillCapsule(a,W,H,P[i],P[j],palmW*.17);
      add('hand',feather(a,palmW*.12),conf,o);
      const j=new Float32Array(N);for(const k of HAND_JOINTS)fillCapsule(j,W,H,P[k],P[k],palmW*(k%4===0?.11:.09));add('handDetail',feather(j,palmW*.05),conf,o);
      for(const [i,j] of HAND_BONES)if(i!==5&&i!==9&&i!==13)hints.push({kind:'bone',a:P[i],b:P[j],r:palmW*.3/W,weight:trust?trust('hand',conf,policy):1});
    }else if(kind==='pose'&&o.landmarks&&o.landmarks.length>=33){
      const P=o.landmarks,sw=Math.max(3,dist(P[11],P[12],W,H)),a=new Float32Array(N);
      fillPoly(a,W,H,POSE_TORSO.map(i=>P[i]));for(const [i,j] of POSE_LIMBS)fillCapsule(a,W,H,P[i],P[j],sw*(i>=23?.2:.16));
      // Pose alone can report a "person" in a photo of animals or a building: trust it fully only with other evidence
      const ev=poseEvidence(objs,o);add('person',feather(a,sw*.1),conf,o,{weightScale:ev,evidence:ev});
      const j=new Float32Array(N);for(const k of POSE_JOINTS)fillCapsule(j,W,H,P[k],P[k],sw*.12);add('joint',feather(j,sw*.06),conf,o,{weightScale:ev});
      for(const [i,j] of POSE_LIMBS)hints.push({kind:'limb',a:P[i],b:P[j],r:sw*.35/W,weight:(trust?trust('person',conf,policy):1)*ev});
    }else if(kind==='animal'){
      let a;if(o.mask&&o.mask.type==='raster'&&RM)a=feather(RM.sample(o.mask,W,H),1.2);else{a=new Float32Array(N);for(const sh of objectShapes(o))fillShape(a,W,H,sh);a=feather(a,size*.12)}
      add('animal',a,conf,o,{weightScale:o.mask&&o.mask.type==='raster'?1:.6,maskSource:o.maskSource});
    }else if(kind==='object'){
      // Object Vision boxes; an animal label found only by Object Vision becomes a (box-only, softened) animal region
      const an=ANIMAL_LABELS.has(o.label),a=new Float32Array(N);
      for(const sh of an?[{type:'ellipse',cx:bb.x+bb.w/2,cy:bb.y+bb.h/2,rx:bb.w*.46,ry:bb.h*.48}]:objectShapes(o))fillShape(a,W,H,sh);
      add(an?'animal':'object',feather(a,size*(an?.12:.1)),conf,o,{weightScale:an?.55:.5,maskSource:'bbox'});
    }else if(kind==='text'){
      const a=new Float32Array(N),words=o.words&&o.words.length?o.words:(o.members?o.members.flatMap(m=>m.words||[{bbox:m.bbox}]):[{bbox:o.bbox}]);
      let lh=1;for(const wd of words){const b=wd.bbox;if(!b)continue;const p=b.h*.18;fillRect(a,W,H,b.x-p*H/W,b.y-p,b.x+b.w+p*H/W,b.y+b.h+p);lh=Math.max(lh,b.h*H)}
      add('text',feather(a,Math.max(.8,lh*.12)),conf,o);
      const b=o.bbox;if(b&&b.w>b.h)hints.push({kind:'text',a:[b.x,b.y+b.h/2],b:[b.x+b.w,b.y+b.h/2],r:b.h,weight:trust?trust('text',conf,policy):1});
    }else if(kind==='region'){
      const m=/^face-part:(\w+)/.exec(o.label||''),c=m?PART_CLASS[m[1]]:'object';if(!c)continue;
      let a;if(o.mask&&o.mask.type==='raster'&&RM)a=RM.sample(o.mask,W,H);else{a=new Float32Array(N);for(const sh of objectShapes(o))fillShape(a,W,H,sh)}
      add(c,feather(a,Math.max(1,size*.05)),conf,o);
    }
  }
  // the user's own Atelier regions (Region Directed): explicit class, optional policy / artist of their own
  for(const r of regions||[]){
    if(!r||r.hidden||!A.CLASSES.includes(r.cls))continue;
    const a=new Float32Array(N);
    if(r.base){const o=objs.find(x=>x.id===r.base);if(o){if(o.mask&&o.mask.type==='raster'&&RM){const m=RM.sample(o.mask,W,H);for(let i=0;i<N;i++)if(m[i]>=.5)a[i]=1}else for(const sh of objectShapes(o))fillShape(a,W,H,sh)}} // start from a recognised region
    for(const sh of r.shapes||[])fillShape(a,W,H,sh);paintBrush(a,W,H,r.brush);
    const fp=r.feather==null?.006:+r.feather;
    add(r.cls,feather(a,Math.max(.6,fp*Math.max(W,H))),null,{id:r.id,source:{type:'manual'}},{policy:r.policy||null,artist:r.artist||null,manual:true,name:r.name||''});
  }
  for(const L of layers){if(L.weightScale!=null){L.weight*=L.weightScale;delete L.weightScale}}
  // to render resolution
  const up=a=>(W===w&&H===h)?a:(E?E.resize(a,W,H,w,h):a);
  for(const L of layers)L.alpha=up(L.alpha);
  const present=[...new Set(layers.map(L=>L.cls))];
  return {w,h,layers,hints,present,work:{W,H}};
}
/* Summary for the UI / reports: per class, coverage (share of the image) and mean trust. */
function summary(map){
  const by={};if(!map)return by;const N=map.w*map.h;
  for(const L of map.layers){let s=0;for(let i=0;i<N;i+=7)s+=L.alpha[i];const cov=s*7/N,b=by[L.cls]||(by[L.cls]={count:0,coverage:0,weight:0});b.count++;b.coverage+=cov;b.weight=Math.max(b.weight,L.weight)}
  return by;
}
/* Stable key of what the map depends on (render caches). */
function keyOf(scene,regions){
  const objs=(scene&&scene.objects||[]).filter(o=>!o.hidden).map(o=>[o.id,o.kind,o.label,o.confidence,o.bbox,o.mask&&(o.mask.data||o.mask.points||o.mask.rle)&&String(JSON.stringify(o.mask).length),o.features&&Object.keys(o.features).length,o.landmarks&&o.landmarks.length]);
  let s=JSON.stringify([objs,regions||[]]),hsh=2166136261;for(let i=0;i<s.length;i++){hsh^=s.charCodeAt(i);hsh=Math.imul(hsh,16777619)}
  return (hsh>>>0).toString(36)+':'+s.length;
}

/* Regions from a project file / JSON: keep known fields only, clamp numbers, cap sizes. */
function sanitizeRegions(list){
  const num=(v,lo,hi,d)=>{v=+v;return Number.isFinite(v)?Math.min(hi,Math.max(lo,v)):d},pt=p=>Array.isArray(p)?[num(p[0],-.5,1.5,0),num(p[1],-.5,1.5,0)]:[0,0];
  const out=[];for(const r of Array.isArray(list)?list.slice(0,64):[]){if(!r||typeof r!=='object'||!A.CLASSES.includes(r.cls))continue;
    const shapes=[];for(const sh of Array.isArray(r.shapes)?r.shapes.slice(0,400):[]){if(!sh||!['lasso','polygon','ellipse','rect','stroke'].includes(sh.type))continue;
      const o={type:sh.type};if(sh.erase)o.erase=true;
      if(sh.type==='ellipse')Object.assign(o,{cx:num(sh.cx,-.5,1.5,.5),cy:num(sh.cy,-.5,1.5,.5),rx:num(sh.rx,0,2,.1),ry:num(sh.ry,0,2,.1)});
      else if(sh.type==='rect')Object.assign(o,{x0:num(sh.x0,-.5,1.5,0),y0:num(sh.y0,-.5,1.5,0),x1:num(sh.x1,-.5,1.5,1),y1:num(sh.y1,-.5,1.5,1)});
      else{o.points=(Array.isArray(sh.points)?sh.points.slice(0,4000):[]).map(pt);if(sh.type==='stroke')o.r=num(sh.r,.001,.2,.02)}
      shapes.push(o)}
    const pol={};if(r.policy&&typeof r.policy==='object')for(const k of A.KEYS)if(r.policy[k]!=null&&Number.isFinite(+r.policy[k]))pol[k]=num(r.policy[k],0,1,0);
    out.push({id:String(r.id||('r'+out.length)).slice(0,40),name:String(r.name||'').slice(0,60),cls:r.cls,shapes,base:r.base?String(r.base).slice(0,80):null,
      policy:Object.keys(pol).length?pol:null,artist:typeof r.artist==='string'&&/^[a-z]{2,20}$/.test(r.artist)?r.artist:null,hidden:!!r.hidden,feather:num(r.feather,0,.08,.006)})}
  return out;
}
Object.assign(A,{ANIMAL_LABELS,sanitizeRegions,buildRegionMap:build,regionSummary:summary,regionKey:keyOf,_raster:{fillPoly,fillEllipse,fillRect,fillCapsule,paintBrush}});
})(typeof globalThis!=='undefined'?globalThis:this);
