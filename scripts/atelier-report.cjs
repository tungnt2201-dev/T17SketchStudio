// T17 Art Atelier — comparison renders + quality report.
// For every photo in the comparison set that has a scene (scripts/atelier-scenes.cjs, real recognition models),
// renders Classic Full Image and Semantic Assisted with the SAME artist preset, parameters and seed, then
// measures, inside each recognised region, how much of the photo's structure the painting keeps:
//   SSIM (luminance structure, 8 px windows) and gradient correlation (edges in the same places), plus the
//   difference between the two renders outside all regions (the style itself should stay the same there).
// Text: OCR (tesseract.js, same Vietnamese/English data as the app) on the menu board of 08_text_menu.
//
//   node scripts/atelier-report.cjs [--photos .cache/atelier/photos] [--out .cache/atelier/out] [--report docs/ATELIER_REPORT.md] [--artists vangogh,monet]
'use strict';
const fs = require('node:fs'), path = require('node:path');
const H = require('../tests/helpers.cjs'), PNG = require('../tests/png.cjs'), Mx = require('./lib/atelier-metrics.cjs');
const ROOT = path.join(__dirname, '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const PHOTOS = path.resolve(arg('--photos', path.join(ROOT, '.cache', 'atelier', 'photos')));
const OUT = path.resolve(arg('--out', path.join(ROOT, '.cache', 'atelier', 'out')));
const REPORT = arg('--report', null);
const { F, ctx } = H.load(); const A = ctx.T17Atelier;
const ARTISTS = (arg('--artists', '') || F.groups.find(g => g.id === 'artist').styles.join(',')).split(',');
const GROUPS = { 'Khuôn mặt': ['face', 'brows', 'nose', 'eyes', 'lips'], 'Mắt': ['eyes'], 'Môi': ['lips'], 'Bàn tay': ['hand'], 'Cơ thể (pose)': ['person'], 'Động vật': ['animal', 'animalDetail'], 'Chữ / số': ['text'], 'Vật thể': ['object'] };
fs.mkdirSync(OUT, { recursive: true });

function resize(im, W, Hh) { const o = new Uint8ClampedArray(W * Hh * 4), sx = im.width / W, sy = im.height / Hh;
  for (let y = 0; y < Hh; y++) { const fy = Math.min(im.height - 1, Math.max(0, (y + .5) * sy - .5)), y0 = Math.floor(fy), y1 = Math.min(im.height - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < W; x++) { const fx = Math.min(im.width - 1, Math.max(0, (x + .5) * sx - .5)), x0 = Math.floor(fx), x1 = Math.min(im.width - 1, x0 + 1), tx = fx - x0;
      for (let c = 0; c < 4; c++) { const a = im.data[(y0 * im.width + x0) * 4 + c], b = im.data[(y0 * im.width + x1) * 4 + c], d = im.data[(y1 * im.width + x0) * 4 + c], e = im.data[(y1 * im.width + x1) * 4 + c];
        o[(y * W + x) * 4 + c] = (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty; } } } return { width: W, height: Hh, data: o }; }
function crop(im, b) { const o = new Uint8ClampedArray(b.w * b.h * 4); for (let y = 0; y < b.h; y++) o.set(im.data.subarray(((b.y + y) * im.width + b.x) * 4, ((b.y + y) * im.width + b.x + b.w) * 4), y * b.w * 4); return { width: b.w, height: b.h, data: o }; }
function side(panels, gap) { const h = panels[0].height, W = panels.reduce((s, p) => s + p.width, 0) + gap * (panels.length - 1), o = new Uint8ClampedArray(W * h * 4).fill(255); let x0 = 0;
  for (const p of panels) { for (let y = 0; y < h; y++) o.set(p.data.subarray(y * p.width * 4, (y + 1) * p.width * 4), (y * W + x0) * 4); x0 += p.width + gap; } return { width: W, height: h, data: o }; }
function bboxOf(mask, w, h, pad) { let x0 = w, y0 = h, x1 = -1, y1 = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] >= .5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return { x: 0, y: 0, w, h }; const p = Math.round(Math.max(x1 - x0, y1 - y0) * pad); x0 = Math.max(0, x0 - p); y0 = Math.max(0, y0 - p); x1 = Math.min(w - 1, x1 + p); y1 = Math.min(h - 1, y1 + p);
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }; }
const f3 = v => isFinite(v) ? v.toFixed(3) : '–';

