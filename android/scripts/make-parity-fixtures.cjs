// Builds the parity fixtures of the Kotlin port: simulated phone photos of the Smart Scan test pages
// (tests/scan-sim.cjs) and what the JavaScript core (scan/scan-core.js) makes of them.
// Usage: node android/scripts/make-parity-fixtures.cjs   (writes android/core-imaging/src/test/resources/parity)
'use strict';
const fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'..','..');
const Scan=require(path.join(ROOT,'scan/scan-core.js')),PNG=require(path.join(ROOT,'tests/png.cjs')),Sim=require(path.join(ROOT,'tests/scan-sim.cjs'));
const FIX=path.join(ROOT,'tests/fixtures/scan'),OUT=path.join(__dirname,'..','core-imaging/src/test/resources/parity');
fs.mkdirSync(OUT,{recursive:true});
const load=f=>PNG.decode(fs.readFileSync(path.join(FIX,f)));
const CASES=[['hw-oly','handwriting','tilt'],['hw-ruled','handwriting','steep'],['sketch-grid','sketch','tilt'],['sketch-dots','sketch','steep'],['doc-print','document','tilt'],['blueprint','blueprint','tilt'],['doc-print','bw','flat'],['hw-oly','preserve','steep']];
const LIMIT=1100,index=[];
for(const [name,mode,preset] of CASES){
  const id=name+'_'+mode+'_'+preset,ph=Sim.photo(load(name+'.png'),preset,4);
  fs.writeFileSync(path.join(OUT,id+'.photo.png'),PNG.encode(ph.image));
  const det=Scan.detectPage(ph.image),r=Scan.processPage(ph.image,Scan.defaultJob(mode),{limit:LIMIT});
  fs.writeFileSync(path.join(OUT,id+'.js.png'),PNG.encode(r.image));
  index.push({id,name,mode,preset,truth:ph.quad,detect:det,
    meta:{quad:r.meta.quad,skew:r.meta.skew,inverted:r.meta.inverted,pattern:r.meta.pattern,width:r.meta.width,height:r.meta.height,paper:r.meta.paper}});
  console.log(id,det.method,det.confidence,r.meta.pattern&&r.meta.pattern.type,r.meta.width+'x'+r.meta.height);
}
fs.writeFileSync(path.join(OUT,'index.json'),JSON.stringify(index,null,1));
