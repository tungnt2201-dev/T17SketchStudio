/* T17 "Loose Ink & Watercolor" — an expressive travel-sketch look:
   nervous fine-liner contours that overshoot their shapes, a few long dripping pen lines,
   wet black ink blooms in the shadows, muted mauve-grey washes with saturated colour kept
   only where the photo is really colourful, coloured splatter, and lots of untouched paper.
   Original implementation using the shared T17 engines. */
(function(G){
'use strict';
const Math=G.Math,Float32Array=G.Float32Array,Uint8ClampedArray=G.Uint8ClampedArray; // local aliases: fast in workers and Node vm
const E=G.T17Engine;const R=E.registry=E.registry||[];
const {clamp01,smoothstep,hash2,pigment}=E;

/* Anti-aliased polyline into a coverage field. width in px, alpha(t) along the line. */
function strokePolyline(cov,w,h,pts,width,alpha){
  const hw=width/2;
  for(let s=0;s<pts.length-1;s++){
    const [x0,y0]=pts[s],[x1,y1]=pts[s+1],t0=s/(pts.length-1),t1=(s+1)/(pts.length-1);
    const minx=Math.max(0,Math.floor(Math.min(x0,x1)-hw-1)),maxx=Math.min(w-1,Math.ceil(Math.max(x0,x1)+hw+1));
    const miny=Math.max(0,Math.floor(Math.min(y0,y1)-hw-1)),maxy=Math.min(h-1,Math.ceil(Math.max(y0,y1)+hw+1));
    const dx=x1-x0,dy=y1-y0,l2=dx*dx+dy*dy||1;
    for(let y=miny;y<=maxy;y++)for(let x=minx;x<=maxx;x++){
      const t=clamp01(((x-x0)*dx+(y-y0)*dy)/l2),px=x0+dx*t-x,py=y0+dy*t-y,d=Math.sqrt(px*px+py*py);
      const a=clamp01(hw-d+.5)*alpha(t0+(t1-t0)*t),i=y*w+x;if(a>cov[i])cov[i]=a;
    }
  }
}
/* Long, slightly wobbly pen lines that run down (and a few sideways) from strong contours. */
function dripLines(S,major,c){
  const {w,h,N,u}=S,seed=c.seed,cov=new Float32Array(N),count=Math.round(6+28*c.density);
  const cand=[];for(let i=0;i<N;i+=7)if(major[i]>.55)cand.push(i);
  if(!cand.length)return cov;
  for(let k=0;k<count;k++){
    const i=cand[Math.floor(hash2(k,1,seed)*cand.length)],x0=i%w,y0=(i-x0)/w,side=hash2(k,2,seed)<.22;
    const len=(60+260*hash2(k,3,seed))*u,ang=side?(hash2(k,4,seed)<.5?0:Math.PI)+(hash2(k,5,seed)-.5)*.25:Math.PI/2+(hash2(k,6,seed)-.5)*.18;
    const pts=[],steps=Math.max(4,Math.round(len/(4*u)));let x=x0,y=y0;
    for(let s=0;s<=steps;s++){pts.push([x,y]);const wob=(E.valueNoise(s*.35,k*3.1,seed)-.5)*1.6;x+=Math.cos(ang+wob*.5)*4*u;y+=Math.sin(ang+wob*.5)*4*u}
    strokePolyline(cov,w,h,pts,Math.max(.8,.55*u),t=>(1-t*.7)*(t>.92?(1-t)/.08:1));
  }
  return cov;
}
/* Saturated "accent" colour of the photo (for splatter where the local colour is dull). */
function accent(col,N){let r=0,g=0,b=0,n=0;for(let i=0;i<N;i+=5){const mx=Math.max(col.R[i],col.G[i],col.B[i]),mn=Math.min(col.R[i],col.G[i],col.B[i]);if(mx-mn>.3&&mx>.35){r+=col.R[i];g+=col.G[i];b+=col.B[i];n++}}
  return n>20?[r/n,g/n,b/n]:[.92,.45,.12]}

function loose(S,c){
  const {w,h,N,u}=S,seed=c.seed,L=S.low();
  /* --- muted wash with selective colour (computed at working resolution) --- */
  const col=L.color(Math.max(.5,c.simplify),2),A=L.abstract(c.contrast,Math.max(.5,c.simplify)),T=L.tone(c.contrast);
  const LN=L.N,mauve=[.80,.74,.78],vm=E.vignetteMask(L.w,L.h,L.u,.75+.25*c.wash,seed+3),turb=L.noise(60,3,seed+5);
  let Rw=new Float32Array(LN),Gw=new Float32Array(LN),Bw=new Float32Array(LN),ink=new Float32Array(LN);
  const keep=.25+.75*c.color;
  for(let i=0;i<LN;i++){
    const r=col.R[i],g=col.G[i],b=col.B[i],l=.2126*r+.7152*g+.0722*b,mx=Math.max(r,g,b),sat=mx>0?(mx-Math.min(r,g,b))/mx:0;
    const pop=smoothstep(.28,.6,sat)*keep;
    // grey-mauve body colour, saturated colour only where the photo is colourful
    let wr=l*mauve[0]/.78+(r*1.12-l*mauve[0]/.78)*pop,wg=l*mauve[1]/.78+(g*1.05-l*mauve[1]/.78)*pop,wb=l*mauve[2]/.78+(b-l*mauve[2]/.78)*pop;
    const dens=(1-T[i])*.9+.15;
    const m=vm[i]*smoothstep(.3,.55,turb[i]*.7+dens*.6)*smoothstep(.95,.78,T[i]);
    const light=.42+.3*c.shadow;
    Rw[i]=1-(1-clamp01(wr))*light*m;Gw[i]=1-(1-clamp01(wg))*light*m;Bw[i]=1-(1-clamp01(wb))*light*m;
    // wet ink bloom in the deepest shadows
    ink[i]=smoothstep(.62-.25*c.shadow,.9,1-A[i])*m;
  }
  const dx=L.noise(30,2,seed+11),dy=L.noise(30,2,seed+12),amp=(3+9*c.wash)*L.u;
  Rw=E.gaussian(E.warp(Rw,L.w,L.h,dx,dy,amp),L.w,L.h,1.2*L.u);Gw=E.gaussian(E.warp(Gw,L.w,L.h,dx,dy,amp),L.w,L.h,1.2*L.u);Bw=E.gaussian(E.warp(Bw,L.w,L.h,dx,dy,amp),L.w,L.h,1.2*L.u);
  ink=E.gaussian(E.warp(ink,L.w,L.h,dx,dy,amp*1.6),L.w,L.h,(1.5+3*c.wash)*L.u);
  const ib=E.gaussian(ink,L.w,L.h,4*L.u),bl=L.noise(18,3,seed+21);
  for(let i=0;i<LN;i++){
    // pooled rims and blotchy pigment, like ink dropped into a wet wash
    ink[i]=clamp01((ink[i]+Math.max(0,ink[i]-ib[i])*2.5)*(.55+.9*bl[i]));
    const lw=(Rw[i]+Gw[i]+Bw[i])/3,d=1+.5*(turb[i]-.5)+Math.max(0,.5-lw)*.2;
    Rw[i]=pigment(Rw[i],d);Gw[i]=pigment(Gw[i],d);Bw[i]=pigment(Bw[i],d);
  }
  const W={R:S.up(Rw),G:S.up(Gw),B:S.up(Bw)},INK=S.up(ink),COL=S.up===undefined?col:{R:S.up(col.R),G:S.up(col.G),B:S.up(col.B)};

  /* --- nervous fine-liner contours that overshoot, plus long drip lines (full resolution) --- */
  const simp=Math.max(.45,c.simplify),ed=S.edges(c.contrast,simp,c.detail,.3+.3*c.edge,{minorThreshold:.3});
  // keep only the core of each contour -> fine-liner width
  const b0=new Float32Array(N);for(let i=0;i<N;i++)b0[i]=Math.max(smoothstep(.3,.6,ed.major[i]),smoothstep(.35,.65,ed.minor[i])*.85);
  const base=E.ridge(b0,w,h,u);
  const fl=S.flow(c.contrast,simp,-90,.9),ext=E.lic(base,w,h,fl.tx,fl.ty,(8+12*c.roughness)*u,Math.max(1,.8*u));
  const ls0=new Float32Array(N);for(let i=0;i<N;i++)ls0[i]=Math.max(base[i]*.8,smoothstep(.12,.3,ext[i])*.9);
  const lineSrc=E.ridge(E.gaussian(ls0,w,h,.8*u),w,h,u); // extended strokes, thinned again to pen width
  // two slightly different passes of the pen: the doubled, nervous line of a quick sketch
  const l1=E.handLine(lineSrc,w,h,u,{roughness:.6+.4*c.roughness,seed:seed+1,pressure:.6,gain:1.15+.5*c.edge});
  const l2=E.handLine(lineSrc,w,h,u,{roughness:.9+.6*c.roughness,seed:seed+71,pressure:.7,gain:.7+.4*c.edge});
  const line=new Float32Array(N);for(let i=0;i<N;i++)line[i]=1-(1-l1[i])*(1-l2[i]*.7);
  const drips=dripLines(S,ed.major,c);

  /* --- coloured splatter --- */
  const acc=accent(COL,N),spl=new Float32Array(N),sR=new Float32Array(N).fill(1),sG=new Float32Array(N).fill(1),sB=new Float32Array(N).fill(1);
  const count=Math.round(c.splatter*260*N/(1e6*u*u)+c.splatter*40);
  for(let k=0;k<count;k++){
    const cx=hash2(k,11,seed)*w,cy=hash2(k,12,seed)*h,j=Math.min(N-1,(cy|0)*w+(cx|0));
    if(W.R[j]>.985&&hash2(k,13,seed)<.6)continue; // most drops land near the painted area
    const big=hash2(k,14,seed),r=(big>.93?3+big*4:.7+big*1.8)*u;
    let cr=COL.R[j],cg=COL.G[j],cb=COL.B[j];const mx=Math.max(cr,cg,cb),sat=mx>0?(mx-Math.min(cr,cg,cb))/mx:0;
    if(sat<.35||hash2(k,15,seed)<.35){cr=acc[0];cg=acc[1];cb=acc[2]}
    {const l=(cr+cg+cb)/3;cr=clamp01(l+(cr-l)*1.8);cg=clamp01(l+(cg-l)*1.8);cb=clamp01(l+(cb-l)*1.8)} // vivid drops
    if(hash2(k,16,seed)<.18){cr=.12;cg=.12;cb=.14} // a few ink flecks
    const x0=Math.max(0,Math.floor(cx-r-1)),x1=Math.min(w-1,Math.ceil(cx+r+1)),y0=Math.max(0,Math.floor(cy-r-1)),y1=Math.min(h-1,Math.ceil(cy+r+1));
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const a=clamp01(r-Math.hypot(x-cx,y-cy)+.5)*.85,i=y*w+x;if(a>spl[i]){spl[i]=a;sR[i]=cr;sG[i]=cg;sB[i]=cb}}
  }

  /* --- composite: paper -> wash -> ink bloom -> splatter -> pen --- */
  const paper=E.rgbOf(E.PAPER,c.paper,'white'),P=S.paper('cold',seed),inkC=E.rgbOf(E.INK,c.ink,'black'),out=new Uint8ClampedArray(N*4);
  const bloomC=[.16,.16,.19],st=.55+.45*c.strength;
  for(let i=0,k=0;i<N;i++,k+=4){
    const pr=E.paperRGB(paper,P,c.paperTexture,i);
    let r=W.R[i],g=W.G[i],b=W.B[i];
    const ik=INK[i]*.92;r*=1-ik*(1-bloomC[0]);g*=1-ik*(1-bloomC[1]);b*=1-ik*(1-bloomC[2]);
    const s=spl[i];r*=1-s*(1-sR[i]);g*=1-s*(1-sG[i]);b*=1-s*(1-sB[i]);
    r*=pr[0];g*=pr[1];b*=pr[2];
    const ln=clamp01(Math.max(line[i],drips[i]*.85)*st);
    out[k]=r+(inkC[0]-r)*ln;out[k+1]=g+(inkC[1]-g)*ln;out[k+2]=b+(inkC[2]-b)*ln;out[k+3]=255;
  }
  return out;
}

R.push({id:'loose',label:'Loose Ink & Watercolor',group:'wash',run:loose,
  params:['strength','detail','contrast','edge','simplify','shadow','roughness','density','wash','color','splatter','paperTexture','ink','paper'],
  defaults:{strength:.75,detail:.5,contrast:.55,edge:.55,simplify:.6,shadow:.55,roughness:.6,density:.5,wash:.6,color:.7,splatter:.5,paperTexture:.4,ink:'black',paper:'white'},
  bestFor:'Kiến trúc cổ, phố cổ, chùa chiền, cây cối, ảnh du lịch'});
})(typeof globalThis!=='undefined'?globalThis:this);
