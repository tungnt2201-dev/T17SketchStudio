/* T17 ink / line media: Clean Line Art, Pen & Ink, Crosshatch, Expressive Ink, Architectural Sketch. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8Array=G.Uint8Array,Uint8ClampedArray=G.Uint8ClampedArray,Int32Array=G.Int32Array; // local aliases: fast in workers and Node vm
const E=G.T17Engine;const R=E.registry=E.registry||[];
const {clamp01,smoothstep,stack}=E;

/* Solid black shapes for the darkest masses, cleaned of small specks. */
function blackShapes(S,A,thresh,minArea,soft){
  const {w,h,N,u}=S,m=new Uint8Array(N),st=new Uint8Array(N);
  for(let i=0;i<N;i++){m[i]=A[i]<thresh?1:0;st[i]=A[i]<thresh*.7?1:0}
  const k=E.hysteresis(m,st,w,h,Math.round(minArea*u*u)+4),f=E.gaussian(Float32Array.from(k),w,h,(soft||.7)*u),out=new Float32Array(N);
  for(let i=0;i<N;i++)out[i]=smoothstep(.3,.7,f[i]);
  return out;
}
/* Contour line with weight hierarchy: major contours are thickened, minor ones stay thin. */
function weightedLine(S,ed,c,o){
  const {w,h,N,u}=S,majW=E.maxFilter(ed.major,w,h,(o.majorWidth||.6)*u*(.5+c.edge)),out=new Float32Array(N);
  const lo=o.lo==null?.16:o.lo,hi=o.hi==null?.42:o.hi,mw=o.minor==null?.75:o.minor;
  for(let i=0;i<N;i++)out[i]=Math.max(smoothstep(lo,hi,majW[i]),smoothstep(lo,hi,ed.minor[i])*mw);
  return E.handLine(out,w,h,u,{roughness:o.roughness,seed:c.seed,pressure:o.pressure==null?.35:o.pressure,gain:o.gain||1});
}
const inkOf=c=>E.rgbOf(E.INK,c.ink,'black'),paperOf=(c,d)=>E.rgbOf(E.PAPER,c.paper,d||'white');

function lineArt(S,c){
  const {w,h,N,u}=S,simp=Math.max(.45,c.simplify),A=S.abstract(c.contrast,simp);
  const ed=S.edges(c.contrast,simp,c.detail,.12+.35*c.edge,{close:true,minArea:55,minorWeight:.85});
  const line=weightedLine(S,ed,c,{roughness:c.roughness*.5,pressure:.25,majorWidth:.45,lo:.2,hi:.45});
  const blk=c.shadow>.02?blackShapes(S,A,.04+.16*c.shadow,260):null;
  const cov=new Float32Array(N);const st=.7+.35*c.strength;
  for(let i=0;i<N;i++)cov[i]=Math.min(1,Math.max(line[i]*st,blk?blk[i]:0));
  return E.mono(w,h,cov,inkOf(c),paperOf(c),c.paperTexture>0?S.paper('smooth',c.seed):null,c.paperTexture);
}

function crosshatch(S,c){
  const {w,h,N,u}=S,seed=c.seed,A=S.abstract(c.contrast,c.simplify);
  let D=E.darkness(A,.14+.12*(1-c.shadow),c.shadow);D=E.mass(D,w,h,u,4,.3);
  const sp=(3.8+5*(1-c.density))*u,th=(.42+.5*c.strength)*u,wob=.45+.9*c.roughness,gaps=.06+.16*c.roughness;
  const bands=[[45,.1,1],[-45,.32,1],[8,.54,.9],[62,.74,.62]],layers=[];
  for(let k=0;k<bands.length;k++){const [ang,t,sm]=bands[k];
    layers.push({a:E.hatchLayer(w,h,u,{angle:ang,spacing:sp*sm,thickness:th,dark:D,threshold:t,soft:.07,seed:seed+k*17,wobble:wob,gaps,segment:7+5*(1-c.roughness)})})}
  const ed=S.edges(c.contrast,c.simplify,c.detail,.3+.45*c.edge);
  const line=weightedLine(S,ed,c,{roughness:.2+.6*c.roughness,pressure:.5,majorWidth:.5,minor:.6,lo:.18,hi:.5});
  layers.push({a:line,k:.95});
  const cov=stack(layers,N);
  return E.mono(w,h,cov,inkOf(c),paperOf(c,'ivory'),S.paper('drawing',seed),c.paperTexture);
}

function penInk(S,c){
  const {w,h,N,u}=S,seed=c.seed,simp=Math.max(.35,c.simplify),A=S.abstract(c.contrast,simp);
  const D=E.darkness(A,.18+.1*(1-c.shadow),c.shadow);
  const st=S.streaks([c.contrast,simp,-45,.9],{density:.08,length:7,cell:1.1,seed:seed+3});
  const form=new Float32Array(N),dens=.3+.5*c.density;
  for(let i=0;i<N;i++){const d=D[i],t=.78-dens*.45*d;form[i]=smoothstep(t,t+.07,st[i])*smoothstep(.2,.36,d)}
  const sp=(4.5+4*(1-c.density))*u;
  const h2=E.hatchLayer(w,h,u,{angle:52,spacing:sp,thickness:(.4+.4*c.strength)*u,dark:D,threshold:.5,seed:seed+41,wobble:.6+c.roughness,gaps:.12});
  const blk=blackShapes(S,A,.05+.15*c.shadow,120,.6);
  const ed=S.edges(c.contrast,simp,c.detail,.45+.45*c.edge);
  const line=weightedLine(S,ed,c,{roughness:.25+.55*c.roughness,pressure:.5,majorWidth:.8,minor:.7});
  const cov=stack([{a:form,k:.9},{a:h2,k:.95},{a:blk},{a:line}],N);
  return E.mono(w,h,cov,inkOf(c),paperOf(c,'ivory'),S.paper('smooth',seed),c.paperTexture);
}

