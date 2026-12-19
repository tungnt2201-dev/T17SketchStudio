// Quality metrics for Smart Scan, comparing a scan with the clean ground-truth page.
'use strict';
const Scan=require('../scan/scan-core.js');
function cornerError(q,truth){let m=0;for(let i=0;i<4;i++)m=Math.max(m,Math.hypot(q[i][0]-truth[i][0],q[i][1]-truth[i][1]));return m}
// dark: darkness threshold. Ink recall: share of ground-truth ink pixels that are ink in the scan (±tol px).
// Precision: share of scan ink pixels that lie near ground-truth ink. Residue: share of pattern-only pixels still dark.
function inkScores(scan,inkGT,patGT,opt){opt=opt||{};const w=scan.width,h=scan.height,gi=Scan.resizeImage(inkGT,w,h),dS=Scan.darknessMap(scan),dI=Scan.darknessMap(gi),tol=opt.tol==null?2:opt.tol,thS=opt.scanDark||.3,thI=opt.inkDark||.35;
  const near=(d,th,x,y)=>{for(let b=-tol;b<=tol;b++)for(let a=-tol;a<=tol;a++){const X=x+a,Y=y+b;if(X>=0&&Y>=0&&X<w&&Y<h&&d[Y*w+X]>th)return true}return false};
  const m=Math.round(Math.max(w,h)*.03);let gt=0,hit=0,sc=0,ok=0,pat=0,left=0;
  const dP=patGT?Scan.darknessMap(Scan.resizeImage(patGT,w,h)):null;
  for(let y=m;y<h-m;y+=1)for(let x=m;x<w-m;x+=1){const i=y*w+x;
    if(dI[i]>thI){gt++;if(near(dS,thS,x,y))hit++}
    if(dS[i]>thS){sc++;if(near(dI,thI*.5,x,y))ok++}
    if(dP&&dP[i]>.12&&!near(dI,.08,x,y)){pat++;if(dS[i]>thS*.6)left++}}
  return {recall:gt?hit/gt:1,precision:sc?ok/sc:1,residue:pat?left/pat:0,gt,pat};
}
// Paper evenness: spread of the brightest 'paper' pixels (where ground truth has no ink and no pattern).
function paperSpread(scan,inkGT,patGT){const w=scan.width,h=scan.height,dI=Scan.darknessMap(Scan.resizeImage(inkGT,w,h)),dP=patGT?Scan.darknessMap(Scan.resizeImage(patGT,w,h)):null,L=Scan.toGray(scan),v=[];
  const m=Math.round(Math.max(w,h)*.04);for(let y=m;y<h-m;y+=3)for(let x=m;x<w-m;x+=3){const i=y*w+x;if(dI[i]<.03&&(!dP||dP[i]<.03))v.push(L[i])}
  v.sort((a,b)=>a-b);return {p05:v[Math.floor(v.length*.05)],p50:v[v.length>>1],p95:v[Math.floor(v.length*.95)]}}
module.exports={cornerError,inkScores,paperSpread};
