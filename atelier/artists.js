/* T17 Art Atelier — artist renderers (P1: Van Gogh, Monet).
   Each artist is its own painting algorithm on top of the brush engine (brush.js) and the shared filter
   engines (tone / edge / flow / texture from filters/*.js), not a colour grade or a texture overlay:
     Van Gogh  long, loaded, parallel strokes that follow the form and swirl in open areas (curl flow),
               complementary palette (cobalt / ultramarine shadows, chrome-yellow lights), dark painted
               contours, thick impasto relief lit from the upper left.
     Monet     short broken-colour dabs, loose orientation, high-key light with violet shadows and warm
               lights, lost edges (no outlines), optical colour mixing through neighbouring hue dabs.
   Semantic awareness: cfg.atelier = {mode:'classic'|'assisted'|'directed', strength, scene, regions, policy}.
   In 'classic' every pixel uses the artist's global policy (one uniform filter: the comparison baseline).
   Otherwise the Region Map + Policy Engine give per-pixel brush size limits, thresholds, lengths, colour
   fidelity, texture, contours and structure protection, and strokes stop at region boundaries.
   These are interpretations of the painters' techniques, written from scratch; they do not reproduce
   any particular painting. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array;
const A=G.T17Atelier=G.T17Atelier||{},E=G.T17Engine,R=E.registry=E.registry||[];
const B=A.brush,C=A.color,{clamp01,smoothstep,hash2}=E;

/* ---------- shared pipeline ---------- */
/* Style sliders shift the whole policy field (regions keep their difference to the global policy). */
function sliderOffsets(c,def){const d=k=>(c[k]==null||def[k]==null)?0:c[k]-def[k];
  return {detail:d('detail'),color:d('color'),stroke:d('strength'),edge:d('edge'),swirl:d('swirl'),texture:d('impasto')*.8,abstraction:-d('detail')*.5}}
function setup(S,c,artist,def){
  const {w,h,N,u}=S,at=c.atelier&&typeof c.atelier==='object'?c.atelier:null,mode=at&&at.mode?at.mode:'classic';
  const policy=A.policyOf(artist,at&&at.policy);
  let map=null;
  const own=mode==='directed'&&at&&at.regions&&at.regions.length?at.regions:null; // the user's own regions count only in Region Directed
  if(mode!=='classic'&&at&&(at.scene||own)){
    const key='atelier-map:'+A.regionKey(at.scene,own)+':'+w+'x'+h;
    map=S.cache.get(key,()=>A.buildRegionMap(at.scene,own,w,h,policy));
  }
  const F=A.fields(policy,map,mode,at&&at.strength!=null?+at.strength:1,w,h),off=sliderOffsets(c,def);
  for(const k in off){const v=off[k],f=F[k];if(!f||!v)continue;for(let i=0;i<N;i++)f[i]=clamp01(f[i]+v)}
  if(map&&map.present.includes('animal'))animalDetail(S,F,map,c);
  const dp=mode!=='classic'&&at&&at.depth>0&&A.depth?A.depth.apply(S,F,map,+at.depth):null;
  return {mode,policy,map,F,hints:map?map.hints:[],haze:dp?dp.haze:null};
}
/* No Animal Face module yet: inside an animal, the places with the strongest local structure (eyes, nose,
   ear edges are usually the highest-contrast details) get more detail and protection. This is an image
   measure, not a claim that they are eyes; it is labelled as such in the UI. */
function animalDetail(S,F,map,c){
  const {w,h,N,u}=S,g=S.cache.get('at-sal',()=>{const A0=S.abstract(.5,.25),gr=E.sobel(A0,w,h),m=new Float32Array(N);for(let i=0;i<N;i++)m[i]=Math.hypot(gr.gx[i],gr.gy[i]);
    const b=E.gaussian(m,w,h,Math.max(1.5,4*u)),hi=E.percentile(b,.97,true)||1;for(let i=0;i<N;i++)b[i]=clamp01(b[i]/hi);return b});
  for(const L of map.layers){if(L.cls!=='animal')continue;const k=L.weight;
    for(let i=0;i<N;i++){const a=L.alpha[i]*k*smoothstep(.35,.9,g[i]);if(a<=.01)continue;F.detail[i]=clamp01(F.detail[i]+.35*a);F.protect[i]=clamp01(F.protect[i]+.4*a);F.length[i]*=1-.4*a}}
}
/* Brush radii coarse -> fine (px), and per-pixel limits derived from the policy fields. */
function brushPlan(S,F,big,fine){
  const {N}=S,radii=[];let r=big;while(r>fine*1.35){radii.push(r);r/=2}radii.push(fine);
  const rmin=new Float32Array(N),thr=new Float32Array(N),lb=Math.log(big),lf=Math.log(fine);
  for(let i=0;i<N;i++){const d=F.detail[i],t=d*d*(3-2*d);rmin[i]=Math.exp(lb+(lf-lb)*t);thr[i]=.3-.24*d}
  return {radii,rmin,thr};
}
/* Palette transform of every pixel, mixed with the photo's colour by the colour-fidelity field. */
const HAZE_RGB=[.8,.83,.88];
function transform(S,F,fn,haze){
  const {N}=S,{R:r0,G:g0,B:b0}=S.rgb(),T={R:new Float32Array(N),G:new Float32Array(N),B:new Float32Array(N)},o=[0,0,0];
  for(let i=0;i<N;i++){const c=[r0[i],g0[i],b0[i]],p=fn(c,i,o),k=F.color[i];T.R[i]=p[0]+(c[0]-p[0])*k;T.G[i]=p[1]+(c[1]-p[1])*k;T.B[i]=p[2]+(c[2]-p[2])*k;
    if(haze&&haze[i]>0){const t=haze[i];T.R[i]+=(HAZE_RGB[0]-T.R[i])*t;T.G[i]+=(HAZE_RGB[1]-T.G[i])*t;T.B[i]+=(HAZE_RGB[2]-T.B[i])*t}}
  return T;
}
function paintLayers(S,P,T,plan,F,flow,o){
  const {w,h}=S;let first=true,total=0;
  for(const r of plan.radii){
    const ref=B.blurred(T,w,h,r*(o.blur||.6));
    total+=B.layer(P,Object.assign({},o,{r,ref,flow,first,fields:{rmin:plan.rmin,thr:plan.thr,len:F.length,stroke:F.stroke,texture:F.texture,label:o.boundaries?F.label:null}}));
    first=false;
  }
  return total;
}
function info(S,setupRes,strokes){return {mode:setupRes.mode,regions:setupRes.map?A.regionSummary(setupRes.map):{},strokes}}

