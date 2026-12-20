// Builds the Vietnamese OCR benchmark images (printed + handwriting-like), deterministic from a seed.
// Ground truth: bench/ocr-vi/gt-*.txt (original sentences written for this project, not from any corpus).
// Fonts: SIL OFL fonts from github.com/google/fonts (all list the "vietnamese" subset), pinned by SHA-256,
// downloaded to .cache/bench/fonts. Images go to .cache/bench/samples (not committed; re-create any time).
// Handwriting is SIMULATED with handwriting fonts + per-word jitter (size, slant, baseline, spacing, pen),
// so it is easier than real handwriting: real notes score lower. See docs/OCR_VI_BENCH.md.
//   NODE_PATH=$(npm root -g) node scripts/ocr-bench-make.cjs [--out .cache/bench/samples]
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const out = path.resolve(process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : path.join(root, '.cache/bench/samples'));
const fontDir = path.join(root, '.cache/bench/fonts');
const GF = 'https://raw.githubusercontent.com/google/fonts/main/ofl/';
const FONTS = [
  // printed
  { id: 'bevietnam', kind: 'print', file: 'BeVietnamPro-Regular.ttf', url: GF + 'bevietnampro/BeVietnamPro-Regular.ttf', sha: 'cd1ef6e9d7db28ad5cdb88a65ccbe693870e60d340b791f349d248342b4fe4c3' },
  { id: 'notoserif', kind: 'print', file: 'NotoSerif.ttf', url: GF + 'notoserif/NotoSerif%5Bwdth,wght%5D.ttf', sha: '4d8e6761424656867019081a1a01336f3cb086982682698714054fc33f782713' },
  // handwriting-like
  { id: 'patrickhand', kind: 'hand', file: 'PatrickHand-Regular.ttf', url: GF + 'patrickhand/PatrickHand-Regular.ttf', sha: '0f173b3e6cb6d1af25babf7f0057c5ac4ee11f9992b0469bb817e967ef4ad0fc' },
  { id: 'itim', kind: 'hand', file: 'Itim-Regular.ttf', url: GF + 'itim/Itim-Regular.ttf', sha: '9164d7eb92ca717b53b07193e3445c96782222d24215151b8d2851b576b17645' },
  { id: 'mali', kind: 'hand', file: 'Mali-Regular.ttf', url: GF + 'mali/Mali-Regular.ttf', sha: 'e3212f0f9be130743d32a4f174b7d79628daa5db0d72ca4c63c799ae465597bb' },
  { id: 'pangolin', kind: 'hand', file: 'Pangolin-Regular.ttf', url: GF + 'pangolin/Pangolin-Regular.ttf', sha: 'cf4f0a46704c7859d4943320fce6c6d06cc7dc450ef971c3676ef36f9f482299' },
  { id: 'sriracha', kind: 'hand', file: 'Sriracha-Regular.ttf', url: GF + 'sriracha/Sriracha-Regular.ttf', sha: 'c3128c30cb21e8724b792586c87059d1b5eceae10d9957ba2ab26c80bbed3669' },
  { id: 'charm', kind: 'hand', file: 'Charm-Regular.ttf', url: GF + 'charm/Charm-Regular.ttf', sha: 'daae102e411243377016dbeb8cb9d53087d13074064fe79658afa966a9ac330e' },
  { id: 'dancing', kind: 'cursive', file: 'DancingScript.ttf', url: GF + 'dancingscript/DancingScript%5Bwght%5D.ttf', sha: '21808625578fe8d8cd10cb684be546dca077b27cd03a53a2f1ec11dc743c924c' }
];
// variants: clean scan, phone-like (small writing, blur, noise, uneven light), notes with sketch clutter around
const VARIANTS = {
  clean: { px: 34, blur: 0, noise: 0, light: 0, clutter: false },
  small: { px: 19, blur: 0.7, noise: 10, light: 0.18, clutter: false },
  sketch: { px: 26, blur: 0.4, noise: 6, light: 0.1, clutter: true },
  // closer to real pen writing: every letter drawn on its own with its own size / slant / height,
  // then the whole page bent by a smooth random field (elastic distortion), small and slightly blurred
  messy: { px: 24, blur: 0.6, noise: 8, light: 0.15, clutter: false, glyph: true, elastic: 1 }
};
const PLAN = [ // font kind -> variants rendered for it
  ['print', ['clean', 'small']], ['hand', ['clean', 'small', 'sketch', 'messy']], ['cursive', ['clean', 'messy']]
];
function ensureFonts() {
  fs.mkdirSync(fontDir, { recursive: true });
  for (const f of FONTS) {
    const p = path.join(fontDir, f.file);
    if (!fs.existsSync(p)) execFileSync('curl', ['-fsSL', '--retry', '3', '-o', p, f.url], { stdio: 'inherit' });
    const h = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    if (h !== f.sha) throw new Error('SHA-256 mismatch ' + f.file);
  }
}
const pageScript = `
async function render(o){
  const f=new FontFace('B','url('+o.font+')');await f.load();document.fonts.add(f);
  let s=o.seed>>>0||1;const R=()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296};
  const hand=o.kind!=='print',px=o.px,lh=px*(hand?2.05:1.75),W=Math.round(px*34),H=Math.round(lh*(o.lines.length+1.6)+(o.clutter?px*9:0));
  const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');
  x.fillStyle='#fff';x.fillRect(0,0,W,H);
  let top=px*1.3;
  const pen=hand?(R()<.5?'#1a2a8a':'#151515'):'#111';
  if(o.clutter){ // a small street sketch above the text, like a site note
    x.strokeStyle=pen;x.lineWidth=Math.max(1,px/12);x.beginPath();
    x.moveTo(px,px*2);x.lineTo(W-px,px*2.4);x.moveTo(px,px*4.6);x.lineTo(W*.4,px*4.8);x.moveTo(W*.55,px*4.7);x.lineTo(W-px,px*4.4);
    x.moveTo(W*.45,px*.4);x.lineTo(W*.46,px*8);x.moveTo(W*.52,px*.5);x.lineTo(W*.51,px*8);x.stroke();
    x.strokeRect(px*2,px*5.5,px*5,px*2.4);x.strokeRect(W-px*8,px*5.6,px*4,px*2.6);
    x.beginPath();x.moveTo(W*.48,px*3);x.lineTo(W*.48,px*6);x.lineTo(W*.48-px*.4,px*5.4);x.moveTo(W*.48,px*6);x.lineTo(W*.48+px*.4,px*5.4);x.stroke();
    top+=px*9;
  }
  x.fillStyle=pen;x.textBaseline='alphabetic';
  window.__boxes=[];
  o.lines.forEach((line,i)=>{
    let cx=px*(1+(hand?R()*.8:0)),base=top+lh*i+px;const slope=hand?(R()-.5)*.03:0;const x0=cx;
    for(const w of line.split(' ')){
      const sz=px*(hand?.92+R()*.16:1),ang=hand?(R()-.5)*.06:0,dy=hand?(R()-.5)*px*.12:0;
      x.save();x.translate(cx,base+dy+slope*cx);x.rotate(ang);if(hand)x.transform(1,0,-(R()*.12),1,0,0);
      x.font=sz+'px B';let adv;
      if(o.glyph){let gx=0;for(const ch of w){const k=.88+R()*.24;x.save();x.translate(gx,(R()-.5)*px*.1);x.rotate((R()-.5)*.12);x.scale(k,k*(.92+R()*.16));x.fillText(ch,0,0);x.restore();gx+=x.measureText(ch).width*(k*.97)+(R()-.35)*px*.05}adv=gx}
      else{x.fillText(w,0,0);adv=x.measureText(w).width}
      if(hand&&R()<.5){x.globalAlpha=.5;x.fillText(w,.6,.3)} // pen pressure / thicker stroke
      x.restore();cx+=adv+px*(hand?.28+R()*.25:.3);
    }
    const x1=cx-px*.3,ya=base+slope*x0,yb=base+slope*x1; // approximate ink box of the line (cap height .95, descender .3)
    window.__boxes.push([x0/W,(Math.min(ya,yb)-px*.95)/H,x1/W,(Math.max(ya,yb)+px*.3)/H]);
  });
  if(o.elastic){ // smooth random displacement field (sum of a few low-frequency waves), amplitude ~0.12 letter
    const src=x.getImageData(0,0,W,H),dst=x.createImageData(W,H),A=px*.12*o.elastic,waves=[];for(let k=0;k<6;k++)waves.push([R()*6.28,R()*6.28,(R()+.5)/(px*1.6),(R()+.5)/(px*1.6),R()*6.28]);
    for(let j=0;j<H;j++)for(let i=0;i<W;i++){let dx=0,dy=0;for(const [a,b,fx,fy,ph] of waves){dx+=Math.sin(i*fx*Math.cos(a)+j*fy*Math.sin(a)+ph);dy+=Math.cos(i*fx*Math.sin(b)+j*fy*Math.cos(b)+ph)}
      const sx=Math.round(i+dx*A/2.4),sy=Math.round(j+dy*A/2.4),k=(j*W+i)*4;if(sx>=0&&sx<W&&sy>=0&&sy<H){const q=(sy*W+sx)*4;dst.data[k]=src.data[q];dst.data[k+1]=src.data[q+1];dst.data[k+2]=src.data[q+2];dst.data[k+3]=255}else{dst.data[k]=dst.data[k+1]=dst.data[k+2]=dst.data[k+3]=255}}
    x.putImageData(dst,0,0);
  }
  if(o.blur||o.noise||o.light){
    const t=document.createElement('canvas');t.width=W;t.height=H;const y=t.getContext('2d');y.filter=o.blur?'blur('+o.blur+'px)':'none';y.drawImage(c,0,0);
    const im=y.getImageData(0,0,W,H),d=im.data;
    for(let j=0;j<H;j++)for(let i=0;i<W;i++){const k=(j*W+i)*4,l=1-o.light*(i/W*.6+j/H*.4),n=(R()-.5)*2*o.noise;
      for(let ch=0;ch<3;ch++)d[k+ch]=Math.max(0,Math.min(255,d[k+ch]*l*(ch===2?.96:1)+n))}
    y.putImageData(im,0,0);return t.toDataURL('image/png');
  }
  return c.toDataURL('image/png');
}`;
(async () => {
  ensureFonts();
  const { chromium } = require('playwright');
  const gtDir = path.join(root, 'bench/ocr-vi');
  const pages = fs.readdirSync(gtDir).filter(f => /^gt-.*\.txt$/.test(f)).sort();
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent('<html><body></body></html>'); await p.addScriptTag({ content: pageScript });
  let n = 0, seed = 17;
  const list = [];
  for (const f of FONTS) {
    const variants = PLAN.find(q => q[0] === f.kind)[1];
    const font = 'data:font/ttf;base64,' + fs.readFileSync(path.join(fontDir, f.file)).toString('base64');
    for (const v of variants) for (const g of pages) {
      const lines = fs.readFileSync(path.join(gtDir, g), 'utf8').normalize('NFC').split('\n').filter(Boolean);
      const name = [f.kind, f.id, v, g.replace(/^gt-|\.txt$/g, '')].join('_');
      const url = await p.evaluate(o => render(o), Object.assign({ font, kind: f.kind, lines, seed: seed++ }, VARIANTS[v]));
      fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(url.split(',')[1], 'base64'));
      fs.writeFileSync(path.join(out, name + '.gt.txt'), lines.join('\n') + '\n');
      fs.writeFileSync(path.join(out, name + '.boxes.json'), JSON.stringify(await p.evaluate(() => window.__boxes)));
      list.push({ name, font: f.id, kind: f.kind, variant: v, page: g }); n++;
    }
  }
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(list, null, 1));
  await b.close();
  console.log('wrote', n, 'samples to', out);
})().catch(e => { console.error(e); process.exit(1); });
