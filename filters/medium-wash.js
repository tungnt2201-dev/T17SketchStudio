/* T17 wash / painterly media: Ink Wash, Monochrome Ink Wash (sumi), Watercolor,
   Soft Watercolor Sketch, Urban Sketch, Mixed Sketch + Wash. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array; // local aliases: fast in workers and Node vm
const E=G.T17Engine;const R=E.registry=E.registry||[];
const {clamp01,smoothstep,stack,pigment}=E;

/* Monochrome wash density (0..1): flat tonal layers, bled edges, pooled rims,
   uneven pigment and paper granulation. */
function monoWash(S0,c,o){
  const S=S0.low(),{w,h,N,u}=S,seed=c.seed,simp=Math.max(o.minSimplify||.5,c.simplify);
  const A=S.abstract(c.contrast,simp);
  let D=E.darkness(A,(o.highlight||.12)+.14*(1-c.shadow),.3+.6*c.shadow);
  const levels=o.levels||(3+Math.round(c.detail*2));
  let B=E.bands(D,levels,o.soft||.35);
  const dx=S.noise(35,2,seed+1),dy=S.noise(35,2,seed+2);
  B=E.warp(B,w,h,dx,dy,(1.5+6*c.wash)*u);
  B=E.gaussian(B,w,h,(.7+2.6*c.wash)*u);
  const Bb=E.gaussian(B,w,h,3.5*u),turb=S.noise(70,3,seed+3),P=S.paper('cold',seed),out=new Float32Array(N);
  const pool=1.6+2.4*c.wash,gr=c.grain;
  for(let i=0;i<N;i++){
    const edge=Math.max(0,B[i]-Bb[i])*pool;
    let d=B[i]*(1+.45*(turb[i]-.5)*c.wash*2)+edge;
    d*=1+gr*.22*(.5-P[i])*2*smoothstep(.02,.2,B[i]);
    out[i]=clamp01(d*(o.gain||1));
  }
  return {D:S0.up(out),P:S0.paper('cold',seed)};
}

/* Colour wash fields (transmittance 0..1 per channel). */
function colorWash(S0,c,o){
  const S=S0.low(),{w,h,N,u}=S,seed=c.seed,simp=Math.max(o.minSimplify||.45,c.simplify);
  const col=S.color(simp,3),T=S.tone(c.contrast);
  const Lc=new Float32Array(N);for(let i=0;i<N;i++)Lc[i]=.2126*col.R[i]+.7152*col.G[i]+.0722*col.B[i];
  const Lq=E.bands(Lc,o.levels||(4+Math.round(c.detail*3)),.45);
  const dx=S.noise(40,2,seed+11),dy=S.noise(40,2,seed+12),amp=(2+8*c.wash)*u*(o.bleed||1),bl=(.4+1.2*c.wash)*u;
  const sat=.35+.95*c.color,light=o.light==null?.5+.3*c.shadow:o.light;
  let Rr=new Float32Array(N),Gg=new Float32Array(N),Bb=new Float32Array(N);
  for(let i=0;i<N;i++){
    const k=Lc[i]>.01?Lq[i]/Lc[i]:1;let r=clamp01(col.R[i]*k),g=clamp01(col.G[i]*k),b=clamp01(col.B[i]*k);
    const l=.2126*r+.7152*g+.0722*b;r=clamp01(l+(r-l)*sat);g=clamp01(l+(g-l)*sat);b=clamp01(l+(b-l)*sat);
    // transparency: watercolour never reaches full photographic depth
    Rr[i]=1-(1-r)*light;Gg[i]=1-(1-g)*light;Bb[i]=1-(1-b)*light;
    const hl=smoothstep(.84,.97,T[i]);Rr[i]+=(1-Rr[i])*hl;Gg[i]+=(1-Gg[i])*hl;Bb[i]+=(1-Bb[i])*hl;
  }
  Rr=E.gaussian(E.warp(Rr,w,h,dx,dy,amp),w,h,bl);Gg=E.gaussian(E.warp(Gg,w,h,dx,dy,amp),w,h,bl);Bb=E.gaussian(E.warp(Bb,w,h,dx,dy,amp),w,h,bl);
  // pigment density: turbulence + granulation + darkened rims where a wash ends
  const Lw=new Float32Array(N);for(let i=0;i<N;i++)Lw[i]=(Rr[i]+Gg[i]+Bb[i])/3;
  const Lb=E.gaussian(Lw,w,h,3*u),turb=S.noise(55,3,seed+13),P=S.paper('cold',seed),mask=o.mask?o.mask(S):null;
  const rim=2.5+4*c.wash;
  for(let i=0;i<N;i++){
    let d=1+.6*(turb[i]-.5)*(.4+c.wash)+c.grain*.16*(.5-P[i])*2+Math.max(0,Lb[i]-Lw[i])*rim*6;
    let r=pigment(Rr[i],d),g=pigment(Gg[i],d),b=pigment(Bb[i],d);
    if(mask){const m=mask[i];r=1-(1-r)*m;g=1-(1-g)*m;b=1-(1-b)*m}
    Rr[i]=r;Gg[i]=g;Bb[i]=b;
  }
  return {R:S0.up(Rr),G:S0.up(Gg),B:S0.up(Bb),P:S0.paper('cold',seed)};
}
const inkOf=(c,d)=>E.rgbOf(E.INK,c.ink,d||'black'),paperOf=(c,d)=>E.rgbOf(E.PAPER,c.paper,d||'white');
function contour(S,c,o){
  const simp=Math.max(.4,c.simplify),ed=S.edges(c.contrast,simp,c.detail*(o.detailScale||1),o.weight==null?.5:o.weight,o.edgeOpts||{});
  const {w,h,N,u}=S,base=new Float32Array(N),mw=o.minor==null?.6:o.minor,mj=o.majorWidth?E.maxFilter(ed.major,w,h,o.majorWidth*u):ed.major;
  for(let i=0;i<N;i++)base[i]=Math.max(smoothstep(.15,.45,mj[i]),smoothstep(.15,.45,ed.minor[i])*mw);
  return E.handLine(base,w,h,u,{roughness:o.roughness,seed:c.seed+(o.seedOff||0),pressure:o.pressure==null?.5:o.pressure,gain:o.gain||1});
}