async function ocrLegibility(results) {
  // Vietnamese + English data from the app's own packs (.cache/packs), extracted once
  let T; try { T = require('tesseract.js'); } catch (e) { return null; }
  const { readZip } = require('../electron/vision/zip.cjs'); const tess = path.join(ROOT, '.cache', 'atelier', 'tessdata'); fs.mkdirSync(tess, { recursive: true });
  for (const [id, lang] of [['t17.ocr-lang.vie-4.1.0', 'vie'], ['t17.ocr-lang.eng-4.1.0', 'eng']]) {
    const dst = path.join(tess, lang + '.traineddata'); if (fs.existsSync(dst)) continue; const pk = path.join(ROOT, '.cache', 'packs', id + '.t17model'); if (!fs.existsSync(pk)) return null;
    const z = readZip(fs.readFileSync(pk)), e = z.entries.find(x => /traineddata$/.test(x.name)); if (!e) return null; fs.writeFileSync(dst, z.read(e));
  }
  const w = await T.createWorker(['vie', 'eng'], 1, { langPath: tess, gzip: false, cacheMethod: 'none', workerPath: path.join(__dirname, 'lib/tess-node-worker.cjs') });
  await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
  const gt = ['CÀ PHÊ SỮA ĐÁ 29.000đ', 'Mở cửa 6:30 - 22:00 · ĐT 0905 123 456'].join(' ');
  const norm = s => s.normalize('NFC').replace(/\s+/g, ' ').trim();
  const lev = (a, b) => { const d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[b.length]; };
  const out = {};
  for (const [name, im] of Object.entries(results)) { const r = await w.recognize(PNG.encode(im), {}, { text: true }); const t = norm(r.data.text); out[name] = { text: t, cer: lev(norm(gt), t) / norm(gt).length }; }
  await w.terminate(); return { gt, out };
}

