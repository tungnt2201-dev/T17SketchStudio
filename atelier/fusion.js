/* T17 Art Atelier — Artist Fusion and estimated depth (P3).
   Fusion: a second artist over the whole picture (cfg.atelier.fuse = {artist, amount, harmonize, transition}) or
   per region (Region Directed: region.artist). The other artist is rendered from the same analysis cache, its
   colours are pulled towards the main painting's colour statistics around the seam (Reinhard-style transfer in YIQ,
   by `harmonize`), and it is blended through the region mask widened by `transition` with a brushy, noise-broken
   edge, so the result reads as one painting instead of a patchwork.
   Depth: there is NO depth model in the app. estimateDepth() is a labelled heuristic (focus / texture, position in
   the frame, recognised foreground subjects); it is used only for aerial perspective (far = bigger brushes, softer,
   hazier) when the user turns it on, and never presented as measured depth. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8ClampedArray=G.Uint8ClampedArray;
const A=G.T17Atelier,E=G.T17Engine,C=A.color,{clamp01,smoothstep}=E;

function stats(rgba,mask,N){const s=[0,0,0],q=[0,0,0];let n=0;
  for(let i=0,k=0;i<N;i++,k+=4){const m=mask?mask[i]:1;if(m<=.05)continue;const y=C.toYIQ(rgba[k]/255,rgba[k+1]/255,rgba[k+2]/255);for(let j=0;j<3;j++){s[j]+=y[j]*m;q[j]+=y[j]*y[j]*m}n+=m}
  if(n<1)return null;const mu=s.map(v=>v/n);return {mu,sd:q.map((v,j)=>Math.sqrt(Math.max(1e-6,v/n-mu[j]*mu[j])))};}
/* Pull `src` (RGBA) towards the colour statistics of `ref` measured in `band`, by amount t (0..1). */
function harmonize(src,ref,band,N,t){
  if(!(t>0))return src;const a=stats(src,band,N),b=stats(ref,band,N);if(!a||!b)return src;const out=new Uint8ClampedArray(src),o=[0,0,0];
  for(let i=0,k=0;i<N;i++,k+=4){const y=C.toYIQ(src[k]/255,src[k+1]/255,src[k+2]/255);
    for(let j=0;j<3;j++){const m=(y[j]-a.mu[j])*(b.sd[j]/a.sd[j])+b.mu[j];y[j]+=(m-y[j])*t}
    C.fromYIQ(y[0],y[1],y[2],o);out[k]=o[0]*255+.5;out[k+1]=o[1]*255+.5;out[k+2]=o[2]*255+.5}
  return out;
}
/* Widen + soften a mask and break its edge with paint-like noise (a seam of brush marks, not a gradient). */
function seam(S,alpha,width,seed){
  const {w,h,N,u}=S,r=Math.max(1,width*Math.max(w,h)),soft=E.gaussian(alpha,w,h,r*.5),n=S.noise(6,2,seed+61),out=new Float32Array(N);
  for(let i=0;i<N;i++){const a=soft[i];out[i]=a<=.001?0:a>=.999?1:smoothstep(.15,.85,a+(n[i]-.5)*.55)}
  return out;
}
function band(alpha,N){const b=new Float32Array(N);for(let i=0;i<N;i++){const a=alpha[i];b[i]=a>.02&&a<.98?1:a>=.98?.35:.25}return b}