/* ---------- Van Gogh ---------- */
const COBALT=[.12,.2,.52],ULTRA=[.1,.12,.42],CHROME=[.98,.82,.25],PRUSSIAN=[.07,.12,.25];
function vgPalette(c,i,o){
  const [y,iq,q]=C.toYIQ(c[0],c[1],c[2]);
  // raise chroma, pull hues towards the painter's pigments, complementary light/shadow temperature
  let p=C.fromYIQ(y,iq*1.55,q*1.55,o);p=[p[0],p[1],p[2]];
  const sh=smoothstep(.45,.08,y),hl=smoothstep(.55,.95,y);
  if(sh>0)p=C.mix(p,y<.18?ULTRA:COBALT,sh*.55);
  if(hl>0)p=C.mix(p,CHROME,hl*.32*(1-Math.min(1,Math.hypot(iq,q)*2)));
  const mid=1-sh-hl;if(mid>0&&q<-.02&&iq<.05)p=C.mix(p,[.32,.55,.28],mid*.25); // greens towards viridian / sap
  return p;
}
function vangogh(S,c){
  const {w,h,N,u}=S,st=setup(S,c,'vangogh',VG.defaults),F=st.F;
  const T=transform(S,F,vgPalette,st.haze);
  const big=Math.max(3,(7+15*c.brush)*u),fine=Math.max(1.05,1.25*u),plan=brushPlan(S,F,big,fine);
  // flow: the photo's structure, swirling (curl noise) where it is weak and the policy allows it
  const base=S.flow(c.contrast,.45,35,.85),curl=S.cache.get('vg-curl:'+Math.round(c.brush*10)+':'+c.seed,()=>B.curlFlow(w,h,u,70+90*c.brush,c.seed+3));
  const wt=new Float32Array(N);for(let i=0;i<N;i++)wt[i]=clamp01(F.swirl[i]*(1.05-.75*base.coh[i]))*.9;
  let flow=B.blendFlow(base,curl,wt,N);flow=B.hintFlow(flow,w,h,st.hints,.75);
  // underpainting: very blurred palette colour over a warm ochre ground
  const under=B.blurred(T,w,h,big*1.6),P=B.painter(w,h,null);
  for(let i=0;i<N;i++){P.R[i]=under.R[i]*.7+.62*.3;P.G[i]=under.G[i]*.7+.5*.3;P.B[i]=under.B[i]*.7+.32*.3}
  const strokes=paintLayers(S,P,T,plan,F,flow,{grid:1,lenMax:3+7*c.strength,lenMin:2,curve:.45,alpha:.95,bristle:.8,thick:1,dry:.3,rJit:.25,valueMod:.22,boundaries:st.mode!=='classic',seed:c.seed,
    colorOf:(i,col,rnd)=>{const k=1-F.color[i];return C.shade(col,(rnd-.5)*.32*k,1+.25*k*rnd,(hash2(i,c.seed,3)-.5)*.08*k)}});
  // painted contours along the major lines (prussian blue), stronger where the policy keeps edges
  if(c.edge>.02){const ed=S.edges(c.contrast,.5,Math.max(.2,c.detail),.4+.4*c.edge,{close:true,minArea:40});
    const line=E.handLine(E.maxFilter(ed.major,w,h,.4*u*(.6+c.edge)),w,h,u,{roughness:.35,seed:c.seed,pressure:.35});
    B.contours(P,line,F.edge,PRUSSIAN,.75)}
  B.impasto(P,.55*c.impasto,u);B.canvasWeave(P,c.paperTexture,u,c.seed);
  if(st.mode!=='classic')B.restore(P,S.lum(),F.protect,u,1);
  A.lastInfo=info(S,st,strokes);
  return A.fusion?A.fusion.apply(S,c,'vangogh',B.toRGBA(P)):B.toRGBA(P);
}

