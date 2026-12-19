// Lays out the Windows portable release:
//   dist/release/T17SketchStudio/T17SketchStudio.exe        (app only: no model inside the exe)
//   dist/release/T17SketchStudio/Data/Models/core-face/...  (Core AI pre-installed, removable)
//   dist/release/T17SketchStudio/Data/Models/core-ocr/...
//   dist/release/model-packs/*.t17model                     (offline installers for reinstall / optional AI)
// Run after `npm run dist` (exe) and `npm run packs` (packs).
'use strict';
const fs = require('node:fs'), path = require('node:path'), { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..'), dist = path.join(root, 'dist'), out = path.join(dist, 'release'), app = path.join(out, 'T17SketchStudio');
const exe = fs.readdirSync(dist).find(f => /portable.*\.exe$/i.test(f));
if (!exe) throw new Error('no portable exe in dist/ (run npm run dist)');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(app, { recursive: true });
fs.copyFileSync(path.join(dist, exe), path.join(app, 'T17SketchStudio.exe'));
execFileSync(process.execPath, [path.join(__dirname, 'build-packs.cjs'), '--out', path.join(out, 'model-packs'), '--layout', path.join(app, 'Data')], { stdio: 'inherit' });
fs.rmSync(path.join(out, 'model-packs', 'packs.json'), { force: true });
fs.writeFileSync(path.join(app, 'Data', 'README.txt'),
  'Thư mục dữ liệu Portable Workspace của T17 Sketch Studio.\r\n' +
  'Models\\  : các module AI (Core: Face, OCR). Gỡ trong Cài đặt > AI Module Manager để giải phóng dung lượng.\r\n' +
  'Config\\  : danh sách module đã cài.  Cache\\ : có thể xóa.  Projects\\ : dữ liệu Semantic đã lưu theo ảnh.\r\n' +
  'Xóa cả thư mục Data = chạy Classic Only (không AI). Đặt app ở thư mục không có quyền ghi thì dữ liệu sẽ được chép sang hồ sơ người dùng.\r\n');
const size = p => { let n = 0; for (const e of fs.readdirSync(p, { withFileTypes: true })) n += e.isDirectory() ? size(path.join(p, e.name)) : fs.statSync(path.join(p, e.name)).size; return n; };
console.log('release:', out, '· exe', (fs.statSync(path.join(app, 'T17SketchStudio.exe')).size / 1048576).toFixed(1), 'MB · Data', (size(path.join(app, 'Data')) / 1048576).toFixed(1), 'MB · packs', (size(path.join(out, 'model-packs')) / 1048576).toFixed(1), 'MB');
