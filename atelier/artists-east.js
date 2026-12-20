/* T17 Art Atelier — artist renderers (P2: Hokusai, Tề Bạch Thạch / Qi Baishi).
     Hokusai       ukiyo-e woodblock print: flat colour blocks from a small print palette (Prussian blue, indigo,
                   ochre, pale vermilion, paper), carved key-block outlines of even weight, bokashi gradients at the
                   top of open areas, wave / cloud crest lines along the swirl flow, wood-grain and paper fibre.
     Qi Baishi     xieyi ink-and-wash (tả ý): the subject is said with few bold calligraphic ink strokes in five ink
                   tones, wet edges that bleed into the paper, dry "flying white" brush ends, a lot of empty xuan
                   paper, cinnabar / ochre / indigo colour accents and a red seal.
   Semantic awareness works as for the western artists (policy.js fields): finer outlines / more ink tones where
   detail is needed, structure protection on eyes, fingers, letters; the background can stay empty paper
   (Qi Baishi) or become flat print colour with wave lines (Hokusai). Written from scratch; no artwork copied. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array;
const A=G.T17Atelier,E=G.T17Engine,R=E.registry;
const B=A.brush,C=A.color,PL=A.pipeline,{clamp01,smoothstep,hash2}=E;

/* ---------- Hokusai ---------- */
const PRINT=[[.94,.9,.8],[.84,.78,.62],[.78,.64,.42],[.55,.42,.3],[.75,.36,.28],[.6,.74,.8],[.36,.55,.68],[.12,.25,.45],[.08,.13,.25],[.2,.2,.2],[.45,.5,.36]];
const KEYBLOCK=[.09,.1,.16],PRUSSIAN=[.1,.22,.42];
function nearest(c,pal){let best=0,bd=1e9;const a=C.toYIQ(c[0],c[1],c[2]);for(let k=0;k<pal.length;k++){const b=C.toYIQ(pal[k][0],pal[k][1],pal[k][2]),d=(a[0]-b[0])**2*1.4+(a[1]-b[1])**2*2+(a[2]-b[2])**2*2;if(d<bd){bd=d;best=k}}return pal[best]}
function hokusai(S,c){
  const {w,h,N,u}=S,st=PL.setup(S,c,'hokusai',HK.defaults),F=st.F;
  // flat colour blocks: edge-preserving colour, value banded, hue snapped to the print palette (by colour fidelity)
  const col=S.color(.65,2),A0=S.abstract(c.contrast,.6),levels=new Float32Array(N);
  const out={R:new Float32Array(N),G:new Float32Array(N),B:new Float32Array(N)},o=[0,0,0];
  for(let i=0;i<N;i++){
    const d=F.detail[i],lv=3+Math.round(d*4),y=Math.floor(clamp01(A0[i])*lv+.5)/lv; // more value steps where detail matters
    const cc=[col.R[i],col.G[i],col.B[i]],[yy,ii,qq]=C.toYIQ(cc[0],cc[1],cc[2]);
    const flat=C.fromYIQ(.12+.82*y,ii*.75,qq*.75,o),fl=[flat[0],flat[1],flat[2]],pal=nearest(fl,PRINT),k=F.color[i];
    out.R[i]=pal[0]+(fl[0]-pal[0])*k;out.G[i]=pal[1]+(fl[1]-pal[1])*k;out.B[i]=pal[2]+(fl[2]-pal[2])*k;levels[i]=y;
  }
  // bokashi: open background areas darken to Prussian blue towards the top of the print
  for(let y=0;y<h;y++){const t=smoothstep(.45,0,y/h);if(t<=0)continue;for(let x=0;x<w;x++){const i=y*w+x,a=t*.55*(1-F.regionWeight[i])*(1-F.color[i]*.6);out.R[i]+=(PRUSSIAN[0]-out.R[i])*a;out.G[i]+=(PRUSSIAN[1]-out.G[i])*a;out.B[i]+=(PRUSSIAN[2]-out.B[i])*a}}
  const P=B.painter(w,h,out);
  // wave / cloud crest lines: iso-lines of a swirling field, drawn where the policy allows artist flow
  if(c.swirl>.02){const n=S.cache.get('hk-wave:'+c.seed,()=>{const fl=B.curlFlow(w,h,u,140,c.seed+9),base=E.noiseField(w,h,u,110,2,c.seed+5);return E.lic(base,w,h,fl.tx,fl.ty,24*u,Math.max(1,u))});
    const k=2.5+3*c.swirl,lw=.045;
    for(let i=0;i<N;i++){const sw=F.swirl[i]*(1-F.regionWeight[i]);if(sw<.05)continue;const f=n[i]*k,fr=f-Math.floor(f),l=smoothstep(lw,0,Math.min(fr,1-fr))*sw*.8;if(l<=.01)continue;
      const tgt=levels[i]>.6?PRUSSIAN:[.93,.92,.86];P.R[i]+=(tgt[0]-P.R[i])*l;P.G[i]+=(tgt[1]-P.G[i])*l;P.B[i]+=(tgt[2]-P.B[i])*l}}
  // key-block outlines: even, carved lines; finer and more of them where detail / edge policy is high
  const ed=S.edges(c.contrast,.55,Math.max(.25,c.detail),.45+.35*c.edge,{close:true,minArea:30});
  const line=new Float32Array(N);for(let i=0;i<N;i++)line[i]=Math.max(ed.major[i],ed.minor[i]*smoothstep(.4,.9,F.detail[i]));
  const carved=E.handLine(E.maxFilter(line,w,h,.45*u*(.5+c.edge)),w,h,u,{roughness:.12,seed:c.seed,pressure:.15});
  const ef=new Float32Array(N);for(let i=0;i<N;i++)ef[i]=.35+.65*F.edge[i];
  B.contours(P,carved,ef,KEYBLOCK,.92);
  // wood grain + paper, stronger in large flat areas (texture policy)
  const gr=S.cache.get('hk-grain:'+c.seed,()=>{const g=new Float32Array(N);for(let y=0;y<h;y++)for(let x=0;x<w;x++)g[y*w+x]=E.valueNoise(x/(45*u),y/(2.2*u),c.seed+3)*.7+E.valueNoise(x/(9*u),y/(1.2*u),c.seed+4)*.3;return g});
  const pap=S.paper('rough',c.seed);
  for(let i=0;i<N;i++){const t=F.texture[i]*c.paperTexture,d=((gr[i]-.5)*.09+(pap[i]-.5)*.07)*t;P.R[i]=clamp01(P.R[i]+d);P.G[i]=clamp01(P.G[i]+d);P.B[i]=clamp01(P.B[i]+d*.9)}
  if(st.mode!=='classic')B.restore(P,S.lum(),F.protect,u,.8);
  A.lastInfo=PL.info(S,st,0);
  return A.fusion?A.fusion.apply(S,c,'hokusai',B.toRGBA(P)):B.toRGBA(P);
}