/* ---------- Monet ---------- */
const VIOLET=[.46,.4,.64],WARM=[1,.9,.76],HAZE=[.82,.84,.86];
function monetPalette(c,i,o){
  const [y,iq,q]=C.toYIQ(c[0],c[1],c[2]);
  const yk=.24+.7*Math.pow(y,.85); // high key: no black, compressed darks
  let p=C.fromYIQ(yk,iq*1.2,q*1.2,o);p=[p[0],p[1],p[2]];
  const sh=smoothstep(.5,.12,y),hl=smoothstep(.55,.95,y);
  if(sh>0)p=C.mix(p,VIOLET,sh*.42);
  if(hl>0)p=C.mix(p,WARM,hl*.3);
  return C.mix(p,HAZE,.08);
}
function monet(S,c){
  const {w,h,N,u}=S,st=setup(S,c,'monet',MO.defaults),F=st.F;
  const T=transform(S,F,monetPalette,st.haze);
  const big=Math.max(2.5,(5+11*c.brush)*u),fine=Math.max(1,1.15*u),plan=brushPlan(S,F,big,fine);
  const base=S.flow(c.contrast,.5,20,.6),flow=B.hintFlow(base,w,h,st.hints,.6);
  const under=B.blurred(T,w,h,big*2),P=B.painter(w,h,null);
  for(let i=0;i<N;i++){P.R[i]=under.R[i]*.75+.9*.25;P.G[i]=under.G[i]*.75+.88*.25;P.B[i]=under.B[i]*.75+.82*.25}
  const spread=.9; // how loosely dabs follow the form
  const strokes=paintLayers(S,P,T,plan,F,flow,{grid:.7,width:.62,lenMax:3+2.5*c.strength,lenMin:2,curve:.3,alpha:.82,bristle:.7,thick:.4,dry:.5,rJit:.45,valueMod:.12,blur:.5,boundaries:st.mode!=='classic',seed:c.seed,
    dirOf:(j,dx,dy,rnd)=>{const a=(rnd-.5)*2*spread*(1-.7*F.detail[j]),cs=Math.cos(a),sn=Math.sin(a);return [dx*cs-dy*sn,dx*sn+dy*cs]},
    colorOf:(i,col,rnd)=>{const k=1-F.color[i],r2=hash2(i,c.seed,17);
      if(r2<.1*k)return C.shade(col,(r2<.05*k?-1:1)*.45,1.1,.03); // broken colour: a neighbouring hue dab
      return C.shade(col,(rnd-.5)*.4*k,1.05+.15*k,(hash2(i,c.seed,5)-.5)*.1*k)}});
  // no outlines (lost edges), except a soft hint where the policy asks for edges (eyes, letters)
  if(st.mode!=='classic'){const ed=S.edges(c.contrast,.4,.8,.5,{close:false,minArea:12});
    const f=new Float32Array(N);for(let i=0;i<N;i++)f[i]=smoothstep(.25,.8,F.edge[i]);B.contours(P,E.maxFilter(ed.major,w,h,.3*u),f,[.28,.24,.36],.55)}
  B.impasto(P,.3*c.impasto,u);B.canvasWeave(P,c.paperTexture,u,c.seed);
  if(st.mode!=='classic')B.restore(P,S.lum(),F.protect,u,.85);
  A.lastInfo=info(S,st,strokes);
  return A.fusion?A.fusion.apply(S,c,'monet',B.toRGBA(P)):B.toRGBA(P);
}

const PARAMS=['strength','detail','contrast','color','brush','swirl','impasto','edge','paperTexture','seed'];
const VG={id:'vangogh',label:'Van Gogh',group:'artist',params:PARAMS,bestFor:'phong cảnh, bầu trời, cây cối, chân dung có ánh sáng rõ',
  defaults:{strength:.75,detail:.35,contrast:.55,color:.3,brush:.5,swirl:.75,impasto:.7,edge:.5,paperTexture:.35,seed:7,amode:'assisted',astrength:1,apolicy:null},run:vangogh};
const MO={id:'monet',label:'Monet',group:'artist',params:PARAMS.filter(k=>k!=='swirl'),bestFor:'mặt nước, vườn hoa, ánh sáng ngoài trời, phong cảnh',
  defaults:{strength:.6,detail:.3,contrast:.4,color:.4,brush:.45,swirl:.1,impasto:.4,edge:.05,paperTexture:.45,seed:7,amode:'assisted',astrength:1,apolicy:null},run:monet};
R.push(VG,MO);
A.artists=Object.assign(A.artists||{},{vangogh:VG,monet:MO});
A.pipeline={setup,brushPlan,transform,paintLayers,info};
})(typeof globalThis!=='undefined'?globalThis:this);