/* Render another artist on the same picture (same analysis cache, same scene, no nested fusion). */
function renderOther(S,c,id,regionsOnly){
  const art=A.artists[id];if(!art)return null;const at=c.atelier||{};
  const cfg=Object.assign({},art.defaults,{seed:c.seed,contrast:c.contrast,detail:c.detail,
    atelier:{mode:at.mode==='directed'?'directed':'assisted',strength:at.strength,scene:at.scene,policy:at.policies&&at.policies[id]||null,
      regions:(at.regions||[]).map(r=>Object.assign({},r,{artist:null})),fuse:null,depth:at.depth}});
  const keep=A.lastInfo,out=art.run(S,cfg);A.lastInfo=keep;return out;
}
/* Called by every artist renderer at the end. self = the artist that painted `rgba`. */
function apply(S,c,self,rgba){
  const at=c.atelier;if(!at||at.mode==='classic')return rgba;const {N}=S;let out=rgba,used=[];
  // per-region artists (Region Directed)
  if(at.mode==='directed'&&at.regions&&at.regions.some(r=>r&&!r.hidden&&r.artist&&r.artist!==self&&A.artists[r.artist])){
    const map=S.cache.get('atelier-own:'+A.regionKey(at.scene,at.regions)+':'+S.w+'x'+S.h,()=>A.buildRegionMap(at.scene,at.regions,S.w,S.h));
    const byArtist={};for(const L of map.layers)if(L.manual){const r=at.regions.find(x=>x.id===L.id);if(r&&r.artist&&r.artist!==self&&A.artists[r.artist])(byArtist[r.artist]=byArtist[r.artist]||[]).push(L.alpha)}
    for(const [id,alphas] of Object.entries(byArtist)){
      const al=new Float32Array(N);for(const a of alphas)for(let i=0;i<N;i++)if(a[i]>al[i])al[i]=a[i];
      const other=renderOther(S,c,id);if(!other)continue;
      const tr=at.fuse&&at.fuse.transition!=null?at.fuse.transition:.012,hm=at.fuse&&at.fuse.harmonize!=null?at.fuse.harmonize:.5;
      const m=seam(S,al,tr,c.seed),src=harmonize(other,out,band(m,N),N,hm);out=mix(out,src,m,1,N);used.push(id)}
  }
  // the whole picture with a second artist
  const fu=at.fuse;if(fu&&fu.artist&&fu.artist!==self&&A.artists[fu.artist]&&fu.amount>0){
    const other=renderOther(S,c,fu.artist);if(other){const src=harmonize(other,out,null,N,fu.harmonize==null?.5:fu.harmonize);
      // broken mixing: each area takes more of one painting or the other (paint, not a cross-fade)
      const n=S.noise(18,2,c.seed+71),m=new Float32Array(N);for(let i=0;i<N;i++)m[i]=smoothstep(.2,.8,fu.amount+(n[i]-.5)*.9);
      out=mix(out,src,m,1,N);used.push(fu.artist)}}
  if(used.length&&A.lastInfo)A.lastInfo.fusion=used;
  return out;
}
function mix(a,b,m,k,N){const o=new Uint8ClampedArray(a.length);for(let i=0,j=0;i<N;i++,j+=4){const t=clamp01(m[i]*k);o[j]=a[j]+(b[j]-a[j])*t;o[j+1]=a[j+1]+(b[j+1]-a[j+1])*t;o[j+2]=a[j+2]+(b[j+2]-a[j+2])*t;o[j+3]=255}return o}

/* ---------- estimated depth (heuristic, labelled as such) ---------- */
/* 0 = near, 1 = far. Cues: (1) sharp, textured areas are in focus / near, smooth defocused areas far;
   (2) higher in the frame tends to be farther (ground plane); (3) recognised people, animals, hands, objects and
   text are foreground. Smooth result at working resolution. */
function estimateDepth(S,map){
  return S.cache.get('at-depth:'+(map?map.layers.map(l=>l.cls+(l.id||'')+l.weight.toFixed(3)).join(','):''),()=>{
    const {w,h,N,u}=S,L=S.lum(),hp=new Float32Array(N),b=E.gaussian(L,w,h,1.2*u);
    for(let i=0;i<N;i++)hp[i]=Math.abs(L[i]-b[i]);
    const tex=E.gaussian(hp,w,h,12*u),hi=E.percentile(tex,.95,true)||1,d=new Float32Array(N);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,focus=clamp01(tex[i]/hi),pos=1-y/h;d[i]=clamp01(.55*(1-focus)+.45*pos)}
    if(map)for(const L2 of map.layers){if(L2.cls==='background')continue;for(let i=0;i<N;i++){const a=L2.alpha[i]*L2.weight;if(a>.02)d[i]*=1-.85*a}}
    return E.gaussian(d,w,h,8*u);
  });
}
/* Aerial perspective on the policy fields: far = less detail, more abstraction, larger strokes; returns haze field. */
function applyDepth(S,F,map,amount){
  if(!(amount>0))return null;const D=estimateDepth(S,map),{N}=S,haze=new Float32Array(N);
  for(let i=0;i<N;i++){const k=smoothstep(.35,.95,D[i])*amount*(1-F.regionWeight[i]*.8);if(k<=0)continue;
    F.detail[i]=clamp01(F.detail[i]-.35*k);F.abstraction[i]=clamp01(F.abstraction[i]+.35*k);F.edge[i]=clamp01(F.edge[i]-.4*k);F.texture[i]=clamp01(F.texture[i]-.3*k);haze[i]=.3*k}
  return {depth:D,haze};
}

A.fusion={apply,harmonize,seam,renderOther};
A.depth={estimate:estimateDepth,apply:applyDepth};
})(typeof globalThis!=='undefined'?globalThis:this);