/* ---------- Qi Baishi ---------- */
const PAPER=[.95,.92,.84],INK=[.06,.06,.07],CINNABAR=[.78,.17,.12],OCHRE=[.78,.6,.32],INDIGO=[.25,.32,.5],SEAL=[.74,.13,.1];
function qibaishi(S,c){
  const {w,h,N,u}=S,st=PL.setup(S,c,'qibaishi',QB.defaults),F=st.F;
  const {R:r0,G:g0,B:b0}=S.rgb(),L=S.cache.get('qb-L:'+Math.round(c.contrast*20),()=>{const g=E.gaussian(S.lum(),w,h,1.5*u),o=new Float32Array(N),k=.7+.6*c.contrast,hs=new Uint32Array(256);for(let i=0;i<N;i++)hs[Math.min(255,g[i]*255|0)]++;let lo=0,hi=255,a=0;for(;lo<255&&(a+=hs[lo])<N*.02;lo++);for(a=0;hi>0&&(a+=hs[hi])<N*.02;hi--);const l0=lo/255,sp=Math.max(.6,(hi-lo)/255);for(let i=0;i<N;i++)o[i]=clamp01(.5+((g[i]-l0)/sp-.5)*k);return o}); // photo tone, mild contrast: mid tones (skin) stay paper / colour, only real darks become ink
  // what is painted at all: subjects (regions) and strong dark masses; empty paper elsewhere ("lưu bạch")
  const sal=S.cache.get('qb-sal',()=>{const gr=E.sobel(S.abstract(.5,.4),w,h),m=new Float32Array(N);for(let i=0;i<N;i++)m[i]=Math.hypot(gr.gx[i],gr.gy[i]);const b=E.gaussian(m,w,h,6*u),hi=E.percentile(b,.95,true)||1;for(let i=0;i<N;i++)b[i]=clamp01(b[i]/hi);return b});
  const keep=new Float32Array(N);
  const tl=st.map?st.map.layers.filter(l=>l.cls==='text'&&l.alpha.length===N):[];
  for(let i=0;i<N;i++){let ta=0;for(const l of tl)if(l.alpha[i]>ta)ta=l.alpha[i];const dark=1-L[i],sub=Math.max(F.regionWeight[i]*.9*(1-smoothstep(0,.25,ta)),smoothstep(.3,.75,sal[i]*.6+dark*.55));keep[i]=clamp01(Math.max(sub*(1.2-F.abstraction[i]*.9),smoothstep(.65,.92,dark)*.9))} // big dark masses (black hair, dark clothes) are always inked
  const keepS=E.gaussian(keep,w,h,3*u);
  // five ink tones (mặc phân ngũ sắc), banded, then a wet bleed: noise-warped blur at the edges of each tone
  const tone=new Float32Array(N);for(let i=0;i<N;i++){const lv=3+Math.round(F.detail[i]*2),d=smoothstep(.22+.12*(1-c.strength),.82,1-L[i]);tone[i]=Math.round(d*lv)/lv*keepS[i]} // only the darker half becomes ink
  const dx=S.noise(18,2,c.seed+31),dy=S.noise(18,2,c.seed+37),wet=E.warp(E.gaussian(tone,w,h,(1.5+2.5*c.wash)*u),w,h,dx,dy,4*u);
  for(let i=0;i<N;i++){const p=F.protect[i];if(p>.01)wet[i]+=(tone[i]-wet[i])*Math.min(1,p*1.3)} // no bleeding over eyes, lips, letters
  const ink={R:new Float32Array(N),G:new Float32Array(N),B:new Float32Array(N)};
  for(let i=0;i<N;i++){const t=clamp01(wet[i]*1.05);ink.R[i]=PAPER[0]+(INK[0]-PAPER[0])*t;ink.G[i]=PAPER[1]+(INK[1]-PAPER[1])*t;ink.B[i]=PAPER[2]+(INK[2]-PAPER[2])*t}
  // colour accents: saturated warm areas -> cinnabar, other hues -> light ochre / indigo washes (colour policy)
  const P=B.painter(w,h,PAPER);
  for(let i=0;i<N;i++){const [y,ii,qq]=C.toYIQ(r0[i],g0[i],b0[i]),sat=Math.hypot(ii,qq),k=keepS[i]*smoothstep(.05,.22,sat)*(.35+.65*c.color);if(k<=.01)continue;
    const acc=ii>.08&&qq>-.05?CINNABAR:qq<-.04&&ii<.04?INDIGO:OCHRE,fid=F.color[i],cc=[acc[0]+(r0[i]-acc[0])*fid,acc[1]+(g0[i]-acc[1])*fid,acc[2]+(b0[i]-acc[2])*fid],a=k*.7;
    P.R[i]+=(cc[0]-P.R[i])*a;P.G[i]+=(cc[1]-P.G[i])*a;P.B[i]+=(cc[2]-P.B[i])*a}
  // ink washes under the strokes (multiply: ink darkens colour)
  for(let i=0;i<N;i++){const m=.25+.75*(ink.R[i]/PAPER[0]);P.R[i]*=m;P.G[i]*=.25+.75*(ink.G[i]/PAPER[1]);P.B[i]*=.25+.75*(ink.B[i]/PAPER[2])}
  // calligraphic strokes: long, loaded, dry "flying white" ends, following the form; only where something is painted
  const fl=B.hintFlow(S.flow(c.contrast,.55,60,.9),w,h,st.hints,.7),plan=PL.brushPlan(S,F,Math.max(3,(8+16*c.brush)*u),Math.max(1.1,1.4*u));
  const gate=new Float32Array(N);for(let i=0;i<N;i++)gate[i]=smoothstep(.15,.45,tone[i])*(1-smoothstep(.05,.3,F.protect[i])); // protected parts (eyes, letters) keep their wash, no loose stroke over them
  let strokes=0,first=true;
  for(const r of plan.radii){const ref=B.blurred(ink,w,h,r*.5);
    strokes+=B.layer(P,{r,ref,flow:fl,first:false,grid:1.3,lenMax:4+9*c.strength,lenMin:3,curve:.6,alpha:.85,bristle:.9,bristles:r*.7,thick:0,dry:.75,rJit:.35,valueMod:.35,seed:c.seed,thr:.18,
      fields:{rmin:plan.rmin,thr:plan.thr,len:F.length,stroke:F.stroke,texture:F.texture,gate,label:st.mode!=='classic'?F.label:null},
      colorOf:(i,col,rnd)=>{const l=.2126*col[0]+.7152*col[1]+.0722*col[2];if(l>.82)return [P.R[i],P.G[i],P.B[i]];const t=clamp01((1-l)*(1.05+.3*rnd));return [PAPER[0]+(INK[0]-PAPER[0])*t,PAPER[1]+(INK[1]-PAPER[1])*t,PAPER[2]+(INK[2]-PAPER[2])*t]}});first=false}
  // bone strokes (cốt pháp): a few bold contours on the major lines of the subject
  if(c.edge>.02){const ed=S.edges(c.contrast,.6,.3,.5+.3*c.edge,{close:true,minArea:60});const ln=E.handLine(E.maxFilter(ed.major,w,h,.6*u*(.6+c.edge)),w,h,u,{roughness:.55,seed:c.seed,pressure:.6});
    const ef=new Float32Array(N);for(let i=0;i<N;i++)ef[i]=F.edge[i]*keepS[i];B.contours(P,ln,ef,INK,.85)}
  // xuan paper fibres + seal
  const pap=S.paper('rough',c.seed+2);for(let i=0;i<N;i++){const d=(pap[i]-.5)*.06*c.paperTexture;P.R[i]=clamp01(P.R[i]+d);P.G[i]=clamp01(P.G[i]+d);P.B[i]=clamp01(P.B[i]+d)}
  if(st.mode!=='classic')B.restore(P,S.lum(),F.protect,u,.7);
  seal(P,w,h,u,c.seed);
  A.lastInfo=PL.info(S,st,strokes);
  return A.fusion?A.fusion.apply(S,c,'qibaishi',B.toRGBA(P)):B.toRGBA(P);
}
/* Red square seal, bottom right: a carved abstract pattern (no real characters). */
function seal(P,w,h,u,seed){
  const s=Math.max(10,Math.round(34*u)),x0=w-s-Math.round(28*u),y0=h-s-Math.round(28*u),g=5,cell=s/g;if(x0<0||y0<0)return;
  for(let y=0;y<s;y++)for(let x=0;x<s;x++){const gx=Math.floor(x/cell),gy=Math.floor(y/cell),fx=x/cell-gx,fy=y/cell-gy;
    const border=x<cell*.35||y<cell*.35||x>s-cell*.35||y>s-cell*.35,carved=!border&&hash2(gx,gy,seed+77)<.45&&fx>.18&&fx<.82&&fy>.18&&fy<.82;
    const wear=E.valueNoise(x/(2.2*u),y/(2.2*u),seed+71)<.18,a=(carved||wear?0:.9);if(a<=0)continue;const i=(y0+y)*w+x0+x;
    P.R[i]+=(SEAL[0]-P.R[i])*a;P.G[i]+=(SEAL[1]-P.G[i])*a;P.B[i]+=(SEAL[2]-P.B[i])*a}
}

const HK={id:'hokusai',label:'Hokusai',group:'artist',medium:'print',params:['detail','contrast','color','swirl','edge','paperTexture','seed'],bestFor:'sóng nước, núi, phong cảnh, kiến trúc, người với đường nét rõ',
  defaults:{strength:.75,detail:.45,contrast:.55,color:.25,brush:.5,swirl:.6,impasto:.3,edge:.6,paperTexture:.6,seed:7,amode:'assisted',astrength:1,apolicy:null},run:hokusai};
const QB={id:'qibaishi',label:'Tề Bạch Thạch',group:'artist',medium:'ink',params:['strength','detail','contrast','color','brush','wash','edge','paperTexture','seed'],bestFor:'chim, cá, tôm, hoa, động vật, chủ thể đơn giản trên nền trống',
  defaults:{strength:.7,detail:.3,contrast:.55,color:.6,brush:.5,swirl:.2,impasto:.3,wash:.5,edge:.5,paperTexture:.5,seed:7,amode:'assisted',astrength:1,apolicy:null},run:qibaishi};
R.push(HK,QB);
A.artists=Object.assign(A.artists||{},{hokusai:HK,qibaishi:QB});
})(typeof globalThis!=='undefined'?globalThis:this);
