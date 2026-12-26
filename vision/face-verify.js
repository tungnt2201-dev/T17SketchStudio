/* T17 Semantic Vision — decides whether a face candidate is really a face (pure JS, no DOM).
   The face detector alone fires on dark or blurred texture (bokeh lights, laptop lids, clocks) with scores of
   0.5-0.7, the same range as real small or side faces. So every candidate gets a second look: the worker cuts an
   enlarged square around it, at two zoom levels, and asks the detector again; real faces are found again at the
   same place, texture is not. Works in the worker (self.T17FaceVerify) and in Node (tests).
   Thresholds were chosen on 1000 photos and checked on 734 others; see docs/SEMANTIC_VISION.md. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.T17FaceVerify=api})(typeof self!=='undefined'?self:this,function(){
'use strict';
const CANDIDATE=.35;  // first look: lower than what is shown, the second look decides
const SHOWN=.5;       // a rejected candidate from this score up is reported as "uncertain"
const SURE=.72;       // first score that needs no confirmation
const AGAIN=.5;       // score of the second look that confirms a face by itself
const AGAIN_LM=.4;    // … when the 478-point face mesh also fits the box
const MESH_IOU=.4,SAME_IOU=.3;
const ZOOMS=[1.9,2.6];// side of the square cut around the box, in box sizes
function iou(a,b){const x0=Math.max(a.x,b.x),y0=Math.max(a.y,b.y),x1=Math.min(a.x+a.w,b.x+b.w),y1=Math.min(a.y+a.h,b.y+b.h);const i=Math.max(0,x1-x0)*Math.max(0,y1-y0);return i/(a.w*a.h+b.w*b.h-i||1)}
/* c = {score: first look or null (found by the mesh model only), again: best second-look score, mesh: overlap of mesh and box 0-1} */
function isFace(c){
 if(c.score!=null&&c.score<CANDIDATE)return false;
 if(c.score!=null&&c.score>=SURE)return true;
 return c.again>=AGAIN||(c.again>=AGAIN_LM&&c.mesh>MESH_IOU);
}
/* 'face' | 'uncertain' (worth offering to the user) | 'reject' */
function verdict(c){return isFace(c)?'face':c.score!=null&&c.score>=SHOWN?'uncertain':'reject'}
return {CANDIDATE,SHOWN,SURE,AGAIN,AGAIN_LM,MESH_IOU,SAME_IOU,ZOOMS,iou,isFace,verdict};
});