function expressive(S,c){
  const {w,h,N,u}=S,seed=c.seed,simp=Math.max(.55,c.simplify),A=S.abstract(c.contrast,simp);
  const D=E.darkness(A,.22,.85);
  const dx=S.noise(30,2,seed+71),dy=S.noise(30,2,seed+73),Dw=E.warp(D,w,h,dx,dy,(1+3*c.roughness)*u);
  const st=S.streaks([c.contrast,simp,-40,.85],{density:.35,length:14,cell:1.4,seed:seed+5});
  const P=S.paper('cold',seed);
  const t=.62-.25*c.shadow,blk=new Float32Array(N),mid=new Float32Array(N);
  for(let i=0;i<N;i++){
    const d=Dw[i],edge=smoothstep(t-.08,t+.04,d);
    // dry-brush: the edge of a black mass breaks up on paper tooth and along brush streaks
    const dry=smoothstep(.2,.55,P[i]*.5+st[i]*.6+(d-t)*2);
    blk[i]=edge*(d>t+.1?1:dry);
    mid[i]=smoothstep(t-.3,t-.12,d)*(1-edge)*smoothstep(.6,.78,st[i])*.85;
  }
  const ed=S.edges(c.contrast,simp,c.detail*.8,1,{minorThreshold:.58});
  const line=weightedLine(S,ed,c,{roughness:.5+.5*c.roughness,pressure:.7,majorWidth:1.3,minor:.55,gain:1.1});
  const spl=E.splatter(w,h,u,c.splatter,seed+90,D);
  const cov=stack([{a:blk},{a:mid},{a:line},{a:spl,k:.9}],N);
  return E.mono(w,h,cov,inkOf(c),paperOf(c,'ivory'),P,c.paperTexture);
}

function architectural(S,c){
  const {w,h,N,u}=S,seed=c.seed,simp=Math.max(.55,c.simplify),A=S.abstract(c.contrast,simp);
  const ed=S.edges(c.contrast,simp,c.detail,.15+.3*c.edge,{close:true,minArea:50,minorWeight:.95,minorThreshold:.22});
  const line=weightedLine(S,ed,c,{roughness:c.roughness*.35,pressure:.2,majorWidth:.45,minor:.85,lo:.14,hi:.38});
  const D=E.darkness(A,.3,.35+.4*c.shadow);
  const shade=new Float32Array(N);
  for(let i=0;i<N;i++)shade[i]=(smoothstep(.15,.3,D[i])*.08+smoothstep(.45,.6,D[i])*.08)*(.6+.8*c.shadow);
  const ht=E.hatchLayer(w,h,u,{angle:45,spacing:(4.5+3*(1-c.density))*u,thickness:.35*u,dark:D,threshold:.42,seed:seed+5,wobble:.25,gaps:.05,segment:14});
  const cov=stack([{a:shade},{a:ht,k:.55},{a:line,k:.92}],N);
  return E.mono(w,h,cov,inkOf(c),paperOf(c,'cream'),S.paper('smooth',seed),c.paperTexture);
}

R.push(
 {id:'line',label:'Clean Line Art',group:'ink',run:lineArt,
  params:['strength','detail','contrast','edge','simplify','shadow','roughness','paperTexture','ink','paper'],
  defaults:{strength:.8,detail:.45,contrast:.55,edge:.55,simplify:.6,shadow:.25,roughness:.1,paperTexture:0,ink:'black',paper:'white'},
  bestFor:'Kiến trúc, đồ vật, tranh tô màu, logo; ảnh có hình khối rõ'},
 {id:'ink',label:'Pen & Ink',group:'ink',run:penInk,
  params:['strength','detail','contrast','edge','simplify','shadow','roughness','density','paperTexture','ink','paper'],
  defaults:{strength:.7,detail:.5,contrast:.55,edge:.6,simplify:.5,shadow:.5,roughness:.4,density:.55,paperTexture:.3,ink:'black',paper:'ivory'},
  bestFor:'Người, phố, kiến trúc, ảnh chạy bộ có nền đơn giản'},
 {id:'hatch',label:'Crosshatch Shading',group:'ink',run:crosshatch,
  params:['strength','detail','contrast','edge','simplify','shadow','roughness','density','paperTexture','ink','paper'],
  defaults:{strength:.6,detail:.45,contrast:.55,edge:.5,simplify:.5,shadow:.55,roughness:.45,density:.5,paperTexture:.35,ink:'navy',paper:'ivory'},
  bestFor:'Chân dung, tĩnh vật, kiến trúc có mảng sáng tối rõ'},
 {id:'expressive',label:'Expressive Ink',group:'ink',run:expressive,
  params:['strength','detail','contrast','edge','simplify','shadow','roughness','splatter','paperTexture','ink','paper'],
  defaults:{strength:.8,detail:.4,contrast:.65,edge:.7,simplify:.65,shadow:.5,roughness:.55,splatter:.25,paperTexture:.4,ink:'black',paper:'ivory'},
  bestFor:'Chân dung tương phản mạnh, ảnh đường phố, ảnh thể thao'},
 {id:'architect',label:'Architectural Sketch',group:'ink',run:architectural,
  params:['strength','detail','contrast','edge','simplify','shadow','roughness','density','paperTexture','ink','paper'],
  defaults:{strength:.75,detail:.55,contrast:.5,edge:.45,simplify:.65,shadow:.5,roughness:.15,density:.5,paperTexture:.3,ink:'black',paper:'cream'},
  bestFor:'Công trình, nội thất, đường phố nhiều đường thẳng'}
);
})(typeof globalThis!=='undefined'?globalThis:this);
