// Simulates a phone photo of a flat page: table background, perspective, warm paper, uneven light,
// a hand/phone shadow, a fold (crease), sensor noise and slight blur. Deterministic (seeded), so tests
// can compare the scan against the known clean page and the known paper corners.
'use strict';
const Scan=require('../scan/scan-core.js');
function rng(seed){let s=seed>>>0||1;return ()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296}}
// Corners of an A4 sheet seen by a pinhole camera (focal length f in pixels) after rotating it about x / y / z,
// so the photos are physically consistent (the scanner can recover the true page proportions).
function cameraQuad(W,H,{ax=0,ay=0,az=0,dist=2.2,f=1.15,aspect=Math.SQRT2,shift=[0,0]}){const r=d=>d*Math.PI/180,[cx,sx]=[Math.cos(r(ax)),Math.sin(r(ax))],[cy,sy]=[Math.cos(r(ay)),Math.sin(r(ay))],[cz,sz]=[Math.cos(r(az)),Math.sin(r(az))];
  const pts=[[-.5,-aspect/2],[.5,-aspect/2],[.5,aspect/2],[-.5,aspect/2]].map(([x,y])=>{let X=x*cz-y*sz,Y=x*sz+y*cz,Z=0;[Y,Z]=[Y*cx-Z*sx,Y*sx+Z*cx];[X,Z]=[X*cy+Z*sy,-X*sy+Z*cy];Z+=dist;const F=f*H;return [W/2+F*X/Z+shift[0]*W,H/2+F*Y/Z+shift[1]*H]});
  return pts.map(p=>[Math.round(p[0]*10)/10,Math.round(p[1]*10)/10])}
const PRESETS={
  tilt:{W:1200,H:1600,quad:cameraQuad(1200,1600,{ax:14,ay:-8,az:4,dist:2.05}),shadow:[.18,.82,.38,.55],fold:[[0,.47],[1,.53]],light:[.80,1.05],tint:[.98,.95,.88],noise:5,table:'wood'},
  steep:{W:1200,H:1600,quad:cameraQuad(1200,1600,{ax:-30,ay:6,az:-3,dist:2.0}),shadow:[.85,.2,.35,.6],fold:[[.52,0],[.48,1]],light:[.70,1.0],tint:[.97,.96,.93],noise:6,table:'dark'},
  flat:{W:1200,H:1600,quad:[[120,110],[1080,110],[1080,1490],[120,1490]],shadow:null,fold:null,light:[.9,1.0],tint:[1,1,1],noise:3,table:'grey'}
};
function photo(page,preset,seed){
  const P=typeof preset==='string'?PRESETS[preset]:preset,R=rng(seed||5),{W,H}=P,out=new Uint8ClampedArray(W*H*4);
  const Hm=Scan.homography(P.quad,[[0,0],[page.width,0],[page.width,page.height],[0,page.height]]),pw=page.width,ph=page.height,pd=page.data;
  const n2=[];for(let i=0;i<W*H;i++)n2.push(0);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const k=(y*W+x)*4,u=x/W,v=y/H;
    let light=P.light[0]+(P.light[1]-P.light[0])*(.6*u+.4*(1-v));
    light*=1-.18*Math.pow(Math.hypot(u-.55,v-.45)/.8,2);
    if(P.shadow){const [cx,cy,rx,ry]=P.shadow,dd=Math.hypot((u-cx)/rx,(v-cy)/ry);light*=1-.42/(1+Math.exp((dd-1)*7))}
    let r,g,b;const [px,py]=Scan.applyH(Hm,x+.5,y+.5);
    if(px>=0&&py>=0&&px<pw-1&&py<ph-1){const x0=px|0,y0=py|0,tx=px-x0,ty=py-y0,a=(y0*pw+x0)*4,bb=a+4,c=a+pw*4,e=c+4,f=ch=>{const t=pd[a+ch]+(pd[bb+ch]-pd[a+ch])*tx,bo=pd[c+ch]+(pd[e+ch]-pd[c+ch])*tx;return t+(bo-t)*ty};
      r=f(0)*P.tint[0];g=f(1)*P.tint[1];b=f(2)*P.tint[2];
      if(P.fold){const [A,B]=P.fold,fx=px/pw,fy=py/ph,dx=B[0]-A[0],dy=B[1]-A[1],L=Math.hypot(dx,dy),sd=((fx-A[0])*dy-(fy-A[1])*dx)/L;light*=1-.16*Math.exp(-Math.pow(sd/.006,2))+.05*Math.exp(-Math.pow((sd-.01)/.008,2))}
    }else if(P.table==='wood'){const s=Math.sin(y*.035+Math.sin(x*.004)*6)*.5+.5;r=120+40*s;g=78+26*s;b=48+14*s}
    else if(P.table==='dark'){r=46;g=48;b=55}else{r=128;g=130;b=126}
    out[k]=r*light;out[k+1]=g*light;out[k+2]=b*light;out[k+3]=255}
  // slight lens blur + noise
  const img={width:W,height:H,data:out},bl=new Uint8ClampedArray(out);
  for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++)for(let c=0;c<3;c++){const k=(y*W+x)*4+c;bl[k]=(out[k]*4+out[k-4]+out[k+4]+out[k-W*4]+out[k+W*4])/8}
  for(let i=0;i<bl.length;i+=4){const nz=(R()+R()+R()-1.5)*P.noise*1.4;bl[i]+=nz;bl[i+1]+=nz;bl[i+2]+=nz}
  img.data=bl;return {image:img,quad:P.quad.map(p=>[p[0]/W,p[1]/H])};
}
module.exports={photo,PRESETS,cameraQuad};