function inkWash(S,c){
  const {w,h,N,u}=S,W=monoWash(S,c,{levels:3+Math.round(c.detail*2)});
  const line=contour(S,c,{weight:.55+.4*c.edge,roughness:.35+.5*c.roughness,pressure:.6,minor:.45,gain:.6+.5*c.edge,majorWidth:.5});
  const cov=new Float32Array(N),st=.55+.45*c.strength;
  for(let i=0;i<N;i++){const dry=.55+.45*smoothstep(.15,.55,W.P[i]+.25);cov[i]=1-(1-W.D[i]*.82*st)*(1-line[i]*dry*.92)}
  return E.mono(w,h,cov,inkOf(c),paperOf(c,'ivory'),W.P,c.paperTexture);
}
function sumi(S,c){
  const {w,h,N,u}=S,W=monoWash(S,c,{levels:3,highlight:.22,minSimplify:.65,soft:.5,gain:.9});
  const line=contour(S,c,{weight:1,detailScale:.5,roughness:.5+.5*c.roughness,pressure:.75,minor:.2,gain:.5+.5*c.edge,majorWidth:.9,edgeOpts:{majorThreshold:.45}});
  const cov=new Float32Array(N),st=.5+.5*c.strength;
  for(let i=0;i<N;i++){const dry=smoothstep(.2,.6,W.P[i]+.35);cov[i]=1-(1-W.D[i]*.78*st)*(1-line[i]*dry*.95)}
  return E.mono(w,h,cov,inkOf(c),paperOf(c,'ivory'),W.P,c.paperTexture);
}
function finish(S,c,wash,line,lineInk,lineAmt,extra){
  const {w,h,N}=S,cov=new Float32Array(N);
  if(line)for(let i=0;i<N;i++)cov[i]=clamp01(line[i]*lineAmt+(extra?extra[i]:0));
  return E.wash(w,h,wash.R,wash.G,wash.B,paperOf(c,'white'),wash.P,c.paperTexture,line?cov:null,lineInk);
}
function watercolor(S,c){
  const W=colorWash(S,c,{});
  const line=c.edge>.05?contour(S,c,{weight:.4,roughness:.4+.4*c.roughness,pressure:.6,minor:.35,gain:c.edge*.6}):null;
  return finish(S,c,W,line,[70,60,58],.45*c.strength);
}
function softWater(S,c){
  const W=colorWash(S,c,{light:.5+.25*(1-c.shadow),bleed:1.3,levels:4});
  const line=contour(S,c,{weight:.3,roughness:.3+.4*c.roughness,pressure:.55,minor:.55,gain:.5+.4*c.edge});
  return finish(S,c,W,line,E.rgbOf({black:[70,66,66],navy:[52,62,84],sepia:[96,72,54],brown:[100,74,52],indigo:[60,64,100]},c.ink,'black'),.55*c.strength);
}
function urban(S,c){
  const {w,h,N,u}=S,seed=c.seed;
  // washes are loose: slightly off the line work and fading out before the paper edge
  const mask=L=>{const vm=E.vignetteMask(L.w,L.h,L.u,.55+.4*c.wash,seed),turb=L.noise(45,2,seed+77),m=new Float32Array(L.N);
    for(let i=0;i<L.N;i++)m[i]=vm[i]*smoothstep(.18,.42,turb[i]+.25);return m};
  const W=colorWash(S,c,{mask,bleed:1.5,levels:4,light:.4+.25*c.shadow});
  const shift=(1.5+3*c.roughness)*u,nx=S.noise(90,1,seed+5),ny=S.noise(90,1,seed+6);
  W.R=E.warp(W.R,w,h,nx,ny,shift);W.G=E.warp(W.G,w,h,nx,ny,shift);W.B=E.warp(W.B,w,h,nx,ny,shift);
  const line=contour(S,c,{weight:.35+.4*c.edge,roughness:.45+.5*c.roughness,pressure:.55,minor:.8,gain:.85+.3*c.edge,majorWidth:.4,edgeOpts:{close:true}});
  // a little hatching in deep shadows, drawn with the same pen
  const A=S.abstract(c.contrast,Math.max(.4,c.simplify)),D=E.darkness(A,.3,c.shadow);
  const ht=E.hatchLayer(w,h,u,{angle:50,spacing:5*u,thickness:.4*u,dark:D,threshold:.45,seed:seed+3,wobble:.9,gaps:.15});
  return finish(S,c,W,line,inkOf(c,'black'),.9*(.6+.4*c.strength),ht.map(v=>v*.7));
}
function mixed(S,c){
  const {w,h,N,u}=S;
  const W=colorWash(S,c,{light:.45+.3*(1-c.shadow),levels:4});
  const A=S.abstract(c.contrast,c.simplify),D=E.darkness(A,.2,c.shadow);
  const st=S.streaks([c.contrast,c.simplify,-62,.75],{density:.35,length:Math.round(7+6*c.roughness),seed:c.seed});
  const line=contour(S,c,{weight:.4+.4*c.edge,roughness:.35+.5*c.roughness,pressure:.6,minor:.75,gain:.7+.4*c.edge});
  const shade=new Float32Array(N);for(let i=0;i<N;i++)shade[i]=clamp01(D[i]*(1+(st[i]-.5)*.9))*.38;
  return finish(S,c,W,line,[58,58,64],.85*(.6+.4*c.strength),shade);
}

