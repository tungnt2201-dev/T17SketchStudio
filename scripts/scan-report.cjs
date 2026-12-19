// T17 Smart Scan — quality report on the test pages (simulated phone photos vs clean ground truth).
//   node scripts/scan-report.cjs [--out docs/SMART_SCAN_REPORT.md] [--images <dir>]
'use strict';
const fs=require('node:fs'),path=require('node:path');
const Scan=require('../scan/scan-core.js'),PNG=require('../tests/png.cjs'),Sim=require('../tests/scan-sim.cjs'),M=require('../tests/scan-metrics.cjs');
const arg=(k,d)=>{const i=process.argv.indexOf(k);return i>0?process.argv[i+1]:d};const OUT=arg('--out',null),IMG=arg('--images',null);if(IMG)fs.mkdirSync(IMG,{recursive:true});
const F=path.join(__dirname,'..','tests','fixtures','scan'),ld=f=>fs.existsSync(path.join(F,f))?PNG.decode(fs.readFileSync(path.join(F,f))):null;
const CASES=[['hw-oly','handwriting','tilt','Vở ô ly, chữ viết tay mực tím'],['hw-ruled','handwriting','steep','Giấy kẻ ngang có lề, bút bi xanh, chụp rất xiên'],['sketch-grid','sketch','tilt','Bản vẽ kỹ thuật bút chì trên giấy lưới 5 mm'],
  ['sketch-dots','sketch','steep','Phác thảo kiến trúc trên giấy chấm'],['doc-print','document','tilt','Giấy xác nhận in, con dấu đỏ, chữ ký xanh'],['blueprint','blueprint','tilt','Ảnh chụp bản vẽ blueprint (nền xanh)'],['hw-oly','bw','steep','Vở ô ly → Black & White'],['hw-oly','preserve','tilt','Vở ô ly → Preserve Original Ink (giữ nền)']];
const rows=[];
for(const [name,mode,pre,label] of CASES){const page=ld(name+'.png'),ink=ld(name+'.ink.png'),pat=ld(name+'.pattern.png'),ph=Sim.photo(page,pre,3),r=Scan.processPage(ph.image,Scan.defaultJob(mode),{limit:1400}),s=mode==='blueprint'?null:M.inkScores(r.image,ink,mode==='preserve'?null:pat);
  if(IMG){fs.writeFileSync(path.join(IMG,name+'-'+pre+'-photo.png'),PNG.encode(ph.image));fs.writeFileSync(path.join(IMG,name+'-'+mode+'.png'),PNG.encode(r.image,{gray:['sketch','bw'].includes(mode)}))}
  rows.push([label,Scan.MODE[mode].label,(M.cornerError(r.meta.quad,ph.quad)*100).toFixed(2)+'%',r.meta.pattern?r.meta.pattern.label.split(' · ')[0]:'(giữ nền)',s?(s.recall*100).toFixed(1)+'%':'—',s?(s.precision*100).toFixed(1)+'%':'—',s&&mode!=='preserve'?(s.residue*100).toFixed(1)+'%':'—',r.meta.ms.total+' ms']);
  console.log(rows[rows.length-1].join(' | '))}
if(OUT){const md=['# T17 Smart Scan — báo cáo chất lượng','','Mỗi trang test sạch (tests/fixtures/scan) được "chụp" giả lập bằng tests/scan-sim.cjs: đặt trên bàn, góc chụp xiên theo mô hình camera, ánh sáng không đều, bóng tay/điện thoại, nếp gấp, nhiễu cảm biến, hơi mờ. Bản scan (xem trước 1400 px) được so với trang gốc.','',
  '- **Sai số góc**: khoảng cách lớn nhất giữa góc giấy tìm được và góc thật, tính theo kích thước ảnh.','- **Giữ nét**: tỉ lệ điểm mực của trang gốc còn trong bản scan (±2 px).','- **Đúng nét**: tỉ lệ điểm tối trong bản scan nằm trên nét mực thật (không phải bóng, dòng kẻ, vết bẩn).','- **Nền kẻ còn sót**: tỉ lệ điểm của dòng kẻ / ô ly / chấm còn lại sau khi xóa.','',
  '| Trang | Chế độ | Sai số góc | Nền giấy nhận diện | Giữ nét | Đúng nét | Nền kẻ còn sót | Thời gian |','|---|---|---|---|---|---|---|---|',...rows.map(r=>'| '+r.join(' | ')+' |'),'','Chạy lại: `node scripts/scan-report.cjs --out docs/SMART_SCAN_REPORT.md`. Thời gian đo trên một lõi CPU của máy build (Node), trong app chạy ở luồng nền.',''];
  fs.writeFileSync(OUT,md.join('\n'))}
