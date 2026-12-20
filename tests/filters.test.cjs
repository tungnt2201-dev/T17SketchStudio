// Filter API and output-quality tests. Pure Node (no browser, no native addons).
// Synthetic scenes have known regions (dark shirt, light background, building contour, bright sky),
// so the tests can check that results keep their tonal masses and contours instead of only "not flat".
'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const H=require('./helpers.cjs');
const {F}=H.load();
const P=H.portrait(),A=H.architecture(),K=H.lowKey();
const ids=F.styles.map(s=>s[0]);
const cache={};
function out(scene,id,cfg){const key=scene+':'+id+':'+JSON.stringify(cfg||{});if(!cache[key])cache[key]=F.renderImageData({P,A,K}[scene].img,id,cfg||{});return cache[key]}

const CREATIVE=['poster','halftone','cartoon'];
const LIGHT_BY_DESIGN=['architect','urban']; // airy styles: dark masses are only suggested

test('API: v0.2 ids and canvas API still work',()=>{
  for(const id of ['pencil','line','hatch','ink','charcoal','wash','colorpencil','cartoon','poster','halftone'])assert(ids.includes(id),'missing legacy style '+id);
  const src=new H.FakeCanvas();src.width=P.img.width;src.height=P.img.height;src.raw=P.img.data;
  const c=F.render(src,'pencil',{strength:.8,detail:.55,contrast:.55,paper:'white',ink:'black'});
  assert.equal(c.width,P.img.width);assert.equal(c.raw.length,P.img.data.length);
  assert.throws(()=>F.renderImageData(P.img,'no-such-style',{}));
});
test('API: every style is grouped, has a preset and only uses known params',()=>{
  const grouped=F.groups.flatMap(g=>g.styles);
  assert.deepEqual([...grouped].sort(),[...ids].sort());
  assert.equal(F.groups.length,5); // + Art Atelier artist group
  assert(ids.length>=16,'expected the extended style set');
  for(const id of ids){const inf=F.info(id);assert(inf.bestFor.length>5,id+' needs a "best for" hint');for(const p of inf.params)assert(F.params[p],id+' uses unknown param '+p);
    const d=F.defaults(id);for(const k in F.params)assert(k in d,id+' preset misses '+k)}
});
test('output has the input size and is deterministic',()=>{
  for(const id of ids){const r=out('P',id);assert.equal(r.width,P.img.width);assert.equal(r.data.length,P.img.data.length)}
  const a=F.renderImageData(P.img,'hatch',{}),b=F.renderImageData(P.img,'hatch',{});assert.equal(H.meanAbsDiff(a,b),0);
  const c=F.renderImageData(P.img,'pencil',{seed:42});assert(H.meanAbsDiff(c,out('P','pencil'))>.3,'seed should vary the strokes');
});
test('no washed-out (near white) and no flat results',()=>{
  for(const id of ids){const s=H.stats(out('P',id));
    assert(s.mean<236,id+' is washed out: mean '+s.mean.toFixed(1));
    assert(s.std>25,id+' has too little tonal range: std '+s.std.toFixed(1));
    assert(s.p95-s.p05>70,id+' tone spread too small');
    assert(Math.max(...s.hist)<.93,id+' collapses to a single tone');
  }
});
test('dark masses are kept (dark shirt stays dark, face stays lighter)',()=>{
  for(const id of ids){const shirt=H.region(out('P',id),P.regions.shirt).darkness,face=H.region(out('P',id),P.regions.face).darkness;
    const min=LIGHT_BY_DESIGN.includes(id)?.2:.35;
    assert(shirt>min,id+': dark region lost (darkness '+shirt.toFixed(2)+')');
    assert(face<shirt,id+': face should read lighter than the dark shirt');
  }
});
test('light background and very bright sky stay clean paper (no hatch wallpaper)',()=>{
  for(const id of ids){if(id==='halftone')continue; // a print screen covers everything by design
    if(F.info(id).group==='artist')continue; // oil paintings cover the whole canvas with paint by design (tests/atelier.test.cjs checks them)
    const bg=H.region(out('P',id),P.regions.background).ink,sky=H.region(out('A',id),A.regions.sky).ink;
    assert(bg<.05,id+': marks on the light background ('+bg.toFixed(3)+')');
    assert(sky<.03,id+': marks in the bright sky ('+sky.toFixed(3)+')');
  }
});
test('line-based styles keep the main contour and leave flat walls clean',()=>{
  for(const id of ['line','ink','architect','urban']){
    const r=out('A',id),L=H.lum(r),w=r.width;
    // fraction of contour rows/cols that have a dark pixel within the band
    let hits=0,total=0;
    for(let y=Math.round(A.img.height*.35);y<A.img.height*.85;y++){total++;let hit=false;for(let x=Math.round(w*.22)-3;x<=Math.round(w*.22)+3;x++)if(L[y*w+x]<150)hit=true;if(hit)hits++}
    // the sky darkens towards the horizon, so the lower part of this contour has only ~12% contrast
    assert(hits/total>.65,id+': building contour broken ('+(hits/total).toFixed(2)+')');
    const wall=H.region(r,A.regions.wall).ink;
    if(id==='line'||id==='ink')assert(wall<.05,id+': flat wall should not be filled with marks ('+wall.toFixed(3)+')');
  }
});
test('crosshatch density follows darkness (more hatch in darker bands)',()=>{
  const r=out('P','hatch'),shirt=H.region(r,P.regions.shirt).ink,face=H.region(r,P.regions.face).ink,bg=H.region(r,P.regions.background).ink;
  assert(shirt>face&&face>=bg,'hatch coverage must rise with darkness: bg '+bg.toFixed(2)+' face '+face.toFixed(2)+' shirt '+shirt.toFixed(2));
  assert(shirt>.4,'dark band needs dense hatching');
});
test('dark (low-key) photos are not turned into a black sheet',()=>{
  for(const id of ['pencil','line','hatch','ink','wash','sumi','architect','urban']){const s=H.stats(out('K',id));assert(s.mean>110,id+' low-key result too dark: '+s.mean.toFixed(1))}
});
test('styles are really different from each other',()=>{
  let min=1e9,pair='';
  for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){const d=H.meanAbsDiff(out('P',ids[i]),out('P',ids[j]));if(d<min){min=d;pair=ids[i]+'/'+ids[j]}}
  assert(min>3,'two styles are almost identical: '+pair+' ('+min.toFixed(2)+')');
});
test('preview and export look alike (sizes are resolution independent)',()=>{
  const big=H.upsample(P.img,2);
  for(const id of ['pencil','hatch','line','watercolor']){
    const small=out('P',id),down=H.downsample(F.renderImageData(big,id,{}),2);
    const d=Math.abs(H.stats(small).mean-H.stats(down).mean);
    assert(d<14,id+': export tone differs from preview by '+d.toFixed(1));
  }
});