const P=['strength','detail','contrast','edge','simplify','shadow','roughness','wash','grain','paperTexture'];
R.push(
 {id:'wash',label:'Ink Wash',group:'wash',run:inkWash,params:P.concat(['ink','paper']),
  defaults:{strength:.75,detail:.5,contrast:.55,edge:.55,simplify:.6,shadow:.55,roughness:.45,wash:.5,grain:.5,paperTexture:.5,ink:'black',paper:'ivory'},
  bestFor:'Phong cảnh, chân dung, kiến trúc cổ, cây cối'},
 {id:'sumi',label:'Monochrome Ink Wash',group:'wash',run:sumi,params:P.concat(['ink','paper']),
  defaults:{strength:.7,detail:.35,contrast:.55,edge:.5,simplify:.75,shadow:.45,roughness:.5,wash:.6,grain:.45,paperTexture:.55,ink:'black',paper:'ivory'},
  bestFor:'Phong cảnh, núi, cây, hoa, chủ thể đơn giản trên nền thoáng'},
 {id:'watercolor',label:'Watercolor',group:'wash',run:watercolor,params:P.concat(['color','paper']),
  defaults:{strength:.6,detail:.5,contrast:.5,edge:.3,simplify:.55,shadow:.45,roughness:.4,wash:.55,color:.7,grain:.55,paperTexture:.55,paper:'white'},
  bestFor:'Phong cảnh, hoa, đồ ăn, du lịch'},
 {id:'softwater',label:'Soft Watercolor Sketch',group:'wash',run:softWater,params:P.concat(['color','ink','paper']),
  defaults:{strength:.6,detail:.5,contrast:.45,edge:.45,simplify:.5,shadow:.35,roughness:.35,wash:.6,color:.8,grain:.45,paperTexture:.5,ink:'black',paper:'white'},
  bestFor:'Chân dung nhẹ nhàng, trẻ em, thú cưng, hoa'},
 {id:'urban',label:'Urban Sketch',group:'wash',run:urban,params:P.concat(['color','ink','paper']),
  defaults:{strength:.75,detail:.55,contrast:.5,edge:.55,simplify:.55,shadow:.5,roughness:.45,wash:.5,color:.6,grain:.45,paperTexture:.45,ink:'black',paper:'ivory'},
  bestFor:'Phố xá, kiến trúc, quán cà phê, ảnh du lịch'},
 {id:'mixed',label:'Mixed Sketch + Wash',group:'wash',run:mixed,params:P.concat(['color','paper']),
  defaults:{strength:.7,detail:.55,contrast:.5,edge:.5,simplify:.5,shadow:.5,roughness:.45,wash:.45,color:.55,grain:.5,paperTexture:.5,paper:'ivory'},
  bestFor:'Chân dung, đồ vật, ảnh chạy bộ, phong cảnh'}
);
})(typeof globalThis!=='undefined'?globalThis:this);
