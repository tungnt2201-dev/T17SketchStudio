/* T17 scene: per-image analysis shared by all media, cached so that re-rendering with new
   slider values or another style reuses the expensive steps. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array,Uint8ClampedArray=G.Uint8ClampedArray,Int32Array=G.Int32Array; // local aliases: fast in workers and Node vm
const E=G.T17Engine;

function scene(img,cache){
  const w=img.width,h=img.height,N=w*h,d=img.data,c=cache||E.makeCache();
  const u=Math.max(.3,Math.max(w,h)/1000);
  const q=v=>Math.round(v*20)/20; // quantise params for cache keys
  /* Large images: smooth, low-frequency fields (tone abstraction, colour washes, stroke flow)
     are computed at a working resolution of ~1.6 MP and interpolated back. Lines, hatching,
     grain and paper are still generated at full resolution, so export stays sharp. */
  const WORK=1.6e6,f=N>WORK*1.15?Math.sqrt(WORK/N):1,ws=Math.max(1,Math.round(w*f)),hs=Math.max(1,Math.round(h*f)),us=u*ws/w;
  const down=a=>f<1?E.resize(a,w,h,ws,hs):a,up=a=>f<1?E.resize(a,ws,hs,w,h):a;
  const S={w,h,N,u,cache:c,
    rgb(){return c.get('rgb',()=>{const R=new Float32Array(N),Gc=new Float32Array(N),B=new Float32Array(N),L=new Float32Array(N);
      for(let i=0,k=0;i<N;i++,k+=4){const r=d[k]/255,g=d[k+1]/255,b=d[k+2]/255;R[i]=r;Gc[i]=g;B[i]=b;L[i]=.2126*r+.7152*g+.0722*b}
      return {R,G:Gc,B,L}})},
    lum(){return S.rgb().L},
    tone(contrast){contrast=q(contrast);return c.get('tone:'+contrast,()=>E.toneMap(S.lum(),contrast))},
    abstract(contrast,simplify){contrast=q(contrast);simplify=q(simplify);
      return c.get('abs:'+contrast+':'+simplify,()=>{if(f>=1)return E.abstractTone(S.tone(contrast),w,h,u,simplify);
        // abstract at working resolution, then restore full-res edges with a guided upsampling step
        const T=S.tone(contrast),A=up(E.abstractTone(down(T),ws,hs,us,simplify));return E.guided(T,A,w,h,Math.max(1,Math.round(u)),.002)})},
    flow(contrast,simplify,angle,follow){contrast=q(contrast);simplify=q(simplify);follow=q(follow==null?.8:follow);
      return c.get('flow:'+contrast+':'+simplify+':'+angle+':'+follow,()=>{const o={angle,follow,smooth:3+4*simplify};
        if(f>=1)return E.flow(S.abstract(contrast,simplify),w,h,u,o);
        const fl=E.flow(down(S.abstract(contrast,simplify)),ws,hs,us,o),tx=up(fl.tx),ty=up(fl.ty);
        for(let i=0;i<N;i++){const l=Math.hypot(tx[i],ty[i])||1;tx[i]/=l;ty[i]/=l}return {tx,ty,coh:up(fl.coh)}})},
    /* Flow at working resolution (same as flow() for normal sized images). */
    flowLow(contrast,simplify,angle,follow){
      if(f>=1)return S.flow(contrast,simplify,angle,follow);
      contrast=q(contrast);simplify=q(simplify);follow=q(follow==null?.8:follow);
      return c.get('flowL:'+contrast+':'+simplify+':'+angle+':'+follow,()=>E.flow(down(S.abstract(contrast,simplify)),ws,hs,us,{angle,follow,smooth:3+4*simplify}))},
    /* Directional stroke texture. fa = [contrast,simplify,angle,follow] (image flow) or a number (fixed angle). */
    streaks(fa,o){
      const key='st:'+JSON.stringify(fa)+':'+JSON.stringify(o);
      return c.get(key,()=>{const W=f<1?ws:w,H=f<1?hs:h,U=f<1?us:u;
        const fl=typeof fa==='number'?E.constFlow(W,H,fa):S.flowLow(fa[0],fa[1],fa[2],fa[3]);
        return up(E.streaks(W,H,U,fl,o))})},
    /* Smear a smooth field along the image flow (smudging). */
    smear(field,fa,len){
      if(f>=1){const fl=S.flow(fa[0],fa[1],fa[2],fa[3]);return E.lic(field,w,h,fl.tx,fl.ty,len*u,Math.max(1,u))}
      const fl=S.flowLow(fa[0],fa[1],fa[2],fa[3]);return up(E.lic(down(field),ws,hs,fl.tx,fl.ty,len*us,Math.max(1,us)))},
    /* A scene of the image at working resolution, plus up() to bring its fields back.
       Used for soft media (washes) whose structure is low-frequency anyway. */
    low(){
      if(f>=1)return S;
      return c.get('low',()=>{const {R,G:Gc,B}=S.rgb(),r=down(R),g=down(Gc),b=down(B),d2=new Uint8ClampedArray(ws*hs*4);
        for(let i=0,k=0;i<ws*hs;i++,k+=4){d2[k]=r[i]*255;d2[k+1]=g[i]*255;d2[k+2]=b[i]*255;d2[k+3]=255}
        return scene({width:ws,height:hs,data:d2})})},
    up(a){return a.length===N?a:up(a)},
    paper(kind,seed){return c.get('paper:'+kind+':'+seed,()=>E.paper(w,h,u,kind,seed))},
    noise(scale,oct,seed){return c.get('n:'+scale+':'+oct+':'+seed,()=>E.noiseField(w,h,u,scale,oct,seed))},
    edges(contrast,simplify,detail,weight,extra){
      const key='edge:'+q(contrast)+':'+q(simplify)+':'+q(detail)+':'+q(weight)+':'+JSON.stringify(extra||{});
      return c.get(key,()=>E.hierarchy(S.abstract(contrast,simplify),S.abstract(contrast,simplify*(1-detail)*.6),w,h,u,Object.assign({detail,weight},extra)))},
    /* Edge-preserving colour abstraction guided by luminance. */
    color(simplify,passes){simplify=q(simplify);passes=passes||1;
      return c.get('col:'+simplify+':'+passes,()=>{const rgb=S.rgb(),L0=down(rgb.L),W=f<1?ws:w,H=f<1?hs:h,U=f<1?us:u;
        const r=Math.max(1,Math.round((2+8*simplify)*U)),eps=.002+.02*simplify;
        let out=[down(rgb.R),down(rgb.G),down(rgb.B)];
        for(let p=0;p<passes;p++){const guide=p===0?L0:E.gaussian(L0,W,H,.5*U);out=out.map(ch=>E.guided(guide,ch,W,H,r,eps))}
        if(f<1)out=out.map(ch=>E.guided(rgb.L,up(ch),w,h,Math.max(1,Math.round(u)),.004));
        return {R:out[0],G:out[1],B:out[2]}})}
  };
  return S;
}
E.scene=scene;
})(typeof globalThis!=='undefined'?globalThis:this);
