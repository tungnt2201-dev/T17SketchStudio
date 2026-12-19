/* T17 creative / print styles: Posterize, Halftone Print, Cartoon Color.
   These are graphic effects, not hand-drawing simulations; they live in their own group. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8ClampedArray=G.Uint8ClampedArray; // local aliases: fast in workers and Node vm
const E=G.T17Engine;const R=E.registry=E.registry||[];
const {clamp01,smoothstep}=E;

function outline(S,c,weight){
  const simp=Math.max(.5,c.simplify),ed=S.edges(c.contrast,simp,c.detail,weight,{close:true,minArea:60});
  const {w,h,N,u}=S,m=E.maxFilter(ed.major,w,h,.5*u*(.5+c.edge)),out=new Float32Array(N);
  for(let i=0;i<N;i++)out[i]=Math.max(smoothstep(.2,.45,m[i]),smoothstep(.2,.45,ed.minor[i])*.7);
  return E.handLine(out,w,h,u,{roughness:c.roughness*.4,seed:c.seed,pressure:.2});
}
function saturate(r,g,b,s){const l=.2126*r+.7152*g+.0722*b;return [clamp01(l+(r-l)*s),clamp01(l+(g-l)*s),clamp01(l+(b-l)*s)]}

function cartoon(S,c){
  const {w,h,N}=S,col=S.color(Math.max(.55,c.simplify),3);
  const Lc=new Float32Array(N);for(let i=0;i<N;i++)Lc[i]=.2126*col.R[i]+.7152*col.G[i]+.0722*col.B[i];
  const Lq=E.bands(E.toneMap(Lc,c.contrast*.6,.01,.99),3+Math.round(c.detail*3),.16);
  const line=outline(S,c,.25+.5*c.edge),Rr=new Float32Array(N),Gg=new Float32Array(N),Bb=new Float32Array(N),s=.8+.7*c.color;
  for(let i=0;i<N;i++){const k=(.15+.85*Lq[i])/Math.max(.04,Lc[i]);const [r,g,b]=saturate(col.R[i]*k,col.G[i]*k,col.B[i]*k,s);Rr[i]=r;Gg[i]=g;Bb[i]=b}
  const cov=new Float32Array(N);for(let i=0;i<N;i++)cov[i]=line[i]*(.6+.4*c.strength);
  return E.wash(w,h,Rr,Gg,Bb,[255,255,255],null,0,cov,E.rgbOf(E.INK,c.ink,'black'));
}
function poster(S,c){
  /* Luminance is quantised into flat bands; hue is kept and chroma is quantised separately,
     which avoids the false colours (green skin) of naive per-channel RGB rounding. */
  const {w,h,N}=S,col=S.color(Math.max(.55,c.simplify),3),lv=3+Math.round(c.detail*4),s=.85+.6*c.color;
  const Lc=new Float32Array(N);for(let i=0;i<N;i++)Lc[i]=.2126*col.R[i]+.7152*col.G[i]+.0722*col.B[i];
  const Lq=E.bands(E.toneMap(Lc,c.contrast*.6,.01,.99),lv,.08),out=[new Float32Array(N),new Float32Array(N),new Float32Array(N)];
  for(let i=0;i<N;i++){const l=Math.max(.03,Lc[i]),q=Lq[i];
    for(let k=0;k<3;k++){const ch=[col.R,col.G,col.B][k][i],rel=Math.round(((ch-l)/1)*6)/6;out[k][i]=clamp01(q+rel*s)}}
  let cov=null;if(c.edge>.05){const l=outline(S,c,.3);cov=l.map(v=>v*c.edge*.8)}
  return E.wash(w,h,out[0],out[1],out[2],[255,255,255],null,0,cov,E.rgbOf(E.INK,c.ink,'black'));
}
/* Rotated AM screen with antialiased dots; dot colour can keep the photo's colour. */
function halftone(S,c){
  const {w,h,N,u}=S,A=S.abstract(c.contrast,Math.max(.2,c.simplify*.6)),col=c.color>.05?S.color(.4,1):null;
  const cell=Math.max(3,(3.5+7*(1-c.detail))*u),ang=Math.PI/4,cs=Math.cos(ang),sn=Math.sin(ang);
  const ink=E.rgbOf(E.INK,c.ink,'black'),paper=E.rgbOf(E.PAPER,c.paper,'white'),out=new Uint8ClampedArray(N*4),gain=.75+.5*c.strength;
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    const U=(x*cs+y*sn)/cell,V=(-x*sn+y*cs)/cell,cu=Math.floor(U)+.5,cv=Math.floor(V)+.5;
    const sx=(cu*cs-cv*sn)*cell,sy=(cu*sn+cv*cs)*cell,j=Math.min(h-1,Math.max(0,sy|0))*w+Math.min(w-1,Math.max(0,sx|0));
    const d=clamp01((1-A[j])*gain),rad=Math.sqrt(d)*cell*.72,dist=Math.hypot(U-cu,V-cv)*cell,cov=clamp01(rad-dist+.5);
    let ir=ink[0],ig=ink[1],ib=ink[2];
    if(col){const t=c.color;ir=ir*(1-t)+col.R[j]*200*t;ig=ig*(1-t)+col.G[j]*200*t;ib=ib*(1-t)+col.B[j]*200*t}
    const k=i*4;out[k]=paper[0]+(ir-paper[0])*cov;out[k+1]=paper[1]+(ig-paper[1])*cov;out[k+2]=paper[2]+(ib-paper[2])*cov;out[k+3]=255;
  }
  return out;
}
R.push(
 {id:'poster',label:'Posterize',group:'creative',run:poster,params:['detail','contrast','edge','simplify','roughness','color','ink'],
  defaults:{detail:.4,contrast:.5,edge:.0,simplify:.6,roughness:0,color:.6,ink:'black'},bestFor:'Poster, ảnh sản phẩm, avatar đồ hoạ'},
 {id:'halftone',label:'Halftone Print',group:'creative',run:halftone,params:['strength','detail','contrast','simplify','color','ink','paper'],
  defaults:{strength:.6,detail:.5,contrast:.5,simplify:.3,color:0,ink:'black',paper:'white'},bestFor:'Phong cách in báo/truyện tranh cũ, chân dung tương phản'},
 {id:'cartoon',label:'Cartoon Color',group:'creative',run:cartoon,params:['strength','detail','contrast','edge','simplify','roughness','color','ink'],
  defaults:{strength:.8,detail:.45,contrast:.5,edge:.5,simplify:.65,roughness:.1,color:.6,ink:'black'},bestFor:'Thú cưng, trẻ em, đồ vật màu sắc, ảnh vui'}
);
})(typeof globalThis!=='undefined'?globalThis:this);
