/* T17 dry media: Pencil Graphite, Charcoal, Color Pencil. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array,Uint8ClampedArray=G.Uint8ClampedArray,Int32Array=G.Int32Array; // local aliases: fast in workers and Node vm
const E=G.T17Engine;const R=E.registry=E.registry||[];
const {clamp01,smoothstep,stack}=E;

const GRAPHITE={black:[46,46,50],navy:[40,47,64],sepia:[88,66,47],brown:[92,66,46],indigo:[48,52,86]};
const CHARCOAL={black:[24,22,22],navy:[24,28,40],sepia:[52,38,28],brown:[58,40,28],indigo:[30,32,56]};

function pencil(S,c){
  const {w,h,N,u}=S,seed=c.seed;
  const A=S.abstract(c.contrast,c.simplify);
  let D=E.darkness(A,.06+.12*(1-c.shadow),c.shadow);
  D=E.mass(D,w,h,u,7,.35*c.simplify);
  const st=S.streaks([c.contrast,c.simplify,-62,.75],{density:Math.round((.3+.3*c.density)*20)/20,length:Math.round(5+8*c.roughness),seed});
  const st2=S.streaks(28,{density:.4,length:9,seed:seed+5});
  const P=S.paper('drawing',seed);
  const ed=S.edges(c.contrast,c.simplify,c.detail,.35+.45*c.edge);
  const line=E.handLine(ed.line,w,h,u,{roughness:.25+.6*c.roughness,seed,pressure:.55,gain:.5+.55*c.edge});
  const cov=new Float32Array(N),k=.25+.45*c.roughness,st8=.45+.5*c.strength;
  for(let i=0;i<N;i++){
    const d=D[i];
    let shade=clamp01(d*(1+(st[i]-.5)*2*k))*st8;
    const deep=smoothstep(.45,.85,d)*st2[i]*.38*st8;
    const tooth=1-c.grain*.6*(1-P[i])*(1-d*.55);
    const v=1-(1-shade*tooth)*(1-deep*tooth)*(1-line[i]*.88);
    cov[i]=Math.min(.93,v);
  }
  return E.mono(w,h,cov,E.rgbOf(GRAPHITE,c.ink,'black'),E.rgbOf(E.PAPER,c.paper,'ivory'),P,c.paperTexture);
}

function charcoal(S,c){
  const {w,h,N,u}=S,seed=c.seed,simp=Math.max(.45,c.simplify);
  const A=S.abstract(c.contrast,simp);
  let D=E.darkness(A,.03+.14*(1-c.shadow),.45+.55*c.shadow);
  D=E.mass(D,w,h,u,10,.45);
  const fa=[c.contrast,simp,-50,.55],smudge=S.smear(D,fa,5+10*c.roughness);
  const P=E.gaussian(S.paper('drawing',seed+3),w,h,.6*u);
  const st=S.streaks(fa,{density:.45,length:Math.round(9+12*c.roughness),cell:1.6,seed:seed+9});
  const ed=S.edges(c.contrast,simp,c.detail*.7,.85+.15*c.edge,{minorThreshold:.62});
  const line=E.handLine(E.maxFilter(ed.major,w,h,.5*u),w,h,u,{roughness:.55+.4*c.roughness,seed:seed+2,pressure:.65,gain:.55+.5*c.edge});
  const cov=new Float32Array(N),g=c.grain,st8=.6+.45*c.strength;
  for(let i=0;i<N;i++){
    const d=Math.min(1,(D[i]*.4+smudge[i]*.6)*st8);
    const t=.15+(1-P[i])*.55;
    const dep=smoothstep(t-.25,t+.25,d*1.1);
    let v=d*(1-.45*g)+dep*d*.45*g+smoothstep(.55,.9,d)*.15;
    v*=1+(st[i]-.5)*.7*c.roughness;
    cov[i]=Math.min(.97,1-(1-clamp01(v))*(1-line[i]*.9*(.6+.4*P[i])));
  }
  return E.mono(w,h,cov,E.rgbOf(CHARCOAL,c.ink,'black'),E.rgbOf(E.PAPER,c.paper,'ivory'),P,c.paperTexture);
}

function colorpencil(S,c){
  const {w,h,N,u}=S,seed=c.seed;
  const col=S.color(Math.max(.25,c.simplify),1),A=S.abstract(c.contrast,c.simplify);
  const D=E.darkness(A,.04,c.shadow*.7);
  const st=S.streaks([c.contrast,c.simplify,-60,.7],{density:Math.round((.35+.35*c.density)*20)/20,length:Math.round(6+8*c.roughness),seed});
  const P=S.paper('drawing',seed);
  const ed=S.edges(c.contrast,c.simplify,c.detail,.3+.4*c.edge);
  const line=E.handLine(ed.line,w,h,u,{roughness:.3+.5*c.roughness,seed,pressure:.5,gain:.4+.5*c.edge});
  const Ro=new Float32Array(N),Go=new Float32Array(N),Bo=new Float32Array(N),k=.45+.6*c.roughness,sat=.5+.9*c.color;
  for(let i=0;i<N;i++){
    let r=col.R[i],g=col.G[i],b=col.B[i];const l=.2126*r+.7152*g+.0722*b;
    r=clamp01(l+(r-l)*sat);g=clamp01(l+(g-l)*sat);b=clamp01(l+(b-l)*sat);
    const chroma=Math.max(r,g,b)-Math.min(r,g,b);
    const press=clamp01(.25+.55*Math.max(D[i],chroma*.9)+.25*c.strength);
    let t=clamp01(press*(1+(st[i]-.5)*2*k));
    t*=1-c.grain*.65*(1-P[i])*(1-D[i]*.5);
    const deep=1-.4*smoothstep(.55,.95,D[i])*t,ln=1-line[i]*.62;
    Ro[i]=(1-t*(1-r))*deep*ln;Go[i]=(1-t*(1-g))*deep*ln;Bo[i]=(1-t*(1-b))*deep*ln;
  }
  return E.wash(w,h,Ro,Go,Bo,E.rgbOf(E.PAPER,c.paper,'white'),P,c.paperTexture,null,null);
}

R.push(
 {id:'pencil',label:'Pencil Graphite',group:'graphite',run:pencil,
  params:['strength','detail','contrast','edge','simplify','shadow','roughness','density','grain','paperTexture','ink','paper'],
  defaults:{strength:.75,detail:.55,contrast:.5,edge:.55,simplify:.4,shadow:.6,roughness:.5,density:.55,grain:.55,paperTexture:.5,ink:'black',paper:'ivory'},
  bestFor:'Chân dung, đồ vật, ảnh chạy bộ/thể thao, phong cảnh'},
 {id:'charcoal',label:'Charcoal Drawing',group:'graphite',run:charcoal,
  params:['strength','detail','contrast','edge','simplify','shadow','roughness','grain','paperTexture','ink','paper'],
  defaults:{strength:.75,detail:.4,contrast:.6,edge:.5,simplify:.6,shadow:.7,roughness:.55,grain:.65,paperTexture:.6,ink:'black',paper:'ivory'},
  bestFor:'Chân dung ánh sáng mạnh, ảnh thể thao, tĩnh vật khối lớn'},
 {id:'colorpencil',label:'Color Pencil',group:'graphite',run:colorpencil,
  params:['strength','detail','contrast','edge','simplify','shadow','roughness','density','color','grain','paperTexture','paper'],
  defaults:{strength:.6,detail:.55,contrast:.45,edge:.45,simplify:.45,shadow:.5,roughness:.5,density:.55,color:.6,grain:.55,paperTexture:.45,paper:'white'},
  bestFor:'Đồ vật, hoa, phong cảnh nhiều màu, ảnh trẻ em'}
);
})(typeof globalThis!=='undefined'?globalThis:this);
