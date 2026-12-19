// Builds the Smart Scan test pages (flat, clean "ground truth" renders) in tests/fixtures/scan/:
//   <name>.png          the page as printed / written (paper pattern + ink)
//   <name>.ink.png      ink only (no paper pattern)  -> what a perfect scan must keep
//   <name>.pattern.png  paper pattern only           -> what pattern removal must clear
// Handwriting uses the OFL fonts Caveat and Patrick Hand (Google Fonts, with Vietnamese), downloaded once to
// .cache/fonts; the fonts are not committed. The photos themselves (perspective, shadow, fold, noise, table) are
// simulated by tests/scan-sim.cjs at test time, so the repository only stores these small flat pages.
//   node scripts/make-scan-fixtures.cjs
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const ROOT=path.join(__dirname,'..'),OUT=path.join(ROOT,'tests','fixtures','scan'),FONTS=path.join(ROOT,'.cache','fonts');
const W=1000,H=1414;

async function font(family){
  const f=path.join(FONTS,family.replace(/\s+/g,'')+'.ttf');if(fs.existsSync(f))return f;fs.mkdirSync(FONTS,{recursive:true});
  const css=await (await fetch('https://fonts.googleapis.com/css2?family='+encodeURIComponent(family))).text();
  const url=/url\((https:[^)]+\.ttf)\)/.exec(css);if(!url)throw new Error('font url not found for '+family);
  fs.writeFileSync(f,Buffer.from(await (await fetch(url[1])).arrayBuffer()));return f;
}
// deterministic jitter so handwriting is not perfectly aligned
let seed=7;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
function hand(text,{x,y,size,colour,fam,lh,maxW}){
  const out=[];let cy=y;
  for(const para of text.split('\n')){let cx=x;for(const word of para.split(' ')){const ww=word.length*size*.47;if(cx+ww>x+maxW){cx=x;cy+=lh}
      let s='';for(const ch of word){s+='<tspan dy="'+((rnd()-.5)*size*.06).toFixed(1)+'" rotate="'+((rnd()-.5)*5).toFixed(1)+'">'+ch.replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</tspan>'}
      out.push('<text x="'+cx.toFixed(1)+'" y="'+(cy+(rnd()-.5)*2).toFixed(1)+'" font-family="'+fam+'" font-size="'+(size*(.97+rnd()*.06)).toFixed(1)+'" fill="'+colour+'">'+s+'</text>');cx+=ww+size*.32}
    cy+=lh}
  return out.join('');
}
const svg=(bg,pattern,ink)=>({full:'<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'"><rect width="100%" height="100%" fill="'+bg+'"/>'+pattern+ink+'</svg>',
  ink:'<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'"><rect width="100%" height="100%" fill="'+bg+'"/>'+ink+'</svg>',
  pattern:'<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'"><rect width="100%" height="100%" fill="'+bg+'"/>'+pattern+'</svg>'});

function olyPaper(){// Vietnamese school notebook: big squares of 4 fine lines, purple; red margin
  let s='';const sq=36,top=90;for(let y=top,i=0;y<H-40;y+=sq/4,i++)s+='<line x1="0" x2="'+W+'" y1="'+y+'" y2="'+y+'" stroke="'+(i%4===0?'#9d8bc9':'#c4b8e2')+'" stroke-width="'+(i%4===0?1.6:1.1)+'"/>';
  for(let x=sq*3;x<W;x+=sq)s+='<line y1="'+top+'" y2="'+(H-40)+'" x1="'+x+'" x2="'+x+'" stroke="#a796cf" stroke-width="1.3"/>';
  return s+'<line y1="0" y2="'+H+'" x1="'+(sq*3-1)+'" x2="'+(sq*3-1)+'" stroke="#e07b84" stroke-width="2"/>';
}
function ruledPaper(){let s='';for(let y=120;y<H-30;y+=42)s+='<line x1="0" x2="'+W+'" y1="'+y+'" y2="'+y+'" stroke="#9cc3e4" stroke-width="1.6"/>';return s+'<line y1="0" y2="'+H+'" x1="110" x2="110" stroke="#e58a8a" stroke-width="2"/>'}
function gridPaper(step){let s='';for(let y=step;y<H;y+=step)s+='<line x1="0" x2="'+W+'" y1="'+y+'" y2="'+y+'" stroke="#a9c4cf" stroke-width="1"/>';for(let x=step;x<W;x+=step)s+='<line y1="0" y2="'+H+'" x1="'+x+'" x2="'+x+'" stroke="#a9c4cf" stroke-width="1"/>';return s}
function dotPaper(step){let s='';for(let y=step;y<H;y+=step)for(let x=step;x<W;x+=step)s+='<circle cx="'+x+'" cy="'+y+'" r="1.7" fill="#9aa3ad"/>';return s}
function partDrawing(c,lw){// a flange plate with holes, centre lines, dimensions, hatching and a title block
  const L=(x1,y1,x2,y2,w,dash)=>'<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" stroke="'+c+'" stroke-width="'+(w||lw)+'"'+(dash?' stroke-dasharray="'+dash+'"':'')+' stroke-linecap="round"/>';
  const C=(x,y,r,w,dash)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="none" stroke="'+c+'" stroke-width="'+(w||lw)+'"'+(dash?' stroke-dasharray="'+dash+'"':'')+'/>';
  const arrow=(x,y,dx,dy)=>{const a=Math.atan2(dy,dx),p=(t)=>(x-14*Math.cos(a+t)).toFixed(1)+','+(y-14*Math.sin(a+t)).toFixed(1);return '<polygon points="'+x+','+y+' '+p(.3)+' '+p(-.3)+'" fill="'+c+'"/>'};
  let s='';
  s+='<rect x="170" y="230" width="660" height="420" rx="40" fill="none" stroke="'+c+'" stroke-width="'+(lw*1.8)+'"/>';
  s+=C(500,440,120,lw*1.8)+C(500,440,70,lw*1.4);for(const [x,y] of [[250,310],[750,310],[250,570],[750,570]])s+=C(x,y,26,lw*1.4)+L(x-40,y,x+40,y,lw*.6,'14 5 3 5')+L(x,y-40,x,y+40,lw*.6,'14 5 3 5');
  s+=L(130,440,870,440,lw*.6,'22 6 4 6')+L(500,190,500,690,lw*.6,'22 6 4 6');
  // dimensions
  s+=L(170,170,830,170,lw*.7)+L(170,160,170,225,lw*.6)+L(830,160,830,225,lw*.6)+arrow(170,170,-1,0)+arrow(830,170,1,0);
  s+=L(890,230,890,650,lw*.7)+L(835,230,900,230,lw*.6)+L(835,650,900,650,lw*.6)+arrow(890,230,0,-1)+arrow(890,650,0,1);
  s+=L(415,355,330,270,lw*.7)+arrow(415,355,1,1);
  // section view with hatching
  s+='<rect x="170" y="800" width="660" height="110" fill="none" stroke="'+c+'" stroke-width="'+(lw*1.8)+'"/>';s+='<rect x="380" y="800" width="240" height="110" fill="#fff" stroke="'+c+'" stroke-width="'+(lw*1.4)+'"/>';
  const hatch=(a,b)=>{for(let x=a-110;x<b;x+=20){const x1=Math.max(a,x),x2=Math.min(b,x+110);if(x2>x1)s+=L(x1,910-(x1-x),x2,910-(x2-x),lw*.55)}};hatch(170,380);hatch(620,830);
  s+=L(130,855,870,855,lw*.6,'22 6 4 6');
  // title block
  s+='<rect x="520" y="1130" width="400" height="190" fill="none" stroke="'+c+'" stroke-width="'+(lw*1.6)+'"/>'+L(520,1190,920,1190,lw)+L(520,1250,920,1250,lw)+L(700,1190,700,1320,lw);
  return s;
}
async function main(){
  await font('Caveat');await font('Patrick Hand');fs.mkdirSync(OUT,{recursive:true});
  const cav='data:font/ttf;base64,'+fs.readFileSync(path.join(FONTS,'Caveat.ttf')).toString('base64'),pat='data:font/ttf;base64,'+fs.readFileSync(path.join(FONTS,'PatrickHand.ttf')).toString('base64');
  const fontsCss='<style>@font-face{font-family:Cav;src:url('+cav+')}@font-face{font-family:Pat;src:url('+pat+')}</style>';
  const pages={};
  // 1. handwriting on ô ly paper, purple school ink
  seed=11;pages['hw-oly']=svg('#fbfaf6',olyPaper(),hand('Bài 3: Tập làm văn\nEm hãy tả lại ngôi trường thân yêu của em vào một buổi sáng đầu thu. Sân trường rộng, hàng phượng vĩ xanh mát, tiếng trống vang lên rộn rã. Các bạn học sinh mặc áo trắng, khăn quàng đỏ, nô nức bước vào lớp học.\nCô giáo dịu dàng như mẹ hiền, luôn ân cần chỉ bảo chúng em từng nét chữ. Em yêu ngôi trường này biết bao!',{x:120,y:150,size:34,colour:'#3b2378',fam:'Cav',lh:63,maxW:820}));
  // 2. handwriting on ruled paper, blue ballpoint, with formulas
  seed=23;pages['hw-ruled']=svg('#fdfdfb',ruledPaper(),hand('Ghi chú buổi họp 12/11\n1. Ngân sách quý IV: 245.000.000 đ\n2. Tiến độ dự án: đạt 78%, cần thêm 2 kỹ sư.\n3. Công thức tính: S = v × t = 60 km/h × 2,5 h = 150 km\nViệc cần làm: gửi báo cáo cho anh Minh trước thứ Sáu, đặt lịch họp với khách hàng tại Đà Nẵng.\nGhi nhớ: kiểm tra lại số liệu tháng 10!',{x:130,y:154,size:36,colour:'#1f3a9a',fam:'Pat',lh:84,maxW:820}));
  // 3. technical sketch, pencil on 5 mm grid paper
  seed=31;pages['sketch-grid']=svg('#fbfbf8',gridPaper(28),partDrawing('#3d3d3d',2.2)+hand('660\n',{x:470,y:155,size:30,colour:'#3d3d3d',fam:'Pat',lh:30,maxW:200})+hand('420',{x:905,y:450,size:30,colour:'#3d3d3d',fam:'Pat',lh:30,maxW:200})
    +hand('Ø140',{x:330,y:262,size:28,colour:'#3d3d3d',fam:'Pat',lh:30,maxW:200})+hand('4 lỗ Ø52 cách đều',{x:180,y:720,size:28,colour:'#3d3d3d',fam:'Pat',lh:30,maxW:400})+hand('MẶT CẮT A-A',{x:400,y:960,size:30,colour:'#3d3d3d',fam:'Pat',lh:30,maxW:400})
    +hand('MẶT BÍCH ĐỠ',{x:540,y:1172,size:32,colour:'#3d3d3d',fam:'Pat',lh:30,maxW:380})+hand('Thép C45',{x:540,y:1232,size:28,colour:'#3d3d3d',fam:'Pat',lh:30,maxW:150})+hand('TL 1:2',{x:720,y:1232,size:28,colour:'#3d3d3d',fam:'Pat',lh:30,maxW:150})+hand('T17-04',{x:720,y:1295,size:28,colour:'#3d3d3d',fam:'Pat',lh:30,maxW:150}));
  // 4. architectural sketch on dot grid
  seed=41;pages['sketch-dots']=svg('#fcfcfa',dotPaper(32),'<path d="M150 900 L150 520 L500 300 L850 520 L850 900 Z" fill="none" stroke="#2c2c2c" stroke-width="3.2" stroke-linejoin="round"/><rect x="430" y="700" width="140" height="200" fill="none" stroke="#2c2c2c" stroke-width="2.6"/><rect x="220" y="600" width="130" height="110" fill="none" stroke="#2c2c2c" stroke-width="2.4"/><rect x="650" y="600" width="130" height="110" fill="none" stroke="#2c2c2c" stroke-width="2.4"/><line x1="285" y1="600" x2="285" y2="710" stroke="#2c2c2c" stroke-width="1.6"/><line x1="715" y1="600" x2="715" y2="710" stroke="#2c2c2c" stroke-width="1.6"/><line x1="80" y1="900" x2="920" y2="900" stroke="#2c2c2c" stroke-width="3"/>'
    +hand('Nhà vườn - phương án 2\nmặt đứng chính, tỉ lệ 1:100',{x:150,y:1040,size:38,colour:'#2c2c2c',fam:'Cav',lh:60,maxW:760}));
  // 5. printed document (OCR) with a red stamp and blue signature
  seed=51;const lines=['CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM','Độc lập - Tự do - Hạnh phúc','','GIẤY XÁC NHẬN','Công ty TNHH T17 Studio xác nhận ông Nguyễn Văn An,','sinh ngày 15/08/1990, là nhân viên chính thức của công ty','từ ngày 01/03/2021 đến nay, chức vụ: Kỹ sư thiết kế.','Mức lương hiện tại: 18.500.000 đồng/tháng.','Giấy này được cấp để bổ sung hồ sơ vay vốn ngân hàng.','','Hà Nội, ngày 20 tháng 11 năm 2026'];
  let doc='';lines.forEach((t,i)=>{const big=i===3,centre=i<4;doc+='<text x="'+(centre?500:110)+'" y="'+(150+i*62)+'" text-anchor="'+(centre?'middle':'start')+'" font-family="DejaVu Serif, Liberation Serif, serif" font-size="'+(big?38:i<2?27:26)+'" font-weight="'+(i<4?'bold':'normal')+'" fill="#151515">'+t+'</text>'});
  doc+='<rect x="110" y="900" width="780" height="2" fill="#151515"/><text x="640" y="990" text-anchor="middle" font-family="DejaVu Serif, serif" font-size="26" font-weight="bold" fill="#151515">GIÁM ĐỐC</text>';
  doc+='<circle cx="640" cy="1110" r="92" fill="none" stroke="#d2343a" stroke-width="6" opacity=".85"/><circle cx="640" cy="1110" r="70" fill="none" stroke="#d2343a" stroke-width="2.5" opacity=".85"/><text x="640" y="1120" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="24" font-weight="bold" fill="#d2343a" opacity=".85">T17 STUDIO</text>';
  doc+='<path d="M560 1150 C600 1080 610 1190 650 1120 S720 1100 700 1160 S760 1130 800 1110" fill="none" stroke="#1d3fae" stroke-width="3.2"/>'+hand('Trần Thị Bình',{x:560,y:1260,size:34,colour:'#151515',fam:'Pat',lh:40,maxW:300});
  pages['doc-print']=svg('#ffffff','',doc);
  // 6. blueprint (white lines on blue)
  seed=61;const bp=partDrawing('#f2f6ff',2.4)+hand('MẶT BÍCH ĐỠ - BẢN XANH',{x:540,y:1172,size:30,colour:'#f2f6ff',fam:'Pat',lh:30,maxW:380});
  pages['blueprint']=svg('#1f4e8c',gridPaper(56).replace(/#a9c4cf/g,'#3b68a6'),bp);
  const browser=await chromium.launch();const page=await browser.newPage({viewport:{width:W,height:H},deviceScaleFactor:1});
  for(const [name,v] of Object.entries(pages))for(const [kind,s] of Object.entries(v)){
    if(name==='doc-print'&&kind==='pattern')continue;
    await page.setContent('<html><head>'+fontsCss+'<style>html,body{margin:0;background:#fff}</style></head><body>'+s+'</body></html>');await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(80);
    const file=path.join(OUT,name+(kind==='full'?'':'.'+kind)+'.png');await page.screenshot({path:file,clip:{x:0,y:0,width:W,height:H}});
    console.log(file,(fs.statSync(file).size/1024).toFixed(0)+' KB')}
  fs.writeFileSync(path.join(OUT,'doc-print.txt'),lines.filter(Boolean).join('\n')+'\nGIÁM ĐỐC\n');
  await browser.close();
}
main().catch(e=>{console.error(e);process.exit(1)});