(async () => {
  const files = fs.readdirSync(PHOTOS).filter(f => /\.png$/i.test(f) && fs.existsSync(path.join(PHOTOS, f.replace(/\.png$/, '.scene.json')))).sort();
  const rows = [], timings = [], ocrIn = {}; let textBox = null;
  for (const f of files) {
    const img = PNG.decode(fs.readFileSync(path.join(PHOTOS, f))), scene = JSON.parse(fs.readFileSync(path.join(PHOTOS, f.replace(/\.png$/, '.scene.json')), 'utf8'));
    const w = img.width, h = img.height, name = f.replace(/\.png$/, '');
    const map = A.buildRegionMap(scene, null, w, h, A.policyOf(ARTISTS[0]));
    const all = Mx.classMask(map, A.CLASSES), outside = Mx.invert(all, .02);
    const found = Object.entries(GROUPS).filter(([, cls]) => cls.some(c => map.present.includes(c)));
    const focus = found.length ? Mx.classMask(map, found[0][1]) : null;
    const box = focus ? bboxOf(focus, w, h, .35) : { x: 0, y: 0, w, h };
    for (const id of ARTISTS) {
      const t0 = Date.now(), classic = F.renderImageData(img, id, { atelier: { mode: 'classic' } }), t1 = Date.now();
      const sem = F.renderImageData(img, id, { atelier: { mode: 'assisted', scene } }), t2 = Date.now();
      timings.push({ name, id, classic: t1 - t0, sem: t2 - t1, mp: (w * h / 1e6).toFixed(2), strokes: A.lastInfo.strokes });
      const reg = {};
      for (const [g, cls] of found) { const m = Mx.classMask(map, cls); if (Mx.coverage(m) < .0004) continue;
        reg[g] = { ssimC: Mx.ssim(classic, img, m), ssimS: Mx.ssim(sem, img, m), gcC: Mx.gradCorr(classic, img, m), gcS: Mx.gradCorr(sem, img, m), cov: Mx.coverage(m) }; }
      rows.push({ name, id, reg, outside: Mx.diff(classic, sem, outside), outsideCov: Mx.coverage(outside), present: map.present });
      // full renders + region close-up: original | Classic | Semantic Assisted
      fs.writeFileSync(path.join(OUT, name + '_' + id + '_classic.png'), PNG.encode(classic));
      fs.writeFileSync(path.join(OUT, name + '_' + id + '_semantic.png'), PNG.encode(sem));
      const ph = 420, pw = Math.round(box.w * ph / box.h), panels = [img, classic, sem].map(x => resize(crop(x, box), pw, ph));
      fs.writeFileSync(path.join(OUT, name + '_' + id + '_compare.png'), PNG.encode(side(panels, 8)));
      if (name === '08_text_menu') { const tb = map.layers.filter(l => l.cls === 'text'); if (tb.length) { textBox = bboxOf(Mx.classMask(map, ['text']), w, h, .25); textBox = { x: 20, y: Math.max(0, textBox.y - 10), w: w - 40, h: Math.min(h - textBox.y + 10, 250) }; }
        const board = { x: 30, y: h - 240, w: w - 60, h: 210 }; ocrIn.original = crop(img, board); ocrIn[id + ' Classic'] = crop(classic, board); ocrIn[id + ' Semantic'] = crop(sem, board); }
      console.log(name, id, 'classic', t1 - t0, 'ms · semantic', t2 - t1, 'ms ·', Object.entries(reg).map(([g, r]) => g + ' SSIM ' + f3(r.ssimC) + '→' + f3(r.ssimS)).join(' · '), '· ngoài vùng Δ', f3(rows[rows.length - 1].outside));
    }
  }
  const ocr = Object.keys(ocrIn).length ? await ocrLegibility(ocrIn) : null;
  if (ocr) for (const [k, v] of Object.entries(ocr.out)) console.log('OCR', k, 'CER', f3(v.cer), '·', v.text);
  fs.writeFileSync(path.join(OUT, 'metrics.json'), JSON.stringify({ rows, timings, ocr }, null, 1));
  if (!REPORT) return;
  const L = [];
  L.push('# Art Atelier 2.0 — báo cáo chất lượng (Classic vs Semantic Assisted)', '');
  L.push('Sinh tự động bởi `node scripts/atelier-report.cjs` (cảnh nhận diện tạo bằng `xvfb-run -a node scripts/atelier-scenes.cjs` với **model thật** của Semantic Vision). Mỗi ảnh được dựng hai lần với **cùng họa sĩ, cùng preset, cùng tham số, cùng biến thể nét (seed)**; chỉ khác chế độ.', '');
  L.push('- **SSIM** (0..1): cấu trúc sáng tối của bức tranh so với ảnh gốc trong vùng, cửa sổ 8 px. Cao hơn = giữ hình mắt, môi, ngón tay, nét chữ tốt hơn.');
  L.push('- **Tương quan biên** (−1..1): biên của tranh có nằm đúng chỗ biên của ảnh gốc không.');
  L.push('- **Δ ngoài vùng**: chênh lệch trung bình (0..255) giữa Classic và Semantic ở phần ảnh không thuộc vùng nào. Nhỏ = phong cách ở nền vẫn như cũ, thay đổi chỉ nằm ở vùng được nhận diện.', '');
  L.push('Một bức tranh tốt **không** cần SSIM = 1 (khi đó chỉ là ảnh chụp). Mục tiêu là giữ đúng cấu trúc ở chỗ quan trọng trong khi nền vẫn là nét cọ của họa sĩ.', '');
  for (const id of ARTISTS) {
    L.push('## ' + F.info(id).label, '', '| Ảnh | Vùng | SSIM Classic | SSIM Semantic | Tương quan biên Classic | Tương quan biên Semantic | Δ ngoài vùng |', '|---|---|---|---|---|---|---|');
    for (const r of rows.filter(x => x.id === id)) { const ks = Object.keys(r.reg); if (!ks.length) { L.push('| ' + r.name + ' | (không nhận diện được vùng nào → Semantic = Classic) | | | | | ' + f3(r.outside) + ' |'); continue; }
      ks.forEach((g, i) => { const v = r.reg[g]; L.push('| ' + (i ? '' : r.name) + ' | ' + g + ' | ' + f3(v.ssimC) + ' | **' + f3(v.ssimS) + '** | ' + f3(v.gcC) + ' | **' + f3(v.gcS) + '** | ' + (i ? '' : f3(r.outside)) + ' |'); }); }
    L.push('');
  }
  if (ocr) { L.push('## Chữ / số: đọc lại bằng OCR', '', 'Bảng menu của `08_text_menu` (chữ tiếng Việt có dấu và số) được cắt ra từ từng bức tranh và đọc bằng Tesseract với cùng dữ liệu tiếng Việt/Anh của ứng dụng. CER = tỉ lệ lỗi ký tự (0 = đọc đúng hết).', '', 'Chuỗi đúng: `' + ocr.gt + '`', '', '| Bản | CER | OCR đọc được |', '|---|---|---|');
    for (const [k, v] of Object.entries(ocr.out)) L.push('| ' + k + ' | ' + f3(v.cer) + ' | `' + v.text.replace(/\|/g, '/').slice(0, 90) + '` |'); L.push(''); }
  L.push('## Thời gian dựng (Node, 1 luồng CPU, máy kiểm thử)', '', '| Ảnh | Họa sĩ | MP | Classic | Semantic | Số nét |', '|---|---|---|---|---|---|');
  for (const t of timings) L.push('| ' + t.name + ' | ' + F.info(t.id).label + ' | ' + t.mp + ' | ' + t.classic + ' ms | ' + t.sem + ' ms | ' + t.strokes + ' |');
  const imgDir = path.join(path.dirname(path.resolve(REPORT)), 'atelier'), jpgs = fs.existsSync(imgDir) ? fs.readdirSync(imgDir).filter(f => /^\d\d_.*\.jpg$/.test(f)).sort() : [];
  L.push('', '## Ảnh so sánh', '', 'Mỗi ảnh: **gốc | Classic | Semantic Assisted**, phóng to quanh vùng chính, cùng họa sĩ và tham số. Bản đầy đủ do script ghi vào `' + path.relative(ROOT, OUT) + '`.', '');
  for (const f of jpgs) L.push('**' + f.replace(/\.jpg$/, '') + '**', '', '![' + f + '](atelier/' + f + ')', '');
  const none = [...new Set(rows.filter(r => !Object.keys(r.reg).length).map(r => r.name))];
  if (none.length) L.push('## Ảnh không có vùng nào được nhận diện', '', 'Các ảnh sau không có kết quả Semantic Vision dùng được, nên Semantic Assisted vẽ như Classic (đúng thiết kế an toàn): ' + none.join(', ') + '.', '');
  fs.writeFileSync(path.resolve(REPORT), L.join('\n'));
  console.log('report ->', REPORT);
})().catch(e => { console.error(e); process.exit(1); });
